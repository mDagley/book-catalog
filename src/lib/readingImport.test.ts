import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  importRowInput,
  parseCsv,
  parseImportText,
  runReadingImport,
  type ParsedImport,
} from "@/lib/readingImport";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures.
const PREFIX = "Reading Import Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
});

async function catalogBook(title: string, author: string | null) {
  const book = await prisma.book.create({
    data: { title, author, copies: { create: { format: "PAPERBACK" } } },
    select: { id: true },
  });
  return book.id;
}

function parsed(text: string): ParsedImport {
  const result = parseImportText(text);
  if ("error" in result) throw new Error(result.error);
  return result;
}

describe("parseCsv", () => {
  it("reads quoted fields with commas, quotes and line breaks", () => {
    expect(parseCsv('title,notes\n"Hello, World","Said ""hi""\nthen left"\r\nPlain,x')).toEqual([
      ["title", "notes"],
      ["Hello, World", 'Said "hi"\nthen left'],
      ["Plain", "x"],
    ]);
  });

  it("reads tab-separated text pasted from a sheet", () => {
    expect(parseCsv("title\tauthor\nBeach Read\tEmily Henry")).toEqual([
      ["title", "author"],
      ["Beach Read", "Emily Henry"],
    ]);
  });
});

describe("parseImportText", () => {
  it("maps column names loosely and lists the ones it ignores", () => {
    const result = parsed(
      "\uFEFFTitle,Author,Shelf,My Rating,Date Finished,Pages\nBeach Read,Emily Henry,Finished,4.5,2024-05-02,361",
    );
    expect(result.ignoredColumns).toEqual(["Pages"]);
    expect(result.rows).toEqual([
      {
        line: 2,
        values: {
          title: "Beach Read",
          author: "Emily Henry",
          status: "Finished",
          rating: "4.5",
          finishedOn: "2024-05-02",
        },
      },
    ]);
  });

  it("reads a JSON list, numbers included", () => {
    const result = parsed('[{"title":"Beach Read","rating":4.5,"isbn":"x"}]');
    expect(result.rows).toEqual([{ line: 1, values: { title: "Beach Read", rating: "4.5" } }]);
    expect(result.ignoredColumns).toEqual(["isbn"]);
  });

  it("explains what's wrong with unusable text", () => {
    expect(parseImportText("  ")).toHaveProperty("error");
    expect(parseImportText("name,writer\nX,Y")).toHaveProperty("error");
    expect(parseImportText("[{bad json")).toHaveProperty("error");
    expect(parseImportText('{"title":"x"}')).toHaveProperty("error");
  });
});

describe("importRowInput", () => {
  it("turns other apps' words into tracker values", () => {
    const row = (values: Record<string, string>) => importRowInput({ line: 2, values });
    expect(row({ title: "A", status: "Want to Read" }).status).toBe("TO_READ");
    expect(row({ title: "A", status: "finished" }).status).toBe("READ");
    expect(row({ title: "A", status: "Currently Reading" }).status).toBe("READING");
    expect(row({ title: "A", status: "DNF" }).status).toBe("DID_NOT_FINISH");
    expect(row({ title: "A" }).status).toBe("TO_READ");
    expect(row({ title: "A", rating: "4.5/5" }).rating).toBe("4.5");
    expect(row({ title: "A", rating: "0" }).rating).toBe("");
    expect(row({ title: "A", source: "Library" }).source).toBe("LIBRARY");
    expect(row({ title: "A", source: "Not set" }).source).toBe("");
    expect(row({ title: "A", finishedOn: "5/2/2024" }).finishedOn).toBe("2024-05-02");
    expect(row({ title: "A", finishedOn: "2024-05-02T10:00:00Z" }).finishedOn).toBe("2024-05-02");
  });
});

describe("runReadingImport", () => {
  it("adds new books, links catalog books and skips what's already in the tracker", async () => {
    const owned = await catalogBook(`${PREFIX} Owned Novel`, "Abby Jimenez");
    const tracked = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Library Novel`, author: "Emily Henry", status: "READ" },
    });
    const text = [
      "title,author,status,rating,source",
      // In the catalog (author written surname first) but not the tracker:
      // added, linked to the catalog book (issue #92).
      `${PREFIX} Owned Novel,"Jimenez, Abby",Finished,4,`,
      // In the tracker, with its series in brackets: skipped.
      `${PREFIX} Library Novel (Henry Series #1),Emily Henry,Finished,4.5,`,
      // Same title as a catalog book but a different author: a different
      // book, added without a link.
      `${PREFIX} Owned Novel,Someone Else,Finished,3,`,
      // New, with a half star.
      `${PREFIX} New Romance,Abby Jimenez,Finished,4.5,Library`,
      // The same new book again in the file: skipped.
      `${PREFIX} New Romance,Abby Jimenez,Finished,4.5,Library`,
      // A bad rating: reported, not added.
      `${PREFIX} Bad Rating,Abby Jimenez,Finished,7,`,
    ].join("\n");

    const preview = await runReadingImport(parsed(text), { commit: false });
    expect(preview.added.map((r) => [r.line, r.book?.id ?? null])).toEqual([
      [2, owned],
      [4, null],
      [5, null],
    ]);
    expect(preview.inTracker.map((m) => [m.row.line, m.match.id])).toEqual([[3, tracked.id]]);
    expect(preview.repeated.map((m) => m.row.line)).toEqual([6]);
    expect(preview.errors).toEqual([
      { line: 7, title: `${PREFIX} Bad Rating`, error: "Rating must be from 0.5 to 5, in half-star steps" },
    ]);
    // A preview writes nothing.
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(1);

    const result = await runReadingImport(parsed(text), { commit: true });
    expect(result.added).toHaveLength(3);
    const added = await prisma.readingEntry.findFirst({ where: { title: `${PREFIX} New Romance` } });
    expect(added).toMatchObject({ status: "READ", rating: 4.5, source: "LIBRARY", bookId: null });
    const linked = await prisma.readingEntry.findFirst({ where: { bookId: owned } });
    expect(linked).toMatchObject({ title: `${PREFIX} Owned Novel`, status: "READ", rating: 4 });

    // The catalog is untouched: no new books or copies.
    expect(await prisma.book.count({ where: { title: { startsWith: PREFIX } } })).toBe(1);
    expect(await prisma.physicalCopy.count({ where: { bookId: owned } })).toBe(1);

    // Importing the same file again adds nothing.
    const again = await runReadingImport(parsed(text), { commit: true });
    expect(again.added).toEqual([]);
    expect(again.inTracker.map((m) => m.row.line).sort()).toEqual([2, 3, 4, 5, 6]);
  });

  it("skips a catalog book whose tracker entry is linked under another title", async () => {
    const owned = await catalogBook(`${PREFIX} Linked Novel`, "Ana Writer");
    const entry = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Something Else Entirely`, status: "READ", bookId: owned },
    });
    const report = await runReadingImport(
      parsed(`title,author,status\n${PREFIX} Linked Novel,Ana Writer,Finished`),
      { commit: true },
    );
    expect(report.added).toEqual([]);
    expect(report.inTracker.map((m) => m.match.id)).toEqual([entry.id]);
  });

  it("skips a catalog book whose tracker entry is linked to another record of it", async () => {
    await catalogBook(`${PREFIX} Twin Record`, "Ana Writer");
    const other = await catalogBook(`${PREFIX} Twin Record`, "Ana Writer");
    const entry = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Under Another Name`, status: "READ", bookId: other },
    });
    const report = await runReadingImport(
      parsed(`title,author,status\n${PREFIX} Twin Record,Ana Writer,Finished`),
      { commit: true },
    );
    expect(report.added).toEqual([]);
    expect(report.inTracker.map((m) => m.match.id)).toEqual([entry.id]);
  });

  it("doesn't skip a book that only shares a subtitle with a tracker entry", async () => {
    await prisma.readingEntry.create({
      data: { title: `${PREFIX} Beach Read: A Novel`, author: "Emily Henry", status: "READ" },
    });
    const report = await runReadingImport(
      parsed(`title,author,status\n${PREFIX} Happy Place: A Novel,Emily Henry,Finished`),
      { commit: false },
    );
    expect(report.inTracker).toEqual([]);
    expect(report.added.map((r) => r.line)).toEqual([2]);
  });

  it("lists a near title with the same subtitle, and a graphic novel with its own subtitle, as unclear", async () => {
    const near = await prisma.readingEntry.create({
      data: { title: `${PREFIX} The Long Summer Night: A Novel`, author: "Ana Writer", status: "READ" },
    });
    const dune = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Dune: A Novel`, author: "Frank Herbert", status: "READ" },
    });
    const text = [
      "title,author,status",
      `${PREFIX} The Long Summer Nights: A Novel,Ana Writer,Finished`,
      `${PREFIX} Dune: The Graphic Novel,Frank Herbert,Finished`,
    ].join("\n");
    const report = await runReadingImport(parsed(text), { commit: false });
    expect(report.added).toEqual([]);
    expect(report.unclear.map((u) => [u.row.line, u.where, u.match.id, u.reason])).toEqual([
      [2, "tracker", near.id, "Similar title by the same author"],
      [3, "tracker", dune.id, "One is an adaptation (graphic novel or manga) of the other"],
    ]);
  });

  it("adds one entry when a file names the same catalog book twice", async () => {
    const owned = await catalogBook(`${PREFIX} Twice Novel`, "Ana Writer");
    const text = [
      "title,author,status",
      `${PREFIX} Twice Novel,Ana Writer,Finished`,
      `${PREFIX} Twice Novel (Writer Saga #1),"Writer, Ana",Finished`,
    ].join("\n");
    const report = await runReadingImport(parsed(text), { commit: true });
    expect(report.added.map((r) => r.line)).toEqual([2]);
    expect(report.repeated.map((m) => m.row.line)).toEqual([3]);
    expect(await prisma.readingEntry.count({ where: { bookId: owned } })).toBe(1);
  });

  it("saves no rating for a Want to Read row", async () => {
    const text = ["title,author,status,rating", `${PREFIX} Someday Book,Ana Writer,Want to Read,4`].join("\n");
    const result = await runReadingImport(parsed(text), { commit: true });
    expect(result.added).toHaveLength(1);
    const added = await prisma.readingEntry.findFirst({ where: { title: `${PREFIX} Someday Book` } });
    expect(added).toMatchObject({ status: "TO_READ", rating: null });
  });

  it("skips and lists anything that only might be there", async () => {
    await catalogBook(`${PREFIX} Dungeon Saga`, "Matt Dinniman");
    await catalogBook(`${PREFIX} No Author Book`, null);
    await catalogBook(`${PREFIX} The Long Summer Nights`, "Ana Writer");
    const text = [
      "title,author",
      // A graphic novel of a book that's there.
      `${PREFIX} Dungeon Saga: The Graphic Novel,Matt Dinniman`,
      // The same title, but the catalog book has no author to check.
      `${PREFIX} No Author Book,Some Author`,
      // A near title by the same author.
      `${PREFIX} The Long Summer Night,Ana Writer`,
    ].join("\n");
    const report = await runReadingImport(parsed(text), { commit: true });
    expect(report.added).toEqual([]);
    expect(report.unclear.map((u) => [u.row.line, u.where])).toEqual([
      [2, "catalog"],
      [3, "catalog"],
      [4, "catalog"],
    ]);
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(0);
  });

  it("keeps different volumes of a series apart", async () => {
    await catalogBook(`${PREFIX} Saga Vol. 1`, "Brian K. Vaughan");
    const report = await runReadingImport(
      parsed(`title,author\n${PREFIX} Saga Vol. 2,Brian K. Vaughan`),
      { commit: false },
    );
    expect(report.added.map((r) => r.line)).toEqual([2]);
  });
});
