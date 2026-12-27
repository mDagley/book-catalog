import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  authorSortKey,
  BOOKS_PER_PAGE,
  builtInDecor,
  DECOR_PIECES,
  decorTagMatches,
  DEFAULT_DECOR,
  getBookshelfDecor,
  layOutShelf,
  MIN_NAMED_SECTION,
  newSeed,
  normalizeDecor,
  parseDecorForm,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  pickDecor,
  saveBookshelfDecor,
  sectionsFor,
  sectionTags,
  seededRandom,
  SHELF_FINISHES,
  shelfHref,
  showWhere,
  sortShelfBooks,
  spineLabel,
  spineLook,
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

function custom(id: string, tags: string[]): ShelfDecor {
  return { id: `custom:${id}`, label: id, tags, image: `${id}.png` };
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
  it("looks the same every visit and stays in range", () => {
    const one = spineLook({ id: "ckabc123", title: "Moss'd in Space" });
    expect(spineLook({ id: "ckabc123", title: "Moss'd in Space" })).toEqual(one);
    for (let i = 0; i < 200; i++) {
      const look = spineLook({ id: `book-${i}`, title: "x".repeat(i) });
      expect(SPINE_TONES).toContain(look.tone);
      expect(look.heightPercent).toBeGreaterThanOrEqual(74);
      expect(look.heightPercent).toBeLessThanOrEqual(100);
      expect(look.width).toBeGreaterThanOrEqual(28);
      expect(look.width).toBeLessThanOrEqual(46);
    }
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

  it("builds links that drop defaults", () => {
    expect(shelfHref({ show: "all", sort: "author", page: 1 })).toBe("/bookshelf");
    expect(shelfHref({ show: "reading", sort: "title", page: 2, saved: "bookshelf-decor" })).toBe(
      "/bookshelf?show=reading&sort=title&page=2&saved=bookshelf-decor",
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
});
