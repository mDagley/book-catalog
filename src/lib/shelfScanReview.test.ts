import { describe, it, expect } from "vitest";
import type { BookSuggestion } from "@/lib/bookLookup";
import type { ShelfMatch } from "@/lib/shelfScan";
import { buildItems, defaultRow } from "@/lib/shelfScanReview";

const work: BookSuggestion = {
  source: "openlibrary",
  workId: "OL1W",
  title: "Circe",
  author: "Madeline Miller",
  firstPublishYear: 2018,
  coverUrl: "https://covers.openlibrary.org/b/id/1-M.jpg",
  editionCount: 10,
  edition: null,
  genre: null,
};

function match(overrides: Partial<ShelfMatch> = {}): ShelfMatch {
  return { title: "Circe", author: "", confidence: "high", suggestions: [work], inCatalog: null, topIsSameBook: true, ...overrides };
}

describe("defaultRow", () => {
  it("ticks only a confident read with a match that isn't owned", () => {
    expect(defaultRow(match()).include).toBe(true);
    expect(defaultRow(match({ confidence: "low" })).include).toBe(false);
    expect(defaultRow(match({ topIsSameBook: false })).include).toBe(false);
    expect(defaultRow(match({ topIsSameBook: false })).choice).toBe(-1);
    expect(defaultRow(match()).choice).toBe(0);
    expect(defaultRow(match({ suggestions: [] })).include).toBe(false);
    expect(defaultRow(match({ suggestions: [] })).choice).toBe(-1);
    expect(defaultRow(match({ inCatalog: { bookId: "b1", title: "Circe", author: null } })).include).toBe(false);
  });
});

describe("buildItems", () => {
  it("uses the picked match, with the batch format", () => {
    const items = buildItems([defaultRow(match())], "PAPERBACK");
    expect(items).toEqual([
      {
        title: "Circe",
        author: "Madeline Miller",
        isbn: "",
        format: "PAPERBACK",
        publisher: "",
        publishYear: "",
        coverUrl: work.coverUrl,
        fromLookup: true,
      },
    ]);
  });

  it("leaves out edition details the review didn't confirm", () => {
    const googleWork: BookSuggestion = {
      ...work,
      source: "googlebooks",
      workId: null,
      coverUrl: null,
      edition: { title: "Circe", isbn: "9780316556347", publisher: "Little, Brown", publishYear: 2018, format: null, formatLabel: "Ebook", coverUrl: null },
    };
    const items = buildItems([defaultRow(match({ suggestions: [googleWork] }))], "PAPERBACK");
    expect(items).toEqual([expect.objectContaining({ isbn: "", publisher: "", publishYear: "", coverUrl: null })]);
  });

  it("uses the typed text for 'none of these' and a row's own format", () => {
    const row = { ...defaultRow(match()), choice: -1, title: " Circe (signed) ", author: "M. Miller", format: "HARDCOVER" };
    const items = buildItems([row], "PAPERBACK");
    expect(items).toEqual([
      expect.objectContaining({ title: "Circe (signed)", author: "M. Miller", format: "HARDCOVER", coverUrl: null, fromLookup: false }),
    ]);
  });

  it("stops when nothing is ticked, a format is missing or a title is blank", () => {
    expect(buildItems([{ ...defaultRow(match()), include: false }], "PAPERBACK")).toEqual({
      error: "Tick at least one book to add.",
    });
    expect(buildItems([defaultRow(match())], "")).toEqual({ error: "Pick a format for these books first." });
    expect(buildItems([{ ...defaultRow(match()), choice: -1, title: " " }], "PAPERBACK")).toEqual({
      error: "Every ticked book needs a title.",
    });
  });
});
