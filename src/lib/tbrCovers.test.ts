import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readdir } from "node:fs/promises";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { fetchMissingTbrCovers } from "@/lib/tbrCovers";

vi.mock("@/lib/isbnLookup", () => ({ lookupIsbn: vi.fn() }));

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const ONE_PX_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const PREFIX = "Test TBR Covers";
const originalFetch = global.fetch;

function lookupWithCover(coverUrl: string | null) {
  vi.mocked(lookupIsbn).mockResolvedValue({
    title: null,
    author: null,
    publisher: null,
    publishYear: null,
    coverUrl,
  });
}

function serveImage(contentType: string, body: Buffer, beforeReply?: () => Promise<void>) {
  global.fetch = vi.fn(async () => {
    if (beforeReply) await beforeReply();
    return {
      ok: true,
      type: "basic",
      status: 200,
      headers: new Headers({ "content-type": contentType }),
      arrayBuffer: async () => body,
    } as unknown as Response;
  }) as typeof global.fetch;
}

async function cleanUp() {
  const rows = await prisma.goodreadsTbrItem.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { coverImagePath: true },
  });
  for (const row of rows) {
    if (row.coverImagePath) await deleteCoverImage(row.coverImagePath);
  }
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
}

beforeEach(async () => {
  await cleanUp();
  vi.mocked(lookupIsbn).mockReset();
  lookupWithCover(null);
});

afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  await cleanUp();
});

describe("fetchMissingTbrCovers", () => {
  it("fetches and stores a cover for a TBR item that has an ISBN", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Fetch`, isbn: "9780765326355", source: "MANUAL" },
    });
    lookupWithCover("https://covers.openlibrary.org/b/isbn/9780765326355-M.jpg");
    serveImage("image/png", Buffer.from(ONE_PX_PNG_BASE64, "base64"));

    await fetchMissingTbrCovers();

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({ where: { title: `${PREFIX} Fetch` } });
    expect(item.coverImagePath).not.toBeNull();
    expect(item.coverCheckedAt).not.toBeNull();
  });

  it("sets coverCheckedAt without a cover when Open Library has none", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} No Cover`, isbn: "9780000000001" },
    });

    await fetchMissingTbrCovers();

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({ where: { title: `${PREFIX} No Cover` } });
    expect(item.coverImagePath).toBeNull();
    expect(item.coverCheckedAt).not.toBeNull();
  });

  it("never tries again once coverCheckedAt is set, and skips items with no ISBN", async () => {
    await prisma.goodreadsTbrItem.createMany({
      data: [
        { title: `${PREFIX} Already Checked`, isbn: "9780000000002", coverCheckedAt: new Date() },
        { title: `${PREFIX} No ISBN`, isbn: null },
      ],
    });

    await fetchMissingTbrCovers();

    expect(lookupIsbn).not.toHaveBeenCalled();
  });

  it("caps the number of cover lookups in one run", async () => {
    await prisma.goodreadsTbrItem.createMany({
      data: Array.from({ length: 30 }, (_, i) => ({
        title: `${PREFIX} Cap ${i}`,
        isbn: `978000000${String(i).padStart(4, "0")}`,
      })),
    });

    await fetchMissingTbrCovers();

    expect(lookupIsbn).toHaveBeenCalledTimes(25);
  });

  it("records an unsupported cover format, and clears that note when a retry works", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Format`, isbn: "9780000000099" },
    });
    lookupWithCover("https://covers.openlibrary.org/b/isbn/9780000000099-M.jpg");
    serveImage("image/gif", Buffer.from("not-really-a-gif"));

    await fetchMissingTbrCovers();

    let item = await prisma.goodreadsTbrItem.findFirstOrThrow({ where: { title: `${PREFIX} Format` } });
    expect(item.coverImagePath).toBeNull();
    expect(item.coverFetchFailureReason).toBe("unsupported_format");

    await prisma.goodreadsTbrItem.update({ where: { id: item.id }, data: { coverCheckedAt: null } });
    serveImage("image/png", Buffer.from(ONE_PX_PNG_BASE64, "base64"));

    await fetchMissingTbrCovers();

    item = await prisma.goodreadsTbrItem.findFirstOrThrow({ where: { title: `${PREFIX} Format` } });
    expect(item.coverImagePath).not.toBeNull();
    expect(item.coverFetchFailureReason).toBeNull();
  });

  it("records whether Open Library had no cover, couldn't be reached, or the download failed (issue #87)", async () => {
    await prisma.goodreadsTbrItem.createMany({
      data: [
        { title: `${PREFIX} Reason A Not Found`, isbn: "9780000000301" },
        { title: `${PREFIX} Reason B Lookup Failed`, isbn: "9780000000302" },
        { title: `${PREFIX} Reason C Download Failed`, isbn: "9780000000303" },
      ],
    });
    const empty = { title: null, author: null, publisher: null, publishYear: null, coverUrl: null };
    vi.mocked(lookupIsbn).mockImplementation(async (isbn) => {
      if (isbn === "9780000000302") return { ...empty, failed: true };
      if (isbn === "9780000000303") return { ...empty, coverUrl: "https://covers.openlibrary.org/b/id/1-M.jpg" };
      return empty;
    });
    global.fetch = vi.fn(async () => ({ ok: false, status: 500, type: "basic", headers: new Headers() }) as Response);

    await fetchMissingTbrCovers();

    const rows = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: `${PREFIX} Reason` } },
      orderBy: { title: "asc" },
      select: { coverCheckedAt: true, coverFetchFailureReason: true },
    });
    expect(rows.map((r) => r.coverFetchFailureReason)).toEqual(["not_found", "lookup_failed", "download_failed"]);
    expect(rows.every((r) => r.coverCheckedAt !== null)).toBe(true);
  });

  it("deletes its own saved file when a concurrent run claims the row first", async () => {
    const row = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Race`, isbn: "9780000000199" },
    });
    lookupWithCover("https://covers.openlibrary.org/b/isbn/9780000000199-M.jpg");
    serveImage("image/png", Buffer.from(ONE_PX_PNG_BASE64, "base64"), async () => {
      await prisma.goodreadsTbrItem.update({
        where: { id: row.id },
        data: { coverCheckedAt: new Date("2020-01-01T00:00:00.000Z") },
      });
    });
    const filesBefore = new Set(await readdir(uploadsDir).catch(() => [] as string[]));

    await fetchMissingTbrCovers();

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } });
    expect(updated.coverCheckedAt?.toISOString()).toBe("2020-01-01T00:00:00.000Z");
    expect(updated.coverImagePath).toBeNull();
    const filesAfter = await readdir(uploadsDir).catch(() => [] as string[]);
    expect(filesAfter.filter((f) => !filesBefore.has(f))).toEqual([]);
  });
});
