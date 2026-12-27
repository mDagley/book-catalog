import { describe, it, expect, vi, afterEach } from "vitest";
import { searchBooks, listWorkEditions, mapPhysicalFormat, isValidWorkId } from "@/lib/bookLookup";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe("searchBooks", () => {
  it("returns Open Library works with author, year, cover and edition count", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        docs: [
          {
            key: "/works/OL15358691W",
            title: "The Way of Kings",
            author_name: ["Brandon Sanderson"],
            first_publish_year: 2010,
            cover_i: 8259443,
            edition_count: 41,
          },
        ],
      }),
    );
    global.fetch = fetchMock;

    const results = await searchBooks("  way of kings ");

    expect(results).toEqual([
      {
        source: "openlibrary",
        workId: "OL15358691W",
        title: "The Way of Kings",
        author: "Brandon Sanderson",
        firstPublishYear: 2010,
        coverUrl: "https://covers.openlibrary.org/b/id/8259443-M.jpg",
        editionCount: 41,
        edition: null,
        genre: null,
      },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain("q=way%20of%20kings");
  });

  it("skips docs with no title or an unexpected key, and drops the no-cover id", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({
        docs: [
          { key: "/works/OL1W", title: "" },
          { key: "/books/OL2M", title: "Not a work" },
          { key: "/works/OL3W", title: "Kept", cover_i: -1 },
        ],
      }),
    );

    const results = await searchBooks("kept");

    expect(results.map((r) => r.title)).toEqual(["Kept"]);
    expect(results[0].coverUrl).toBeNull();
    expect(results[0].author).toBeNull();
  });

  it("falls back to Google Books when Open Library finds nothing", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({ docs: [] }))
      .mockResolvedValueOnce(
        jsonResponse({
          items: [
            {
              volumeInfo: {
                title: "Piranesi",
                authors: ["Susanna Clarke"],
                publisher: "Bloomsbury",
                publishedDate: "2020-09-15",
                industryIdentifiers: [
                  { type: "ISBN_10", identifier: "1635575630" },
                  { type: "ISBN_13", identifier: "978-1-63557-563-7" },
                ],
              },
            },
          ],
        }),
      );
    global.fetch = fetchMock;

    const results = await searchBooks("piranesi");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(String(fetchMock.mock.calls[1][0])).toContain("googleapis.com/books/v1/volumes");
    expect(results).toEqual([
      {
        source: "googlebooks",
        workId: null,
        title: "Piranesi",
        author: "Susanna Clarke",
        firstPublishYear: 2020,
        coverUrl: null,
        editionCount: null,
        edition: {
          title: "Piranesi",
          isbn: "9781635575637",
          publisher: "Bloomsbury",
          publishYear: 2020,
          format: null,
          formatLabel: null,
          coverUrl: null,
        },
        genre: null,
      },
    ]);
  });

  it("falls back to Google Books when Open Library errors", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse({}, false))
      .mockResolvedValueOnce(jsonResponse({ items: [{ volumeInfo: { title: "Backup" } }] }));

    const results = await searchBooks("backup");

    expect(results.map((r) => [r.source, r.title])).toEqual([["googlebooks", "Backup"]]);
  });

  it("returns an empty list, without throwing, when both sources fail", async () => {
    global.fetch = vi.fn().mockRejectedValue(new Error("network down"));

    expect(await searchBooks("anything")).toEqual([]);
  });

  it("does not call out for a query shorter than two characters", async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    expect(await searchBooks(" a ")).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("listWorkEditions", () => {
  it("maps each edition's ISBN, publisher, year, format and cover, newest first", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        entries: [
          {
            title: "The Way of Kings",
            publishers: ["Tor Books"],
            publish_date: "August 31, 2010",
            isbn_13: ["9780765326355"],
            physical_format: "Hardcover",
            covers: [6600000],
          },
          {
            title: "The Way of Kings",
            publishers: ["Tor Fantasy"],
            publish_date: "2011",
            isbn_10: ["0765365278"],
            physical_format: "Mass Market Paperback",
          },
          { title: "The Way of Kings", physical_format: "Ebook" },
        ],
      }),
    );
    global.fetch = fetchMock;

    const { editions, nextOffset } = await listWorkEditions("OL15358691W");

    expect(String(fetchMock.mock.calls[0][0])).toContain("/works/OL15358691W/editions.json?limit=50&offset=0");
    expect(nextOffset).toBeNull();
    expect(editions).toEqual([
      {
        title: "The Way of Kings",
        isbn: "0765365278",
        publisher: "Tor Fantasy",
        publishYear: 2011,
        format: "MASS_MARKET",
        formatLabel: "Mass Market Paperback",
        coverUrl: null,
      },
      {
        title: "The Way of Kings",
        isbn: "9780765326355",
        publisher: "Tor Books",
        publishYear: 2010,
        format: "HARDCOVER",
        formatLabel: "Hardcover",
        coverUrl: "https://covers.openlibrary.org/b/id/6600000-M.jpg",
      },
      {
        title: "The Way of Kings",
        isbn: null,
        publisher: null,
        publishYear: null,
        format: null,
        formatLabel: "Ebook",
        coverUrl: null,
      },
    ]);
  });

  it("skips junk ISBN entries ahead of a valid one", async () => {
    global.fetch = vi.fn().mockResolvedValue(
      jsonResponse({ entries: [{ title: "Edition", isbn_13: ["unknown", "978-0-7653-2635-5"] }] }),
    );

    const { editions } = await listWorkEditions("OL1W");

    expect(editions[0].isbn).toBe("9780765326355");
  });

  it("refuses a malformed work id without calling out", async () => {
    const fetchMock = vi.fn();
    global.fetch = fetchMock;

    expect(await listWorkEditions("../../etc")).toEqual({ editions: [], nextOffset: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns an empty list when Open Library fails", async () => {
    global.fetch = vi.fn().mockResolvedValue(jsonResponse({}, false));

    expect(await listWorkEditions("OL1W")).toEqual({ editions: [], nextOffset: null });
  });

  it("reports the next page when a work has more editions than one page", async () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({ title: `Edition ${i}` }));
    const fetchMock = vi.fn().mockResolvedValue(jsonResponse({ entries, size: 120 }));
    global.fetch = fetchMock;

    const page = await listWorkEditions("OL1W", 50);

    expect(String(fetchMock.mock.calls[0][0])).toContain("offset=50");
    expect(page.editions).toHaveLength(50);
    expect(page.nextOffset).toBe(100);
  });

  it("stops at the last page", async () => {
    const entries = Array.from({ length: 50 }, (_, i) => ({ title: `Edition ${i}` }));
    global.fetch = vi.fn().mockResolvedValue(jsonResponse({ entries, size: 100 }));

    expect((await listWorkEditions("OL1W", 50)).nextOffset).toBeNull();
  });
});

describe("mapPhysicalFormat", () => {
  it("maps print formats onto the app's formats and digital ones to null", () => {
    expect(mapPhysicalFormat("Hardcover")).toBe("HARDCOVER");
    expect(mapPhysicalFormat("hardback")).toBe("HARDCOVER");
    expect(mapPhysicalFormat("Trade Paperback")).toBe("PAPERBACK");
    expect(mapPhysicalFormat("Mass Market Paperback")).toBe("MASS_MARKET");
    expect(mapPhysicalFormat("Board book")).toBe("OTHER");
    expect(mapPhysicalFormat("E-book")).toBeNull();
    expect(mapPhysicalFormat("Audio CD")).toBeNull();
    expect(mapPhysicalFormat(null)).toBeNull();
  });
});

describe("isValidWorkId", () => {
  it("accepts only Open Library work ids", () => {
    expect(isValidWorkId("OL45804W")).toBe(true);
    expect(isValidWorkId("OL45804M")).toBe(false);
    expect(isValidWorkId("/works/OL45804W")).toBe(false);
    expect(isValidWorkId("")).toBe(false);
  });
});

describe("searchBooks genre suggestion (issue #112)", () => {
  afterEach(() => {
    global.fetch = originalFetch;
  });

  it("suggests a genre from an Open Library work's subjects", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      jsonResponse({
        docs: [
          { key: "/works/OL1W", title: "Dragon Book", subject: ["Fiction", "Fantasy fiction", 3] },
          { key: "/works/OL2W", title: "Plain Book", subject: ["Large type books"] },
        ],
      }),
    );
    global.fetch = fetchMock;

    const results = await searchBooks("dragon");

    expect(results.map((r) => [r.title, r.genre])).toEqual([
      ["Dragon Book", "Fantasy"],
      ["Plain Book", null],
    ]);
    expect(String(fetchMock.mock.calls[0][0])).toContain("subject");
  });
});
