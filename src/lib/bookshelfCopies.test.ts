import { describe, it, expect } from "vitest";
import {
  bookendRunLength,
  copyLabel,
  editionKey,
  layOutShelf,
  sectionsFor,
  shelfBookHref,
  shelfSeriesKey,
  shelfSeriesSizes,
  shelfSlots,
  sortShelfBooks,
  spineLabel,
  spineLook,
  stackSpots,
  withShelfCovers,
  type ShelfBook,
  type ShelfCopy,
} from "@/lib/bookshelf";

// One spine per print copy, and one run per edition (issue #166).

function book(overrides: Partial<ShelfBook> & { id: string; title: string }): ShelfBook {
  return {
    author: "Brandon Sanderson",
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

let copyDay = 1;
function copy(id: string, overrides: Partial<ShelfCopy> = {}): ShelfCopy {
  return {
    id,
    format: "OTHER",
    edition: null,
    spineImagePath: null,
    spineAspect: null,
    coverImagePath: null,
    createdAt: new Date(Date.UTC(2026, 1, 1) + copyDay++ * 86_400_000),
    ...overrides,
  };
}

const wellOfAscension = () => ({
  ...book({
    id: "woa",
    title: "The Well of Ascension",
    seriesName: "Mistborn",
    seriesPosition: 2,
    spineImagePath: "woa-paperback.webp",
    spineAspect: 0.2,
  }),
  printCopies: [
    copy("woa-pb", { format: "PAPERBACK", edition: "Gollancz" }),
    copy("woa-lb", { format: "HARDCOVER", edition: "Leatherbound" }),
  ],
});

describe("a spine for every print copy", () => {
  it("stands a book owned twice as two spines, each opening the book", () => {
    const slots = shelfSlots([wellOfAscension()], "any");
    expect(slots.map((s) => s.id)).toEqual(["woa", "woa~woa-lb"]);
    expect(slots.map((s) => shelfBookHref(s))).toEqual(["/books/woa", "/books/woa"]);
    expect(slots.map((s) => s.edition)).toEqual(["Gollancz", "Leatherbound"]);
    expect(slots.map((s) => s.copyLabel)).toEqual(["Gollancz, paperback", "Leatherbound, hardcover"]);
  });

  it("keeps the book's spine photo on its first copy, not on a copy of another edition", () => {
    const [first, second] = shelfSlots([wellOfAscension()], "print");
    expect(first.spineImagePath).toBe("woa-paperback.webp");
    expect(first.spineAspect).toBe(0.2);
    expect(second.spineImagePath).toBeNull();
    expect(first.bookCover).toBe(true);
    expect(second.bookCover).toBe(false);
  });

  it("shows a copy's own spine photo and cover", () => {
    const entry = wellOfAscension();
    entry.printCopies[1] = { ...entry.printCopies[1], spineImagePath: "woa-leather.webp", spineAspect: 0.3, coverImagePath: "lb.jpg" };
    const slots = shelfSlots([entry], "any");
    expect(slots[1].spineImagePath).toBe("woa-leather.webp");
    expect(slots[1].spineAspect).toBe(0.3);
    const covered = withShelfCovers(slots, new Map([["woa", "book-cover.jpg"]]));
    expect(covered.map((s) => s.coverImagePath)).toEqual(["book-cover.jpg", "lb.jpg"]);
  });

  it("lets an identical second copy fall back to the book's spine photo", () => {
    const entry = {
      ...book({ id: "twice", title: "Twice", spineImagePath: "twice.webp", spineAspect: 0.15 }),
      printCopies: [copy("t1"), copy("t2")],
    };
    const slots = shelfSlots([entry], "any");
    expect(slots.map((s) => s.spineImagePath)).toEqual(["twice.webp", "twice.webp"]);
    expect(slots.map((s) => s.copyLabel)).toEqual(["copy 1", "copy 2"]);
    expect(slots.map((s) => s.bookCover)).toEqual([true, true]);
  });

  it("puts the oldest copy first whatever order the copies come in", () => {
    const entry = wellOfAscension();
    entry.printCopies.reverse();
    expect(shelfSlots([entry], "any").map((s) => s.id)).toEqual(["woa", "woa~woa-lb"]);
  });

  it("shows only the copies of a chosen print format", () => {
    const slots = shelfSlots([wellOfAscension()], "hardcover");
    expect(slots.map((s) => s.id)).toEqual(["woa~woa-lb"]);
    expect(slots[0].spineImagePath).toBeNull();
  });

  it("keeps one place for a book shown for its ebook or audiobook, or with no print copy", () => {
    expect(shelfSlots([wellOfAscension()], "ebook").map((s) => s.id)).toEqual(["woa"]);
    expect(shelfSlots([wellOfAscension()], "audiobook")[0].spineImagePath).toBe("woa-paperback.webp");
    const digital = { ...book({ id: "digital", title: "Only Digital" }), printCopies: [] };
    const [slot] = shelfSlots([digital], "any");
    expect(slot.id).toBe("digital");
    expect(slot.bookId).toBeUndefined();
    expect(slot.copyLabel).toBeUndefined();
  });

  it("gives a single copy no copy words, and names a copy for screen readers", () => {
    const single = { ...book({ id: "one", title: "Elantris" }), printCopies: [copy("e1", { format: "PAPERBACK" })] };
    expect(shelfSlots([single], "any")[0].copyLabel).toBeNull();
    const [, leather] = shelfSlots([wellOfAscension()], "any");
    expect(spineLabel(leather)).toBe("The Well of Ascension by Brandon Sanderson (Leatherbound, hardcover)");
  });
});

describe("edition labels", () => {
  it("compares labels without case or extra spaces", () => {
    expect(editionKey("  Leather  Bound ")).toBe("leather bound");
    expect(editionKey(null)).toBe("");
  });

  it("names a copy by its edition and format", () => {
    expect(copyLabel({ edition: "FairyLoot", format: "HARDCOVER" }, 0)).toBe("FairyLoot, hardcover");
    expect(copyLabel({ edition: null, format: "MASS_MARKET" }, 0)).toBe("mass market paperback");
    expect(copyLabel({ edition: " ", format: "OTHER" }, 2)).toBe("copy 3");
  });
});

describe("one run per edition", () => {
  // Mistborn owned twice: the paperbacks, and a leatherbound set of two.
  const mistborn = [
    { id: "fe", title: "The Final Empire", pos: 1, copies: [copy("fe-pb"), copy("fe-lb", { edition: "Leatherbound" })] },
    { id: "woa", title: "The Well of Ascension", pos: 2, copies: [copy("woa-pb"), copy("woa-lb", { edition: "leatherbound" })] },
    { id: "hoa", title: "The Hero of Ages", pos: 3, copies: [copy("hoa-pb")] },
  ].map((b) => ({
    ...book({ id: b.id, title: b.title, seriesName: "Mistborn", seriesPosition: b.pos }),
    printCopies: b.copies,
  }));
  const shelf = () => sortShelfBooks(shelfSlots(mistborn, "any"), "author");

  it("stands each edition's books together, in series order", () => {
    expect(shelf().map((s) => s.id)).toEqual(["fe", "woa", "hoa", "fe~fe-lb", "woa~woa-lb"]);
  });

  it("treats each edition as its own series, at its own height", () => {
    const [fe, woa, hoa, feLb, woaLb] = shelf();
    expect(shelfSeriesKey(fe)).toBe(shelfSeriesKey(hoa));
    expect(shelfSeriesKey(feLb)).toBe(shelfSeriesKey(woaLb));
    expect(shelfSeriesKey(fe)).not.toBe(shelfSeriesKey(feLb));
    expect(spineLook(fe).heightPercent).toBe(spineLook(woa).heightPercent);
    expect(spineLook(feLb).heightPercent).toBe(spineLook(woaLb).heightPercent);
    expect(shelfSeriesSizes(shelf()).get(shelfSeriesKey(feLb)!)).toBe(2);
  });

  it("gives each edition its own plaque when arranged by author", () => {
    const sections = sectionsFor(shelf(), "author");
    expect(sections.map((s) => s.name)).toEqual(["Mistborn", null]);
    const more = [
      ...mistborn,
      {
        ...book({ id: "bom", title: "Bands of Mourning", seriesName: "Mistborn", seriesPosition: 6 }),
        printCopies: [copy("bom-pb"), copy("bom-lb", { edition: "Leatherbound" })],
      },
    ];
    const named = sectionsFor(sortShelfBooks(shelfSlots(more, "any"), "author"), "author");
    expect(named.map((s) => [s.name, s.books.length])).toEqual([
      ["Mistborn", 4],
      ["Mistborn (Leatherbound)", 3],
    ]);
  });

  it("lets a short edition run lie flat only whole", () => {
    const books = shelf();
    const sizes = shelfSeriesSizes(books);
    // The leatherbound pair (places 3 and 4) is a whole series of two.
    expect(stackSpots(books, sizes)).toContainEqual({ start: 3, size: 2 });
    // Never part of one edition's run with part of the other.
    expect(stackSpots(books, sizes).some((spot) => spot.start <= 2 && spot.start + spot.size > 3)).toBe(false);
  });

  it("ends a bookend run where one edition gives way to the next", () => {
    const books = [null, null, null, "Leatherbound", "Leatherbound", "Leatherbound"].map((edition, i) =>
      book({ id: `m${i}`, title: `Mistborn ${i}`, seriesName: "Mistborn", seriesPosition: (i % 3) + 1, edition }),
    );
    expect(bookendRunLength(books)).toBe(3);
  });

  it("never puts decor between two books of one edition's run", () => {
    const items = layOutShelf(shelf(), [{ id: "plant", label: "Plant", tags: [], image: "p.png" }], {
      sort: "author",
      seed: 3,
      page: 1,
      density: "lots",
      labels: false,
      stacks: false,
    });
    const order = items.map((item) => (item.kind === "book" ? item.book.id : item.kind));
    const at = (id: string) => order.indexOf(id);
    expect(at("woa") - at("fe")).toBe(1);
    expect(at("hoa") - at("woa")).toBe(1);
    expect(at("woa~woa-lb") - at("fe~fe-lb")).toBe(1);
  });

  it("groups blank-series volumes by title, edition by edition", () => {
    const volumes = [1, 2].map((n) => ({
      ...book({ id: `sbr${n}`, title: `Steel Ball Run, Vol. ${n}`, author: "Hirohiko Araki" }),
      printCopies: [copy(`sbr${n}-a`), copy(`sbr${n}-b`, { edition: "Omnibus" })],
    }));
    const other = { ...book({ id: "other", title: "Stone Ocean", author: "Hirohiko Araki" }), printCopies: [copy("so")] };
    const sorted = sortShelfBooks(shelfSlots([...volumes, other], "any"), "author");
    expect(sorted.map((s) => s.id)).toEqual(["sbr1", "sbr2", "sbr1~sbr1-b", "sbr2~sbr2-b", "other"]);
  });

  it("keeps a standalone book's copies next to each other", () => {
    const books = [
      { ...book({ id: "a", title: "Alpha" }), printCopies: [copy("a1"), copy("a2", { edition: "Signed" })] },
      { ...book({ id: "b", title: "Beta" }), printCopies: [copy("b1")] },
    ];
    expect(sortShelfBooks(shelfSlots(books, "any"), "author").map((s) => s.id)).toEqual(["a", "a~a2", "b"]);
  });
});
