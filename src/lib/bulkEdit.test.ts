import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { runBulkEdit } from "@/lib/bulkEdit";
import { parseBulkEditText, parseDateCell } from "@/lib/bulkEditFields";
import { buildExportCsv } from "@/lib/exportData";

const PREFIX = "Test Bulk Edit";

async function cleanUp() {
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const ids = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.ebookCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.audiobookCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.book.deleteMany({ where: { id: { in: ids } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
}

beforeEach(cleanUp);
afterEach(cleanUp);

function parse(text: string) {
  const parsed = parseBulkEditText(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed;
}

async function makeBook(suffix: string, data: Record<string, unknown> = {}, printCopies: (string | null)[] = [null]) {
  return prisma.book.create({
    data: {
      title: `${PREFIX} ${suffix}`,
      author: "Someone",
      ...data,
      copies: { create: printCopies.map((isbn) => ({ format: "PAPERBACK" as const, isbn })) },
    },
    include: { copies: true },
  });
}

// The catalog download, cut to this file's books.
async function downloadFixtures(): Promise<string> {
  const lines = (await buildExportCsv("catalog")).split("\r\n");
  return [lines[0], ...lines.slice(1).filter((line) => line.includes(PREFIX))].join("\r\n");
}

describe("parseBulkEditText", () => {
  it("needs an id column and a column to change", () => {
    expect(parseBulkEditText("title,rating\nx,4")).toHaveProperty("error");
    expect(parseBulkEditText("id,formats\nx,Ebook")).toHaveProperty("error");
    expect(parseBulkEditText("")).toHaveProperty("error");
  });

  it("refuses the TBR and reading downloads and a column given twice", () => {
    expect(parseBulkEditText("id,title,priority,release_date,added_in_app\nx,y,,,no")).toEqual({
      error: expect.stringMatching(/TBR download/),
    });
    expect(parseBulkEditText("id,title,catalog_book_id\nx,y,z")).toEqual({
      error: expect.stringMatching(/Reading tracker download/),
    });
    expect(parseBulkEditText("id,rating,Rating\nx,4,5")).toEqual({ error: expect.stringMatching(/twice/) });
  });

  it("sorts columns into editable, locked and unused, and skips empty lines", () => {
    const parsed = parse("\uFEFFid,Finished Date,formats,notes\na,2026-01-02,Ebook,hi\n,,,\n");
    expect(parsed.editableColumns).toEqual(["finished_date"]);
    expect(parsed.lockedColumns).toEqual(["formats"]);
    expect(parsed.ignoredColumns).toEqual(["notes"]);
    expect(parsed.rows).toEqual([{ line: 2, id: "a", cells: { finished_date: "2026-01-02", formats: "Ebook" } }]);
  });
});

describe("parseDateCell", () => {
  it("reads YYYY-MM-DD and a spreadsheet's M/D/YYYY", () => {
    expect(parseDateCell("2026-12-28")).toEqual(new Date("2026-12-28T00:00:00Z"));
    expect(parseDateCell("3/4/2026")).toEqual(new Date("2026-03-04T00:00:00Z"));
    expect(parseDateCell("2026-02-30")).toEqual({ error: expect.stringMatching(/real date/) });
    expect(parseDateCell("28.12.2026")).toHaveProperty("error");
  });
});

describe("runBulkEdit", () => {
  it("changes nothing when the download comes back as it is", async () => {
    await makeBook(
      "Round Trip",
      {
        readStatus: "READ",
        rating: 4.5,
        finishedOn: new Date("2026-03-04T00:00:00Z"),
        genre: "=Weird genre",
        themes: ["found family", "Climate"],
        shelfTags: ["Jonathan's"],
        seriesName: "Broken Earth",
        seriesPosition: 1,
        language: "English",
        isbn: "9780316229296",
        audiobookCopies: { create: { absItemId: `${PREFIX}-rt-audio`, isbn: "9781478986928" } },
      },
      ["9780316229296", null],
    );
    await makeBook("Plain", {}, []);
    const report = await runBulkEdit(parse(await downloadFixtures()), { commit: false });
    expect(report.changed).toEqual([]);
    expect(report.refused).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(report.unchanged).toBe(2);
  });

  it("previews without saving, then saves each field with its by-hand mark", async () => {
    const book = await makeBook("Fields");
    const text = [
      "id,title,author,status,rating,finished_date,genre,themes,tags,category,series,series_position,language",
      `${book.id},${PREFIX} Fields Renamed,"Jemisin, N. K.",did not finish,3.5,12/28/2026,Fantasy,"magic; found family",Mine,Sci-fi,Broken Earth,2,English`,
    ].join("\n");

    const preview = await runBulkEdit(parse(text), { commit: false });
    expect(preview.changed).toHaveLength(1);
    expect(preview.changed[0].changes.map((c) => c.label)).toEqual([
      "Title",
      "Author",
      "Status",
      "Rating",
      "Finished date",
      "Genre",
      "Themes",
      "Tags",
      "Category",
      "Series",
      "Series position",
      "Language",
    ]);
    expect(preview.changed[0].changes[2]).toMatchObject({ before: "(empty)", after: "Did Not Finish" });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).title).toBe(`${PREFIX} Fields`);

    const applied = await runBulkEdit(parse(text), { commit: true });
    expect(applied.changed).toHaveLength(1);
    const after = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(after).toMatchObject({
      title: `${PREFIX} Fields Renamed`,
      author: "Jemisin, N. K.",
      readStatus: "DID_NOT_FINISH",
      readStatusManual: true,
      rating: 3.5,
      ratingManual: true,
      finishedOn: new Date("2026-12-28T00:00:00Z"),
      genre: "Fantasy",
      themes: ["magic", "found family"],
      tagsManual: true,
      shelfTags: ["Mine"],
      category: "Sci-fi",
      categoryManual: true,
      seriesName: "Broken Earth",
      seriesPosition: 2,
      seriesManual: true,
      language: "English",
    });

    // Brought back again, the same file changes nothing.
    const again = await runBulkEdit(parse(text), { commit: true });
    expect(again.changed).toEqual([]);
    expect(again.unchanged).toBe(1);
  });

  it("leaves blank cells alone, empties (clear) cells, and won't clear a title", async () => {
    const book = await makeBook("Clear", { genre: "Horror", language: "French", rating: 4 });
    const text = `id,title,author,genre,language,rating\n${book.id},(clear),(Clear),,(clear),\n`;
    const report = await runBulkEdit(parse(text), { commit: true });
    expect(report.blankCells).toBe(2);
    expect(report.errors).toEqual([expect.objectContaining({ column: "title", message: expect.stringMatching(/needs a title/) })]);
    const after = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(after).toMatchObject({ title: `${PREFIX} Clear`, author: null, genre: "Horror", language: null, rating: 4 });
  });

  it("refuses changes to locked columns and still saves the rest of the row", async () => {
    const book = await makeBook("Locked", {
      ebookCopies: { create: { absItemId: `${PREFIX}-locked-ebook`, isbn: "9780765326355" } },
    });
    const text = [
      "id,formats,print_copies,ebook_isbns,isbn_review,rating",
      // Formats in another order and 1.0 for 1 aren't changes.
      `${book.id},"Ebook; Paperback",1.0,9780765326355,,4`,
      `${book.id.toUpperCase()}x,Hardcover,3,,,5`,
    ].join("\n");
    const unchanged = await runBulkEdit(parse(text), { commit: false });
    expect(unchanged.refused).toEqual([]);
    expect(unchanged.notFound).toHaveLength(1);

    const changed = `id,formats,print_copies,ebook_isbns,rating\n${book.id},Hardcover,3,9780316229296,4\n`;
    const report = await runBulkEdit(parse(changed), { commit: true });
    expect(report.refused.map((r) => r.column)).toEqual(["formats", "print_copies", "ebook_isbns"]);
    expect(report.refused[2].message).toMatch(/Audiobookshelf/);
    expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).rating).toBe(4);
    expect(await prisma.physicalCopy.count({ where: { bookId: book.id } })).toBe(1);
  });

  it("checks values the way the book's page does", async () => {
    const book = await makeBook("Checks");
    const text = [
      "id,status,rating,finished_date,category,isbn,series_position",
      `${book.id},Finished,4.2,2026-13-01,Westerns,9.78077E+12,3`,
    ].join("\n");
    const report = await runBulkEdit(parse(text), { commit: true });
    expect(report.changed).toEqual([]);
    expect(report.errors.map((e) => e.column)).toEqual([
      "status",
      "rating",
      "finished_date",
      "isbn",
      "category",
      "series_position",
    ]);
    expect(report.errors.find((e) => e.column === "isbn")?.message).toMatch(/turned this ISBN into a number/);
    expect(report.errors.find((e) => e.column === "series_position")?.message).toMatch(/needs a series name/);
  });

  it("refuses an ISBN already on another book, or given to two books in the file", async () => {
    await makeBook("Owner", {}, ["9780765326355"]);
    const a = await makeBook("Taker A");
    const b = await makeBook("Taker B");
    const text = [
      "id,isbn,print_isbns",
      `${a.id},9780765326355,`,
      `${b.id},,9780316229296`,
    ].join("\n");
    const report = await runBulkEdit(parse(text), { commit: true });
    expect(report.errors[0].message).toMatch(/already on "Test Bulk Edit Owner"/);
    expect(report.changed.map((c) => c.id)).toEqual([b.id]);
    const copy = await prisma.physicalCopy.findFirstOrThrow({ where: { bookId: b.id } });
    expect(copy.isbn).toBe("9780316229296");

    const twice = `id,isbn\n${a.id},9781250313188\n${b.id},978-1-250-31318-8\n`;
    const second = await runBulkEdit(parse(twice), { commit: false });
    expect(second.errors).toEqual([expect.objectContaining({ line: 3, message: "Same ISBN as line 2, a different book." })]);
  });

  it("finds an ISBN on another book in either form, and saves on Apply only what Preview showed", async () => {
    await makeBook("Ten Owner", {}, ["1508211450"]);
    const giver = await makeBook("Giver", { isbn: "9780765326355" }, [null]);
    const taker = await makeBook("Taker", {}, [null]);
    const parsed = parse(`id,isbn\n${taker.id},9781508211457\n${giver.id},(clear)\n${taker.id.slice(0, -1)}z,\n`);
    const first = await runBulkEdit(parsed, { commit: false });
    expect(first.errors).toEqual([expect.objectContaining({ message: expect.stringMatching(/already on "Test Bulk Edit Ten Owner"/) })]);

    const moving = parse(`id,isbn\n${giver.id},(clear)\n${taker.id},9780765326355\n`);
    const preview = await runBulkEdit(moving, { commit: false });
    const applied = await runBulkEdit(moving, { commit: true });
    for (const report of [preview, applied]) {
      expect(report.changed.map((c) => c.id)).toEqual([giver.id]);
      expect(report.errors).toEqual([expect.objectContaining({ line: 3 })]);
    }
    expect((await prisma.book.findUniqueOrThrow({ where: { id: taker.id } })).isbn).toBeNull();
  });

  it("changes a print ISBN only when the book has one print copy, and never to its audiobook's", async () => {
    const two = await makeBook("Two Copies", {}, [null, null]);
    const audio = await makeBook("Audio Isbn", {
      audiobookCopies: { create: { absItemId: `${PREFIX}-audio-isbn`, isbn: "9781508211457" } },
    });
    const text = `id,print_isbns\n${two.id},9780316229296\n${audio.id},9781508211457\n`;
    const report = await runBulkEdit(parse(text), { commit: true });
    expect(report.refused).toEqual([expect.objectContaining({ id: two.id, message: expect.stringMatching(/2 print copies/) })]);
    expect(report.errors).toEqual([expect.objectContaining({ id: audio.id, message: expect.stringMatching(/audiobook ISBN/) })]);
    expect(report.changed).toEqual([]);
  });

  it("compares the finished date with the Audiobookshelf date the download shows", async () => {
    const finished = new Date(2026, 4, 10, 15, 30);
    const book = await makeBook("Abs Date", {
      audiobookCopies: { create: { absItemId: `${PREFIX}-abs-date`, absFinishedAt: finished } },
    });
    const same = await runBulkEdit(parse(`id,finished_date\n${book.id},2026-05-10\n`), { commit: true });
    expect(same.unchanged).toBe(1);
    expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).finishedOn).toBeNull();

    const clear = await runBulkEdit(parse(`id,finished_date\n${book.id},(clear)\n`), { commit: true });
    expect(clear.refused).toEqual([expect.objectContaining({ column: "finished_date" })]);
  });

  it("leaves a category that follows the genre alone, and takes auto and none", async () => {
    const follows = await makeBook("Follows", { genre: "Fantasy", category: "Fantasy" });
    const byHand = await makeBook("By Hand", { genre: "Fantasy", category: "Horror", categoryManual: true });
    const text = `id,category\n${follows.id},Fantasy\n${byHand.id},auto\n`;
    const report = await runBulkEdit(parse(text), { commit: true });
    expect(report.changed.map((c) => c.id)).toEqual([byHand.id]);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: follows.id } })).toMatchObject({ categoryManual: false });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: byHand.id } })).toMatchObject({
      categoryManual: false,
      category: "Fantasy",
    });

    await runBulkEdit(parse(`id,category\n${follows.id},none\n`), { commit: true });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: follows.id } })).toMatchObject({
      category: null,
      categoryManual: true,
    });
  });

  it("works the category out again after a new genre", async () => {
    const book = await makeBook("New Genre", { genre: "Fantasy", category: "Fantasy" });
    await runBulkEdit(parse(`id,genre,category\n${book.id},Horror,Fantasy\n`), { commit: true });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).toMatchObject({
      genre: "Horror",
      category: "Horror",
      categoryManual: false,
    });
  });

  it("works out the category inside Young Adult when Young Adult is set by hand, and locks that column", async () => {
    const book = await makeBook("Ya", { genre: "Fantasy", category: "Fantasy" });
    await runBulkEdit(parse(`id,category\n${book.id},Young Adult\n`), { commit: true });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).toMatchObject({
      category: "Young Adult",
      categoryManual: true,
      subcategory: "Fantasy",
    });
    const report = await runBulkEdit(parse(`id,young_adult_category,rating\n${book.id},Horror,4\n`), { commit: false });
    expect(report.refused).toEqual([expect.objectContaining({ column: "young_adult_category" })]);
    expect(report.changed).toHaveLength(1);
  });

  it("marks a TBR row owned when a title changes to it", async () => {
    const book = await makeBook("Old Title");
    const tbr = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Wanted Book`, owned: false } });
    await runBulkEdit(parse(`id,title\n${book.id},${PREFIX} Wanted Book\n`), { commit: true });
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbr.id } })).owned).toBe(true);
  });

  it("skips a repeated id and a row with no id", async () => {
    const book = await makeBook("Repeat");
    const report = await runBulkEdit(parse(`id,rating\n${book.id},4\n${book.id},5\n,3\n`), { commit: false });
    expect(report.repeated).toEqual([{ line: 3, id: book.id, firstLine: 2 }]);
    expect(report.noId).toEqual([4]);
    expect(report.changed).toHaveLength(1);
  });
});
