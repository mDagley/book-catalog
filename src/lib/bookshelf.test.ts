import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  authorSortKey,
  BOOKS_PER_PAGE,
  BOOKS_PER_SPOT,
  DECOR_PIECES,
  DEFAULT_DECOR,
  DEFAULT_SPOTS,
  getBookshelfDecor,
  layOutShelf,
  normalizeDecor,
  normalizeSpots,
  parseDecorForm,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  saveBookshelfDecor,
  shelfHref,
  showWhere,
  shuffledDecor,
  sortShelfBooks,
  spineLabel,
  spineLook,
  SPINE_TONES,
  SPOT_COUNT,
  spotFieldName,
  spotLabel,
  titleSortKey,
  type ShelfBook,
} from "@/lib/bookshelf";
import { hasDecorArt } from "@/components/BookshelfDecorArt";

function book(overrides: Partial<ShelfBook> & { id: string; title: string }): ShelfBook {
  return {
    author: null,
    readStatus: null,
    rating: null,
    seriesName: null,
    seriesPosition: null,
    createdAt: new Date("2026-01-01T00:00:00Z"),
    ...overrides,
  };
}

describe("decor pieces", () => {
  it("has a drawing and a unique id for every piece", () => {
    const ids = DECOR_PIECES.map((piece) => piece.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(hasDecorArt(id)).toBe(true);
  });

  it("has plants, candles and treasures", () => {
    const kinds = new Set(DECOR_PIECES.map((piece) => piece.kind));
    expect(kinds).toEqual(new Set(["plant", "candle", "treasure"]));
  });

  it("starts with a default arrangement made only of known pieces", () => {
    expect(DEFAULT_SPOTS).toHaveLength(SPOT_COUNT);
    expect(normalizeSpots(DEFAULT_SPOTS)).toEqual([...DEFAULT_SPOTS]);
  });
});

describe("normalizeDecor and parseDecorForm", () => {
  it("pads short spot lists, cuts long ones and empties unknown pieces", () => {
    expect(normalizeSpots(["fern", "dragon", 3])).toEqual([
      "fern",
      "",
      "",
      ...Array.from({ length: SPOT_COUNT - 3 }, () => ""),
    ]);
    expect(normalizeSpots(Array.from({ length: 20 }, () => "cat"))).toHaveLength(SPOT_COUNT);
  });

  it("falls back to honey wood for an unknown shelf color", () => {
    expect(normalizeDecor({ finish: "neon", spots: [] }).finish).toBe("honey");
    expect(normalizeDecor({ finish: "pink", spots: [] }).finish).toBe("pink");
  });

  it("reads the Decorate form's color and spot dropdowns", () => {
    const form = new FormData();
    form.set("finish", "aqua");
    form.set(spotFieldName(0), "lantern");
    form.set(spotFieldName(2), "panda");
    form.set(spotFieldName(3), "<script>");
    const decor = parseDecorForm(form);
    expect(decor.finish).toBe("aqua");
    expect(decor.spots.slice(0, 4)).toEqual(["lantern", "", "panda", ""]);
    expect(decor.spots).toHaveLength(SPOT_COUNT);
  });

  it("names each spot by where it sits", () => {
    expect(spotLabel(0)).toBe("Spot 1, before the first book");
    expect(spotLabel(1)).toBe("Spot 2, after book 10");
    expect(spotLabel(11)).toBe("Spot 12, after book 110");
  });
});

describe("shuffledDecor", () => {
  it("keeps the color, uses each piece at most once and never leaves the shelf bare", () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let run = 0; run < 50; run++) {
      const decor = shuffledDecor("white", random);
      expect(decor.finish).toBe("white");
      const used = decor.spots.filter(Boolean);
      expect(used.length).toBeGreaterThan(0);
      expect(new Set(used).size).toBe(used.length);
    }
  });

  it("puts a piece in the first spot when every roll says empty", () => {
    const decor = shuffledDecor("honey", () => 0.99);
    expect(decor.spots.filter(Boolean)).toHaveLength(1);
    expect(decor.spots[0]).not.toBe("");
  });

  it("always fills spot 1, the one a short shelf shows, with an unused piece", () => {
    // Rolls: shuffle swaps, then spot 1 empty (0.9), the rest filled (0.1).
    const rolls = [...Array.from({ length: DECOR_PIECES.length - 1 }, () => 0.5), 0.9];
    let i = 0;
    const decor = shuffledDecor("honey", () => (i < rolls.length ? rolls[i++] : 0.1));
    expect(decor.spots[0]).not.toBe("");
    const used = decor.spots.filter(Boolean);
    expect(new Set(used).size).toBe(used.length);
  });
});

describe("layOutShelf", () => {
  const books = (n: number) => Array.from({ length: n }, (_, i) => `b${i}`);
  const spots = DECOR_PIECES.map((piece) => piece.id);

  it("puts spot 1 before the first book and each later spot after every tenth book", () => {
    const items = layOutShelf(books(25), spots);
    const decorIndexes = items.flatMap((item, i) => (item.kind === "decor" ? [i] : []));
    // Spot 1 at 0, spot 2 after 10 books (index 11), spot 3 after 20 (index 22).
    expect(decorIndexes).toEqual([0, 11, 22]);
    expect(items.filter((item) => item.kind === "book")).toHaveLength(25);
  });

  it("skips empty spots", () => {
    const sparse = ["", "cat", ...Array.from({ length: SPOT_COUNT - 2 }, () => "")];
    const items = layOutShelf(books(15), sparse);
    expect(items.filter((item) => item.kind === "decor").map((item) => item.kind === "decor" && item.piece.id)).toEqual([
      "cat",
    ]);
  });

  it("adds one spot after a shelf that ends on a tenth book, and none past a full page", () => {
    const ten = layOutShelf(books(10), spots);
    expect(ten.filter((item) => item.kind === "decor")).toHaveLength(2);
    expect(ten[ten.length - 1].kind).toBe("decor");

    const full = layOutShelf(books(BOOKS_PER_PAGE), spots);
    expect(full.filter((item) => item.kind === "decor")).toHaveLength(SPOT_COUNT);
    expect(full[full.length - 1].kind).toBe("book");
  });

  it("gives a short shelf just one piece", () => {
    const items = layOutShelf(books(3), spots);
    expect(items.map((item) => item.kind)).toEqual(["decor", "book", "book", "book"]);
  });

  it("shows no decor on an empty shelf", () => {
    expect(layOutShelf([], spots)).toEqual([]);
  });

  it("fills a page of BOOKS_PER_PAGE books with SPOT_COUNT spots", () => {
    expect(BOOKS_PER_PAGE).toBe(SPOT_COUNT * BOOKS_PER_SPOT);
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

  it("saves the decor and reads it back, cleaned", async () => {
    await saveBookshelfDecor({ finish: "pink", spots: ["cat", "nonsense", "snow-globe"] });
    const saved = await getBookshelfDecor();
    expect(saved.finish).toBe("pink");
    expect(saved.spots.slice(0, 3)).toEqual(["cat", "", "snow-globe"]);
    expect(saved.spots).toHaveLength(SPOT_COUNT);

    await saveBookshelfDecor({ finish: "white", spots: [] });
    const again = await getBookshelfDecor();
    expect(again.finish).toBe("white");
    expect(again.spots.every((spot) => spot === "")).toBe(true);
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
