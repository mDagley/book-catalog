import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { buildIsbnFillCsv, isbnProblem, parseIsbnImportText, runIsbnImport } from "@/lib/isbnImport";

const PREFIX = "Test Isbn Import";

async function cleanUp() {
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
}

beforeEach(cleanUp);
afterEach(cleanUp);

async function makeBook(suffix: string, copy: { isbn?: string | null; coverImagePath?: string | null } = {}) {
  return prisma.book.create({
    data: {
      title: `${PREFIX} ${suffix}`,
      author: "Someone",
      copies: { create: { format: "PAPERBACK", isbn: copy.isbn ?? null, coverImagePath: copy.coverImagePath ?? null } },
    },
    include: { copies: true },
  });
}

function parse(text: string) {
  const parsed = parseIsbnImportText(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed;
}

describe("parseIsbnImportText", () => {
  it("needs id and isbn columns and reports the others as unused", () => {
    expect(parseIsbnImportText("id,title\n1,x")).toHaveProperty("error");
    expect(parseIsbnImportText("")).toHaveProperty("error");
    expect(parse("\uFEFFid,title,ISBN\na,X,978-0-7653-2635-5\n,,\n")).toEqual({
      rows: [{ line: 2, id: "a", isbn: "978-0-7653-2635-5" }],
      ignoredColumns: ["title"],
    });
  });
});

describe("isbnProblem", () => {
  it("points at spreadsheet mishaps", () => {
    expect(isbnProblem("9780765326355")).toBeNull();
    expect(isbnProblem("076532635X")).toBeNull();
    expect(isbnProblem("9.78077E+12")).toMatch(/turned this ISBN into a number/);
    expect(isbnProblem("765326355")).toMatch(/leading 0/);
    expect(isbnProblem("hello")).toMatch(/13 digits/);
  });
});

describe("runIsbnImport", () => {
  it("previews without saving, then saves the copy's ISBN on apply", async () => {
    const book = await makeBook("Alpha");
    const text = `id,isbn\n${book.copies[0].id},978-0-7653-2635-5\n`;

    const preview = await runIsbnImport("catalog", parse(text), { commit: false, onlyEmpty: true });
    expect(preview.changed).toEqual([
      { line: 2, id: book.copies[0].id, title: book.title, before: null, isbn: "9780765326355" },
    ]);
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } })).isbn).toBeNull();

    const applied = await runIsbnImport("catalog", parse(text), { commit: true, onlyEmpty: true });
    expect(applied.changed).toHaveLength(1);
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } })).isbn).toBe("9780765326355");
  });

  it("leaves an ISBN already there with onlyEmpty, but fills over junk", async () => {
    const kept = await makeBook("Kept", { isbn: "9780316229296" });
    const junk = await makeBook("Junk", { isbn: "unknown" });
    const text = `id,isbn\n${kept.copies[0].id},9780765326355\n${junk.copies[0].id},9780765326355\n`;
    const report = await runIsbnImport("catalog", parse(text), { commit: true, onlyEmpty: true });
    expect(report.unchanged).toBe(1);
    expect(report.changed.map((c) => c.id)).toEqual([junk.copies[0].id]);
  });

  it("refuses an ISBN that's on another book, or on two books in one file", async () => {
    await makeBook("Owner", { isbn: "9780765326355" });
    const a = await makeBook("A");
    const b = await makeBook("B");
    const c = await makeBook("C");
    const text = `id,isbn\n${a.copies[0].id},9780765326355\n${b.copies[0].id},9780316229296\n${c.copies[0].id},9780316229296\nnope,9780316229296\n${a.copies[0].id},1\n`;
    const report = await runIsbnImport("catalog", parse(text), { commit: true, onlyEmpty: true });
    expect(report.errors.map((e) => e.line)).toEqual([2, 4]);
    expect(report.errors[0].error).toMatch(/already on "Test Isbn Import Owner"/);
    expect(report.changed.map((ch) => ch.id)).toEqual([b.copies[0].id]);
    expect(report.notFound).toEqual([{ line: 5, id: "nope" }]);
    expect(report.repeated).toEqual([{ line: 6, id: a.copies[0].id, firstLine: 2 }]);
  });

  it("sees an ISBN-10 and its ISBN-13 as one ISBN, on another book or earlier in the file", async () => {
    await makeBook("Ten Owner", { isbn: "1508211450" });
    const a = await makeBook("Ten A");
    const b = await makeBook("Ten B");
    const c = await makeBook("Ten C");
    const text = `id,isbn\n${a.copies[0].id},9781508211457\n${b.copies[0].id},0765326353\n${c.copies[0].id},9780765326355\n`;
    for (const commit of [false, true]) {
      const report = await runIsbnImport("catalog", parse(text), { commit, onlyEmpty: true });
      expect(report.errors.map((e) => e.line)).toEqual([2, 4]);
      expect(report.errors[0].error).toMatch(/already on "Test Isbn Import Ten Owner"/);
      expect(report.errors[1].error).toBe("Same ISBN as line 3, a different book.");
      expect(report.changed.map((ch) => ch.id)).toEqual([b.copies[0].id]);
    }
  });

  it("gives a to-buy row its ISBN and a fresh cover lookup", async () => {
    const item = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} TBR`, coverCheckedAt: new Date(), coverFetchFailureReason: "not_found" },
    });
    const report = await runIsbnImport("tbr", parse(`id,isbn\n${item.id},9780765326355`), { commit: true, onlyEmpty: true });
    expect(report.changed).toHaveLength(1);
    const row = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(row).toMatchObject({ isbn: "9780765326355", coverCheckedAt: null, coverFetchFailureReason: null });
  });
});

describe("buildIsbnFillCsv", () => {
  it("lists print copies of coverless books with no usable ISBN", async () => {
    const wanted = await makeBook("Wanted");
    await makeBook("Has Isbn", { isbn: "9780765326355" });
    await makeBook("Has Cover", { coverImagePath: "x.png" });
    const { csv } = await buildIsbnFillCsv("catalog");
    expect(csv.split("\r\n")[0]).toBe("id,title,author,format,publisher,publish_year,isbn");
    expect(csv).toContain(`${wanted.copies[0].id},${wanted.title},Someone,Paperback,,,`);
    expect(csv).not.toContain("Has Isbn");
    expect(csv).not.toContain("Has Cover");
  });

  it("lists to-buy rows with no ISBN or a junk one", async () => {
    const blank = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} TBR Blank` } });
    const junk = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} TBR Junk`, isbn: "unknown" } });
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} TBR Good`, isbn: "9780765326355" } });
    const { csv } = await buildIsbnFillCsv("tbr");
    expect(csv).toContain(blank.id);
    expect(csv).toContain(junk.id);
    expect(csv).not.toContain("TBR Good");
  });
});
