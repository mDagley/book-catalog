import { describe, it, expect, afterAll, vi } from "vitest";
import { access } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { prisma } from "@/lib/prisma";
import {
  importSpineFiles,
  prepareSpineImage,
  removeSpineImage,
  spineFileBookId,
  spineFileIdCandidates,
  spineListCsv,
} from "@/lib/spineImages";
import { parseSpinesNotice, spinesPageHref } from "@/lib/spinesPage";
import { POST } from "@/app/api/spines/route";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const TITLE_PREFIX = "Test Spine Photos";

async function picture(width: number, height: number): Promise<Uint8Array<ArrayBuffer>> {
  const data = await sharp({ create: { width, height, channels: 3, background: { r: 120, g: 30, b: 60 } } })
    .jpeg()
    .toBuffer();
  return new Uint8Array(data);
}

async function exists(filename: string): Promise<boolean> {
  try {
    await access(path.join(uploadsDir, filename));
    return true;
  } catch {
    return false;
  }
}

afterAll(async () => {
  const books = await prisma.book.findMany({ where: { title: { startsWith: TITLE_PREFIX } } });
  for (const book of books) await removeSpineImage(book.id);
  await prisma.book.deleteMany({ where: { title: { startsWith: TITLE_PREFIX } } });
});

describe("naming spine photos", () => {
  const ids = new Set(["cmabc123", "cmdef456"]);

  it("takes the book id from the start of a file name", () => {
    expect(spineFileBookId("cmabc123.jpg", ids)).toBe("cmabc123");
    expect(spineFileBookId("cmabc123 Kindred.JPG", ids)).toBe("cmabc123");
    expect(spineFileBookId("cmdef456-spine.webp", ids)).toBe("cmdef456");
    expect(spineFileBookId("cmdef456_2.png", ids)).toBe("cmdef456");
    expect(spineFileBookId("Kindred.jpg", ids)).toBeNull();
    expect(spineFileBookId("xcmabc123.jpg", ids)).toBeNull();
  });

  it("looks up each name's possible ids at once", () => {
    expect(spineFileIdCandidates(["cmabc123 Kindred.jpg"])).toEqual(["cmabc123 Kindred", "cmabc123"]);
  });
});

describe("preparing a spine photo", () => {
  it("keeps a standing spine upright and shrinks it", async () => {
    const { data, aspect } = await prepareSpineImage(await picture(150, 1500));
    const meta = await sharp(data).metadata();
    expect(meta.format).toBe("webp");
    expect(meta.height).toBe(900);
    expect(aspect).toBeCloseTo(0.1, 2);
  });

  it("stands up a spine photographed lying down", async () => {
    const { aspect } = await prepareSpineImage(await picture(800, 100));
    expect(aspect).toBeCloseTo(0.125, 2);
  });

  it("refuses something that isn't a picture", async () => {
    await expect(prepareSpineImage(new TextEncoder().encode("not a picture"))).rejects.toThrow("can be read");
  });
});

describe("uploading spine photos", () => {
  it("saves a photo on its book, replaces an old one, and skips unmatched names", async () => {
    const book = await prisma.book.create({ data: { title: `${TITLE_PREFIX} Kindred`, author: "Octavia E. Butler" } });
    const first = await importSpineFiles([
      new File([await picture(120, 1000)], `${book.id} Kindred.jpg`, { type: "image/jpeg" }),
      new File([await picture(120, 1000)], "Kindred.jpg", { type: "image/jpeg" }),
    ]);
    expect(first.added).toBe(1);
    expect(first.skipped).toEqual([
      { name: "Kindred.jpg", reason: "its name doesn't start with a book id from the spines list" },
    ]);
    const saved = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(saved.spineImagePath).toMatch(/^[a-f0-9-]+\.webp$/);
    expect(saved.spineAspect).toBeCloseTo(0.12, 2);
    expect(await exists(saved.spineImagePath!)).toBe(true);

    const second = await importSpineFiles([new File([await picture(200, 1000)], `${book.id}.jpg`)]);
    expect(second.added).toBe(1);
    const replaced = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(replaced.spineImagePath).not.toBe(saved.spineImagePath);
    expect(replaced.spineAspect).toBeCloseTo(0.2, 2);
    expect(await exists(saved.spineImagePath!)).toBe(false);

    const csv = await spineListCsv();
    expect(csv).toContain(`${book.id},${TITLE_PREFIX} Kindred,Octavia E. Butler,yes`);

    expect(await removeSpineImage(book.id)).toBe(true);
    const removed = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(removed.spineImagePath).toBeNull();
    expect(removed.spineAspect).toBeNull();
    expect(await exists(replaced.spineImagePath!)).toBe(false);
    expect(await removeSpineImage(book.id)).toBe(false);
  });

  it("takes an upload through the route and comes back with the result", async () => {
    const book = await prisma.book.create({ data: { title: `${TITLE_PREFIX} Fledgling` } });
    const form = new FormData();
    form.append("pictures", new File([await picture(100, 900)], `${book.id}.jpg`, { type: "image/jpeg" }));
    form.append("pictures", new File([new TextEncoder().encode("nope")], `${book.id}-2.jpg`));
    const response = await POST(new Request("http://localhost/api/spines", { method: "POST", body: form }));
    expect(response.status).toBe(303);
    const location = response.headers.get("Location")!;
    const params = Object.fromEntries(new URL(location, "http://localhost").searchParams);
    expect(parseSpinesNotice(params)).toEqual({
      added: 1,
      skipped: 1,
      tooBig: false,
      why: [`${book.id}-2.jpg: not a picture that can be read`],
    });
  });
});

describe("the spines page notice", () => {
  it("round-trips the result, showing at most ten skipped", () => {
    const skipped = Array.from({ length: 12 }, (_, i) => ({ name: `f${i}.jpg`, reason: "too large" }));
    const href = spinesPageHref({ added: 3, skipped });
    const params = Object.fromEntries(new URL(href, "http://localhost").searchParams);
    const notice = parseSpinesNotice(params)!;
    expect(notice.added).toBe(3);
    expect(notice.skipped).toBe(12);
    expect(notice.why).toHaveLength(10);
    expect(parseSpinesNotice({})).toBeNull();
    // A parameter given twice uses its first value instead of failing.
    expect(parseSpinesNotice({ added: ["2", "5"], why: ["a.jpg: too large", "b"] })).toEqual({
      added: 2,
      skipped: 0,
      tooBig: false,
      why: ["a.jpg: too large"],
    });
  });
});
