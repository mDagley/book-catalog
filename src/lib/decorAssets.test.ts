import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm, writeFile, mkdir } from "node:fs/promises";
import sharp from "sharp";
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
  parseDecorSize,
  parseDecorTags,
  goesWithTags,
  splitDecorTags,
  saveDecorImage,
  shelfDecorPool,
  trimSeeThroughEdges,
  trimStoredDecorPictures,
  visibleBox,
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
    size: "medium",
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

describe("decor tags and file names", () => {
  it("reads a size, falling back to medium", () => {
    expect(parseDecorSize(" Large ")).toBe("large");
    expect(parseDecorSize("small")).toBe("small");
    expect(parseDecorSize("huge")).toBe("medium");
    expect(parseDecorSize(undefined)).toBe("medium");
  });

  it("cleans tags: lower case, squeezed, no repeats, no over-long ones, at most ten", () => {
    expect(parseDecorTags(" Cozy ,  found   family; cozy\nSPOOKY,,")).toEqual(["cozy", "found family", "spooky"]);
    expect(parseDecorTags("x".repeat(31))).toEqual([]);
    expect(parseDecorTags(Array.from({ length: 15 }, (_, i) => `t${i}`).join(","))).toHaveLength(MAX_DECOR_TAGS);
    // "Goes with" ties keep their spelling, may be longer, and count apart.
    expect(parseDecorTags("Cozy, Series:  The Skyward   Series, series: the skyward series")).toEqual([
      "cozy",
      "series: The Skyward Series",
    ]);
    expect(parseDecorTags(`book: ${"x".repeat(60)}`)).toEqual([`book: ${"x".repeat(60)}`]);
    const many = [...Array.from({ length: 12 }, (_, i) => `t${i}`), "author: Robin Hobb"].join(",");
    expect(parseDecorTags(many)).toContain("author: Robin Hobb");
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
    expect(result).toEqual({
      added: 1,
      replaced: 0,
      skipped: [{ name: "evil.png", reason: "not a PNG, JPEG or WebP picture" }],
    });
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

  it("replaces the picture of a piece with the same name instead of adding a copy (issue #148)", async () => {
    await importDecorFiles([new File([PNG], "Amethyst [crystal].png", { type: "image/png" })], "");
    const [before] = await listDecorAssets();
    // Tagged by hand and taken off the shelf since it was uploaded.
    await prisma.decorAsset.update({
      where: { id: before.id },
      data: { tags: ["crystal", "fantasy", "mistborn"], onShelf: false },
    });

    const newPicture = await picture("png", { width: 40, height: 40 }, { left: 0, top: 0, width: 40, height: 40 });
    const result = await importDecorFiles(
      [new File([new Uint8Array(newPicture)], "amethyst [witchy].png", { type: "image/png" })],
      "cozy",
    );
    expect(result).toEqual({ added: 0, replaced: 1, skipped: [] });

    const pieces = await listDecorAssets();
    expect(pieces).toHaveLength(1);
    const [after] = pieces;
    expect(after.id).toBe(before.id);
    expect(after.label).toBe("Amethyst");
    expect(after.onShelf).toBe(false);
    expect(after.tags).toEqual(["crystal", "fantasy", "mistborn", "cozy", "witchy"]);
    expect(after.filename).not.toBe(before.filename);
    // The old picture's file is gone and the new one is served.
    expect(await readdir(decorDir())).toEqual([after.filename]);
    const meta = await sharp(await readFile(path.join(decorDir(), after.filename))).metadata();
    expect([meta.width, meta.height]).toEqual([40, 40]);
  });

  it("starts a new piece at medium and keeps a piece's size when its picture is replaced", async () => {
    await importDecorFiles([new File([PNG], "Lamp.png", { type: "image/png" })], "");
    const [piece] = await listDecorAssets();
    expect(piece.size).toBe("medium");
    await prisma.decorAsset.update({ where: { id: piece.id }, data: { size: "small" } });
    await importDecorFiles([new File([PNG], "Lamp.png", { type: "image/png" })], "");
    const [after] = await listDecorAssets();
    expect([after.id, after.size]).toEqual([piece.id, "small"]);
  });

  it("replaces the most-tagged copy when the collection already has copies of a name", async () => {
    await mkdir(decorDir(), { recursive: true });
    const first = "44444444-4444-4444-8444-444444444444.png";
    const second = "55555555-5555-4555-8555-555555555555.png";
    await writeFile(path.join(decorDir(), first), PNG);
    await writeFile(path.join(decorDir(), second), PNG);
    const plain = await prisma.decorAsset.create({
      data: { label: "Fern", filename: first, createdAt: new Date("2026-12-01T00:00:00Z") },
    });
    const tagged = await prisma.decorAsset.create({
      data: { label: "Fern", filename: second, tags: ["botanical"], createdAt: new Date("2026-12-02T00:00:00Z") },
    });

    const result = await importDecorFiles([new File([PNG], "Fern.png", { type: "image/png" })], "");
    expect(result.replaced).toBe(1);
    expect((await prisma.decorAsset.findUniqueOrThrow({ where: { id: plain.id } })).filename).toBe(first);
    expect((await prisma.decorAsset.findUniqueOrThrow({ where: { id: tagged.id } })).filename).not.toBe(second);
    expect(await prisma.decorAsset.count()).toBe(2);
  });

  it("replaces a piece really named like the stand-in name", async () => {
    await importDecorFiles([new File([PNG], "My decor.png", { type: "image/png" })], "");
    const result = await importDecorFiles([new File([PNG], "my_decor.png", { type: "image/png" })], "");
    expect(result).toEqual({ added: 0, replaced: 1, skipped: [] });
    expect(await prisma.decorAsset.count()).toBe(1);
  });

  it("never adds a copy when the piece changes while its picture is being replaced", async () => {
    await importDecorFiles([new File([PNG], "Mug.png", { type: "image/png" })], "");
    // Every attempt finds the piece's picture already changed.
    const spy = vi.spyOn(prisma.decorAsset, "updateMany").mockResolvedValue({ count: 0 });
    try {
      const result = await importDecorFiles([new File([PNG], "Mug.png", { type: "image/png" })], "");
      expect(result.added).toBe(0);
      expect(result.replaced).toBe(0);
      expect(result.skipped).toEqual([{ name: "Mug.png", reason: "its piece was changing; upload it again" }]);
    } finally {
      spy.mockRestore();
    }
    const pieces = await listDecorAssets();
    expect(pieces).toHaveLength(1);
    // The unused new picture is deleted.
    expect(await readdir(decorDir())).toEqual([pieces[0].filename]);
  });

  it("never replaces a piece for a file with no name of its own", async () => {
    await importDecorFiles([new File([PNG], "[spooky].png", { type: "image/png" })], "");
    const result = await importDecorFiles([new File([PNG], "[cozy].png", { type: "image/png" })], "");
    expect(result).toEqual({ added: 1, replaced: 0, skipped: [] });
    expect(await prisma.decorAsset.count()).toBe(2);
  });

  it("sends an upload that only replaced pictures back saying so", async () => {
    await importDecorFiles([new File([PNG], "Candle.png", { type: "image/png" })], "");
    const form = new FormData();
    form.append("pictures", new File([PNG], "candle.png", { type: "image/png" }));
    const response = await POST(new Request("http://localhost/api/decor", { method: "POST", body: form }));
    expect(response.headers.get("location")).toBe("/bookshelf/decor?saved=decor-replaced&added=0&replaced=1&skipped=0");
    expect(await prisma.decorAsset.count()).toBe(1);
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

// A picture with a solid block inside a see-through margin, or edge to edge.
async function picture(
  format: "png" | "webp" | "jpeg",
  size: { width: number; height: number },
  block: { left: number; top: number; width: number; height: number },
): Promise<Buffer> {
  const solid = await sharp({
    create: { width: block.width, height: block.height, channels: 4, background: { r: 200, g: 120, b: 160, alpha: 1 } },
  })
    .png()
    .toBuffer();
  const base = sharp({
    create: { width: size.width, height: size.height, channels: 4, background: { r: 255, g: 255, b: 255, alpha: 0 } },
  }).composite([{ input: solid, left: block.left, top: block.top }]);
  if (format === "png") return base.png().toBuffer();
  if (format === "webp") return base.webp({ lossless: true }).toBuffer();
  return base.jpeg().toBuffer();
}

describe("cutting see-through edges off decor pictures (issue #130)", () => {
  it("finds the box around the visible pixels", () => {
    // 4x3, visible pixels at (1,1) and (2,2); faint ones count as empty.
    const alpha = new Uint8Array([0, 0, 0, 5, 0, 255, 0, 0, 0, 0, 120, 0]);
    expect(visibleBox(alpha, 4, 3)).toEqual({ left: 1, top: 1, width: 2, height: 2 });
    expect(visibleBox(new Uint8Array(12), 4, 3)).toBeNull();
  });

  it("treats a faint haze as see-through, and a stray speck on a big picture too (issue #148)", () => {
    // 4x3: a haze pixel (alpha 20) at the corner doesn't hold the margin.
    const hazy = new Uint8Array([20, 0, 0, 0, 0, 255, 0, 0, 0, 0, 255, 0]);
    expect(visibleBox(hazy, 4, 3)).toEqual({ left: 1, top: 1, width: 2, height: 2 });

    // A 600x600 picture: a solid block plus one stray visible pixel in the far corner.
    const size = 600;
    const alpha = new Uint8Array(size * size);
    for (let y = 100; y < 300; y++) for (let x = 200; x < 400; x++) alpha[y * size + x] = 255;
    alpha[590 * size + 590] = 255;
    expect(visibleBox(alpha, size, size)).toEqual({ left: 200, top: 100, width: 200, height: 200 });
  });

  it("keeps a thin part of the thing, like a wick one pixel wide, padded or cropped tight", () => {
    // A 200x200 body with a 1px wick 100px tall standing on it.
    const draw = (width: number, height: number, left: number, top: number) => {
      const alpha = new Uint8Array(width * height);
      for (let y = top + 100; y < top + 300; y++) for (let x = left; x < left + 200; x++) alpha[y * width + x] = 255;
      for (let y = top; y < top + 100; y++) alpha[y * width + left + 100] = 255;
      return alpha;
    };
    expect(visibleBox(draw(600, 600, 200, 150), 600, 600)).toEqual({ left: 200, top: 150, width: 200, height: 300 });
    expect(visibleBox(draw(200, 300, 0, 0), 200, 300)).toEqual({ left: 0, top: 0, width: 200, height: 300 });
  });

  it("gives a padded picture and the same picture cropped tight the same size", async () => {
    // The issue's case: about 40% see-through padding under the thing, with
    // a faint haze around it, against the same thing cropped tight.
    const thing = { width: 60, height: 90 };
    const solid = await sharp({
      create: { ...thing, channels: 4, background: { r: 150, g: 90, b: 200, alpha: 1 } },
    })
      .png()
      .toBuffer();
    const haze = await sharp({
      create: { width: 120, height: 170, channels: 4, background: { r: 150, g: 90, b: 200, alpha: 0.06 } },
    })
      .png()
      .toBuffer();
    const padded = await sharp({
      create: { width: 120, height: 170, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } },
    })
      .composite([{ input: haze }, { input: solid, left: 30, top: 10 }])
      .png()
      .toBuffer();
    const tight = await picture("png", thing, { left: 0, top: 0, ...thing });

    const cut = await trimSeeThroughEdges(padded);
    expect(cut).not.toBeNull();
    const cutMeta = await sharp(cut!).metadata();
    expect([cutMeta.width, cutMeta.height]).toEqual([thing.width, thing.height]);
    // Already tight: nothing to cut, so it's shown as it came, the same size.
    expect(await trimSeeThroughEdges(tight)).toBeNull();
  });

  it("cuts the margin off a PNG or WebP, keeping its format", async () => {
    for (const format of ["png", "webp"] as const) {
      const trimmed = await trimSeeThroughEdges(
        await picture(format, { width: 80, height: 100 }, { left: 10, top: 5, width: 50, height: 60 }),
      );
      expect(trimmed).not.toBeNull();
      const meta = await sharp(trimmed!).metadata();
      expect([meta.format, meta.width, meta.height]).toEqual([format, 50, 60]);
    }
  });

  it("cuts a WebP without losing any of its quality", async () => {
    // A noisy block, which lossy WebP can't keep exactly.
    const width = 40;
    const height = 30;
    const noise = Buffer.alloc(width * height * 4);
    for (let i = 0; i < noise.length; i += 4) {
      noise[i] = (i * 37) % 256;
      noise[i + 1] = (i * 91) % 256;
      noise[i + 2] = (i * 53) % 256;
      noise[i + 3] = 255;
    }
    const block = await sharp(noise, { raw: { width, height, channels: 4 } }).png().toBuffer();
    const webp = await sharp({ create: { width: 60, height: 50, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
      .composite([{ input: block, left: 10, top: 10 }])
      .webp({ lossless: true })
      .toBuffer();
    const trimmed = await trimSeeThroughEdges(webp);
    expect(trimmed).not.toBeNull();
    const { data, info } = await sharp(trimmed!).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([info.width, info.height]).toEqual([width, height]);
    expect(Buffer.compare(data, noise)).toBe(0);
  });

  it("leaves alone a picture with nothing to cut", async () => {
    // Visible to the very edges.
    expect(await trimSeeThroughEdges(await picture("png", { width: 40, height: 40 }, { left: 0, top: 0, width: 40, height: 40 }))).toBeNull();
    // A JPEG has no see-through pixels at all.
    expect(await trimSeeThroughEdges(await picture("jpeg", { width: 40, height: 40 }, { left: 5, top: 5, width: 20, height: 20 }))).toBeNull();
    // All see-through.
    expect(await trimSeeThroughEdges(PNG)).toBeNull();
    // Not a picture.
    expect(await trimSeeThroughEdges(SVG)).toBeNull();
  });
});

describe("cutting see-through edges of saved pictures (files and database)", () => {
  let uploads: string;
  const previous = process.env.UPLOADS_DIR;

  beforeAll(async () => {
    uploads = await mkdtemp(path.join(os.tmpdir(), "decor-trim-test-"));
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

  it("cuts the margin when a picture is saved", async () => {
    const filename = await saveDecorImage(
      await picture("png", { width: 100, height: 100 }, { left: 20, top: 10, width: 40, height: 70 }),
    );
    const meta = await sharp(await readFile(path.join(decorDir(), filename))).metadata();
    expect([meta.width, meta.height]).toEqual([40, 70]);
  });

  it("cuts stored pictures once, under a new name, and leaves the rest", async () => {
    await mkdir(decorDir(), { recursive: true });
    const padded = "11111111-1111-4111-8111-111111111111.png";
    const full = "22222222-2222-4222-8222-222222222222.png";
    await writeFile(
      path.join(decorDir(), padded),
      await picture("png", { width: 100, height: 100 }, { left: 30, top: 0, width: 40, height: 80 }),
    );
    await writeFile(
      path.join(decorDir(), full),
      await picture("png", { width: 30, height: 30 }, { left: 0, top: 0, width: 30, height: 30 }),
    );
    const a = await prisma.decorAsset.create({ data: { label: "Book nook", filename: padded } });
    const b = await prisma.decorAsset.create({ data: { label: "Candle", filename: full } });
    // A row whose file is gone is skipped.
    await prisma.decorAsset.create({ data: { label: "Gone", filename: "33333333-3333-4333-8333-333333333333.png" } });

    expect(await trimStoredDecorPictures()).toBe(1);
    const cut = await prisma.decorAsset.findUniqueOrThrow({ where: { id: a.id } });
    expect(cut.filename).not.toBe(padded);
    expect(cut.filename).toMatch(/^[a-f0-9-]+\.png$/);
    const meta = await sharp(await readFile(path.join(decorDir(), cut.filename))).metadata();
    expect([meta.width, meta.height]).toEqual([40, 80]);
    expect((await prisma.decorAsset.findUniqueOrThrow({ where: { id: b.id } })).filename).toBe(full);
    // The old file stays, for a page drawn just before the switch, and a
    // second run changes nothing.
    expect((await readdir(decorDir())).sort()).toEqual([cut.filename, full, padded].sort());
    expect(await trimStoredDecorPictures()).toBe(0);
  });
});

describe("Goes with fields", () => {
  it("turns ticked categories and typed lines into ties, and back", () => {
    const tags = goesWithTags({
      categories: ["Fantasy", " "],
      authors: "Sanderson, Brandon\n\n",
      series: " Skyward \n",
      books: "The Way of Kings",
    });
    expect(tags).toEqual(["category: Fantasy", "author: Sanderson, Brandon", "series: Skyward", "book: The Way of Kings"]);
    expect(splitDecorTags(["cozy", ...tags])).toEqual({
      plain: ["cozy"],
      ties: { category: ["Fantasy"], author: ["Sanderson, Brandon"], series: ["Skyward"], book: ["The Way of Kings"] },
    });
  });
});
