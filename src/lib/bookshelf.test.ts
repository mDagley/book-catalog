import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  assignBookends,
  authorSortKey,
  bookendGroupParts,
  bookendPairKey,
  bookendRunLength,
  bookendSets,
  bookendSide,
  BOOKS_PER_PAGE,
  builtInDecor,
  DECOR_PIECES,
  decorTagMatches,
  decorTies,
  DEFAULT_DECOR,
  MIN_DECOR_REPEAT_BOOKS,
  tiedToBook,
  unmatchedTies,
  genreShelfName,
  getBookshelfDecor,
  groupBookends,
  itemWidth,
  layOutShelf,
  fillerDecor,
  MAX_FILLERS,
  sectionOfBooks,
  seriesMark,
  MAX_BOOKEND_RUN,
  MAX_PLAQUE_WIDTH,
  MIN_BOOKEND_SECTION,
  MIN_NAMED_SECTION,
  MIN_PLAQUE_WIDTH,
  newSeed,
  normalizeDecor,
  parseDecorForm,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  pickDecor,
  sameSeries,
  shelfSeriesKey,
  shelfSeriesSizes,
  stackSpots,
  saveBookshelfDecor,
  sectionsFor,
  sectionTags,
  seededRandom,
  SHELF_FINISHES,
  shelfHref,
  shelfUnits,
  showWhere,
  sortShelfBooks,
  spineLabel,
  spineLook,
  SHELF_COVER_ROOM,
  COVER_ASPECT,
  FLAT_LENGTH,
  MIN_SPINE_ASPECT,
  MAX_SPINE_ASPECT,
  bookShape,
  standingWidth,
  flatLength,
  plaqueMaxWidthCss,
  flatTitleLines,
  coverTitleSize,
  formatWhere,
  parseShelfFormat,
  shelfViewLabel,
  SPINE_TONES,
  STACK_MIN_SECTION,
  titleSortKey,
  type ShelfBook,
  type ShelfDecor,
  type ShelfItem,
  type ShelfLayoutOptions,
} from "@/lib/bookshelf";
import { hasDecorArt } from "@/components/BookshelfDecorArt";

function book(overrides: Partial<ShelfBook> & { id: string; title: string }): ShelfBook {
  return {
    author: null,
    readStatus: null,
    rating: null,
    seriesName: null,
    seriesPosition: null,
    genre: null,
    themes: [],
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

const BUILT_IN = DECOR_PIECES.map(builtInDecor);

function custom(id: string, tags: string[], label = id): ShelfDecor {
  return { id: `custom:${id}`, label, tags, image: `${id}.png` };
}

const OPTIONS: ShelfLayoutOptions = {
  sort: "author",
  seed: 1,
  page: 1,
  density: "some",
  labels: true,
  stacks: true,
};

function booksOf<T>(items: ShelfItem<T>[]): T[] {
  return items.flatMap((item) =>
    item.kind === "book" ? [item.book] : item.kind === "stack" ? item.books : [],
  );
}

describe("decor pieces", () => {
  it("has a drawing, a unique id and at least one tag for every piece", () => {
    const ids = DECOR_PIECES.map((piece) => piece.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const piece of DECOR_PIECES) {
      expect(hasDecorArt(piece.id)).toBe(true);
      expect(piece.tags.length).toBeGreaterThan(0);
      for (const tag of piece.tags) expect(tag).toBe(tag.toLowerCase());
    }
  });

  it("has plants, candles and treasures", () => {
    const kinds = new Set(DECOR_PIECES.map((piece) => piece.kind));
    expect(kinds).toEqual(new Set(["plant", "candle", "treasure"]));
  });

  it("offers dark wood, light wood and pastel floral finishes", () => {
    const ids = SHELF_FINISHES.map((finish) => finish.id);
    expect(ids).toEqual(expect.arrayContaining(["honey", "walnut", "birch", "floral"]));
  });
});

describe("normalizeDecor and parseDecorForm", () => {
  it("falls back to the defaults for unknown values", () => {
    expect(normalizeDecor({})).toEqual(DEFAULT_DECOR);
    const decor = normalizeDecor({
      finish: "neon",
      backdrop: "plaid",
      density: "tons",
      labels: "yes",
      stacks: 1,
      hiddenPieces: ["fern", "dragon", 3, "fern"],
      seed: 1.5,
    });
    expect(decor).toEqual({ ...DEFAULT_DECOR, hiddenPieces: ["fern"] });
  });

  it("keeps known values", () => {
    const decor = normalizeDecor({
      finish: "walnut",
      backdrop: "dark",
      density: "lots",
      labels: false,
      stacks: false,
      hiddenPieces: ["cat"],
      seed: 42,
    });
    expect(decor).toEqual({
      finish: "walnut",
      backdrop: "dark",
      density: "lots",
      labels: false,
      stacks: false,
      hiddenPieces: ["cat"],
      seed: 42,
    });
  });

  it("reads the Decorate form and keeps the pieces and seed it doesn't show", () => {
    const form = new FormData();
    form.set("finish", "floral");
    form.set("backdrop", "dark");
    form.set("density", "few");
    form.set("labels", "on");
    const current = { ...DEFAULT_DECOR, hiddenPieces: ["panda"], seed: 99 };
    expect(parseDecorForm(form, current)).toEqual({
      finish: "floral",
      backdrop: "dark",
      density: "few",
      labels: true,
      stacks: false,
      hiddenPieces: ["panda"],
      seed: 99,
    });
  });

  it("gives Shuffle a new seed in range", () => {
    expect(newSeed(5, () => 0.5)).not.toBe(5);
    const same = newSeed(1, () => 0);
    expect(same).not.toBe(1);
    for (let i = 0; i < 100; i++) {
      const seed = newSeed(1);
      expect(Number.isInteger(seed)).toBe(true);
      expect(seed).toBeGreaterThanOrEqual(1);
      expect(seed).toBeLessThanOrEqual(2_147_483_647);
    }
  });
});

describe("shelf sections", () => {
  it("gives each series or author with enough books a section, and runs the small groups together", () => {
    const books = [
      book({ id: "a1", title: "A1", author: "Ann Able" }),
      book({ id: "b1", title: "B1", author: "Bo Bell" }),
      book({ id: "s1", title: "S1", author: "Cy Cole", seriesName: "Empyrean", seriesPosition: 1 }),
      book({ id: "s2", title: "S2", author: "Cy Cole", seriesName: "empyrean ", seriesPosition: 2 }),
      book({ id: "s3", title: "S3", author: "Cy Cole", seriesName: "Empyrean", seriesPosition: 3 }),
      book({ id: "c1", title: "C1", author: "Cole, Cy" }),
      book({ id: "d1", title: "D1", author: "Dee Dunn" }),
      book({ id: "d2", title: "D2", author: "Dunn, Dee" }),
      book({ id: "d3", title: "D3", author: "Dee Dunn" }),
    ];
    const sections = sectionsFor(books, "author");
    expect(sections.map((s) => [s.name, s.books.map((b) => b.id)])).toEqual([
      [null, ["a1", "b1"]],
      ["Empyrean", ["s1", "s2", "s3"]],
      [null, ["c1"]],
      ["Dee Dunn", ["d1", "d2", "d3"]],
    ]);
    expect(MIN_NAMED_SECTION).toBe(3);
  });

  it("sections by genre, first letter or month added", () => {
    const books = [
      book({ id: "1", title: "The Apple", genre: "Fantasy", createdAt: new Date("2026-11-03T12:00:00Z") }),
      book({ id: "2", title: "Acorn", genre: "fantasy", createdAt: new Date("2026-11-20T12:00:00Z") }),
      book({ id: "3", title: "Ñandú", genre: null, createdAt: new Date("2026-12-01T12:00:00Z") }),
      book({ id: "4", title: "1984", genre: null, createdAt: new Date("2026-12-02T12:00:00Z") }),
    ];
    expect(sectionsFor(books, "genre").map((s) => [s.name, s.books.length])).toEqual([
      ["Fantasy", 2],
      ["No genre yet", 2],
    ]);
    expect(sectionsFor(books, "title").map((s) => s.name)).toEqual(["A", "N", "#"]);
    expect(sectionsFor(books, "added").map((s) => s.name)).toEqual(["November 2026", "December 2026"]);
  });

  it("arranges by the owner's categories, in her order, with books with none last", () => {
    const books = sortShelfBooks(
      [
        book({ id: "h1", title: "Dracula Two", author: "Bram Stoker", category: "Horror" }),
        book({ id: "n1", title: "No Category", author: "Ann Able", category: null }),
        book({ id: "m2", title: "Vol 2", author: "Rumiko Takahashi", category: "Manga", seriesName: "Ranma", seriesPosition: 2 }),
        book({ id: "f1", title: "Zed", author: "Zoe Zane", category: "Fantasy" }),
        book({ id: "m1", title: "Vol 1", author: "Rumiko Takahashi", category: "Manga", seriesName: "Ranma", seriesPosition: 1 }),
        book({ id: "f2", title: "Aardvark", author: "Abe Ames", category: "Fantasy" }),
      ],
      "category",
    );
    expect(books.map((b) => b.id)).toEqual(["f2", "f1", "h1", "m1", "m2", "n1"]);
    const sections = sectionsFor(books, "category");
    expect(sections.map((s) => [s.name, s.books.length])).toEqual([
      ["Fantasy", 2],
      ["Horror", 1],
      ["Manga", 2],
      ["No category yet", 1],
    ]);
    expect([...sectionTags(sections[0], "category")]).toContain("fantasy");
    // A piece tagged with a category's name, or the singular, finds that shelf.
    const mangaTags = sectionTags(sections[2], "category");
    expect(decorTagMatches("Manga", mangaTags)).toBe(true);
    expect(decorTagMatches("anime", mangaTags)).toBe(true);
    expect(decorTagMatches("Manga", sectionTags(sections[0], "category"))).toBe(false);
    expect(decorTagMatches("Graphic Novel", new Set(["graphic novels"]))).toBe(true);
    // In the author layout too.
    expect(
      decorTagMatches(
        "Manga",
        sectionTags({ key: "x", name: null, books: [book({ id: "m", title: "M", category: "Manga" })] }, "author"),
      ),
    ).toBe(true);
    expect(parseShelfSort("category")).toBe("category");
  });

  it("gives each category inside Young Adult its own plaque", () => {
    const books = sortShelfBooks(
      [
        book({ id: "ys", title: "S", author: "Ann Able", category: "Young Adult", subcategory: "Sci-fi" }),
        book({ id: "yn", title: "N", author: "Bo Bell", category: "Young Adult", subcategory: null }),
        book({ id: "yf", title: "F", author: "Cy Cole", category: "Young Adult", subcategory: "Fantasy" }),
        book({ id: "f", title: "Adult Fantasy", author: "Zed Zane", category: "Fantasy" }),
        book({ id: "c", title: "Kids", author: "Dee Dunn", category: "Children's" }),
      ],
      "category",
    );
    expect(sectionsFor(books, "category").map((s) => [s.name, s.books.map((b) => b.id)])).toEqual([
      ["Fantasy", ["f"]],
      ["Young Adult", ["yn"]],
      ["Young Adult · Fantasy", ["yf"]],
      ["Young Adult · Sci-fi", ["ys"]],
      ["Children's", ["c"]],
    ]);
    const tags = sectionTags(sectionsFor(books, "category")[2], "category");
    expect(decorTagMatches("fantasy", tags)).toBe(true);
    expect(decorTagMatches("young adult", tags)).toBe(true);
  });

  it("collects a section's genre and theme words", () => {
    const [section] = sectionsFor(
      [
        book({ id: "1", title: "A", genre: "Epic Fantasy", themes: ["Found family", " "] }),
        book({ id: "2", title: "B", genre: "Epic Fantasy", themes: ["dragons"] }),
      ],
      "genre",
    );
    expect(sectionTags(section, "genre")).toEqual(new Set(["epic fantasy", "found family", "dragons"]));
  });

  it("arranges each genre by author, then each series in order", () => {
    const sorted = sortShelfBooks(
      [
        book({ id: "s2", title: "Two", genre: "Fantasy / Epic", author: "Brandon Sanderson", seriesName: "Mistborn", seriesPosition: 2 }),
        book({ id: "x", title: "Standalone", genre: "Fantasy / Urban", author: "Brandon Sanderson" }),
        book({ id: "s1", title: "One", genre: "Fantasy", author: "Sanderson, Brandon", seriesName: "Mistborn", seriesPosition: 1 }),
        book({ id: "a", title: "A", genre: "Fantasy / Urban", author: "Ann Able" }),
      ],
      "genre",
    );
    expect(sorted.map((b) => b.id)).toEqual(["a", "x", "s1", "s2"]);
  });

  it("arranges by genre with books that have none last", () => {
    const sorted = sortShelfBooks(
      [
        book({ id: "n", title: "None", author: "Ann Able" }),
        book({ id: "r2", title: "R2", genre: "Romance", author: "Zed Zane" }),
        book({ id: "f", title: "F", genre: "Fantasy", author: "Mo Moss" }),
        book({ id: "r1", title: "R1", genre: "romance", author: "Al Adams" }),
      ],
      "genre",
    );
    expect(sorted.map((b) => b.id)).toEqual(["f", "r1", "r2", "n"]);
  });

  it("gives each top-level genre one section, with every path under it together (issue #130)", () => {
    expect(genreShelfName("Action & Adventure / Epic / Dragons & Mythical Creatures")).toBe("Action & Adventure");
    expect(genreShelfName("  Fantasy  ")).toBe("Fantasy");
    expect(genreShelfName("Sci-Fi/Fantasy")).toBe("Sci-Fi");
    expect(genreShelfName("/ Horror")).toBe("Horror");
    const books = sortShelfBooks(
      [
        book({ id: "e", title: "E", genre: "Action & Adventure / Epic / Dragons", author: "Al Adams" }),
        book({ id: "a", title: "A", genre: "Action & Adventure", author: "Zed Zane" }),
        book({ id: "r", title: "R", genre: "Action & Adventure Romance", author: "Bo Bell" }),
        book({ id: "d", title: "D", genre: "Action & Adventure / Death & Dying", author: "Cy Cole" }),
        book({ id: "f", title: "F", genre: "Fantasy", author: "Mo Moss" }),
        book({ id: "e2", title: "E2", genre: "Action & Adventure / epic / dragons", author: "Ann Able" }),
      ],
      "genre",
    );
    // Paths under one top level stand together, and within it the books go
    // by author (last name first), not by path.
    expect(books.map((b) => b.id)).toEqual(["e2", "e", "d", "a", "r", "f"]);
    expect(sectionsFor(books, "genre").map((s) => [s.name, s.books.map((b) => b.id)])).toEqual([
      ["Action & Adventure", ["e2", "e", "d", "a"]],
      ["Action & Adventure Romance", ["r"]],
      ["Fantasy", ["f"]],
    ]);
  });
});

describe("matching decor to sections", () => {
  it("matches the same word, an alias, or a whole word inside a longer tag", () => {
    expect(decorTagMatches("fantasy", new Set(["fantasy"]))).toBe(true);
    expect(decorTagMatches("Fantasy", new Set(["epic fantasy"]))).toBe(true);
    expect(decorTagMatches("spooky", new Set(["horror"]))).toBe(true);
    expect(decorTagMatches("space", new Set(["science fiction"]))).toBe(true);
    expect(decorTagMatches("witchy", new Set(["romantasy"]))).toBe(true);
    expect(decorTagMatches("fantasy", new Set(["romance"]))).toBe(false);
    expect(decorTagMatches("cat", new Set(["catholic history"]))).toBe(false);
    expect(decorTagMatches("", new Set(["fantasy"]))).toBe(false);
  });

  it("treats tags named like built-in object properties as plain words", () => {
    for (const tag of ["constructor", "__proto__", "toString", "hasOwnProperty"]) {
      expect(decorTagMatches(tag, new Set(["fantasy"]))).toBe(false);
      expect(decorTagMatches(tag, new Set([tag.toLowerCase()]))).toBe(true);
    }
    const odd = custom("odd", ["constructor", "__proto__"]);
    expect(pickDecor([odd], new Set(["horror"]), new Set(), () => 0)).toBe(odd);
  });

  it("picks a matching piece first, then a general one, preferring unused ones", () => {
    const spooky = custom("skull", ["spooky"]);
    const cozy = custom("blanket", ["cozy"]);
    const plain = custom("box", []);
    const beach = custom("shell", ["ocean"]);
    const pool = [beach, spooky, cozy, plain];
    const horror = new Set(["horror"]);
    const random = () => 0;
    expect(pickDecor(pool, horror, new Set(), random)).toBe(spooky);
    expect([cozy, plain]).toContain(pickDecor(pool, horror, new Set([spooky.id]), random));
    // Every fitting and general piece used: one repeats before the beach
    // piece, themed for other books, lands among the horror books.
    expect(pickDecor(pool, horror, new Set([spooky.id, cozy.id, plain.id]), random)).toBe(spooky);
    expect(pickDecor(pool, horror, new Set(pool.map((d) => d.id)), random)).toBe(spooky);
    expect(pickDecor([], horror, new Set(), random)).toBeNull();
  });

  it("uses pieces themed for other books only when nothing fits and nothing is general", () => {
    const beach = custom("shell", ["ocean"]);
    const space = custom("rocket", ["space"]);
    expect([beach, space]).toContain(pickDecor([beach, space], new Set(["horror"]), new Set(), Math.random));
    expect(pickDecor([beach, space, custom("box", [])], new Set(["horror"]), new Set(), () => 0)?.id).toBe("custom:box");
  });
});

describe("layOutShelf", () => {
  const authors = ["Ann Able", "Bo Bell", "Cy Cole", "Dee Dunn"];
  const shelf = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      book({ id: `b${String(i).padStart(3, "0")}`, title: `Book ${i}`, author: authors[Math.floor(i / 10) % 4] }),
    );

  it("keeps every book, in order, once", () => {
    const books = shelf(BOOKS_PER_PAGE);
    const items = layOutShelf(books, BUILT_IN, OPTIONS);
    expect(booksOf(items).map((b) => b.id)).toEqual(books.map((b) => b.id));
  });

  it("keeps each category in author, then series order through the whole layout", () => {
    const raw = [
      book({ id: "w2", title: "Words of Radiance", author: "Brandon Sanderson", category: "Fantasy", seriesName: "Stormlight", seriesPosition: 2 }),
      book({ id: "e", title: "Elantris", author: "Sanderson, Brandon", category: "Fantasy" }),
      book({ id: "h2", title: "Royal Assassin", author: "Robin Hobb", category: "Fantasy", seriesName: "Farseer", seriesPosition: 2 }),
      book({ id: "m1", title: "Mistborn", author: "Brandon Sanderson", category: "Fantasy", seriesName: "Mistborn", seriesPosition: 1 }),
      book({ id: "h1", title: "Assassin's Apprentice", author: "Robin Hobb", category: "Fantasy", seriesName: "Farseer", seriesPosition: 1 }),
      book({ id: "w1", title: "The Way of Kings", author: "Brandon Sanderson", category: "Fantasy", seriesName: "Stormlight", seriesPosition: 1 }),
      book({ id: "m2", title: "Well of Ascension", author: "Brandon Sanderson", category: "Fantasy", seriesName: "Mistborn", seriesPosition: 2 }),
      book({ id: "a", title: "Blood Song", author: "Anthony Ryan", category: "Fantasy" }),
      book({ id: "s", title: "Dune", author: "Frank Herbert", category: "Sci-fi" }),
    ];
    const expected = ["h1", "h2", "a", "e", "m1", "m2", "w1", "w2", "s"];
    expect(sortShelfBooks(raw, "category").map((b) => b.id)).toEqual(expected);
    // With a bookend pair too, so the bookend runs are laid out as well.
    const pool = [...BUILT_IN, custom("cat-l", ["bookend"], "Hand bookend left"), custom("cat-r", ["bookend"], "Hand bookend right")];
    let bookendsSeen = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const items = layOutShelf(sortShelfBooks(raw, "category"), pool, { ...OPTIONS, sort: "category", seed, density: "lots" });
      expect(booksOf(items).map((b) => b.id)).toEqual(expected);
      bookendsSeen += items.filter((item) => item.kind === "decor" && item.decor.id.startsWith("custom:cat-")).length;
    }
    expect(bookendsSeen).toBeGreaterThan(0);
  });

  it("never puts decor between two books of the same series", () => {
    // Two series by one author, then books in no series.
    const books = [
      ...Array.from({ length: 6 }, (_, i) =>
        book({ id: `o${i}`, title: `Orisha ${i}`, author: "Tomi Adeyemi", seriesName: "Legacy of Orïsha", seriesPosition: i + 1 }),
      ),
      ...Array.from({ length: 6 }, (_, i) =>
        book({ id: `s${i}`, title: `Siren ${i}`, author: "Tomi Adeyemi", seriesName: "The Siren", seriesPosition: i + 1 }),
      ),
      ...Array.from({ length: 6 }, (_, i) => book({ id: `x${i}`, title: `Loose ${i}`, author: "Tomi Adeyemi" })),
    ];
    let decorSeen = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const items = layOutShelf(books, BUILT_IN, { ...OPTIONS, density: "lots", seed, stacks: false });
      expect(booksOf(items).map((b) => b.id)).toEqual(books.map((b) => b.id));
      items.forEach((item, i) => {
        if (item.kind !== "decor") return;
        decorSeen++;
        const before = items[i - 1];
        const after = items[i + 1];
        if (before?.kind === "book" && after?.kind === "book") expect(sameSeries(before.book, after.book)).toBe(false);
      });
    }
    expect(decorSeen).toBeGreaterThan(0);
    // Same series and author, whatever the case; a different author or no
    // series is not the same series.
    const a = book({ id: "a", title: "A", author: "Tomi Adeyemi", seriesName: "Legacy of Orïsha" });
    expect(sameSeries(a, book({ id: "b", title: "B", author: "Tomi Adeyemi", seriesName: " legacy of orïsha" }))).toBe(true);
    expect(sameSeries(a, book({ id: "c", title: "C", author: "Someone Else", seriesName: "Legacy of Orïsha" }))).toBe(false);
    expect(sameSeries(a, book({ id: "d", title: "D", author: "Tomi Adeyemi" }))).toBe(false);
  });

  it("keeps decor out of a series that runs on into the next section", () => {
    // Arranged by when they were added, one series spans two months.
    const books = Array.from({ length: 8 }, (_, i) =>
      book({
        id: `m${i}`,
        title: `Moon ${i}`,
        author: "Ann Able",
        seriesName: "Moon Saga",
        seriesPosition: i + 1,
        createdAt: new Date(Date.UTC(2026, i < 4 ? 0 : 1, 10 + i)),
      }),
    );
    for (let seed = 1; seed <= 40; seed++) {
      const items = layOutShelf(books, BUILT_IN, { ...OPTIONS, sort: "added", density: "lots", seed, stacks: false });
      const things = items.filter((item) => item.kind !== "label");
      things.forEach((item, i) => {
        if (item.kind !== "decor") return;
        const before = things[i - 1];
        const after = things[i + 1];
        if (before?.kind === "book" && after?.kind === "book") expect(sameSeries(before.book, after.book)).toBe(false);
      });
    }
  });

  it("is the same for the same seed and changes with a new one", () => {
    const books = shelf(60);
    const a = layOutShelf(books, BUILT_IN, OPTIONS);
    expect(layOutShelf(books, [...BUILT_IN].reverse(), OPTIONS)).toEqual(a);
    expect(layOutShelf(books, BUILT_IN, { ...OPTIONS, seed: 2 })).not.toEqual(a);
  });

  it("starts each named section with its plaque, unless plaques are off", () => {
    const items = layOutShelf(shelf(40), BUILT_IN, OPTIONS);
    const labels = items.filter((item) => item.kind === "label");
    expect(labels.map((item) => item.kind === "label" && item.name)).toEqual(authors);
    expect(items[0].kind).toBe("label");
    expect(layOutShelf(shelf(40), BUILT_IN, { ...OPTIONS, labels: false }).some((i) => i.kind === "label")).toBe(
      false,
    );
  });

  it("lays two or three books flat in each longer section, never the first, unless stacks are off", () => {
    const items = layOutShelf(shelf(40), BUILT_IN, OPTIONS);
    const stacks = items.filter((item) => item.kind === "stack");
    expect(stacks).toHaveLength(4);
    for (const stack of stacks) {
      if (stack.kind !== "stack") continue;
      expect(stack.books.length).toBeGreaterThanOrEqual(2);
      expect(stack.books.length).toBeLessThanOrEqual(3);
      expect(Number(stack.books[0].id.slice(1)) % 10).not.toBe(0);
    }
    expect(layOutShelf(shelf(40), BUILT_IN, { ...OPTIONS, stacks: false }).some((i) => i.kind === "stack")).toBe(
      false,
    );
    const short = layOutShelf(shelf(STACK_MIN_SECTION - 1), BUILT_IN, OPTIONS);
    expect(short.some((i) => i.kind === "stack")).toBe(false);
  });

  it("lays a series flat only whole and only when it has two or three books (#164)", () => {
    const books = [
      book({ id: "a0", title: "Plaque neighbor", author: "Ann" }),
      book({ id: "a1", title: "Duo 1", author: "Ann", seriesName: "Duo" }),
      book({ id: "a2", title: "Duo 2", author: "Ann", seriesName: "Duo" }),
      book({ id: "a3", title: "Long 1", author: "Ann", seriesName: "Long" }),
      book({ id: "a4", title: "Long 2", author: "Ann", seriesName: "Long" }),
      book({ id: "a5", title: "Long 3", author: "Ann", seriesName: "Long" }),
      book({ id: "a6", title: "Long 4", author: "Ann", seriesName: "Long" }),
      book({ id: "a7", title: "Alone", author: "Ann" }),
      book({ id: "a8", title: "Also alone", author: "Ann" }),
    ];
    expect(stackSpots(books)).toEqual([
      { start: 1, size: 2 },
      { start: 7, size: 2 },
    ]);
    // A series with more books elsewhere (another page, or later in the
    // section) is not whole, so it doesn't lie flat.
    const duo = shelfSeriesKey(books[1]) as string;
    expect(stackSpots(books, new Map([...shelfSeriesSizes(books), [duo, 3]]))).toEqual([{ start: 7, size: 2 }]);
    const apart = [books[0], books[1], books[7], books[2], books[8]];
    expect(stackSpots(apart)).toEqual([]);
    // Over many seeds, every stack is books on their own or one whole series.
    const shelfBooks = Array.from({ length: 60 }, (_, i) =>
      book({
        id: `s${i}`,
        title: i % 7 < 4 ? `Steel Ball Run, Vol. ${i}` : `Standalone ${i}`,
        author: `Author ${Math.floor(i / 7)}`,
      }),
    );
    for (let seed = 1; seed <= 30; seed++) {
      const items = layOutShelf(shelfBooks, [], { ...OPTIONS, sort: "added", seed });
      for (const item of items) {
        if (item.kind !== "stack") continue;
        const keys = new Set(item.books.map((b) => shelfSeriesKey(b)));
        expect(keys.size).toBe(1);
        expect([...keys][0]).toBeNull();
      }
    }
  });

  it("scatters about one piece per handful of books, among the books", () => {
    const books = shelf(BOOKS_PER_PAGE);
    let total = 0;
    let inner = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const items = layOutShelf(books, BUILT_IN, { ...OPTIONS, seed });
      items.forEach((item, i) => {
        if (item.kind !== "decor") return;
        total++;
        const before = items[i - 1]?.kind;
        const after = items[i + 1]?.kind;
        if ((before === "book" || before === "stack") && (after === "book" || after === "stack")) inner++;
      });
    }
    // "some" is about one per 7 books: 120 / 7 = 17 a page on average.
    expect(total / 20).toBeGreaterThan(13);
    expect(total / 20).toBeLessThan(21);
    expect(inner / total).toBeGreaterThan(0.9);
    const lots = layOutShelf(books, BUILT_IN, { ...OPTIONS, density: "lots" }).filter((i) => i.kind === "decor");
    const few = layOutShelf(books, BUILT_IN, { ...OPTIONS, density: "few" }).filter((i) => i.kind === "decor");
    expect(lots.length).toBeGreaterThan(few.length);
  });

  it("shows no decor when the amount is none or no piece is on the shelf", () => {
    expect(layOutShelf(shelf(50), BUILT_IN, { ...OPTIONS, density: "none" }).some((i) => i.kind === "decor")).toBe(
      false,
    );
    expect(layOutShelf(shelf(50), [], OPTIONS).some((i) => i.kind === "decor")).toBe(false);
  });

  it("doesn't repeat a piece on a page until every piece is used", () => {
    const items = layOutShelf(shelf(BOOKS_PER_PAGE), BUILT_IN, { ...OPTIONS, density: "few" });
    const ids = items.flatMap((item) => (item.kind === "decor" ? [item.decor.id] : []));
    expect(ids.length).toBeLessThanOrEqual(BUILT_IN.length);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("puts themed decor in the sections it fits", () => {
    const fantasy = Array.from({ length: 30 }, (_, i) =>
      book({ id: `f${i}`, title: `F${i}`, author: "Fay Fern", genre: "Fantasy" }),
    );
    const horror = Array.from({ length: 30 }, (_, i) =>
      book({ id: `h${i}`, title: `H${i}`, author: "Hal Hunt", genre: "Horror" }),
    );
    const pool = [
      custom("dragon", ["fantasy"]),
      custom("wand", ["magic"]),
      custom("skull", ["spooky"]),
      custom("ghost", ["halloween", "spooky"]),
    ];
    for (let seed = 1; seed <= 10; seed++) {
      const items = layOutShelf([...fantasy, ...horror], pool, { ...OPTIONS, sort: "genre", density: "lots", seed });
      let section = "";
      for (const item of items) {
        if (item.kind === "label") section = item.name;
        if (item.kind !== "decor") continue;
        if (section === "Fantasy") expect(["custom:dragon", "custom:wand"]).toContain(item.decor.id);
        if (section === "Horror") expect(["custom:skull", "custom:ghost"]).toContain(item.decor.id);
      }
    }
  });

  it("gives a short shelf decor only sometimes, and never an empty shelf any", () => {
    expect(layOutShelf([], BUILT_IN, OPTIONS)).toEqual([]);
    const counts = Array.from({ length: 40 }, (_, seed) =>
      layOutShelf(shelf(3), BUILT_IN, { ...OPTIONS, seed: seed + 1 }).filter((i) => i.kind === "decor").length,
    );
    expect(Math.max(...counts)).toBeLessThanOrEqual(1);
    expect(counts.some((c) => c === 1)).toBe(true);
  });

  it("uses a seeded random that repeats", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const rolls = Array.from({ length: 5 }, () => a());
    expect(Array.from({ length: 5 }, () => b())).toEqual(rolls);
    for (const roll of rolls) {
      expect(roll).toBeGreaterThanOrEqual(0);
      expect(roll).toBeLessThan(1);
    }
  });
});

describe("bookends", () => {
  const authors = ["Ann Able", "Bo Bell", "Cy Cole", "Dee Dunn"];
  const shelf = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      book({ id: `b${String(i).padStart(3, "0")}`, title: `Book ${i}`, author: authors[Math.floor(i / 10) % 4] }),
    );
  const handLeft = custom("hand-l", ["bookend"], "Hand bookend left");
  const handRight = custom("hand-r", ["bookend"], "Hand bookend right");
  const trex = custom("trex", ["bookend", "dinosaurs"], "Bronze T-Rex skull bookend");
  const ampersand = custom("amp", ["bookend"], "Brass ampersand");

  // Each section's items between its plaques, as kinds and ids.
  function sectionRuns(items: ShelfItem<ShelfBook>[]): ShelfItem<ShelfBook>[][] {
    const runs: ShelfItem<ShelfBook>[][] = [];
    for (const item of items) {
      if (item.kind === "label") runs.push([]);
      else runs[runs.length - 1]?.push(item);
    }
    return runs;
  }

  it("tells a bookend and its side from its tags and name", () => {
    expect(bookendSide(handLeft)).toBe("left");
    expect(bookendSide(handRight)).toBe("right");
    expect(bookendSide(trex)).toBe("either");
    expect(bookendSide(ampersand)).toBe("either");
    expect(bookendSide(custom("owl", ["bookend-right"], "Owl"))).toBe("right");
    expect(bookendSide(custom("owl2", ["Left Bookend"], "Owl"))).toBe("left");
    expect(bookendSide(custom("owl3", ["book end"], "Owl_left"))).toBe("left");
    // No tag, but the name says bookend.
    expect(bookendSide(custom("cat", [], "Cat bookend (right)"))).toBe("right");
    // A side in a tag wins over the name.
    expect(bookendSide(custom("odd", ["bookend-left"], "Odd bookend right"))).toBe("left");
    // Both sides in a combined picture's name: either end.
    expect(bookendSide(custom("both", ["bookend"], "Left and right bookends"))).toBe("either");
    // Not bookends.
    expect(bookendSide(custom("fern", ["cozy"], "Fern on the left"))).toBeNull();
    expect(bookendSide(custom("bright", ["bright"], "Bright lamp"))).toBeNull();
    expect(bookendSide(builtInDecor(DECOR_PIECES[0]))).toBeNull();
  });

  it("pairs a left and right piece with the same name", () => {
    expect(bookendPairKey("Hand bookend left")).toBe("hand");
    expect(bookendPairKey("Hand bookend right")).toBe("hand");
    expect(bookendPairKey("hand_bookend-RIGHT")).toBe("hand");
    const owlLeft = custom("owl-l", ["bookend-left"], "Owl");
    const sets = bookendSets([trex, handRight, custom("fern", ["cozy"]), owlLeft, handLeft, ampersand]);
    expect(sets.map((set) => [set.left?.id ?? null, set.right?.id ?? null, set.either?.id ?? null])).toEqual([
      [null, null, "custom:amp"],
      ["custom:hand-l", "custom:hand-r", null],
      ["custom:owl-l", null, null],
      [null, null, "custom:trex"],
    ]);
    expect(sets.find((set) => set.either?.id === "custom:trex")?.tags).toEqual(["dinosaurs"]);
    // Two lefts and one right of one name: one pair and a lone left.
    const extra = custom("hand-l2", ["bookend"], "Hand bookend left");
    const handSets = bookendSets([handLeft, handRight, extra]);
    expect(handSets).toHaveLength(2);
    expect(handSets.filter((set) => set.left && set.right)).toHaveLength(1);
  });

  it("flanks a short run of books with a pair, right against the books, and never puts bookends in gaps", () => {
    const pool = [...DECOR_PIECES.map(builtInDecor), handLeft, handRight];
    for (let seed = 1; seed <= 20; seed++) {
      const items = layOutShelf(shelf(40), pool, { ...OPTIONS, density: "lots", seed });
      const runs = sectionRuns(items);
      const held = runs.filter((run) => run.some((item) => item.kind === "decor" && item.bookend));
      expect(held).toHaveLength(1);
      const run = held[0];
      // The pair opens the section and holds up its first few books: only
      // standing books between them, no decor or stacks (issue #130).
      const first = run[0];
      expect(first.kind === "decor" && first.bookend === "left" && first.decor.id).toBe("custom:hand-l");
      const rightAt = run.findIndex((item) => item.kind === "decor" && item.bookend === "right");
      const right = run[rightAt];
      expect(right.kind === "decor" && right.decor.id).toBe("custom:hand-r");
      const between = run.slice(1, rightAt);
      expect(between.length).toBeGreaterThanOrEqual(MIN_BOOKEND_SECTION);
      expect(between.length).toBeLessThanOrEqual(MAX_BOOKEND_RUN);
      expect(between.every((item) => item.kind === "book")).toBe(true);
      // The bookends and their books share one run.
      const runKeys = new Set([first, ...between, right].map((item) => (item.kind !== "label" && "run" in item ? item.run : null)));
      expect(runKeys.size).toBe(1);
      expect([...runKeys][0]).toBeTruthy();
      // The rest of the section follows, with no decor right after the pair.
      expect(run[rightAt + 1]?.kind).not.toBe("decor");
      // Bookends appear nowhere else.
      const bookendIds = items.flatMap((item) =>
        item.kind === "decor" && item.decor.id.startsWith("custom:hand") ? [item] : [],
      );
      expect(bookendIds).toHaveLength(2);
      expect(bookendIds.every((item) => item.kind === "decor" && item.bookend)).toBe(true);
      // The plaque still comes first.
      expect(items[items.indexOf(first) - 1].kind).toBe("label");
    }
  });

  it("ends a bookend run where an author or series gives way to the next", () => {
    const by = (author: string, n: number, series: string | null = null) =>
      Array.from({ length: n }, (_, i) => book({ id: `${author}${i}`, title: `${author}${i}`, author, seriesName: series }));
    expect(bookendRunLength(by("Ann Able", 3))).toBe(3);
    expect(bookendRunLength(by("Ann Able", 5))).toBe(5);
    // 4 by one author, then another: the run stops after the 4.
    expect(bookendRunLength([...by("Ann Able", 4), ...by("Bo Bell", 6)])).toBe(4);
    // A series of 6 then more: no end in reach keeps it whole, so the run
    // holds up the whole series (issue #171).
    expect(bookendRunLength([...by("Cy Cole", 6, "Empyrean"), ...by("Cy Cole", 2)])).toBe(6);
    // Two books then a change: too short, so the latest boundary from 5 down.
    expect(bookendRunLength([...by("Ann Able", 2), ...by("Bo Bell", 3), ...by("Cy Cole", 3)])).toBe(5);
  });
  describe("never parting a series (issue #171)", () => {
    const slayers = (n: number, tagged = true) =>
      Array.from({ length: n }, (_, i) =>
        book({
          id: `slayers${i + 1}`,
          title: `Slayers, Vol. ${i + 1}`,
          author: "Hajime Kanzaka",
          seriesName: tagged ? "Slayers" : null,
          seriesPosition: i + 1,
        }),
      );
    const others = (author: string, n: number) =>
      Array.from({ length: n }, (_, i) => book({ id: `${author}${i}`, title: `${author} ${i}`, author }));

    it("holds up a whole series rather than ending partway through it", () => {
      // Melissa's shelf: two books, then Slayers 1 to 8. A run of 3 to 5
      // would end inside Slayers, so the bookends hold up all 8 too.
      expect(bookendRunLength([...others("Ann Able", 2), ...slayers(8), ...others("Zed Zane", 4)])).toBe(10);
      // The same with the series field still blank on the volumes.
      expect(bookendRunLength([...others("Ann Able", 2), ...slayers(8, false), ...others("Zed Zane", 4)])).toBe(10);
      // A section that is just the series and more after it.
      expect(bookendRunLength([...slayers(8), ...others("Zed Zane", 4)])).toBe(8);
    });

    it("stops before a series too long to hold up whole, or holds up none", () => {
      expect(bookendRunLength([...others("Ann Able", 2), ...slayers(12)])).toBe(2);
      expect(bookendRunLength([...slayers(12), ...others("Zed Zane", 4)])).toBe(0);
      // A short section whose series runs on into the next one.
      const run = slayers(4);
      expect(bookendRunLength(run.slice(0, 3), run[3])).toBe(0);
      expect(bookendRunLength(run.slice(0, 3), others("Zed Zane", 1)[0])).toBe(3);
      // A short section whose last books run on into the next one: the
      // books before them.
      const long = slayers(6);
      expect(bookendRunLength([...others("Ann Able", 3), ...long.slice(0, 2)], long[2])).toBe(3);
    });

    it("never puts decor or a bookend between two books of one series", () => {
      const books = [...others("Ann Able", 2), ...slayers(8), ...others("Zed Zane", 12)];
      const plant = custom("plant", [], "Plant");
      let heldUp = 0;
      for (let seed = 1; seed <= 40; seed++) {
        const items = layOutShelf(books, [handLeft, handRight, plant], {
          ...OPTIONS,
          sort: "added",
          density: "lots",
          seed,
        });
        expect(booksOf(items).map((b) => b.id)).toEqual(books.map((b) => b.id));
        if (items.some((item) => item.kind === "decor" && item.bookend)) heldUp++;
        // The shelf as books and decor in order; a stack counts as its books.
        const things: { book: ShelfBook | null }[] = items.flatMap((item): { book: ShelfBook | null }[] =>
          item.kind === "book"
            ? [{ book: item.book }]
            : item.kind === "stack"
              ? item.books.map((b) => ({ book: b }))
              : item.kind === "decor"
                ? [{ book: null }]
                : [],
        );
        things.forEach((thing, i) => {
          if (thing.book) return;
          const before = things.slice(0, i).reverse().find((t) => t.book)?.book;
          const after = things.slice(i + 1).find((t) => t.book)?.book;
          if (before && after) expect(sameSeries(before, after)).toBe(false);
        });
      }
      expect(heldUp).toBeGreaterThan(0);
    });

    it("gives a section no bookends when its first book carries on a series", () => {
      const run = slayers(8);
      const sections = [
        { key: "a", name: "A", books: run.slice(0, 2) },
        { key: "b", name: "B", books: [...run.slice(2), ...others("Zed Zane", 3)] },
      ];
      const assigned = assignBookends(sections, bookendSets([handLeft, handRight]), "added", seededRandom(1));
      expect(assigned.has(1)).toBe(false);
    });
  });

  it("keeps every book, in order, with bookends on the shelf", () => {
    const books = shelf(BOOKS_PER_PAGE);
    const items = layOutShelf(books, [handLeft, handRight, trex, ampersand], OPTIONS);
    expect(booksOf(items).map((b) => b.id)).toEqual(books.map((b) => b.id));
  });

  it("stands a single bookend at one end of its run, and each set once a page", () => {
    const starts = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const items = layOutShelf(shelf(40), [ampersand], { ...OPTIONS, seed });
      const bookends = items.filter((item) => item.kind === "decor" && item.bookend);
      expect(bookends).toHaveLength(1);
      const item = bookends[0];
      if (item.kind !== "decor") continue;
      starts.add(item.bookend ?? "");
      const at = items.indexOf(item);
      if (item.bookend === "left") {
        // First thing of its section, books after it.
        expect(items[at - 1].kind).toBe("label");
        expect(items[at + 1].kind).toBe("book");
      } else {
        // Right after the section's first books.
        const before = items.slice(0, at).reverse();
        const books = before.findIndex((i) => i.kind !== "book");
        expect(books).toBeGreaterThanOrEqual(MIN_BOOKEND_SECTION);
        expect(before[books].kind).toBe("label");
      }
    }
    // Over many seeds it stands at both ends.
    expect(starts).toEqual(new Set(["left", "right"]));
    // Four sections, two sets: two sections held up, the others not.
    const items = layOutShelf(shelf(40), [handLeft, handRight, ampersand], OPTIONS);
    const held = sectionRuns(items).filter((run) => run.some((item) => item.kind === "decor" && item.bookend));
    expect(held).toHaveLength(2);
  });
  it("is the same for the same seed whatever order the pool came in", () => {
    const pool = [handLeft, handRight, trex, ampersand, ...DECOR_PIECES.map(builtInDecor)];
    const a = layOutShelf(shelf(60), pool, OPTIONS);
    expect(layOutShelf(shelf(60), [...pool].reverse(), OPTIONS)).toEqual(a);
  });

  it("sends a themed bookend to the books it fits", () => {
    const romance = Array.from({ length: 10 }, (_, i) =>
      book({ id: `r${i}`, title: `R${i}`, author: "Rae Rose", genre: "Romance" }),
    );
    const dinos = Array.from({ length: 10 }, (_, i) =>
      book({ id: `d${i}`, title: `D${i}`, author: "Dan Dino", genre: "Science fiction", themes: ["dinosaurs"] }),
    );
    for (let seed = 1; seed <= 10; seed++) {
      const items = layOutShelf([...romance, ...dinos], [trex, ampersand], { ...OPTIONS, sort: "genre", seed });
      let section = "";
      for (const item of items) {
        if (item.kind === "label") section = item.name;
        if (item.kind === "decor" && item.decor.id === "custom:trex") expect(section).toBe("Science fiction");
      }
    }
  });

  it("leaves short sections alone, and shows no bookends when the amount is none", () => {
    expect(layOutShelf(shelf(40), [handLeft, handRight], { ...OPTIONS, density: "none" })).toEqual(
      layOutShelf(shelf(40), [], { ...OPTIONS, density: "none" }),
    );
    const sections = [
      { key: "a", name: "A", books: shelf(MIN_BOOKEND_SECTION - 1) },
      { key: "b", name: "B", books: shelf(MIN_BOOKEND_SECTION) },
    ];
    for (let seed = 1; seed <= 10; seed++) {
      const assigned = assignBookends(sections, bookendSets([ampersand, handLeft, handRight]), "author", seededRandom(seed));
      expect([...assigned.keys()]).toEqual([1]);
    }
  });

  it("matches themed sets to the sections they fit as a whole", () => {
    const section = (key: string, themes: string[]) => ({
      key,
      name: key,
      books: Array.from({ length: 4 }, (_, i) => book({ id: `${key}${i}`, title: `${key}${i}`, themes })),
    });
    // Only the dinosaur set fits the dinosaur books; the set that fits both
    // must take the romance books, whatever order the seed tries them in.
    const sections = [section("dino", ["dinosaurs"]), section("love", ["romance"]), section("plain", [])];
    const dinoOnly = custom("dino-l", ["bookend-left", "dinosaurs"], "Rex left");
    const both = custom("both", ["bookend", "dinosaurs", "romance"], "Heart rex");
    for (let seed = 1; seed <= 30; seed++) {
      const assigned = assignBookends(sections, bookendSets([dinoOnly, both]), "author", seededRandom(seed));
      expect(assigned.get(0)?.left?.id).toBe("custom:dino-l");
      const love = assigned.get(1);
      expect(love?.left?.id ?? love?.right?.id).toBe("custom:both");
      expect(assigned.has(2)).toBe(false);
    }
  });

  it("keeps a bookend run together as one group, so a row break can't part it", () => {
    for (let seed = 1; seed <= 10; seed++) {
      const items = layOutShelf(shelf(40), [...DECOR_PIECES.map(builtInDecor), handLeft, handRight], {
        ...OPTIONS,
        density: "lots",
        seed,
      });
      const units = groupBookends(items);
      // Nothing lost or reordered.
      expect(units.flatMap((unit) => (unit.kind === "item" ? [unit.item] : unit.items))).toEqual(items);
      const groups = units.filter((unit) => unit.kind === "bookend-group");
      expect(groups).toHaveLength(1);
      const group = groups[0];
      if (group.kind !== "bookend-group") continue;
      const [first, ...rest] = group.items;
      const last = rest[rest.length - 1];
      expect(first.kind === "decor" && first.bookend).toBe("left");
      expect(last.kind === "decor" && last.bookend).toBe("right");
      expect(rest.slice(0, -1).every((item) => item.kind === "book")).toBe(true);
      // Other decor stands on its own.
      expect(
        units.some((unit) => unit.kind === "bookend-group" && unit.items.some((i) => i.kind === "decor" && !i.bookend)),
      ).toBe(false);
    }
    // A bookend with no run (built by hand) still joins the book beside it,
    // and a one-book run held from both sides is one group.
    const one = book({ id: "x", title: "X" });
    const units = groupBookends<ShelfBook>([
      { kind: "decor", key: "l", decor: handLeft, bookend: "left" },
      { kind: "book", book: one },
      { kind: "decor", key: "r", decor: handRight, bookend: "right" },
    ]);
    expect(units).toHaveLength(1);
    expect(units[0].kind === "bookend-group" && units[0].items).toHaveLength(3);
  });
  it("holds each bookend to the book beside it, so a wrap never leaves one alone at a row's end", () => {
    // Every part that can stand at the start or end of a row: a left bookend
    // must have a book after it inside the same part, a right bookend a book
    // before it.
    const check = (items: ShelfItem<ShelfBook>[]) => {
      const parts = bookendGroupParts(items);
      expect(parts.flatMap((part) => part.items)).toEqual(items);
      for (const part of parts) {
        part.items.forEach((item, i) => {
          if (item.kind !== "decor" || !item.bookend) return;
          expect(part.hold).not.toBeNull();
          const books = (from: number, to: number) =>
            part.items.slice(from, to).some((other) => other.kind === "book" || other.kind === "stack");
          if (item.bookend === "left") expect(books(i + 1, part.items.length)).toBe(true);
          else expect(books(0, i)).toBe(true);
        });
        // A loose part (books that may wrap) never holds a bookend.
        if (part.hold === null) expect(part.items.every((item) => item.kind !== "decor" || !item.bookend)).toBe(true);
      }
      return parts;
    };
    const either = custom("skull", ["bookend"], "Skull bookend");
    const onlyLeft = custom("cat-l", ["bookend-left"], "Cat bookend left");
    const onlyRight = custom("owl-r", ["bookend-right"], "Owl bookend right");
    for (const pool of [[handLeft, handRight], [either], [onlyLeft], [onlyRight], [handLeft, handRight, either, onlyLeft]]) {
      for (let seed = 1; seed <= 15; seed++) {
        for (const count of [3, 4, 5, 6, 9, 40]) {
          const items = layOutShelf(shelf(count), [...DECOR_PIECES.map(builtInDecor), ...pool], {
            ...OPTIONS,
            density: "lots",
            seed,
          });
          for (const unit of groupBookends(items)) {
            if (unit.kind === "bookend-group") check(unit.items);
          }
        }
      }
    }
    // A full run: the left bookend with the first book, the right bookend
    // with the last, the books between loose.
    const books = ["a", "b", "c", "d", "e"].map((id) => book({ id, title: id }));
    const run: ShelfItem<ShelfBook>[] = [
      { kind: "decor", key: "l", decor: handLeft, bookend: "left", run: "r" },
      ...books.map((b) => ({ kind: "book" as const, book: b, run: "r" })),
      { kind: "decor", key: "r", decor: handRight, bookend: "right", run: "r" },
    ];
    expect(check(run).map((part) => [part.hold, part.items.length])).toEqual([
      ["start", 2],
      [null, 3],
      ["end", 2],
    ]);
    // Two books: each bookend holds its own book, nothing loose.
    expect(check([run[0], run[1], run[2], run[6]]).map((part) => part.hold)).toEqual(["start", "end"]);
    // One book held from both sides: one piece.
    expect(check([run[0], run[1], run[6]]).map((part) => part.hold)).toEqual(["both"]);
    // Only one bookend.
    expect(check(run.slice(0, 6)).map((part) => part.hold)).toEqual(["start", null]);
    expect(check(run.slice(1)).map((part) => part.hold)).toEqual([null, "end"]);
    // A bookend with a flat stack beside it holds the stack.
    const stack: ShelfItem<ShelfBook> = { kind: "stack", key: "s", books: books.slice(0, 2) };
    expect(check([run[0], stack, run[6]]).map((part) => part.hold)).toEqual(["both"]);
  });
  it("never turns a book held up by bookends face out (Melissa, Dec 28)", () => {
    // Books with covers, so some would face out on their own.
    const books = Array.from({ length: 120 }, (_, i) =>
      book({ id: `f${String(i).padStart(3, "0")}`, title: `Face ${i}`, author: "Joe Abercrombie", coverImagePath: `c${i}.jpg` }),
    );
    expect(books.some((b) => bookShape(b).stance === "face")).toBe(true);
    let held = 0;
    for (let seed = 1; seed <= 30; seed++) {
      const items = layOutShelf(books, [handLeft, handRight], { ...OPTIONS, seed });
      for (const item of items) {
        if (item.kind !== "book" || item.run === undefined) continue;
        held++;
        expect(bookShape(item.book, true).stance).toBe("spine");
        expect(itemWidth(item)).toBe(standingWidth(item.book, true));
      }
    }
    expect(held).toBeGreaterThan(0);
    // A book that faces out on its own stands spine out when held, at its
    // spine's width.
    const faceOut = books.find((b) => bookShape(b).stance === "face");
    if (!faceOut) throw new Error("no face-out book");
    expect(bookShape(faceOut, true).stance).toBe("spine");
    expect(standingWidth(faceOut, true)).toBeLessThan(standingWidth(faceOut));
  });
  it("leaves a shelf with no bookends as it was", () => {
    const pool = DECOR_PIECES.map(builtInDecor);
    const items = layOutShelf(shelf(60), pool, OPTIONS);
    expect(items.some((item) => item.kind === "decor" && item.bookend)).toBe(false);
  });
});

describe("plaques on the board's front edge (issue #130)", () => {
  const shelf = (n: number) =>
    Array.from({ length: n }, (_, i) =>
      book({ id: `p${String(i).padStart(3, "0")}`, title: `Book ${i}`, author: ["Ann Able", "Bo Bell"][Math.floor(i / 10) % 2] }),
    );

  it("hangs each plaque on its section's first thing instead of standing it on the shelf", () => {
    const pool = [...DECOR_PIECES.map(builtInDecor), custom("l", ["bookend"], "Owl bookend left"), custom("r", ["bookend"], "Owl bookend right")];
    for (let seed = 1; seed <= 10; seed++) {
      const items = layOutShelf(shelf(40), pool, { ...OPTIONS, seed });
      const units = shelfUnits(items);
      // No plaque stands on the shelf as a thing of its own.
      const things = units.flatMap((unit) => (unit.kind === "item" ? [unit.item] : unit.items));
      expect(things.some((item) => item.kind === "label")).toBe(false);
      expect(things).toEqual(items.filter((item) => item.kind !== "label"));
      // Each plaque rides on the unit holding the thing right after it.
      const names = items.flatMap((item) => (item.kind === "label" ? [item.name] : []));
      expect(units.flatMap((unit) => (unit.label ? [unit.label.name] : []))).toEqual(names);
      items.forEach((item, i) => {
        if (item.kind !== "label") return;
        const next = items[i + 1];
        const unit = units.find((u) => (u.kind === "item" ? u.item === next : u.items.includes(next)));
        expect(unit?.label?.name).toBe(item.name);
      });
      for (const unit of units) {
        if (!unit.label) continue;
        expect(unit.label.maxWidth).toBeGreaterThanOrEqual(MIN_PLAQUE_WIDTH);
        expect(unit.label.maxWidth).toBeLessThanOrEqual(MAX_PLAQUE_WIDTH);
      }
    }
  });

  it("keeps a short section's plaque about as wide as its books", () => {
    const books = [
      book({ id: "a", title: "A", genre: "Horror" }),
      ...Array.from({ length: 20 }, (_, i) => book({ id: `f${i}`, title: `F${i}`, genre: "Fantasy / Epic" })),
    ];
    const units = shelfUnits(layOutShelf(books, [], { ...OPTIONS, sort: "genre", stacks: false }));
    const [horror, fantasy] = units.filter((unit) => unit.label).map((unit) => unit.label!);
    expect(fantasy.name).toBe("Fantasy");
    expect(fantasy.maxWidth).toBe(MAX_PLAQUE_WIDTH);
    expect(horror.name).toBe("Horror");
    // No wider than the one book it hangs under.
    expect(horror.maxWidth).toBeLessThan(standingWidth(books[0]));
  });

  it("never lets plaques of neighboring one-book sections overlap", () => {
    const genres = ["Art", "Biography", "Comics", "Drama", "Essays", "Fantasy"];
    const books = genres.map((genre, i) =>
      book({ id: `g${i}`, title: `A long title number ${i}`, genre: `${genre} / Something Longer` }),
    );
    const items = layOutShelf(books, [], { ...OPTIONS, sort: "genre", stacks: false });
    const units = shelfUnits(items);
    // Each plaque starts under its book, so it must end before the next book does.
    let x = 0;
    for (const unit of units) {
      if (unit.kind !== "item" || unit.item.kind !== "book") throw new Error("expected only books");
      const width = standingWidth(unit.item.book);
      expect(unit.label).toBeDefined();
      expect(unit.label!.maxWidth).toBeGreaterThanOrEqual(MIN_PLAQUE_WIDTH);
      expect(x + unit.label!.maxWidth).toBeLessThanOrEqual(x + width + 2);
      x += width + 2;
    }
  });

  it("sizes a plaque under a face-out book or a spine photo by the book's real width", () => {
    const faceOut = Array.from({ length: 200 }, (_, i) => book({ id: `f${i}`, title: "A", coverImagePath: "a.jpg" })).find(
      (b) => bookShape(b).stance === "face",
    )!;
    const books = [
      { ...faceOut, genre: "Horror" },
      book({ id: "p", title: "B", genre: "Mystery", spineImagePath: "p.webp", spineAspect: 0.12 }),
      book({ id: "c", title: "C", genre: "Westerns" }),
    ];
    const plaques = shelfUnits(layOutShelf(books, [], { ...OPTIONS, sort: "genre", stacks: false })).flatMap((unit) =>
      unit.label ? [unit.label] : [],
    );
    expect(plaques).toHaveLength(3);
    expect(plaques[0].maxWidth).toBeLessThan(standingWidth(books[0]));
    expect(plaques[0].maxWidth).toBeGreaterThan(70);
    expect(plaques[1].maxWidth).toBeLessThan(standingWidth(books[1]));
  });

  it("shrinks a plaque's cap with the row, as books shrink on a phone", () => {
    expect(plaqueMaxWidthCss(SHELF_COVER_ROOM)).toBe("calc(var(--shelf-cover) * 1)");
    expect(plaqueMaxWidthCss(74)).toBe("calc(var(--shelf-cover) * 0.5)");
  });

  it("has no plaques when plaques are off", () => {
    const units = shelfUnits(layOutShelf(shelf(30), [], { ...OPTIONS, labels: false }));
    expect(units.some((unit) => unit.label)).toBe(false);
  });
});

describe("sorting the shelf", () => {
  it("sorts authors by last name, handling 'Last, First' and co-authors", () => {
    expect(authorSortKey("Mary Shelley")).toBe("shelley mary");
    expect(authorSortKey("Shelley, Mary")).toBe("shelley mary");
    expect(authorSortKey("Neil Gaiman & Terry Pratchett")).toBe("gaiman neil");
    expect(authorSortKey(null)).toBe("\uffff");
  });

  it("gives equivalent ways of writing a name the same key", () => {
    expect(authorSortKey("Le Guin, Ursula K.")).toBe(authorSortKey("Ursula K. Le Guin"));
    expect(authorSortKey("Ursula K. Le Guin")).toBe("le guin ursula k.");
    expect(authorSortKey("John Smith, Jr.")).toBe(authorSortKey("John Smith Jr."));
    expect(authorSortKey("John Smith Jr.")).toBe("smith john jr.");
    expect(authorSortKey("John Smith, Jr., Ph.D.")).toBe("smith john jr. ph.d.");
    expect(authorSortKey("Neil Gaiman, Terry Pratchett")).toBe(authorSortKey("Neil Gaiman & Terry Pratchett"));
    expect(authorSortKey("Jimenez, Abby")).toBe("jimenez abby");
    expect(authorSortKey("Smith, Vanessa")).toBe("smith vanessa");
  });

  it("ignores a leading article in titles", () => {
    expect(titleSortKey("The Hobbit")).toBe("hobbit");
    expect(titleSortKey("An Ember in the Ashes")).toBe("ember in the ashes");
  });

  it("arranges by author, keeping each series in order, with no author last", () => {
    const sorted = sortShelfBooks(
      [
        book({ id: "1", title: "Zeta", author: null }),
        book({ id: "2", title: "Book Three", author: "Abby Jimenez", seriesName: "Part of Your World", seriesPosition: 3 }),
        book({ id: "3", title: "Alpha", author: "Ann Leckie" }),
        book({ id: "4", title: "Book One", author: "Abby Jimenez", seriesName: "Part of Your World", seriesPosition: 1 }),
        book({ id: "5", title: "Just for the Summer", author: "Abby Jimenez" }),
      ],
      "author",
    );
    expect(sorted.map((b) => b.id)).toEqual(["5", "4", "2", "3", "1"]);
  });

  it("keeps a series together and in order when its name is typed differently", () => {
    const sorted = sortShelfBooks(
      [
        book({ id: "3", title: "Third", author: "Tui T. Sutherland", seriesName: "wings of fire ", seriesPosition: 3 }),
        book({ id: "x", title: "Other", author: "Tui T. Sutherland", seriesName: "Wayside", seriesPosition: 1 }),
        book({ id: "1", title: "First", author: "Tui T. Sutherland", seriesName: "Wings of Fire", seriesPosition: 1 }),
        book({ id: "2", title: "Second", author: "Tui T. Sutherland", seriesName: "WINGS OF FIRE", seriesPosition: 2 }),
      ],
      "author",
    );
    expect(sorted.map((b) => b.id)).toEqual(["x", "1", "2", "3"]);
  });

  it("arranges by title or newest added", () => {
    const books = [
      book({ id: "a", title: "The Zebra", createdAt: new Date("2026-03-01") }),
      book({ id: "b", title: "Apple", createdAt: new Date("2026-01-01") }),
      book({ id: "c", title: "A Moon", createdAt: new Date("2026-02-01") }),
    ];
    expect(sortShelfBooks(books, "title").map((b) => b.id)).toEqual(["b", "c", "a"]);
    expect(sortShelfBooks(books, "added").map((b) => b.id)).toEqual(["a", "c", "b"]);
  });
});

describe("spines", () => {
  it("looks the same every visit, with books close in height", () => {
    const one = spineLook({ id: "ckabc123" });
    expect(spineLook({ id: "ckabc123" })).toEqual(one);
    for (let i = 0; i < 200; i++) {
      const look = spineLook({ id: `book-${i}` });
      expect(SPINE_TONES).toContain(look.tone);
      expect(look.heightPercent).toBeGreaterThanOrEqual(90);
      expect(look.heightPercent).toBeLessThanOrEqual(100);
    }
  });

  it("stands every book of a series at the same height (#164)", () => {
    const heights = new Set(
      Array.from({ length: 12 }, (_, i) =>
        spineLook({ id: `sbr-${i}`, title: `Steel Ball Run, Vol. ${i + 1}`, author: "Hirohiko Araki" }).heightPercent,
      ),
    );
    expect(heights.size).toBe(1);
    const named = new Set(
      Array.from({ length: 12 }, (_, i) =>
        spineLook({ id: `x-${i}`, title: `Book ${i}`, author: "A", seriesName: i % 2 ? "Skyward" : " skyward" })
          .heightPercent,
      ),
    );
    expect(named.size).toBe(1);
    // Books on their own still differ a little.
    const alone = new Set(
      Array.from({ length: 40 }, (_, i) => spineLook({ id: `one-${i}`, title: `Kindred ${i}x`, author: "B" }).heightPercent),
    );
    expect(alone.size).toBeGreaterThan(3);
  });

  it("reads a blank-series volume's series from its title (#164)", () => {
    expect(shelfSeriesKey({ title: "Steel Ball Run, Vol. 3", author: "Hirohiko Araki" })).toBe(
      shelfSeriesKey({ title: "Steel Ball Run Vol 12", author: "Araki, Hirohiko" }),
    );
    expect(shelfSeriesKey({ title: "JoJo's Bizarre Adventure: Part 7, Vol. 2", author: "A" })).not.toBe(
      shelfSeriesKey({ title: "JoJo's Bizarre Adventure: Part 5, Vol. 2", author: "A" }),
    );
    for (const title of ["Steel Ball Run, Vol. #3", "Steel Ball Run Volume #4", "Steel Ball Run Book #5", "Steel Ball Run #6"]) {
      expect(shelfSeriesKey({ title, author: "A" })).toBe(shelfSeriesKey({ title: "Steel Ball Run, Vol. 3", author: "A" }));
    }
    // A filled-in series field matches its blank-series siblings.
    expect(shelfSeriesKey({ title: "Steel Ball Run, Vol. 2", author: "A", seriesName: "Steel Ball Run" })).toBe(
      shelfSeriesKey({ title: "Steel Ball Run, Vol. 3", author: "A" }),
    );
    expect(seriesMark(book({ id: "v", title: "Steel Ball Run, Vol. 4", author: "A" }))).toBe(
      shelfSeriesKey({ title: "Steel Ball Run, Vol. 5", author: "A" }),
    );
    expect(shelfSeriesKey({ title: "Kindred", author: "Octavia E. Butler" })).toBeNull();
    expect(shelfSeriesKey({ title: "Vol. 1", author: "A" })).toBeNull();
    expect(shelfSeriesKey({ title: "Steel Ball Run, Vol. 1", author: "A" })).not.toBe(
      shelfSeriesKey({ title: "Steel Ball Run, Vol. 1", author: "B" }),
    );
  });

  it("stands books spine out, with only a few with covers facing out (#140)", () => {
    const books = Array.from({ length: 600 }, (_, i) => ({ id: `book-${i}`, title: "Kindred", coverImagePath: "c.jpg" }));
    const faceOut = books.filter((b) => bookShape(b).stance === "face").length;
    expect(faceOut).toBeGreaterThan(20);
    expect(faceOut).toBeLessThan(90);
    // A book with no cover picture never faces out.
    expect(books.some((b) => bookShape({ ...b, coverImagePath: null }).stance === "face")).toBe(false);
    // A face-out book is as wide as a paperback cover.
    const face = books.find((b) => bookShape(b).stance === "face")!;
    expect(bookShape(face).widthRatio).toBe(COVER_ASPECT);
  });

  it("widens a spine a column at a time so its whole title fits", () => {
    const shape = (title: string) => bookShape({ id: "x", title });
    expect(shape("Kindred")).toMatchObject({ stance: "spine", titleSize: "m", titleColumns: 1 });
    expect(shape("The Parable of the Sower")).toMatchObject({ titleSize: "m", titleColumns: 2 });
    expect(shape("The Long Way to a Small, Angry Planet")).toMatchObject({ titleSize: "m", titleColumns: 3 });
    const long = shape("The Complete Collected Chronicles of the Very Long Omnibus Edition, Book Two");
    expect(long).toMatchObject({ titleSize: "s", titleColumns: 4 });
    expect(shape("Kindred").widthRatio).toBeLessThan(shape("The Parable of the Sower").widthRatio);
    // Even the widest spine is narrower than a face-out cover.
    expect(long.widthRatio).toBeLessThan(COVER_ASPECT);
  });

  it("draws a spine photo at its own shape, and never faces it out", () => {
    const photo = (spineAspect: number) =>
      bookShape({ id: "x", title: "Kindred", coverImagePath: "c.jpg", spineImagePath: "s.webp", spineAspect });
    expect(photo(0.14)).toMatchObject({ stance: "spine", widthRatio: 0.14 });
    // A thin trade paperback's spine (issue #173): the book stands as thin as
    // its photo, so the photo isn't stretched across a wider book and cut off
    // at the top and bottom.
    expect(photo(0.07).widthRatio).toBe(0.07);
    // A thick one stands as wide as its photo.
    expect(photo(0.6).widthRatio).toBe(0.6);
    // Only a broken saved shape is held in range.
    expect(photo(0.001).widthRatio).toBe(MIN_SPINE_ASPECT);
    expect(photo(5).widthRatio).toBe(MAX_SPINE_ASPECT);
  });

  it("keeps a spine photo's shape when its book lies flat", () => {
    const photo = (spineAspect: number) =>
      bookShape({ id: "x", title: "Kindred", spineImagePath: "s.webp", spineAspect });
    // The photo runs FLAT_LENGTH of the book's height, so the flat book is
    // that share as thick as the photo is wide.
    expect(photo(0.07).flatThickness / FLAT_LENGTH).toBeCloseTo(0.07);
    expect(photo(0.2).flatThickness / FLAT_LENGTH).toBeCloseTo(0.2);
    // A very thick one still fits three to a stack.
    expect(3 * photo(0.9).flatThickness).toBeLessThan(1);
  });

  it("lays a flat book as thick as its spine, never so thick a stack won't fit", () => {
    const thin = { id: "x", title: "Kindred" };
    const thick = { id: "x", title: "The Complete Collected Chronicles of the Very Long Omnibus Edition, Book Two" };
    expect(bookShape(thin).flatThickness).toBeCloseTo(bookShape(thin).widthRatio);
    expect(bookShape(thick).flatThickness).toBeLessThanOrEqual(0.3);
    // Three books lying flat fit in the room on a row.
    expect(3 * bookShape(thick).flatThickness).toBeLessThan(1);
    expect(flatTitleLines(thin)).toBe(2);
    expect(flatTitleLines(thick)).toBe(3);
    // Nearly as long as the book is tall.
    expect(flatLength(thin)).toBe(Math.round((SHELF_COVER_ROOM * spineLook(thin).heightPercent * FLAT_LENGTH) / 100));
  });

  it("sizes a plain cover's title so even a long one fits whole", () => {
    expect(coverTitleSize("Circe")).toBe("s");
    // A long word gets a smaller size so it never breaks mid-word.
    expect(coverTitleSize("Piranesi")).toBe("m");
    expect(coverTitleSize("The Dungeon Anarchist's Cookbook")).toBe("l");
    expect(coverTitleSize("The House in the Cerulean Sea")).toBe("m");
    expect(coverTitleSize("The Seven Husbands of Evelyn Hugo: A Novel, Book One")).toBe("l");
    expect(
      coverTitleSize("The Unlikely Pilgrimage of Harold Fry and the Very Long Subtitle That Never Seems to End"),
    ).toBe("xl");
    expect(coverTitleSize(`${"An Omnibus Edition ".repeat(6)}`)).toBe("xxl");
  });

  it("names a spine with title, author and reading now", () => {
    expect(spineLabel({ title: "Circe", author: "Madeline Miller", readStatus: "READING" })).toBe(
      "Circe by Madeline Miller, reading now",
    );
    expect(spineLabel({ title: "Circe", author: null, readStatus: "READ" })).toBe("Circe");
  });
});

describe("shelf view params", () => {
  it("parses show, sort and page with safe defaults", () => {
    expect(parseShelfShow("favorites")).toBe("favorites");
    expect(parseShelfShow("everything")).toBe("all");
    expect(parseShelfSort(["title", "author"])).toBe("title");
    expect(parseShelfSort(undefined)).toBe("author");
    expect(parseShelfPage("3")).toBe(3);
    expect(parseShelfPage("-1")).toBe(1);
    expect(parseShelfPage("abc")).toBe(1);
  });

  it("parses the format with Any format as the default", () => {
    expect(parseShelfFormat("audiobook")).toBe("audiobook");
    expect(parseShelfFormat(["mass_market", "ebook"])).toBe("mass_market");
    expect(parseShelfFormat("vinyl")).toBe("any");
    expect(parseShelfFormat(undefined)).toBe("any");
  });

  it("names the view with its format", () => {
    expect(shelfViewLabel("all", "any")).toBe("All books");
    expect(shelfViewLabel("read", "any")).toBe("Read");
    expect(shelfViewLabel("all", "hardcover")).toBe("All books with a hardcover copy");
    expect(shelfViewLabel("read", "audiobook")).toBe("Read, with an audiobook copy");
  });

  it("builds links that drop defaults", () => {
    expect(shelfHref({ show: "all", sort: "author", page: 1 })).toBe("/bookshelf");
    expect(shelfHref({ show: "reading", sort: "title", page: 2, saved: "bookshelf-decor" })).toBe(
      "/bookshelf?show=reading&sort=title&page=2&saved=bookshelf-decor",
    );
    expect(shelfHref({ show: "all", format: "any", sort: "author", page: 1 })).toBe("/bookshelf");
    expect(shelfHref({ show: "read", format: "ebook", sort: "genre", page: 3 })).toBe(
      "/bookshelf?show=read&format=ebook&sort=genre&page=3",
    );
  });
});

describe("saving decor and filtering books (database)", () => {
  const PREFIX = "Bookshelf107 ";

  afterEach(async () => {
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
    await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  });

  it("returns the default decor before anything is saved", async () => {
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
    expect(await getBookshelfDecor()).toEqual(DEFAULT_DECOR);
  });

  it("saves the look and reads it back, cleaned", async () => {
    await saveBookshelfDecor({
      finish: "walnut",
      backdrop: "dark",
      density: "lots",
      labels: false,
      stacks: true,
      hiddenPieces: ["cat", "nonsense"],
      seed: 1234,
    });
    expect(await getBookshelfDecor()).toEqual({
      finish: "walnut",
      backdrop: "dark",
      density: "lots",
      labels: false,
      stacks: true,
      hiddenPieces: ["cat"],
      seed: 1234,
    });

    await saveBookshelfDecor({ ...DEFAULT_DECOR, finish: "floral" });
    expect((await getBookshelfDecor()).finish).toBe("floral");
    expect(await prisma.bookshelfDecor.count()).toBe(1);
  });

  it("filters books for each Show choice", async () => {
    await prisma.book.createMany({
      data: [
        { title: `${PREFIX}Reading`, readStatus: "READING" },
        { title: `${PREFIX}Read loved`, readStatus: "READ", rating: 5 },
        { title: `${PREFIX}Read fine`, readStatus: "READ", rating: 3.5 },
        { title: `${PREFIX}To read`, readStatus: "TO_READ" },
        { title: `${PREFIX}No status` },
        { title: `${PREFIX}DNF`, readStatus: "DID_NOT_FINISH" },
      ],
    });
    const titles = async (show: Parameters<typeof showWhere>[0]) =>
      (
        await prisma.book.findMany({
          where: { AND: [showWhere(show), { title: { startsWith: PREFIX } }] },
          orderBy: { title: "asc" },
        })
      ).map((b) => b.title.slice(PREFIX.length));

    expect(await titles("all")).toHaveLength(6);
    expect(await titles("reading")).toEqual(["Reading"]);
    expect(await titles("read")).toEqual(["Read fine", "Read loved"]);
    expect(await titles("unread")).toEqual(["No status", "To read"]);
    expect(await titles("favorites")).toEqual(["Read loved"]);
  });

  it("filters books for each Format choice, showing a book when any copy matches", async () => {
    const make = (title: string) => prisma.book.create({ data: { title: `${PREFIX}${title}` } });
    const hardcover = await make("Hardcover");
    const paperbackAudio = await make("Paperback and audio");
    const massMarket = await make("Mass market");
    const otherPrint = await make("Other print");
    const ebook = await make("Ebook");
    await make("No copies");
    await prisma.physicalCopy.createMany({
      data: [
        { bookId: hardcover.id, format: "HARDCOVER" },
        { bookId: paperbackAudio.id, format: "PAPERBACK" },
        { bookId: massMarket.id, format: "MASS_MARKET" },
        { bookId: otherPrint.id, format: "OTHER" },
      ],
    });
    await prisma.audiobookCopy.create({ data: { bookId: paperbackAudio.id, absItemId: `${PREFIX}abs-audio` } });
    await prisma.ebookCopy.create({ data: { bookId: ebook.id, absItemId: `${PREFIX}abs-ebook` } });

    const titles = async (format: Parameters<typeof formatWhere>[0], show: Parameters<typeof showWhere>[0] = "all") =>
      (
        await prisma.book.findMany({
          where: { AND: [showWhere(show), formatWhere(format), { title: { startsWith: PREFIX } }] },
          orderBy: { title: "asc" },
        })
      ).map((b) => b.title.slice(PREFIX.length));

    try {
      expect(await titles("any")).toHaveLength(6);
      expect(await titles("print")).toEqual(["Hardcover", "Mass market", "Other print", "Paperback and audio"]);
      expect(await titles("hardcover")).toEqual(["Hardcover"]);
      expect(await titles("paperback")).toEqual(["Paperback and audio"]);
      expect(await titles("mass_market")).toEqual(["Mass market"]);
      expect(await titles("ebook")).toEqual(["Ebook"]);
      expect(await titles("audiobook")).toEqual(["Paperback and audio"]);

      await prisma.book.update({ where: { id: paperbackAudio.id }, data: { readStatus: "READ" } });
      expect(await titles("audiobook", "read")).toEqual(["Paperback and audio"]);
      expect(await titles("hardcover", "read")).toEqual([]);
    } finally {
      const bookIds = { bookId: { in: [hardcover.id, paperbackAudio.id, massMarket.id, otherPrint.id, ebook.id] } };
      await prisma.physicalCopy.deleteMany({ where: bookIds });
      await prisma.audiobookCopy.deleteMany({ where: bookIds });
      await prisma.ebookCopy.deleteMany({ where: bookIds });
    }
  });
});

describe("decor tied to books (Goes with)", () => {
  const shelf = (n: number) =>
    Array.from({ length: n }, (_, i) => book({ id: `b${String(i).padStart(3, "0")}`, title: `Book ${i}`, author: `Writer ${Math.floor(i / 10)}` }));
  const sanderson = (id: string, title: string, seriesName: string | null) =>
    book({ id, title, author: "Sanderson, Brandon", seriesName, genre: "Fantasy" });
  const skyward = [
    sanderson("sk1", "Skyward", "Skyward"),
    sanderson("sk2", "Starsight", "Skyward"),
    sanderson("sk3", "Cytonic", "Skyward"),
    sanderson("sk4", "Defiant", "Skyward"),
  ];
  const others = Array.from({ length: 40 }, (_, i) =>
    book({ id: `o${String(i).padStart(2, "0")}`, title: `Other ${i}`, author: `Author ${i % 8}`, genre: "Fantasy" }),
  );

  it("reads series, author, category and book ties from tags", () => {
    expect(decorTies(["fantasy", "cozy"])).toBeNull();
    const ties = decorTies(["series: The Skyward Series", "author: Brandon Sanderson", "category: Sci-fi", "book:Starsight"]);
    expect(ties).toEqual({
      series: ["skyward"],
      authors: [authorSortKey("Brandon Sanderson")],
      categories: ["sci-fi"],
      books: ["starsight"],
    });
  });

  it("matches a tied book by series, any author, category or title", () => {
    const series = decorTies(["series: skyward"])!;
    expect(tiedToBook(series, skyward[0])).toBe(true);
    expect(tiedToBook(series, sanderson("sf", "Sunreach", "Skyward Flight"))).toBe(true);
    expect(tiedToBook(series, sanderson("mb", "Mistborn", "Mistborn"))).toBe(false);
    const author = decorTies(["author: Brandon Sanderson"])!;
    expect(tiedToBook(author, book({ id: "x", title: "X", author: "Brandon Sanderson & Janci Patterson" }))).toBe(true);
    expect(tiedToBook(author, book({ id: "y", title: "Y", author: "Robert Jordan" }))).toBe(false);
    const category = decorTies(["category: fantasy"])!;
    expect(tiedToBook(category, book({ id: "c", title: "C", category: "Fantasy" }))).toBe(true);
    expect(tiedToBook(category, book({ id: "d", title: "D", category: "Horror" }))).toBe(false);
    // A YA fantasy counts for Fantasy and for Young Adult.
    const yaFantasy = book({ id: "y", title: "Y", category: "Young Adult", subcategory: "Fantasy" });
    expect(tiedToBook(category, yaFantasy)).toBe(true);
    expect(tiedToBook(decorTies(["category: young adult"])!, yaFantasy)).toBe(true);
    expect(tiedToBook(decorTies(["category: horror"])!, yaFantasy)).toBe(false);
    const title = decorTies(["book: Way of Kings"])!;
    expect(tiedToBook(title, book({ id: "w", title: "The Way of Kings" }))).toBe(true);
    expect(tiedToBook(title, book({ id: "v", title: "Words of Radiance" }))).toBe(false);
    expect(unmatchedTies(["series: Skyard", "series: Skyward", "cozy"], skyward)).toEqual(["series: Skyard"]);
  });

  it("puts a tied piece only right beside its books, once a page", () => {
    const ship = custom("ship", ["series: Skyward"]);
    const pool = [ship, custom("fern", []), custom("candle", ["cozy"])];
    const books = [...others.slice(0, 20), ...skyward, ...others.slice(20)];
    for (let seed = 1; seed <= 30; seed++) {
      const items = layOutShelf(books, pool, { ...OPTIONS, sort: "author", density: "some", seed, stacks: false });
      const at = items.flatMap((item, i) => (item.kind === "decor" && item.decor.id === ship.id ? [i] : []));
      expect(at.length).toBe(1);
      const near = [items[at[0] - 1], items[at[0] + 1]];
      expect(near.some((item) => item?.kind === "book" && item.book.seriesName === "Skyward")).toBe(true);
    }
  });

  it("never uses a tied piece as filler when its books aren't on the page", () => {
    const ship = custom("ship", ["series: Skyward", "space"]);
    for (let seed = 1; seed <= 30; seed++) {
      const items = layOutShelf(others, [ship], { ...OPTIONS, density: "lots", seed });
      expect(items.some((item) => item.kind === "decor")).toBe(false);
    }
  });

  it("keeps tied bookends with their books and never anywhere else", () => {
    const left = custom("ship-l", ["bookend", "series: Skyward"], "Ship bookend left");
    const right = custom("ship-r", ["bookend", "series: Skyward"], "Ship bookend right");
    const sets = bookendSets([left, right]);
    const sections = [
      { key: "a", name: "A", books: others.slice(0, 6) },
      { key: "b", name: "B", books: skyward },
    ];
    for (let seed = 1; seed <= 20; seed++) {
      const assigned = assignBookends(sections, sets, "author", seededRandom(seed));
      expect([...assigned.keys()]).toEqual([1]);
      expect(assignBookends([sections[0]], sets, "author", seededRandom(seed)).size).toBe(0);
    }
  });

  it("doesn't show two copies of one piece on nearby rows", () => {
    // The ship uploaded twice: two pieces with one name.
    const pool = [custom("ship-a", [], "Ship"), custom("ship-b", [], "ship")];
    for (let seed = 1; seed <= 30; seed++) {
      const items = layOutShelf(shelf(BOOKS_PER_PAGE), pool, { ...OPTIONS, density: "lots", seed });
      let books = 0;
      let last = -Infinity;
      for (const item of items) {
        if (item.kind === "book") books++;
        if (item.kind === "stack") books += item.books.length;
        if (item.kind !== "decor") continue;
        expect(books - last).toBeGreaterThanOrEqual(MIN_DECOR_REPEAT_BOOKS);
        last = books;
      }
    }
  });
});

describe("spare decor for gaps (Melissa, Dec 28)", () => {
  const books = [
    ...Array.from({ length: 6 }, (_, i) =>
      book({ id: `s${i}`, title: `Skyward ${i}`, author: "Brandon Sanderson", seriesName: "Skyward", genre: "Science Fiction" }),
    ),
    ...Array.from({ length: 6 }, (_, i) => book({ id: `d${i}`, title: `Dino ${i}`, author: "Cy Cole", genre: "Dinosaurs" })),
  ];
  const ship = custom("ship", ["series: Skyward"], "Ship");
  const kraken = custom("kraken", ["series: Kraken Tales"], "Kraken");
  const plant = custom("plant", [], "Plant");
  const rex = custom("rex", ["dinosaurs"], "Rex skull");
  const hearts = custom("hearts", ["romance"], "Hearts");
  const hand = custom("hand-l", ["bookend"], "Hand bookend left");
  const layout = (pool: ShelfDecor[]) => layOutShelf(books, pool, { ...OPTIONS, density: "none" });

  it("offers regular pieces that suit the page, each once, never a bookend", () => {
    const pool = [ship, kraken, plant, rex, hearts, hand, custom("plant2", [], "plant")];
    const fillers = fillerDecor(books, pool, [], { sort: "author", density: "some" });
    const ids = fillers.map((f) => f.decor.id);
    expect(ids).toContain("custom:ship");
    expect(ids).toContain("custom:plant");
    expect(ids).toContain("custom:rex");
    // Tied to books not on the page, themed for books not on the page, a
    // bookend, and a second copy of the plant.
    expect(ids).not.toContain("custom:kraken");
    expect(ids).not.toContain("custom:hearts");
    expect(ids).not.toContain("custom:hand-l");
    expect(ids.filter((id) => id.startsWith("custom:plant"))).toHaveLength(1);
    const shipFiller = fillers.find((f) => f.decor.id === "custom:ship");
    expect(shipFiller?.books).toEqual(books.slice(0, 6).map((b) => b.id));
    expect(fillers.find((f) => f.decor.id === "custom:plant")).toMatchObject({ sections: [], general: true });
    const sectionOf = sectionOfBooks(books, "author");
    expect(fillers.find((f) => f.decor.id === "custom:rex")).toMatchObject({ sections: [sectionOf.get("d0")], general: false });
    // A themed piece tagged cozy too keeps both.
    const lantern = custom("lantern", ["dinosaurs", "cozy"], "Lantern");
    expect(fillerDecor(books, [lantern], [], { sort: "author", density: "some" })[0]).toMatchObject({
      sections: [sectionOf.get("d0")],
      general: true,
    });
  });

  it("puts pieces not on the page first, offers at most MAX_FILLERS, and none with decor off", () => {
    const many = Array.from({ length: MAX_FILLERS + 4 }, (_, i) => custom(`p${String(i).padStart(2, "0")}`, [], `Piece ${i}`));
    const shownItems = layout([]).concat([{ kind: "decor", key: "x", decor: many[0] }]);
    const fillers = fillerDecor(books, many, shownItems, { sort: "author", density: "some" });
    expect(fillers).toHaveLength(MAX_FILLERS);
    expect(fillers[0].decor.id).not.toBe(many[0].id);
    expect(fillerDecor(books, many, [], { sort: "author", density: "none" })).toEqual([]);
  });

  it("doesn't offer a piece tied to books again once it's on the page", () => {
    const shown = [{ kind: "decor" as const, key: "x", decor: ship }];
    expect(fillerDecor(books, [ship, plant], shown, { sort: "author", density: "some" }).map((f) => f.decor.id)).toEqual([
      "custom:plant",
    ]);
  });

  it("marks books of one series alike, so a filler never splits a series", () => {
    expect(seriesMark(books[0])).toBe(seriesMark(books[1]));
    expect(seriesMark(books[0])).not.toBe(
      seriesMark(book({ id: "o", title: "O", author: "Someone Else", seriesName: "Skyward" })),
    );
    expect(seriesMark(books[6])).toBeUndefined();
  });
});
