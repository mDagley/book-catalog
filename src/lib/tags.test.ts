import { describe, it, expect, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  canonicalizeTags,
  getTagVocabulary,
  listTagOptions,
  NO_TAG,
  prepareTags,
} from "@/lib/tags";
import { countCatalog, searchCatalog } from "@/lib/search";
import { updateGenreLanguageData } from "@/lib/readingProgress";
import { createBookWithCopyData } from "@/lib/books";
import { addManualTbrItem, setTbrTagsById } from "@/lib/tbrManual";
import { createReadingEntry, listReadingEntries, updateReadingEntry } from "@/lib/readingTracker";
import { parseTagImportText, runTagImport } from "@/lib/tagImport";

// Titles and tags unique to this file, so nothing here collides with other
// test files' fixtures or with tags they save.
const PREFIX = "Tag Test Fixture";
const G = "Tagfix"; // prefix for every genre and theme saved here

afterEach(async () => {
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function book(title: string, data: { genre?: string | null; themes?: string[]; tagsManual?: boolean } = {}) {
  return prisma.book.create({
    data: { title: `${PREFIX} ${title}`, ...data, copies: { create: { format: "PAPERBACK" } } },
  });
}

describe("canonicalizeTags", () => {
  it("uses the stored spelling and dedupes within one save", () => {
    const vocabulary = {
      genres: new Map([["fantasy", "Fantasy"]]),
      themes: new Map([["found family", "Found family"]]),
    };
    expect(
      canonicalizeTags({ genre: "FANTASY", themes: ["found family", "New One", "new one"] }, vocabulary),
    ).toEqual({ genre: "Fantasy", themes: ["Found family", "New One"] });
    // A new tag joins the vocabulary, so later rows of a batch match it.
    expect(vocabulary.themes.get("new one")).toBe("New One");
  });
});

describe("tag vocabulary and spelling (DB)", () => {
  it("gives a new tag the spelling already stored on any list", async () => {
    await book("Stored", { genre: `${G} Fantasy`, themes: [`${G} Found family`] });
    await prisma.readingEntry.create({
      data: { title: `${PREFIX} Entry`, status: "READ", themes: [`${G} Heist`] },
    });

    const vocabulary = await getTagVocabulary();
    expect(vocabulary.genres.get(`${G.toLowerCase()} fantasy`)).toBe(`${G} Fantasy`);
    expect(vocabulary.themes.get(`${G.toLowerCase()} heist`)).toBe(`${G} Heist`);

    expect(await prepareTags(`${G.toUpperCase()} FANTASY`, `${G} found FAMILY, ${G} heist, ${G} Brand New`)).toEqual({
      genre: `${G} Fantasy`,
      themes: [`${G} Found family`, `${G} Heist`, `${G} Brand New`],
    });
  });

  it("lists each list's own tags for its filters", async () => {
    await book("Catalog", { genre: `${G} Catalog Genre`, themes: [`${G} Catalog Theme`] });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Unowned`, genre: `${G} Tbr Genre`, themes: [`${G} Tbr Theme`] },
    });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Owned`, owned: true, genre: `${G} Owned Genre` },
    });

    const catalog = await listTagOptions("catalog");
    expect(catalog.genres).toContain(`${G} Catalog Genre`);
    expect(catalog.themes).toContain(`${G} Catalog Theme`);
    expect(catalog.genres).not.toContain(`${G} Tbr Genre`);

    const tbr = await listTagOptions("tbr");
    expect(tbr.genres).toContain(`${G} Tbr Genre`);
    expect(tbr.themes).toContain(`${G} Tbr Theme`);
    // Owned rows aren't on the TBR page, so their tags aren't offered there.
    expect(tbr.genres).not.toContain(`${G} Owned Genre`);
  });
});

describe("catalog filter and sort (DB)", () => {
  it("filters by genre (ignoring case) and theme, and finds books with none", async () => {
    const a = await book("A", { genre: `${G} Horror`, themes: [`${G} Ghosts`, `${G} Grief`] });
    const b = await book("B", { genre: `${G} Horror`, themes: [`${G} Grief`] });
    const c = await book("C", { genre: `${G} Romance`, themes: [] });
    const d = await book("D");

    const ids = async (options: Parameters<typeof searchCatalog>[0]) =>
      (await searchCatalog({ query: PREFIX, ...options })).map((r) => r.bookId).sort();

    expect(await ids({ genre: `${G.toLowerCase()} horror` })).toEqual([a.id, b.id].sort());
    expect(await ids({ theme: `${G} Ghosts` })).toEqual([a.id]);
    expect(await ids({ genre: `${G} Horror`, theme: `${G} Grief` })).toEqual([a.id, b.id].sort());
    expect(await ids({ genre: NO_TAG })).toEqual([d.id]);
    expect(await ids({ theme: NO_TAG })).toEqual([c.id, d.id].sort());
    expect(await countCatalog({ query: PREFIX, genre: `${G} Horror` })).toBe(2);

    // A genre or theme filter alone counts as a search on the home page.
    const alone = await searchCatalog({ theme: `${G} Ghosts` });
    expect(alone.map((r) => r.bookId)).toEqual([a.id]);
    expect(alone[0]).toMatchObject({ genre: `${G} Horror`, themes: [`${G} Ghosts`, `${G} Grief`] });
  });

  it("sorts by genre with untagged books last", async () => {
    await book("Zed", { genre: `${G} Alpha` });
    await book("Yon");
    await book("Xav", { genre: `${G} Beta` });
    const titles = (await searchCatalog({ query: PREFIX, sortBy: "genre" })).map((r) => r.title);
    expect(titles).toEqual([`${PREFIX} Zed`, `${PREFIX} Xav`, `${PREFIX} Yon`]);
  });
});

describe("catalog tag edits (DB)", () => {
  it("saves genre and themes from the edit page and marks them as set by hand", async () => {
    await book("Other", { themes: [`${G} Cozy`] });
    const target = await book("Target");

    expect(await updateGenreLanguageData(target.id, ` ${G} Mystery `, "English", `${G} cozy, ${G} Cats`)).toEqual({
      ok: true,
    });
    const saved = await prisma.book.findUniqueOrThrow({ where: { id: target.id } });
    expect(saved).toMatchObject({
      genre: `${G} Mystery`,
      themes: [`${G} Cozy`, `${G} Cats`],
      language: "English",
      tagsManual: true,
    });

    // Left out, themes stay as they are.
    await updateGenreLanguageData(target.id, "", "English");
    const again = await prisma.book.findUniqueOrThrow({ where: { id: target.id } });
    expect(again.genre).toBeNull();
    expect(again.themes).toEqual([`${G} Cozy`, `${G} Cats`]);

    expect(await updateGenreLanguageData(target.id, "", "", "x".repeat(60))).toHaveProperty("error");
  });

  it("tags a new book on add, and fills only empty tags when the copy joins an existing book", async () => {
    const created = await createBookWithCopyData({
      title: `${PREFIX} Brand New Book`,
      author: "",
      isbn: "",
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      genre: `${G} Poetry`,
      themes: `${G} Sea, ${G} Loss`,
    });
    expect("bookId" in created).toBe(true);
    if (!("bookId" in created)) return;
    expect(await prisma.book.findUniqueOrThrow({ where: { id: created.bookId } })).toMatchObject({
      genre: `${G} Poetry`,
      themes: [`${G} Sea`, `${G} Loss`],
      tagsManual: true,
    });

    const existing = await book("Has Genre", { genre: `${G} Kept` });
    const attached = await createBookWithCopyData({
      title: existing.title,
      author: "",
      isbn: "",
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      matchExistingTitle: true,
      genre: `${G} Replaced`,
      themes: `${G} Added`,
    });
    expect(attached).toEqual({ bookId: existing.id });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: existing.id } })).toMatchObject({
      genre: `${G} Kept`,
      themes: [`${G} Added`],
    });
  });
});

describe("TBR tags (DB)", () => {
  it("tags a book added to buy and edits a row's tags", async () => {
    const added = await addManualTbrItem({
      title: `${PREFIX} To Buy`,
      author: "",
      isbn: "",
      genre: `${G} Thriller`,
      themes: `${G} Twins`,
    });
    expect("id" in added).toBe(true);
    if (!("id" in added)) return;
    expect(await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: added.id } })).toMatchObject({
      genre: `${G} Thriller`,
      themes: [`${G} Twins`],
    });

    expect(await setTbrTagsById(added.id, "", `${G} twins, ${G} Islands`)).toEqual({ ok: true });
    expect(await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: added.id } })).toMatchObject({
      genre: null,
      themes: [`${G} Twins`, `${G} Islands`],
    });
    expect(await setTbrTagsById("no-such-row", `${G} X`, "")).toHaveProperty("error");
  });
});

describe("reading tracker tags (DB)", () => {
  const input = {
    author: "",
    status: "READ",
    rating: "",
    source: "",
    finishedOn: "",
    notes: "",
  };

  it("saves tags on an entry, keeps them when an input leaves them out, and filters and sorts by them", async () => {
    const a = await createReadingEntry({ ...input, title: `${PREFIX} Read A`, genre: `${G} Memoir`, themes: `${G} Food` });
    const b = await createReadingEntry({ ...input, title: `${PREFIX} Read B`, genre: `${G} Essays` });
    const c = await createReadingEntry({ ...input, title: `${PREFIX} Read C` });
    if (!("id" in a) || !("id" in b) || !("id" in c)) throw new Error("not created");

    // The imports send no tag fields; the entry's tags stay.
    await updateReadingEntry(a.id, { ...input, title: `${PREFIX} Read A`, rating: "4" });
    expect(await prisma.readingEntry.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      genre: `${G} Memoir`,
      themes: [`${G} Food`],
      rating: 4,
    });

    const titles = async (options: Parameters<typeof listReadingEntries>[1]) =>
      (await listReadingEntries("READ", options))
        .map((e) => e.title)
        .filter((t) => t.startsWith(PREFIX));
    expect(await titles({ genre: `${G} memoir` })).toEqual([`${PREFIX} Read A`]);
    expect(await titles({ theme: `${G} Food` })).toEqual([`${PREFIX} Read A`]);
    expect(await titles({ genre: NO_TAG })).toEqual([`${PREFIX} Read C`]);
    expect(await titles({ sort: "genre" })).toEqual([`${PREFIX} Read B`, `${PREFIX} Read A`, `${PREFIX} Read C`]);
  });
});

describe("tag import (DB)", () => {
  it("previews without saving, then fills blanks by id", async () => {
    const a = await book("Import A");
    const b = await book("Import B", { genre: `${G} Already`, themes: [`${G} Mine`] });

    const parsed = parseTagImportText(
      [
        "id,title,genre,themes",
        `${a.id},Ignored title,${G} Import Genre,"${G} One; ${G} Two"`,
        `${b.id},,${G} Not Used,${G} Not Used Theme`,
        "missing-id,,X,",
        `${a.id},,${G} Repeat,`,
        `,,${G} No Id,`,
      ].join("\n"),
    );
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.ignoredColumns).toEqual(["title"]);

    const preview = await runTagImport("catalog", parsed, { commit: false, onlyEmpty: true });
    expect(preview.changed.map((c) => c.id)).toEqual([a.id]);
    expect(preview.unchanged).toBe(1);
    expect(preview.notFound.map((r) => r.id)).toEqual(["missing-id"]);
    expect(preview.repeated).toEqual([{ line: 5, id: a.id, firstLine: 2 }]);
    expect(preview.errors.map((e) => e.line)).toEqual([6]);
    expect((await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).genre).toBeNull();

    const applied = await runTagImport("catalog", parsed, { commit: true, onlyEmpty: true });
    expect(applied.changed).toHaveLength(1);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      genre: `${G} Import Genre`,
      themes: [`${G} One`, `${G} Two`],
      tagsManual: true,
    });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      genre: `${G} Already`,
      themes: [`${G} Mine`],
    });

    // Without "only fill blanks", a filled cell replaces; a blank one doesn't.
    const replace = parseTagImportText(`id,genre,themes\n${b.id},${G} New Genre,`);
    if ("error" in replace) throw new Error(replace.error);
    await runTagImport("catalog", replace, { commit: true, onlyEmpty: false });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      genre: `${G} New Genre`,
      themes: [`${G} Mine`],
    });
  });

  it("never overwrites tags changed after the import read them, and writes only the fields it changes", async () => {
    const a = await book("Import Race", { themes: [`${G} Original`] });
    const parsed = parseTagImportText(`id,genre,themes\n${a.id},${G} From File,${G} File Theme`);
    if ("error" in parsed) throw new Error(parsed.error);

    // Someone saves new themes between the import's read and its write.
    const original = prisma.book.updateMany.bind(prisma.book);
    let raced = false;
    const spy = vi.spyOn(prisma.book, "updateMany").mockImplementation((async (args: Parameters<typeof original>[0]) => {
      if (!raced) {
        raced = true;
        await prisma.book.update({ where: { id: a.id }, data: { themes: [`${G} Typed Meanwhile`] } });
      }
      return original(args);
    }) as unknown as typeof prisma.book.updateMany);
    try {
      const report = await runTagImport("catalog", parsed, { commit: true, onlyEmpty: false });
      expect(report.changed).toHaveLength(0);
      expect(report.changedMeanwhile.map((r) => r.id)).toEqual([a.id]);
    } finally {
      spy.mockRestore();
    }
    expect(await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      genre: null,
      themes: [`${G} Typed Meanwhile`],
    });

    // A row with only a genre leaves the themes untouched, even if they
    // changed after the read.
    const genreOnly = parseTagImportText(`id,genre\n${a.id},${G} Only Genre`);
    if ("error" in genreOnly) throw new Error(genreOnly.error);
    await runTagImport("catalog", genreOnly, { commit: true, onlyEmpty: true });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      genre: `${G} Only Genre`,
      themes: [`${G} Typed Meanwhile`],
    });
  });

  it("updates TBR rows and reading entries by their own ids", async () => {
    const row = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Import Tbr` } });
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} Import Entry` } });

    const tbr = parseTagImportText(`id,genre\n${row.id},${G} Tbr Import`);
    const reading = parseTagImportText(`id,themes\n${entry.id},${G} Reading Import`);
    if ("error" in tbr || "error" in reading) throw new Error("parse failed");
    // A reading entry's id isn't a TBR row's.
    expect((await runTagImport("tbr", reading, { commit: true, onlyEmpty: true })).notFound).toHaveLength(1);

    await runTagImport("tbr", tbr, { commit: true, onlyEmpty: true });
    await runTagImport("reading", reading, { commit: true, onlyEmpty: true });
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } })).genre).toBe(
      `${G} Tbr Import`,
    );
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: entry.id } })).themes).toEqual([
      `${G} Reading Import`,
    ]);
  });

  it("reads a downloaded list back exactly, formula guards and all", async () => {
    const a = await book("Import Roundtrip", { genre: `-${G} Dash Genre`, themes: [`@${G} At Theme`, `${G}, never`] });
    const { catalogCsv } = await import("@/lib/csvExport");
    const csv = catalogCsv([
      {
        id: a.id,
        title: a.title,
        author: null,
        isbn: null,
        readStatus: null,
        rating: null,
        finishedOn: null,
        physicalFormats: [],
        ebookCopies: 0,
        audiobookCopies: 0,
        genre: a.genre,
        themes: [`'@${G} Apostrophe Theme`, `${G} Second`],
        shelfTags: [],
      },
    ]);
    const parsed = parseTagImportText(csv);
    if ("error" in parsed) throw new Error(parsed.error);
    expect(parsed.rows[0]).toMatchObject({
      genre: `-${G} Dash Genre`,
      // A theme that itself starts with an apostrophe keeps it.
      themes: `'@${G} Apostrophe Theme; ${G} Second`,
    });
  });

  it("refuses a file without an id column or any tag column", () => {
    expect(parseTagImportText("title,genre\nA,B")).toHaveProperty("error");
    expect(parseTagImportText("id,title\n1,A")).toHaveProperty("error");
    expect(parseTagImportText("")).toHaveProperty("error");
    expect(parseTagImportText('"')).toHaveProperty("error");
  });
});
