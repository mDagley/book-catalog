import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  CATEGORY_RULES_VERSION,
  countBooksByCategory,
  ensureBookCategories,
  listCategoryLabels,
  NO_CATEGORY,
  refreshBookCategories,
  getYoungAdultSplit,
  setBookCategory,
  setLabelCategory,
  setYoungAdultSplit,
} from "@/lib/categories";
import { parseCategoryImportText, runCategoryImport } from "@/lib/categoryImport";
import { createBookWithCopyData, updateSeriesData } from "@/lib/books";
import { updateGenreLanguageData } from "@/lib/readingProgress";
import { parseTagImportText, runTagImport } from "@/lib/tagImport";
import { countCatalog, searchCatalog } from "@/lib/search";

// Titles and genre words unique to this file.
const PREFIX = "Category Fixture";
const G = "Catfx"; // prefix for genre and theme words saved here

afterEach(async () => {
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const ids = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.book.deleteMany({ where: { id: { in: ids } } });
  await prisma.categoryRule.deleteMany({ where: { key: { startsWith: G.toLowerCase() } } });
});

async function book(title: string, genre: string | null, themes: string[] = [], extra: object = {}) {
  return prisma.book.create({
    data: { title: `${PREFIX} ${title}`, genre, themes, copies: { create: { format: "PAPERBACK" } }, ...extra },
  });
}

async function categoryOf(id: string) {
  return (await prisma.book.findUniqueOrThrow({ where: { id }, select: { category: true } })).category;
}

describe("working out and storing categories", () => {
  it("stores each book's category and leaves books set by hand alone", async () => {
    const fantasy = await book("Dragons", `${G} Epic Fantasy`);
    const translatedScifi = await book("Three Body", `${G} Science Fiction`, [`${G} Translated`]);
    const translated = await book("Novel", `${G} Literary Fiction`, [`${G} In Translation`]);
    const nothing = await book("Plain", `${G} Adult`);
    const byHand = await book("By Hand", `${G} Horror`, [], { category: "Cooking", categoryManual: true });

    await refreshBookCategories([fantasy.id, translatedScifi.id, translated.id, nothing.id, byHand.id]);

    expect(await categoryOf(fantasy.id)).toBe("Fantasy");
    expect(await categoryOf(translatedScifi.id)).toBe("Sci-fi");
    expect(await categoryOf(translated.id)).toBe("Translated Fiction");
    expect(await categoryOf(nothing.id)).toBeNull();
    expect(await categoryOf(byHand.id)).toBe("Cooking");
  });

  it("works out every book once for new rules, then only reads", async () => {
    const b = await book("Once", `${G} Cozy Mystery`);
    await prisma.categoryState.deleteMany();
    await ensureBookCategories();
    expect(await categoryOf(b.id)).toBe("Mystery");
    expect((await prisma.categoryState.findUniqueOrThrow({ where: { id: "main" } })).rulesVersion).toBe(
      CATEGORY_RULES_VERSION,
    );
    // Up to date: a changed category isn't worked out again on the next call.
    await prisma.book.update({ where: { id: b.id }, data: { category: "Art" } });
    await ensureBookCategories();
    expect(await categoryOf(b.id)).toBe("Art");
  });

  it("works a book out again when its genre is saved on its page", async () => {
    const b = await book("Edited", `${G} Horror`);
    await refreshBookCategories([b.id]);
    expect(await categoryOf(b.id)).toBe("Horror");
    await updateGenreLanguageData(b.id, `${G} Space Opera`, "", "");
    expect(await categoryOf(b.id)).toBe("Sci-fi");
  });

  it("gives a book added with a genre its category", async () => {
    const result = await createBookWithCopyData({
      title: `${PREFIX} Added`,
      author: "Someone Catfx",
      isbn: "",
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      genre: `${G} Manga`,
      themes: `${G} Fantasy`,
    });
    if ("error" in result) throw new Error(result.error);
    expect(await categoryOf(result.bookId)).toBe("Manga");
  });

  it("gives a book its category when a copy added to it fills in its genre", async () => {
    const existing = await book("Copy Target", null, [], { isbn: "9780000000019" });
    const result = await createBookWithCopyData({
      title: `${PREFIX} Copy Target`,
      author: "",
      isbn: "9780000000019",
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      genre: `${G} Epic Fantasy`,
    });
    if ("error" in result) throw new Error(result.error);
    expect(result.bookId).toBe(existing.id);
    expect(await categoryOf(existing.id)).toBe("Fantasy");
  });

  it("works books out again after the tag import changes their genre", async () => {
    const b = await book("Imported", null);
    const parsed = parseTagImportText(`id,genre\n${b.id},${G} Cookbooks`);
    if ("error" in parsed) throw new Error(parsed.error);
    await runTagImport("catalog", parsed, { commit: true, onlyEmpty: true });
    expect(await categoryOf(b.id)).toBe("Cooking");
  });
});

describe("a series in one category (Melissa, Dec 28)", () => {
  const series = `${PREFIX} Crawler`;

  it("puts every book of a series in the category most of it gets, and keeps books set by hand", async () => {
    const one = await book("Crawler 1", `${G} LitRPG`, [], { seriesName: series, seriesPosition: 1 });
    const two = await book("Crawler 2", `${G} Science Fiction`, [], { seriesName: series, seriesPosition: 2 });
    const three = await book("Crawler 3", `${G} Epic Fantasy`, [], { seriesName: series.toUpperCase(), seriesPosition: 3 });
    const four = await book("Crawler 4", null, [], { seriesName: series, seriesPosition: 4 });
    const byHand = await book("Crawler 5", `${G} Horror`, [], {
      seriesName: series,
      category: "Horror",
      categoryManual: true,
    });
    const other = await book("Other", `${G} Science Fiction`);

    await refreshBookCategories([one.id, two.id, three.id, four.id, byHand.id, other.id]);

    expect(await categoryOf(one.id)).toBe("Fantasy");
    expect(await categoryOf(two.id)).toBe("Fantasy");
    expect(await categoryOf(three.id)).toBe("Fantasy");
    expect(await categoryOf(four.id)).toBe("Fantasy");
    expect(await categoryOf(byHand.id)).toBe("Horror");
    expect(await categoryOf(other.id)).toBe("Sci-fi");
  });

  it("works the rest of a series out again when one book changes, or leaves it", async () => {
    const one = await book("Lattes 1", `${G} Fantasy`, [], { seriesName: series });
    const two = await book("Lattes 2", `${G} Romance`, [], { seriesName: series });
    const three = await book("Lattes 3", `${G} Romance`, [], { seriesName: series });
    await refreshBookCategories();
    expect(await categoryOf(one.id)).toBe("Romance");

    // Refreshing one book brings its series along.
    await prisma.book.update({ where: { id: two.id }, data: { genre: `${G} Fantasy` } });
    await refreshBookCategories([two.id]);
    expect(await categoryOf(one.id)).toBe("Fantasy");
    expect(await categoryOf(three.id)).toBe("Fantasy");

    // A book that leaves the series goes back to its own; the rest follow
    // what's left.
    await updateSeriesData(one.id, { seriesName: "", seriesPosition: "" });
    expect(await categoryOf(one.id)).toBe("Fantasy");
    expect(await categoryOf(two.id)).toBe("Fantasy");
    expect(await categoryOf(three.id)).toBe("Fantasy");
  });
});

describe("Young Adult with its categories inside (issue #152)", () => {
  afterEach(async () => {
    await prisma.categoryState.updateMany({ data: { youngAdult: true } });
  });

  it("stores the category inside Young Adult, and follows the switch", async () => {
    const ya = await book("YA Fantasy", `${G} Young Adult`, [`${G} Fantasy`]);
    const plain = await book("YA Plain", `${G} Teen & Young Adult`);
    await refreshBookCategories([ya.id, plain.id]);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: ya.id } })).toMatchObject({
      category: "Young Adult",
      subcategory: "Fantasy",
    });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: plain.id } })).toMatchObject({
      category: "Young Adult",
      subcategory: null,
    });

    await setYoungAdultSplit(false);
    expect(await getYoungAdultSplit()).toBe(false);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: ya.id } })).toMatchObject({
      category: "Fantasy",
      subcategory: null,
    });
    expect(await categoryOf(plain.id)).toBeNull();

    await setYoungAdultSplit(true);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: ya.id } })).toMatchObject({
      category: "Young Adult",
      subcategory: "Fantasy",
    });
  });

  it("finds YA books under the category inside Young Adult, and counts them", async () => {
    const ya = await book("Filter YA Fantasy", `${G} Young Adult`, [`${G} Fantasy`]);
    const adult = await book("Filter Adult Fantasy", `${G} Fantasy`);
    await refreshBookCategories([ya.id, adult.id]);
    const titles = async (category: string) =>
      (await searchCatalog({ query: `${PREFIX} Filter`, category, browseAll: true })).map((r) => r.title).sort();
    expect(await titles("Fantasy")).toEqual([`${PREFIX} Filter Adult Fantasy`, `${PREFIX} Filter YA Fantasy`]);
    expect(await titles("Young Adult")).toEqual([`${PREFIX} Filter YA Fantasy`]);
    const counts = await countBooksByCategory();
    expect(counts.inYoungAdult.get("Fantasy")).toBeGreaterThanOrEqual(1);
  });

  it("lists young adult words with no category while the switch is off", async () => {
    await book("Label YA", `${G} Teen & Young Adult`);
    await setYoungAdultSplit(false);
    const { genres } = await listCategoryLabels();
    expect(genres.find((row) => row.key === `${G.toLowerCase()} teen & young adult`)).toMatchObject({
      category: null,
      suggested: null,
    });
  });

  it("works out the category inside Young Adult for a book set there by hand", async () => {
    const b = await book("YA By Hand", `${G} Space Opera`);
    await setBookCategory(b.id, "Young Adult");
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Young Adult",
      categoryManual: true,
      subcategory: "Sci-fi",
    });
    // Switched off, a book set by hand stays.
    await setYoungAdultSplit(false);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Young Adult",
      subcategory: "Sci-fi",
    });
    await setBookCategory(b.id, "Horror");
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Horror",
      subcategory: null,
    });
  });
});

describe("the Categories page", () => {
  it("lists each genre and theme once with its book count and category", async () => {
    await book("One", `${G} Action & Adventure`, [`${G} Found Family`]);
    await book("Two", `${G} action & adventure`, [`${G} Dragons`]);
    await book("Three", `${G} Action & Adventure`);
    const { genres, themes } = await listCategoryLabels();
    const genre = genres.find((row) => row.key === `${G.toLowerCase()} action & adventure`);
    expect(genre).toMatchObject({ label: `${G} Action & Adventure`, books: 3, category: null, picked: false });
    expect(themes.find((row) => row.key === `${G.toLowerCase()} dragons`)).toMatchObject({ category: "Fantasy" });
    expect(themes.find((row) => row.key === `${G.toLowerCase()} found family`)).toMatchObject({ category: null });
  });

  it("moves every book with a genre when its pick changes, and back", async () => {
    const a = await book("Adventure A", `${G} Action & Adventure`);
    const b = await book("Adventure B", `${G} ACTION & ADVENTURE`, [`${G} Thriller`]);
    await refreshBookCategories([a.id, b.id]);
    expect(await categoryOf(a.id)).toBeNull();
    expect(await categoryOf(b.id)).toBe("Mystery");

    await setLabelCategory(`${G} Action & Adventure`, "Fantasy");
    expect(await categoryOf(a.id)).toBe("Fantasy");
    // Fantasy wins over Mystery in genre fiction only when the genre says
    // so: here the genre is the pick, so it does.
    expect(await categoryOf(b.id)).toBe("Fantasy");
    const { genres } = await listCategoryLabels();
    expect(genres.find((row) => row.key === `${G.toLowerCase()} action & adventure`)).toMatchObject({
      category: "Fantasy",
      picked: true,
    });

    await setLabelCategory(`${G} Thriller`, "none");
    await setLabelCategory(`${G} Action & Adventure`, "auto");
    expect(await categoryOf(a.id)).toBeNull();
    expect(await categoryOf(b.id)).toBeNull();
  });

  it("sets one book by hand and hands it back", async () => {
    const b = await book("Hand", `${G} Horror`);
    await refreshBookCategories([b.id]);
    await setBookCategory(b.id, "Classics");
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Classics",
      categoryManual: true,
    });
    // A genre pick doesn't move a book set by hand.
    await setLabelCategory(`${G} Horror`, "Art");
    expect(await categoryOf(b.id)).toBe("Classics");
    await setBookCategory(b.id, "none");
    expect(await categoryOf(b.id)).toBeNull();
    await setBookCategory(b.id, "auto");
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Art",
      categoryManual: false,
    });
    expect(await setBookCategory("no-such-book", "Art")).toEqual({ error: "That book can't be found." });
  });

  it("counts books in each category", async () => {
    const a = await book("Count A", `${G} Cookbooks`);
    const b = await book("Count B", `${G} Adult`);
    await refreshBookCategories([a.id, b.id]);
    const before = await countBooksByCategory();
    await setBookCategory(b.id, "Cooking");
    const after = await countBooksByCategory();
    expect(after.byCategory.get("Cooking")).toBe((before.byCategory.get("Cooking") ?? 0) + 1);
    expect(after.none).toBe(before.none - 1);
    expect(after.manual).toBe(before.manual + 1);
  });
});

describe("filtering the catalog by category", () => {
  it("finds books in a category, or with none yet", async () => {
    const a = await book("Filter Manga", `${G} Manga`);
    const b = await book("Filter Plain", `${G} Adult`);
    await refreshBookCategories([a.id, b.id]);
    const titles = async (category: string) =>
      (await searchCatalog({ query: `${PREFIX} Filter`, category, browseAll: true })).map((r) => r.title);
    expect(await titles("Manga")).toEqual([`${PREFIX} Filter Manga`]);
    expect(await titles(NO_CATEGORY)).toEqual([`${PREFIX} Filter Plain`]);
    expect(await countCatalog({ query: `${PREFIX} Filter`, category: "Manga", browseAll: true })).toBe(1);
  });
});

describe("the category upload", () => {
  it("reads an id and a category column", () => {
    expect(parseCategoryImportText("id,title\nx,y")).toEqual({
      error: "The first row needs an id column and a category column, as in the downloads from the Download lists page.",
    });
    expect(parseCategoryImportText("")).toEqual({ error: "Paste the rows or choose a file first." });
    expect(parseCategoryImportText("ID,Title,Category\na,T,Manga\n,,\nb,,")).toEqual({
      rows: [
        { line: 2, id: "a", category: "Manga" },
        { line: 4, id: "b", category: "" },
      ],
      ignoredColumns: ["Title"],
    });
  });

  it("changes nothing when a download comes back as it was", async () => {
    const a = await book("Round Trip A", `${G} Horror`);
    const b = await book("Round Trip B", `${G} Adult`);
    await refreshBookCategories([a.id, b.id]);
    const parsed = parseCategoryImportText(`id,category\n${a.id},Horror\n${b.id},\n`);
    if ("error" in parsed) throw new Error(parsed.error);
    const report = await runCategoryImport(parsed, { commit: true });
    expect(report.changed).toEqual([]);
    expect(report.unchanged).toBe(1);
    expect(report.blank).toBe(1);
    expect(await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({ categoryManual: false });
  });

  it("previews, then sets categories by hand, hands books back, and reports problems", async () => {
    const a = await book("Upload A", `${G} Horror`);
    const b = await book("Upload B", `${G} Horror`, [], { category: "Art", categoryManual: true });
    const c = await book("Upload C", `${G} Horror`, [], { category: "Business", categoryManual: true });
    await refreshBookCategories([a.id]);
    const text = [
      "id,category",
      `${a.id},sci-fi`,
      `${b.id},auto`,
      `${c.id},Business`,
      `${a.id},Art`,
      "missing-id,Art",
      `${b.id}x,Westerns`,
      `,Art`,
    ].join("\n");
    const parsed = parseCategoryImportText(text);
    if ("error" in parsed) throw new Error(parsed.error);

    const preview = await runCategoryImport(parsed, { commit: false });
    expect(preview.changed.map((ch) => [ch.id, ch.choice])).toEqual([
      [a.id, "Sci-fi"],
      [b.id, "auto"],
    ]);
    expect(preview.unchanged).toBe(1);
    expect(preview.repeated).toEqual([{ line: 5, id: a.id, firstLine: 2 }]);
    expect(preview.notFound).toEqual([{ line: 6, id: "missing-id" }]);
    expect(preview.errors.map((e) => e.line)).toEqual([7, 8]);
    expect(await categoryOf(a.id)).toBe("Horror");

    await runCategoryImport(parsed, { commit: true });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      category: "Sci-fi",
      categoryManual: true,
    });
    expect(await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      category: "Horror",
      categoryManual: false,
    });
  });
});
