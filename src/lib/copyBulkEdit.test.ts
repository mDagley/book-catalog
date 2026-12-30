import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { parseBulkEditText } from "@/lib/bulkEditFields";
import { parseCopyBulkEditText, parseFormatCell, parseYearCell, runCopyBulkEdit } from "@/lib/copyBulkEdit";
import { parseDecorBulkEditText } from "@/lib/decorBulkEdit";
import { buildExportCsv } from "@/lib/exportData";

const PREFIX = "Test Copy Bulk";

async function cleanUp() {
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const ids = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.ebookCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.audiobookCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.book.deleteMany({ where: { id: { in: ids } } });
}

beforeEach(cleanUp);
afterEach(cleanUp);

function parse(text: string) {
  const parsed = parseCopyBulkEditText(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed;
}

type CopyData = {
  format?: "HARDCOVER" | "PAPERBACK" | "MASS_MARKET" | "OTHER";
  isbn?: string | null;
  edition?: string | null;
  publisher?: string | null;
  publishYear?: number | null;
};

async function makeBook(suffix: string, copies: CopyData[] = [{}], data: Record<string, unknown> = {}) {
  const book = await prisma.book.create({
    data: { title: `${PREFIX} ${suffix}`, author: "Someone", ...data },
  });
  // One at a time, so the copies' order (oldest first) is the order given.
  for (const c of copies) {
    await prisma.physicalCopy.create({ data: { bookId: book.id, format: "OTHER", ...c } });
  }
  return prisma.book.findUniqueOrThrow({
    where: { id: book.id },
    include: { copies: { orderBy: [{ createdAt: "asc" }, { id: "asc" }] } },
  });
}

// The copies download, cut to this file's books.
async function downloadFixtures(): Promise<string> {
  const lines = (await buildExportCsv("copies")).split("\r\n");
  return [lines[0], ...lines.slice(1).filter((line) => line.includes(PREFIX))].join("\r\n");
}

describe("parseCopyBulkEditText", () => {
  it("refuses the other downloads and needs a column to change", () => {
    expect(parseCopyBulkEditText("id,title,formats,print_isbns\nx,y,Paperback,")).toEqual({
      error: expect.stringMatching(/Catalog download/),
    });
    expect(parseCopyBulkEditText("id,name,picture\nx,y,z.png")).toEqual({ error: expect.stringMatching(/Decor/) });
    expect(parseCopyBulkEditText("id,title,book_id\nx,y,z")).toHaveProperty("error");
  });

  it("is spotted when chosen under Catalog or Decor", () => {
    const text = "id,book_id,title,copy,format,edition\nx,b,Title,1 of 1,Paperback,";
    expect(parseBulkEditText(text)).toEqual({ error: expect.stringMatching(/Copies download/) });
    expect(parseDecorBulkEditText(text)).toEqual({ error: expect.stringMatching(/Copies download/) });
  });

  it("reads the format and year words", () => {
    expect(parseFormatCell("Mass Market")).toBe("MASS_MARKET");
    expect(parseFormatCell("mass-market")).toBe("MASS_MARKET");
    expect(parseFormatCell("Other print")).toBe("OTHER");
    expect(parseFormatCell("HARDCOVER")).toBe("HARDCOVER");
    expect(parseFormatCell("Ebook")).toBeNull();
    expect(parseYearCell("2019")).toBe(2019);
    expect(parseYearCell("2019.0")).toBe(2019);
    expect(parseYearCell("2019abc")).toBeNull();
    expect(parseYearCell("0")).toBeNull();
  });
});

describe("runCopyBulkEdit", () => {
  it("lists one row per print copy and changes nothing when the download comes back as it is", async () => {
    await makeBook(
      "Round Trip",
      [
        { format: "HARDCOVER", edition: "FairyLoot", publisher: "Tor", publishYear: 2020, isbn: "9780765326355" },
        { format: "PAPERBACK", edition: "=odd", publisher: null, publishYear: null, isbn: null },
      ],
      { seriesName: "Stormlight", seriesPosition: 1 },
    );
    const text = await downloadFixtures();
    expect(text.split("\r\n")[0]).toBe("id,book_id,title,author,series,series_position,copy,format,edition,publisher,publish_year,isbn");
    expect(text).toContain("1 of 2,Hardcover,FairyLoot,Tor,2020,9780765326355");
    expect(text).toContain("2 of 2,Paperback,'=odd,,,");
    const report = await runCopyBulkEdit(parse(text), { commit: false });
    expect(report.changed).toEqual([]);
    expect(report.refused).toEqual([]);
    expect(report.errors).toEqual([]);
    expect(report.unchanged).toBe(2);
  });

  it("previews without saving, then saves each copy's own fields", async () => {
    const book = await makeBook("Fields", [{}, {}]);
    const [first, second] = book.copies;
    const text = [
      "id,format,edition,publisher,publish_year,isbn",
      `${first.id},Hardcover,  Barnes &  Noble Exclusive ,Del Rey,2021,978-0-7653-2635-5`,
      `${second.id},paperback,UK,,,`,
    ].join("\n");
    const preview = await runCopyBulkEdit(parse(text), { commit: false });
    expect(preview.changed).toHaveLength(2);
    expect(preview.changed[0]).toMatchObject({
      id: first.id,
      bookId: book.id,
      title: `${PREFIX} Fields (copy 1 of 2)`,
    });
    expect(preview.changed[0].changes).toContainEqual({ label: "Format", before: "Other print", after: "Hardcover" });
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: first.id } })).format).toBe("OTHER");

    const applied = await runCopyBulkEdit(parse(text), { commit: true });
    expect(applied.changed).toHaveLength(2);
    const a = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: first.id } });
    expect(a).toMatchObject({
      format: "HARDCOVER",
      edition: "Barnes & Noble Exclusive",
      publisher: "Del Rey",
      publishYear: 2021,
      isbn: "9780765326355",
    });
    const b = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: second.id } });
    expect(b).toMatchObject({ format: "PAPERBACK", edition: "UK", publisher: null });
  });

  it("leaves blank cells alone, empties (clear) cells, and won't clear a format", async () => {
    const book = await makeBook("Clear", [{ format: "HARDCOVER", edition: "UK", publisher: "Tor", publishYear: 2001 }]);
    const id = book.copies[0].id;
    const text = `id,format,edition,publisher,publish_year\n${id},(clear),(clear),,(Clear)\n`;
    const report = await runCopyBulkEdit(parse(text), { commit: true });
    expect(report.errors).toEqual([expect.objectContaining({ column: "format", message: expect.stringMatching(/can't be cleared/) })]);
    expect(report.blankCells).toBe(1);
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id } });
    expect(after).toMatchObject({ format: "HARDCOVER", edition: null, publisher: "Tor", publishYear: null });
  });

  it("checks values and refuses changes to the book's columns while saving the rest", async () => {
    const book = await makeBook("Locked");
    const id = book.copies[0].id;
    const text = [
      "id,book_id,title,copy,format,edition,publish_year,isbn",
      `${id},someone-else,A New Title,1 of 1,Ebook,${"x".repeat(61)},twenty,12345`,
      `${id.slice(0, -1)}z,,,,Paperback,,,`,
    ].join("\n");
    const report = await runCopyBulkEdit(parse(text), { commit: false });
    expect(report.refused.map((r) => r.column).sort()).toEqual(["book_id", "title"]);
    expect(report.errors.map((e) => e.column).sort()).toEqual(["edition", "format", "isbn", "publish_year"]);
    expect(report.notFound).toEqual([{ line: 3, id: `${id.slice(0, -1)}z` }]);
    expect(report.changed).toEqual([]);
  });

  it("refuses an ISBN on another book, on the book's audiobook, or given to two books in the file", async () => {
    await makeBook("Owner", [{ isbn: "9780765326355" }]);
    const taker = await makeBook("Taker", [{}, {}]);
    const audio = await makeBook("Audio", [{}], {
      audiobookCopies: { create: { absItemId: `${PREFIX}-audio`, isbn: "9781508211457" } },
    });
    const other = await makeBook("Other");
    const text = [
      "id,isbn",
      `${taker.copies[0].id},9780765326355`,
      `${audio.copies[0].id},9781508211457`,
      `${taker.copies[1].id},9780316229296`,
      `${other.copies[0].id},978-0-316-22929-6`,
    ].join("\n");
    const report = await runCopyBulkEdit(parse(text), { commit: true });
    expect(report.errors).toEqual([
      expect.objectContaining({ line: 2, message: expect.stringMatching(/already on "Test Copy Bulk Owner"/) }),
      expect.objectContaining({ line: 3, message: expect.stringMatching(/audiobook ISBN/) }),
      expect.objectContaining({ line: 5, message: "Same ISBN as line 4, a copy of a different book." }),
    ]);
    expect(report.changed.map((c) => c.id)).toEqual([taker.copies[1].id]);
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: taker.copies[1].id } })).isbn).toBe("9780316229296");
  });

  it("finds an ISBN on another book whichever form it was stored in", async () => {
    await makeBook("Ten Owner", [{ isbn: "1508211450" }]);
    const taker = await makeBook("Ten Taker");
    const report = await runCopyBulkEdit(parse(`id,isbn\n${taker.copies[0].id},9781508211457\n`), { commit: true });
    expect(report.errors).toEqual([expect.objectContaining({ message: expect.stringMatching(/already on "Test Copy Bulk Ten Owner"/) })]);
    expect(report.changed).toEqual([]);
  });

  it("saves on Apply only what Preview showed, even when an earlier row frees an ISBN", async () => {
    const giver = await makeBook("Giver", [{ isbn: "9780765326355" }]);
    const taker = await makeBook("Receiver");
    const parsed = parse(`id,isbn\n${giver.copies[0].id},(clear)\n${taker.copies[0].id},9780765326355\n`);
    const preview = await runCopyBulkEdit(parsed, { commit: false });
    const applied = await runCopyBulkEdit(parsed, { commit: true });
    for (const report of [preview, applied]) {
      expect(report.changed.map((c) => c.id)).toEqual([giver.copies[0].id]);
      expect(report.errors).toEqual([expect.objectContaining({ line: 3 })]);
    }
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: taker.copies[0].id } })).isbn).toBeNull();
  });

  it("lets two copies of one book share an ISBN", async () => {
    const book = await makeBook("Same Edition", [{}, {}]);
    const text = `id,isbn\n${book.copies[0].id},9781250313188\n${book.copies[1].id},9781250313188\n`;
    const report = await runCopyBulkEdit(parse(text), { commit: true });
    expect(report.errors).toEqual([]);
    expect(report.changed).toHaveLength(2);
  });

  it("counts a change made on the book's page before Apply as already done", async () => {
    const book = await makeBook("Meanwhile", [{ edition: "UK" }]);
    const id = book.copies[0].id;
    const parsed = parse(`id,edition\n${id},US\n`);
    expect((await runCopyBulkEdit(parsed, { commit: false })).changed).toHaveLength(1);
    await prisma.physicalCopy.update({ where: { id }, data: { edition: "US" } });
    const applied = await runCopyBulkEdit(parsed, { commit: true });
    expect(applied.changed).toEqual([]);
    expect(applied.unchanged).toBe(1);
  });

  it("skips a repeated id and a row with no id", async () => {
    const book = await makeBook("Repeat");
    const id = book.copies[0].id;
    const report = await runCopyBulkEdit(parse(`id,edition\n${id},UK\n${id},US\n,UK\n`), { commit: false });
    expect(report.repeated).toEqual([{ line: 3, id, firstLine: 2 }]);
    expect(report.noId).toEqual([4]);
    expect(report.changed).toHaveLength(1);
  });
});
