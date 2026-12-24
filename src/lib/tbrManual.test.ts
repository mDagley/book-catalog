import { describe, it, expect, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import { saveCoverImage } from "@/lib/coverStorage";
import { addManualTbrItem, removeTbrItemById, setTbrReleaseDateById } from "@/lib/tbrManual";
import { getTbrGap } from "@/lib/tbrGap";
import { readFile } from "node:fs/promises";
import path from "node:path";

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const ONE_PX_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

afterEach(async () => {
  vi.restoreAllMocks();
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: "Test Manual TBR" } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: "Test Manual TBR" } } });
});

describe("addManualTbrItem", () => {
  it("adds an unowned book that then shows on the TBR gap list as added manually", async () => {
    const result = await addManualTbrItem({
      title: "  Test Manual TBR Book To Buy  ",
      author: " Some Author ",
      isbn: "978-0-00-000017-1",
    });

    expect(result).toEqual({ id: expect.any(String), alreadyOwnedAs: null });
    const row = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Manual TBR Book To Buy" },
    });
    expect(row.source).toBe("MANUAL");
    expect(row.owned).toBe(false);
    expect(row.author).toBe("Some Author");
    expect(row.isbn).toBe("9780000000171");

    const gap = await getTbrGap("Test Manual TBR Book To Buy");
    expect(gap).toHaveLength(1);
    expect(gap[0].addedManually).toBe(true);
  });

  it("stores a blank author and ISBN as null", async () => {
    await addManualTbrItem({ title: "Test Manual TBR No Extras", author: "  ", isbn: "" });
    const row = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Manual TBR No Extras" },
    });
    expect(row.author).toBeNull();
    expect(row.isbn).toBeNull();
  });

  it("refuses a book already saved with a series ending on its title (issue #86)", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Manual TBR Moss (Moss Series, #1)", author: "Rebecca Thorne" },
    });
    const result = await addManualTbrItem({ title: "Test Manual TBR Moss", author: "Rebecca Thorne", isbn: "" });
    expect(result).toEqual({ error: '"Test Manual TBR Moss (Moss Series, #1)" is already on your TBR.' });
  });

  it("still adds the next volume when only the series number differs", async () => {
    await prisma.goodreadsTbrItem.create({ data: { title: "Test Manual TBR Saga (Saga, #1)" } });
    const result = await addManualTbrItem({ title: "Test Manual TBR Saga (Saga, #2)", author: "", isbn: "" });
    expect(result).toHaveProperty("id");
  });

  it("saves only one row when the same book is added twice at once (issue #78)", async () => {
    const input = { title: "Test Manual TBR Double Tap", author: "Someone", isbn: "" };
    const results = await Promise.all([addManualTbrItem(input), addManualTbrItem(input)]);

    expect(results.filter((r) => "id" in r)).toHaveLength(1);
    expect(results.filter((r) => "error" in r)).toEqual([
      { error: '"Test Manual TBR Double Tap" is already on your TBR.' },
    ]);
    expect(
      await prisma.goodreadsTbrItem.count({ where: { title: "Test Manual TBR Double Tap" } }),
    ).toBe(1);
  });

  it("keeps adding after an add that failed", async () => {
    const spy = vi.spyOn(prisma.goodreadsTbrItem, "create").mockRejectedValueOnce(new Error("boom"));
    await expect(
      addManualTbrItem({ title: "Test Manual TBR Fails Once", author: "", isbn: "" }),
    ).rejects.toThrow("boom");
    spy.mockRestore();

    expect(
      await addManualTbrItem({ title: "Test Manual TBR After Failure", author: "", isbn: "" }),
    ).toEqual({ id: expect.any(String), alreadyOwnedAs: null });
  });

  it("stores a release date, and rejects one that isn't a real date", async () => {
    await addManualTbrItem({
      title: "Test Manual TBR Release Date",
      author: "",
      isbn: "",
      releaseDate: "2099-05-04",
    });
    const row = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Manual TBR Release Date" },
    });
    expect(row.releaseDate).toEqual(new Date("2099-05-04T00:00:00Z"));
    const [listed] = await getTbrGap("Test Manual TBR Release Date");
    expect(listed.releaseDate).toEqual(new Date("2099-05-04T00:00:00Z"));

    expect(
      await addManualTbrItem({
        title: "Test Manual TBR Bad Release Date",
        author: "",
        isbn: "",
        releaseDate: "2099-02-30",
      }),
    ).toEqual({ error: "Release date must be a real date" });
  });

  it("requires a title", async () => {
    expect(await addManualTbrItem({ title: "   ", author: "Someone", isbn: "" })).toEqual({
      error: "Title is required.",
    });
  });

  it("rejects a malformed ISBN instead of storing it", async () => {
    const result = await addManualTbrItem({
      title: "Test Manual TBR Bad Isbn",
      author: "",
      isbn: "12345",
    });
    expect(result).toHaveProperty("error");
    expect(
      await prisma.goodreadsTbrItem.count({ where: { title: "Test Manual TBR Bad Isbn" } }),
    ).toBe(0);
  });

  it("refuses a second row for a title already on the TBR (from Goodreads or added here)", async () => {
    await prisma.goodreadsTbrItem.create({ data: { title: "Test Manual TBR Already On Shelf" } });

    const result = await addManualTbrItem({
      title: "test manual tbr already on shelf",
      author: "",
      isbn: "",
    });

    expect(result).toEqual({ error: '"Test Manual TBR Already On Shelf" is already on your TBR.' });
    expect(
      await prisma.goodreadsTbrItem.count({
        where: { title: { startsWith: "Test Manual TBR Already" } },
      }),
    ).toBe(1);
  });

  it("refuses a second row with the same ISBN, however it's punctuated", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Manual TBR Isbn Original", isbn: "9780000000188" },
    });

    const result = await addManualTbrItem({
      title: "Test Manual TBR Isbn Different Title",
      author: "",
      isbn: "978-0000000188",
    });

    expect(result).toEqual({ error: '"Test Manual TBR Isbn Original" is already on your TBR.' });
  });

  it("does not treat a different book in the same series as a duplicate", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Manual TBR Mistborn: The Final Empire" },
    });

    const result = await addManualTbrItem({
      title: "Test Manual TBR Mistborn: The Well of Ascension",
      author: "",
      isbn: "",
    });

    expect(result).not.toHaveProperty("error");
  });

  it("saves but flags a book that matches one already in the catalog, marked owned", async () => {
    await prisma.book.create({ data: { title: "Test Manual TBR Owned Already" } });

    const result = await addManualTbrItem({
      title: "Test Manual TBR Owned Already",
      author: "",
      isbn: "",
    });

    expect(result).toEqual({
      id: expect.any(String),
      alreadyOwnedAs: "Test Manual TBR Owned Already",
    });
    const row = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Manual TBR Owned Already", source: "MANUAL" },
    });
    expect(row.owned).toBe(true);
    expect(await getTbrGap("Test Manual TBR Owned Already")).toHaveLength(0);
  });

  it("adds The Seep as not owned when only The Deep is in the catalog (issue #103)", async () => {
    // The titles have to open with "The", so they can't carry the usual
    // "Test Manual TBR" prefix; this test cleans up its own rows.
    const book = await prisma.book.create({ data: { title: "The Deep" } });
    let tbrId: string | null = null;
    try {
      const result = await addManualTbrItem({ title: "The Seep", author: "Chana Porter", isbn: "" });
      tbrId = "id" in result ? result.id : null;
      expect(result).toEqual({ id: expect.any(String), alreadyOwnedAs: null });
      const gap = await getTbrGap("The Seep");
      expect(gap.map((item) => item.title)).toEqual(["The Seep"]);
    } finally {
      if (tbrId) await prisma.goodreadsTbrItem.deleteMany({ where: { id: tbrId } });
      await prisma.book.deleteMany({ where: { id: book.id } });
    }
  });
});

describe("removeTbrItemById", () => {
  it("deletes a manual row and its cover file", async () => {
    const coverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    const row = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Manual TBR Remove Me", source: "MANUAL", coverImagePath: coverPath },
    });

    expect(await removeTbrItemById(row.id)).toBe(true);
    expect(await prisma.goodreadsTbrItem.findUnique({ where: { id: row.id } })).toBeNull();
    await expect(readFile(path.join(uploadsDir, coverPath))).rejects.toThrow();
  });

  it("also deletes a row that came from Goodreads, now that no sync brings it back", async () => {
    const row = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Manual TBR Goodreads Row" },
    });

    expect(await removeTbrItemById(row.id)).toBe(true);
    expect(await prisma.goodreadsTbrItem.findUnique({ where: { id: row.id } })).toBeNull();
  });

  it("returns false for an id that doesn't exist", async () => {
    expect(await removeTbrItemById("does-not-exist")).toBe(false);
  });
});

describe("setTbrReleaseDateById", () => {
  it("sets, clears and refuses a release date", async () => {
    const row = await prisma.goodreadsTbrItem.create({ data: { title: "Test Manual TBR Set Date" } });

    expect(await setTbrReleaseDateById(row.id, "2099-07-01")).toBe(true);
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } })).releaseDate).toEqual(
      new Date("2099-07-01T00:00:00Z"),
    );

    expect(await setTbrReleaseDateById(row.id, "not a date")).toBe(false);
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } })).releaseDate).toEqual(
      new Date("2099-07-01T00:00:00Z"),
    );

    expect(await setTbrReleaseDateById(row.id, "")).toBe(true);
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } })).releaseDate).toBeNull();

    expect(await setTbrReleaseDateById("no-such-row", "2099-07-01")).toBe(false);
  });
});
