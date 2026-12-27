import { describe, it, expect, vi, afterEach } from "vitest";
import { describeEdition, findCoverByTitle, isFoundCoverUrl, scoreResult, searchTitle, surnameLast } from "@/lib/coverSearch";

const originalFetch = global.fetch;

afterEach(() => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

function jsonResponse(body: unknown, ok = true): Response {
  return { ok, json: async () => body } as Response;
}

describe("scoreResult", () => {
  it("is high for the same title and author", () => {
    expect(scoreResult({ title: "The Deep", author: "Rivers Solomon" }, { title: "The Deep", authors: ["Rivers Solomon"] }))
      .toMatchObject({ confidence: "high" });
  });

  it("ignores a Goodreads series note on the book's title", () => {
    expect(searchTitle("The Way of Kings (The Stormlight Archive, #1)")).toBe("The Way of Kings");
    expect(
      scoreResult(
        { title: "The Way of Kings (The Stormlight Archive, #1)", author: "Brandon Sanderson" },
        { title: "The Way of Kings", authors: ["Brandon Sanderson"] },
      ),
    ).toMatchObject({ confidence: "high" });
  });

  it("refuses a different author with the same title", () => {
    expect(scoreResult({ title: "The Deep", author: "Rivers Solomon" }, { title: "The Deep", authors: ["Alma Katsu"] })).toBeNull();
  });

  it("refuses a different title", () => {
    expect(scoreResult({ title: "The Seep", author: null }, { title: "Gone Girl", authors: ["Gillian Flynn"] })).toBeNull();
  });

  it("refuses another volume and an adaptation", () => {
    expect(scoreResult({ title: "Saga, Vol. 2", author: "Brian K. Vaughan" }, { title: "Saga, Vol. 1", authors: ["Brian K. Vaughan"] })).toBeNull();
    expect(
      scoreResult(
        { title: "Dungeon Crawler Carl", author: "Matt Dinniman" },
        { title: "Dungeon Crawler Carl: The Graphic Novel", authors: ["Matt Dinniman"] },
      ),
    ).toBeNull();
  });

  it("is low with no author to compare", () => {
    expect(scoreResult({ title: "The Deep", author: null }, { title: "The Deep", authors: ["Rivers Solomon"] })).toMatchObject({
      confidence: "low",
    });
  });
});

describe("scoreResult, review fixes", () => {
  it("refuses another book that shares a series name before the colon", () => {
    expect(
      scoreResult(
        { title: "Mistborn: The Final Empire", author: "Brandon Sanderson" },
        { title: "Mistborn: The Well of Ascension", authors: ["Brandon Sanderson"] },
      ),
    ).toBeNull();
  });

  it("only starts ticked on the same full title", () => {
    expect(
      scoreResult({ title: "Mistborn", author: "Brandon Sanderson" }, { title: "Mistborn: The Final Empire", authors: ["Brandon Sanderson"] }),
    ).toMatchObject({ confidence: "low" });
  });

  it("matches a surname-first catalog author", () => {
    expect(surnameLast("Jemisin, N. K.")).toBe("N. K. Jemisin");
    expect(surnameLast("Gaiman, Neil and Pratchett, Terry")).toBe("Gaiman, Neil and Pratchett, Terry");
    expect(
      scoreResult({ title: "The Fifth Season", author: "Jemisin, N. K." }, { title: "The Fifth Season", authors: ["N. K. Jemisin"] }),
    ).toMatchObject({ confidence: "high" });
  });

  it("keeps a real volume marker unticked when the result names none", () => {
    expect(
      scoreResult({ title: "Wings of Fire, Book 2", author: "Tui T. Sutherland" }, { title: "Wings of Fire", authors: ["Tui T. Sutherland"] }),
    ).toMatchObject({ confidence: "low" });
  });
});

describe("findCoverByTitle", () => {
  it("searches by title and author and returns the best cover with its edition", async () => {
    const fetchMock = vi.fn(async (url: string) => {
      if (url.includes("/search.json")) {
        return jsonResponse({
          docs: [
            { key: "/works/OL1W", title: "The Deep", author_name: ["Alma Katsu"], cover_i: 11 },
            {
              key: "/works/OL2W",
              title: "The Deep",
              author_name: ["Rivers Solomon"],
              cover_i: 22,
              cover_edition_key: "OL5M",
              first_publish_year: 2019,
            },
          ],
        });
      }
      return jsonResponse({
        title: "The Deep",
        physical_format: "Hardcover",
        publishers: ["Saga Press"],
        publish_date: "Nov 05, 2019",
        isbn_13: ["978-1-5344-3986-6"],
      });
    });
    global.fetch = fetchMock as unknown as typeof fetch;

    const result = await findCoverByTitle({ title: "The Deep", author: "Rivers Solomon" });

    expect(result).toEqual({
      status: "found",
      cover: {
        coverUrl: "https://covers.openlibrary.org/b/id/22-M.jpg",
        workId: "OL2W",
        matchedTitle: "The Deep",
        matchedAuthor: "Rivers Solomon",
        firstPublishYear: 2019,
        edition: {
          title: "The Deep",
          formatLabel: "Hardcover",
          publisher: "Saga Press",
          publishYear: 2019,
          isbn: "9781534439866",
        },
        confidence: "high",
      },
    });
    const searchUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(searchUrl.searchParams.get("title")).toBe("The Deep");
    expect(searchUrl.searchParams.get("author")).toBe("Rivers Solomon");
    expect(fetchMock.mock.calls[1][0]).toBe("https://openlibrary.org/books/OL5M.json");
  });

  it("skips results with no cover and says no_match when none is left", async () => {
    global.fetch = vi.fn(async () =>
      jsonResponse({ docs: [{ key: "/works/OL2W", title: "The Deep", author_name: ["Rivers Solomon"], cover_i: -1 }] }),
    ) as unknown as typeof fetch;
    expect(await findCoverByTitle({ title: "The Deep", author: "Rivers Solomon" })).toEqual({ status: "no_match" });
  });

  it("says failed when Open Library can't be asked", async () => {
    global.fetch = vi.fn(async () => jsonResponse({}, false)) as unknown as typeof fetch;
    expect(await findCoverByTitle({ title: "The Deep", author: null })).toEqual({ status: "failed" });
    global.fetch = vi.fn(async () => {
      throw new Error("offline");
    }) as unknown as typeof fetch;
    expect(await findCoverByTitle({ title: "The Deep", author: null })).toEqual({ status: "failed" });
  });

  it("still returns the cover when the edition can't be read", async () => {
    global.fetch = vi.fn(async (url: string) =>
      url.includes("/search.json")
        ? jsonResponse({ docs: [{ key: "/works/OL2W", title: "The Deep", author_name: ["Rivers Solomon"], cover_i: 22, cover_edition_key: "OL5M" }] })
        : jsonResponse({}, false),
    ) as unknown as typeof fetch;
    const result = await findCoverByTitle({ title: "The Deep", author: "Rivers Solomon" });
    expect(result.status === "found" && result.cover.edition).toBeNull();
  });
});

describe("isFoundCoverUrl and describeEdition", () => {
  it("accepts only Open Library cover ids", () => {
    expect(isFoundCoverUrl("https://covers.openlibrary.org/b/id/22-M.jpg")).toBe(true);
    expect(isFoundCoverUrl("https://covers.openlibrary.org/b/isbn/123-M.jpg")).toBe(false);
    expect(isFoundCoverUrl("https://example.com/b/id/22-M.jpg")).toBe(false);
    expect(isFoundCoverUrl("http://covers.openlibrary.org/b/id/22-M.jpg")).toBe(false);
  });

  it("describes the edition in one line", () => {
    expect(
      describeEdition({ title: "x", formatLabel: "Paperback", publisher: "Tor", publishYear: 2019, isbn: "9780765326355" }),
    ).toBe("Paperback, Tor, 2019, ISBN 9780765326355");
    expect(describeEdition({ title: "x", formatLabel: null, publisher: null, publishYear: null, isbn: null })).toBeNull();
    expect(describeEdition(null)).toBeNull();
  });
});
