import { describe, it, expect } from "vitest";
import {
  buildSeriesProgress,
  groupSeries,
  seriesBookRating,
  seriesBookState,
  seriesSlug,
  type SeriesBookInput,
} from "@/lib/seriesProgress";

let nextId = 0;
function book(overrides: Partial<SeriesBookInput> = {}): SeriesBookInput {
  nextId++;
  return {
    id: `b${nextId}`,
    title: `Book ${nextId}`,
    author: "Author",
    seriesName: "Series",
    seriesPosition: null,
    readStatus: null,
    rating: null,
    readingEntries: [],
    ...overrides,
  };
}

describe("seriesBookState", () => {
  it("is read when the book or a linked tracker entry says Read", () => {
    expect(seriesBookState("READ", [])).toBe("read");
    expect(seriesBookState("TO_READ", ["READ"])).toBe("read");
    expect(seriesBookState(null, ["DID_NOT_FINISH", "READ"])).toBe("read");
  });

  it("prefers reading over on hold over did not finish", () => {
    expect(seriesBookState("ON_HOLD", ["READING"])).toBe("reading");
    expect(seriesBookState("DID_NOT_FINISH", ["ON_HOLD"])).toBe("on_hold");
    expect(seriesBookState("DID_NOT_FINISH", [])).toBe("dnf");
  });

  it("is unread for To Read or no status", () => {
    expect(seriesBookState(null, [])).toBe("unread");
    expect(seriesBookState("TO_READ", ["TO_READ"])).toBe("unread");
  });
});

describe("seriesBookRating", () => {
  it("uses the book's own rating first", () => {
    expect(seriesBookRating({ rating: 4, readingEntries: [{ status: "READ", rating: 2 }] })).toBe(4);
  });

  it("falls back to the first linked entry with a rating", () => {
    expect(
      seriesBookRating({
        rating: null,
        readingEntries: [
          { status: "TO_READ", rating: null },
          { status: "READ", rating: 3.5 },
        ],
      }),
    ).toBe(3.5);
  });

  it("is null when nothing is rated", () => {
    expect(seriesBookRating({ rating: null, readingEntries: [] })).toBeNull();
  });
});

describe("seriesSlug", () => {
  it("starts with the name in letters and digits only", () => {
    expect(seriesSlug("  The Daevabad Trilogy ")).toMatch(/^series-the-daevabad-trilogy-[0-9a-f]{8}$/);
    expect(seriesSlug("Spy×Family")).toMatch(/^series-spy-family-[0-9a-f]{8}$/);
    expect(seriesSlug("Les Misérables")).toMatch(/^series-les-miserables-[0-9a-f]{8}$/);
    expect(seriesSlug("!!!")).toMatch(/^series-untitled-[0-9a-f]{8}$/);
  });

  it("is the same for names that group together", () => {
    expect(seriesSlug("The Expanse")).toBe(seriesSlug(" the expanse "));
  });

  it("differs for names that differ only in punctuation", () => {
    const slugs = ["Wings & Fire", "Wings Fire", "Wings-Fire", "Wings Fire 2"].map(seriesSlug);
    expect(new Set(slugs).size).toBe(4);
  });
});

describe("buildSeriesProgress", () => {
  it("orders books by number and counts what's read", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "Three", seriesPosition: 3 }),
      book({ title: "One", seriesPosition: 1, readStatus: "READ" }),
      book({ title: "Two", seriesPosition: 2, readStatus: "READ" }),
    ]);
    expect(progress.books.map((b) => b.title)).toEqual(["One", "Two", "Three"]);
    expect(progress.total).toBe(3);
    expect(progress.read).toBe(2);
    expect(progress.next?.title).toBe("Three");
    expect(progress.skipped).toEqual([]);
    expect(progress.stage).toBe("in_progress");
  });

  it("lists unread books before the furthest one reached as skipped", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "One", seriesPosition: 1, readStatus: "READ" }),
      book({ title: "Two", seriesPosition: 2 }),
      book({ title: "Three", seriesPosition: 3, readStatus: "READ" }),
      book({ title: "Four", seriesPosition: 4 }),
      book({ title: "Five", seriesPosition: 5 }),
    ]);
    expect(progress.skipped.map((b) => b.title)).toEqual(["Two"]);
    expect(progress.next?.title).toBe("Four");
    expect(progress.books.find((b) => b.title === "Four")?.isNext).toBe(true);
    expect(progress.books.filter((b) => b.isNext)).toHaveLength(1);
  });

  it("counts a book being read as the furthest point and lists it as current", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "One", seriesPosition: 1 }),
      book({ title: "Two", seriesPosition: 2, readingEntries: [{ status: "READING", rating: null }] }),
      book({ title: "Three", seriesPosition: 3 }),
    ]);
    expect(progress.current.map((b) => b.title)).toEqual(["Two"]);
    expect(progress.skipped.map((b) => b.title)).toEqual(["One"]);
    expect(progress.next?.title).toBe("Three");
  });

  it("never calls a book that was given up on skipped, and skips past it for next", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "One", seriesPosition: 1, readStatus: "READ" }),
      book({ title: "Two", seriesPosition: 2, readStatus: "DID_NOT_FINISH" }),
      book({ title: "Three", seriesPosition: 3 }),
    ]);
    expect(progress.skipped).toEqual([]);
    expect(progress.next?.title).toBe("Three");
  });

  it("never calls a book sharing a number with a read book skipped or next", () => {
    for (const [readTitle, unreadTitle] of [
      ["Zebra", "Apple"],
      ["Apple", "Zebra"],
    ]) {
      const progress = buildSeriesProgress("Series", [
        book({ title: readTitle, seriesPosition: 1, readStatus: "READ" }),
        book({ title: unreadTitle, seriesPosition: 1 }),
        book({ title: "Two", seriesPosition: 2 }),
      ]);
      expect(progress.skipped).toEqual([]);
      expect(progress.next?.title).toBe("Two");
    }
  });

  it("lists a reread as reading now and keeps the series in progress", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "One", seriesPosition: 1, readStatus: "READ" }),
      book({ title: "Two", seriesPosition: 2, readStatus: "READ", readingEntries: [{ status: "READING", rating: null }] }),
    ]);
    expect(progress.read).toBe(2);
    expect(progress.current.map((b) => b.title)).toEqual(["Two"]);
    expect(progress.stage).toBe("in_progress");
  });

  it("starts an untouched series at its first book", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "Two", seriesPosition: 2 }),
      book({ title: "One", seriesPosition: 1 }),
    ]);
    expect(progress.stage).toBe("not_started");
    expect(progress.next?.title).toBe("One");
    expect(progress.read).toBe(0);
  });

  it("is finished when every book is read or given up on", () => {
    const progress = buildSeriesProgress("Series", [
      book({ seriesPosition: 1, readStatus: "READ" }),
      book({ seriesPosition: 2, readStatus: "DID_NOT_FINISH" }),
    ]);
    expect(progress.stage).toBe("finished");
    expect(progress.next).toBeNull();
  });

  it("is finished when every book was given up on, since nothing is left", () => {
    const progress = buildSeriesProgress("Series", [book({ seriesPosition: 1, readStatus: "DID_NOT_FINISH" })]);
    expect(progress.stage).toBe("finished");
    expect(progress.read).toBe(0);
  });

  it("stays in progress while a book is on hold", () => {
    const progress = buildSeriesProgress("Series", [
      book({ seriesPosition: 1, readStatus: "READ" }),
      book({ seriesPosition: 2, readStatus: "ON_HOLD" }),
    ]);
    expect(progress.stage).toBe("in_progress");
    expect(progress.next).toBeNull();
  });

  it("puts un-numbered books last and never counts them as skipped", () => {
    const progress = buildSeriesProgress("Series", [
      book({ title: "Extra", seriesPosition: null, readStatus: "READ" }),
      book({ title: "One", seriesPosition: 1 }),
      book({ title: "Two", seriesPosition: 2 }),
    ]);
    expect(progress.books.map((b) => b.title)).toEqual(["One", "Two", "Extra"]);
    expect(progress.skipped).toEqual([]);
    expect(progress.next?.title).toBe("One");
    expect(progress.unnumbered).toBe(false);
  });

  it("flags a series with no numbers at all", () => {
    const progress = buildSeriesProgress("Series", [book({ title: "B" }), book({ title: "A", readStatus: "READ" })]);
    expect(progress.unnumbered).toBe(true);
    expect(progress.books.map((b) => b.title)).toEqual(["A", "B"]);
    expect(progress.next?.title).toBe("B");
    expect(progress.skipped).toEqual([]);
  });

  it("averages the ratings that exist, to one decimal", () => {
    const progress = buildSeriesProgress("Series", [
      book({ seriesPosition: 1, rating: 4 }),
      book({ seriesPosition: 2, readingEntries: [{ status: "READ", rating: 4.5 }] }),
      book({ seriesPosition: 3, rating: 3 }),
      book({ seriesPosition: 4 }),
    ]);
    expect(progress.averageRating).toBe(3.8);
    expect(progress.ratedCount).toBe(3);
  });

  it("has no average when nothing is rated", () => {
    expect(buildSeriesProgress("Series", [book({ seriesPosition: 1 })]).averageRating).toBeNull();
  });
});

describe("groupSeries", () => {
  it("groups by name ignoring case and outer spaces, and leaves out books with no series", () => {
    const series = groupSeries([
      book({ seriesName: "The Expanse", seriesPosition: 1 }),
      book({ seriesName: "the expanse ", seriesPosition: 2 }),
      book({ seriesName: "The Expanse", seriesPosition: 3 }),
      book({ seriesName: null }),
      book({ seriesName: "   " }),
      book({ seriesName: "Arc", seriesPosition: 1 }),
    ]);
    expect(series.map((s) => [s.name, s.total])).toEqual([
      ["Arc", 1],
      ["The Expanse", 3],
    ]);
  });

  it("gives series whose names differ only in punctuation different ids, matching seriesSlug", () => {
    const series = groupSeries([
      book({ seriesName: "Wings & Fire" }),
      book({ seriesName: "Wings Fire" }),
    ]);
    expect(new Set(series.map((s) => s.slug)).size).toBe(2);
    expect(series.map((s) => s.slug).sort()).toEqual([seriesSlug("Wings & Fire"), seriesSlug("Wings Fire")].sort());
  });
});
