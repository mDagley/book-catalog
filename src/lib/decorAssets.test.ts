import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readdir, rm, writeFile, mkdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { DECOR_PIECES } from "@/lib/bookshelf";
import {
  browseDecor,
  collectionEntries,
  decorCollectionHref,
  decorDir,
  decorTagCounts,
  deleteDecorImage,
  importDecorFiles,
  labelFromFilename,
  listDecorAssets,
  MAX_DECOR_BYTES,
  MAX_DECOR_TAGS,
  parseDecorTags,
  saveDecorImage,
  shelfDecorPool,
  type DecorAssetRow,
} from "@/lib/decorAssets";
import { POST } from "@/app/api/decor/route";
import { GET } from "@/app/api/decor/[filename]/route";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));

// The smallest real PNG: a 1x1 see-through pixel.
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==",
  "base64",
);
const SVG = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');

function asset(overrides: Partial<DecorAssetRow> & { id: string }): DecorAssetRow {
  return {
    label: overrides.id,
    filename: `${overrides.id}.png`,
    tags: [],
    onShelf: true,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

describe("decor tags and file names", () => {
  it("cleans tags: lower case, squeezed, no repeats, no over-long ones, at most ten", () => {
    expect(parseDecorTags(" Cozy ,  found   family; cozy\nSPOOKY,,")).toEqual(["cozy", "found family", "spooky"]);
    expect(parseDecorTags("x".repeat(31))).toEqual([]);
    expect(parseDecorTags(Array.from({ length: 15 }, (_, i) => `t${i}`).join(","))).toHaveLength(MAX_DECOR_TAGS);
  });

  it("names a piece from its file name, with tags in square brackets", () => {
    expect(labelFromFilename("Lotus candle [cozy, botanical].png")).toEqual({
      label: "Lotus candle",
      tags: ["cozy", "botanical"],
    });
    expect(labelFromFilename("carousel_horse-gold.webp")).toEqual({ label: "Carousel horse gold", tags: [] });
    expect(labelFromFilename("../../etc/ring box.PNG")).toEqual({ label: "Ring box", tags: [] });
    expect(labelFromFilename("[spooky].png")).toEqual({ label: "My decor", tags: ["spooky"] });
    expect(labelFromFilename(`${"a".repeat(80)}.png`).label).toHaveLength(60);
  });
});

describe("the collection and the shelf's pool", () => {
  const assets = [
    asset({ id: "lotus", label: "Lotus candle", tags: ["cozy", "botanical"], createdAt: new Date("2026-12-20") }),
    asset({ id: "skull", label: "Skull", tags: ["spooky"], onShelf: false, createdAt: new Date("2026-12-25") }),
  ];

  it("puts the built-in pieces not taken off and the owner's pieces on the shelf in the pool", () => {
    const pool = shelfDecorPool({ hiddenPieces: ["fern", "cat"] }, assets);
    const ids = pool.map((d) => d.id);
    expect(ids).toContain("custom:lotus");
    expect(ids).not.toContain("custom:skull");
    expect(ids).not.toContain("fern");
    expect(ids).toHaveLength(DECOR_PIECES.length - 2 + 1);
    expect(pool.find((d) => d.id === "custom:lotus")?.image).toBe("lotus.png");
  });

  it("filters by tag and source and sorts by name or newest", () => {
    const entries = collectionEntries({ hiddenPieces: ["fern"] }, assets);
    expect(entries.find((e) => e.ref === "fern")?.onShelf).toBe(false);
    expect(browseDecor(entries, { tag: "spooky" }).map((e) => e.ref)).toEqual(["skull"]);
    const botanical = browseDecor(entries, { tag: "Botanical" });
    expect(new Set(botanical.map((e) => e.ref))).toEqual(
      new Set(["lotus", "cactus", "succulent", "fern", "sakura-vase"]),
    );
    const labels = botanical.map((e) => e.decor.label);
    expect(labels).toEqual([...labels].sort((a, b) => a.localeCompare(b)));
    expect(browseDecor(entries, { source: "mine", sort: "newest" }).map((e) => e.ref)).toEqual(["skull", "lotus"]);
    expect(browseDecor(entries, { source: "builtin" })).toHaveLength(DECOR_PIECES.length);
    const counts = decorTagCounts(entries);
    expect(counts.find((c) => c.tag === "cozy")?.count).toBeGreaterThan(1);
    expect(counts.map((c) => c.tag)).toEqual([...counts.map((c) => c.tag)].sort((a, b) => a.localeCompare(b)));
  });

  it("builds collection links that drop defaults and escape the tag", () => {
    expect(decorCollectionHref({ source: "all", sort: "name" })).toBe("/bookshelf/decor");
    expect(decorCollectionHref({ tag: "found family", source: "mine", sort: "newest", saved: "decor-saved" })).toBe(
      "/bookshelf/decor?tag=found+family&source=mine&sort=newest&saved=decor-saved",
    );
  });
});

describe("decor pictures and the upload route (files and database)", () => {
  let uploads: string;
  const previous = process.env.UPLOADS_DIR;

  beforeAll(async () => {
    uploads = await mkdtemp(path.join(os.tmpdir(), "decor-test-"));
    process.env.UPLOADS_DIR = uploads;
  });

  afterAll(async () => {
    if (previous === undefined) delete process.env.UPLOADS_DIR;
    else process.env.UPLOADS_DIR = previous;
    await rm(uploads, { recursive: true, force: true });
  });

  afterEach(async () => {
    await prisma.decorAsset.deleteMany({});
    await rm(decorDir(), { recursive: true, force: true });
  });

  it("saves a real PNG and refuses an SVG, an empty file or one that's too large", async () => {
    const filename = await saveDecorImage(PNG);
    expect(filename).toMatch(/^[a-f0-9-]+\.png$/);
    expect(await readdir(decorDir())).toEqual([filename]);
    await expect(saveDecorImage(SVG)).rejects.toThrow(/PNG, JPEG or WebP/);
    await expect(saveDecorImage(new Uint8Array())).rejects.toThrow(/empty/);
    const big = new Uint8Array(MAX_DECOR_BYTES + 1);
    big.set(PNG);
    await expect(saveDecorImage(big)).rejects.toThrow(/too large/);
    await deleteDecorImage(filename);
    await deleteDecorImage("../secret.png");
    expect(await readdir(decorDir())).toEqual([]);
  });

  it("imports pictures with names and tags from their file names plus the typed tags", async () => {
    const result = await importDecorFiles(
      [
        new File([PNG], "Lotus candle [cozy, botanical].png", { type: "image/png" }),
        new File([SVG], "evil.png", { type: "image/png" }),
      ],
      "Spring, cozy",
    );
    expect(result).toEqual({ added: 1, skipped: [{ name: "evil.png", reason: "not a PNG, JPEG or WebP picture" }] });
    const [saved] = await listDecorAssets();
    expect(saved.label).toBe("Lotus candle");
    expect(saved.tags).toEqual(["spring", "cozy", "botanical"]);
    expect(saved.onShelf).toBe(true);
    expect(await readdir(decorDir())).toEqual([saved.filename]);
  });

  it("keeps the typed tags when the file name already has ten", async () => {
    const tags = Array.from({ length: 10 }, (_, i) => `t${i}`).join(", ");
    await importDecorFiles([new File([PNG], `Jar [${tags}].png`, { type: "image/png" })], "botanical");
    const [saved] = await listDecorAssets();
    expect(saved.tags).toHaveLength(MAX_DECOR_TAGS);
    expect(saved.tags[0]).toBe("botanical");
  });

  it("takes a multipart upload, sends the browser back to the collection, and serves the picture", async () => {
    const form = new FormData();
    form.append("pictures", new File([PNG], "ring_box [cute].png", { type: "image/png" }));
    form.append("pictures", new File([SVG], "nope.svg", { type: "image/svg+xml" }));
    form.append("tags", "treasure");
    const response = await POST(new Request("http://localhost/api/decor", { method: "POST", body: form }));
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("/bookshelf/decor?saved=decor-added&added=1&skipped=1");

    const [saved] = await listDecorAssets();
    expect(saved.label).toBe("Ring box");
    expect(saved.tags).toEqual(["treasure", "cute"]);

    const served = await GET(new Request(`http://localhost/api/decor/${saved.filename}`), {
      params: Promise.resolve({ filename: saved.filename }),
    });
    expect(served.status).toBe(200);
    expect(served.headers.get("content-type")).toBe("image/png");
    expect(Buffer.from(await served.arrayBuffer()).equals(PNG)).toBe(true);
  });

  it("sends an upload with no pictures back with nothing added", async () => {
    const response = await POST(new Request("http://localhost/api/decor", { method: "POST", body: new FormData() }));
    expect(response.headers.get("location")).toBe("/bookshelf/decor?saved=decor-none");
    expect(await prisma.decorAsset.count()).toBe(0);
  });

  it("never serves a path outside the decor folder", async () => {
    await mkdir(uploads, { recursive: true });
    await writeFile(path.join(uploads, "secret.png"), PNG);
    for (const filename of ["../secret.png", "..%2Fsecret.png", "secret.svg", "abc.png"]) {
      const response = await GET(new Request("http://localhost/api/decor/x"), {
        params: Promise.resolve({ filename }),
      });
      expect(response.status).toBe(404);
    }
  });
});
