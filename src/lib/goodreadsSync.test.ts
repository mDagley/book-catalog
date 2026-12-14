import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { saveCoverImage, deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import {
  fetchGoodreadsPage,
  fetchAllGoodreadsBooks,
  syncGoodreadsTbr,
  type GoodreadsShelf,
} from "@/lib/goodreadsSync";

vi.mock("@/lib/isbnLookup", () => ({ lookupIsbn: vi.fn() }));

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const ONE_PX_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

const originalFetch = global.fetch;

afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
});

const SAMPLE_RSS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>The Way of Kings</title>
      <author_name>Brandon Sanderson</author_name>
      <isbn>0765326353</isbn>
      <isbn13>9780765326355</isbn13>
      <user_rating>0</user_rating>
    </item>
    <item>
      <title>Mistborn</title>
      <author_name>Brandon Sanderson</author_name>
      <isbn></isbn>
      <isbn13></isbn13>
      <user_rating>4</user_rating>
    </item>
  </channel>
</rss>`;

const EMPTY_RSS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel></channel></rss>`;

const LEADING_ZERO_ISBN_RSS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>The Way of Kings</title>
      <author_name>Brandon Sanderson</author_name>
      <isbn>0765326353</isbn>
      <isbn13></isbn13>
      <user_rating>0</user_rating>
    </item>
  </channel>
</rss>`;

const LOWERCASE_X_ISBN_RSS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Some Book With An X Check Digit</title>
      <author_name>Some Author</author_name>
      <isbn>043965548x</isbn>
      <isbn13></isbn13>
      <user_rating>0</user_rating>
    </item>
  </channel>
</rss>`;

describe("fetchGoodreadsPage", () => {
  it("parses title/author/isbn/rating from an RSS page", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => SAMPLE_RSS_PAGE,
    } as Response);

    const books = await fetchGoodreadsPage("1993628", "to-read", 1);

    expect(books).toEqual([
      { title: "The Way of Kings", author: "Brandon Sanderson", isbn: "9780765326355", rating: null },
      { title: "Mistborn", author: "Brandon Sanderson", isbn: null, rating: 4 },
    ]);
  });

  it("preserves a leading-zero ISBN-10 as a string when isbn13 is empty", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => LEADING_ZERO_ISBN_RSS_PAGE,
    } as Response);

    const books = await fetchGoodreadsPage("1993628", "to-read", 1);

    expect(books).toEqual([
      { title: "The Way of Kings", author: "Brandon Sanderson", isbn: "0765326353", rating: null },
    ]);
  });

  it("uppercases a lowercase ISBN-10 check digit, matching Book row normalization", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => LOWERCASE_X_ISBN_RSS_PAGE,
    } as Response);

    const books = await fetchGoodreadsPage("1993628", "to-read", 1);

    expect(books).toEqual([
      { title: "Some Book With An X Check Digit", author: "Some Author", isbn: "043965548X", rating: null },
    ]);
  });

  it("treats an out-of-range user_rating as null instead of persisting a bad value", async () => {
    const OUT_OF_RANGE_RATING_RSS_PAGE = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
  <channel>
    <item>
      <title>Out Of Range Rating Book</title>
      <author_name>Some Author</author_name>
      <isbn></isbn>
      <isbn13></isbn13>
      <user_rating>9</user_rating>
    </item>
  </channel>
</rss>`;
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => OUT_OF_RANGE_RATING_RSS_PAGE,
    } as Response);

    const books = await fetchGoodreadsPage("1993628", "to-read", 1);

    expect(books).toEqual([
      { title: "Out Of Range Rating Book", author: "Some Author", isbn: null, rating: null },
    ]);
  });

  it("returns an empty array for a shelf page with no items", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => EMPTY_RSS_PAGE,
    } as Response);

    const books = await fetchGoodreadsPage("1993628", "to-read", 1);

    expect(books).toEqual([]);
  });

  it("throws a clear error on a non-XML response instead of a raw parser exception", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => "<html>Rate limited</html>",
    } as Response);

    await expect(fetchGoodreadsPage("1993628", "to-read", 1)).rejects.toThrow(/goodreads/i);
  });

  it("requests the given shelf with the expected query params", async () => {
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      text: async () => EMPTY_RSS_PAGE,
    } as Response);
    global.fetch = fetchMock;

    await fetchGoodreadsPage("1993628", "currently-reading", 3);

    const calledUrl = new URL(fetchMock.mock.calls[0][0] as string);
    expect(calledUrl.pathname).toBe("/review/list_rss/1993628");
    expect(calledUrl.searchParams.get("shelf")).toBe("currently-reading");
    expect(calledUrl.searchParams.get("page")).toBe("3");
  });
});

describe("fetchAllGoodreadsBooks", () => {
  it("paginates until an empty page", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({ ok: true, text: async () => SAMPLE_RSS_PAGE } as Response)
      .mockResolvedValueOnce({ ok: true, text: async () => EMPTY_RSS_PAGE } as Response);
    global.fetch = fetchMock;

    const books = await fetchAllGoodreadsBooks("1993628", "to-read");

    expect(books).toHaveLength(2);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

// Builds a minimal shelf RSS page from a list of items -- keeps the
// combined-sync tests below (which each need their own distinct fixture
// content per shelf) from repeating large XML string literals.
function buildRssPage(
  items: Array<{ title: string; author?: string; isbn13?: string; rating?: number }>,
): string {
  const itemsXml = items
    .map(
      (i) => `
    <item>
      <title>${i.title}</title>
      <author_name>${i.author ?? ""}</author_name>
      <isbn13>${i.isbn13 ?? ""}</isbn13>
      <user_rating>${i.rating ?? 0}</user_rating>
    </item>`,
    )
    .join("");
  return `<?xml version="1.0" encoding="UTF-8"?>\n<rss version="2.0"><channel>${itemsXml}</channel></rss>`;
}

// Mocks global.fetch to serve different, independently-paginating content per
// shelf, keyed off the real `shelf` query param syncGoodreadsTbr's three
// fetchAllGoodreadsBooks calls each send -- far less fragile than a single
// positional mockResolvedValueOnce chain once three shelves are in flight at
// once. Each shelf not given an explicit page list serves EMPTY_RSS_PAGE
// (and any shelf runs out of configured pages, it also falls back to empty,
// which is exactly what real pagination termination looks like).
function mockShelfFetch(pages: Partial<Record<GoodreadsShelf, string[]>>): void {
  const cursors: Partial<Record<GoodreadsShelf, number>> = {};
  global.fetch = vi.fn(async (input: string | URL | Request) => {
    const url = new URL(typeof input === "string" ? input : input.toString());
    const shelf = url.searchParams.get("shelf") as GoodreadsShelf;
    const shelfPages = pages[shelf];
    const cursor = cursors[shelf] ?? 0;
    cursors[shelf] = cursor + 1;
    const text = shelfPages?.[cursor] ?? EMPTY_RSS_PAGE;
    return { ok: true, text: async () => text } as Response;
  });
}

// Deterministic pseudo-random multi-token titles for cap-testing, not a
// simple "Book ${i}" numeric suffix -- verified exhaustively (all pairs,
// see scratchpad verification during planning) that a shared literal
// prefix plus only a short differentiator (e.g. a bare index number)
// scores well above DEFAULT_MATCH_THRESHOLD via titleMatchScore's
// character-overlap algorithm, even for genuinely-meant-to-be-distinct
// fixture titles -- this shape keeps every pairwise score well under the
// 85 threshold (observed max ~73.9 across this file's variants).
function fuzzyCapTitle(i: number): string {
  const tokens = [2654435761, 2246822519, 3266489917, 668265263].map((mult) =>
    (((i + 1) * mult) >>> 0).toString(36),
  );
  return `Test Goodreads Sync Fuzzy Cap ${tokens.join(" ")}`;
}

describe("syncGoodreadsTbr", () => {
  // These tests exercise syncGoodreadsTbr's real full-table-replace
  // (GoodreadsTbrItem) and real Book-matching behavior directly against the
  // real dev Postgres (not a mock) -- see the memory note on this file's
  // history for why GoodreadsTbrItem gets snapshotted/restored. Book rows
  // are NOT snapshotted/restored wholesale (unlike GoodreadsTbrItem) --
  // instead, exactly like absSync.test.ts's own established convention,
  // every Book fixture used here is created with a distinctive
  // "Test Goodreads Sync ..." title prefix that cannot plausibly fuzzy-match
  // any of the user's real book titles, and cleaned up afterward by that
  // prefix. This is deliberately simpler than a full-table Book snapshot,
  // and matches how absSync.test.ts already protects real data.
  let realDataSnapshot: Array<{
    id: string;
    title: string;
    author: string | null;
    isbn: string | null;
    coverImagePath: string | null;
    coverCheckedAt: Date | null;
    lastSyncedAt: Date;
  }> = [];

  beforeEach(async () => {
    realDataSnapshot = await prisma.goodreadsTbrItem.findMany({
      select: {
        id: true,
        title: true,
        author: true,
        isbn: true,
        coverImagePath: true,
        coverCheckedAt: true,
        lastSyncedAt: true,
      },
    });
    // vi.restoreAllMocks() in the top-level afterEach clears call history
    // for spies, but this file's `describe`-scoped ordering means it's not
    // guaranteed to run before the NEXT test's assertions build on a fresh
    // mock -- explicitly reset here so no test's lookupIsbn call count or
    // resolved value can leak into another (this matters most for the
    // "caps at 25" test's exact toHaveBeenCalledTimes assertion). Every
    // syncGoodreadsTbr call now runs fetchMissingTbrCovers internally, so
    // ANY test whose fixtures leave an ISBN-bearing, never-checked TBR row
    // behind (not just the cover-fetch tests below) will invoke this mock --
    // default it to "no cover found" so pre-existing tests that don't care
    // about cover-fetching aren't left calling an unmocked-for-this-test
    // function and blowing up on `undefined`.
    vi.mocked(lookupIsbn).mockReset().mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: null,
    });
  });

  afterEach(async () => {
    if (realDataSnapshot.length > 0) {
      await prisma.$transaction([
        prisma.goodreadsTbrItem.deleteMany(),
        prisma.goodreadsTbrItem.createMany({ data: realDataSnapshot }),
      ]);
    } else {
      await prisma.goodreadsTbrItem.deleteMany();
    }
    await prisma.book.deleteMany({ where: { title: { startsWith: "Test Goodreads Sync" } } });
  });

  it("fully replaces GoodreadsTbrItem with the freshly fetched to-read set", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: "Stale Book No Longer On Shelf", author: "Someone" },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync The Way of Kings", author: "Brandon Sanderson" },
        ]),
      ],
    });

    const result = await syncGoodreadsTbr("1993628");

    expect(result).toEqual({ synced: 1 });

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items).toHaveLength(1);
    expect(items.some((i) => i.title === "Stale Book No Longer On Shelf")).toBe(false);
    expect(items.some((i) => i.title === "Test Goodreads Sync The Way of Kings")).toBe(true);
  });

  it("leaves the existing cache untouched if Goodreads is unreachable", async () => {
    await prisma.goodreadsTbrItem.deleteMany();
    await prisma.goodreadsTbrItem.create({ data: { title: "Still Here", author: "Someone" } });

    global.fetch = vi.fn().mockRejectedValue(new Error("network error"));

    await expect(syncGoodreadsTbr("1993628")).rejects.toThrow();

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items).toHaveLength(1);
    expect(items[0].title).toBe("Still Here");
  });

  it("sets readStatus and rating on an existing Book matched from the currently-reading shelf", async () => {
    const book = await prisma.book.create({
      data: { title: "Test Goodreads Sync Currently Reading Book" },
    });

    mockShelfFetch({
      "currently-reading": [
        buildRssPage([{ title: "Test Goodreads Sync Currently Reading Book", rating: 4 }]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READING");
    expect(updated.rating).toBe(4);
    expect(updated.readStatusManual).toBe(false);
    expect(updated.ratingManual).toBe(false);
  });

  it("sets READ status when a book appears on the read shelf, overriding an earlier-processed to-read match", async () => {
    const book = await prisma.book.create({
      data: { title: "Test Goodreads Sync Multi Shelf Book" },
    });

    // Same book listed on both shelves in one sync (atypical but possible) --
    // per the design spec, whichever shelf is processed last wins. Shelves
    // are always processed to-read, then currently-reading, then read.
    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Multi Shelf Book" }])],
      read: [buildRssPage([{ title: "Test Goodreads Sync Multi Shelf Book", rating: 5 }])],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
    expect(updated.rating).toBe(5);
  });

  it("keeps a book finished in Audiobookshelf as read while it's still on the to-read shelf", async () => {
    const book = await prisma.book.create({
      data: { title: "Test Goodreads Sync Finished In Abs", readStatus: "READ", absReadStatus: "READ" },
    });

    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Finished In Abs" }])],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
  });

  it("still marks a book read from the read shelf while Audiobookshelf only shows it in progress", async () => {
    const book = await prisma.book.create({
      data: { title: "Test Goodreads Sync Relistening In Abs", absReadStatus: "READING" },
    });

    mockShelfFetch({
      read: [buildRssPage([{ title: "Test Goodreads Sync Relistening In Abs" }])],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
  });

  it("does not overwrite a manually-set readStatus, but still syncs rating if rating isn't manual", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Goodreads Sync Manual Status Book",
        readStatus: "READ",
        readStatusManual: true,
      },
    });

    mockShelfFetch({
      "currently-reading": [
        buildRssPage([{ title: "Test Goodreads Sync Manual Status Book", rating: 4 }]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
    expect(updated.rating).toBe(4);
  });

  it("does not overwrite a manually-set rating, but still syncs readStatus if status isn't manual", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Goodreads Sync Manual Rating Book",
        rating: 2,
        ratingManual: true,
      },
    });

    mockShelfFetch({
      read: [buildRssPage([{ title: "Test Goodreads Sync Manual Rating Book", rating: 5 }])],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
    expect(updated.rating).toBe(2);
  });

  it("does not clear an existing rating when a later-synced shelf item has no rating", async () => {
    const book = await prisma.book.create({
      data: { title: "Test Goodreads Sync Preserve Rating Book", rating: 3 },
    });

    mockShelfFetch({
      read: [buildRssPage([{ title: "Test Goodreads Sync Preserve Rating Book" }])], // rating omitted -> 0 -> null
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(updated.readStatus).toBe("READ");
    expect(updated.rating).toBe(3);
  });

  it("ignores a shelf item with no matching Book -- creates nothing", async () => {
    mockShelfFetch({
      read: [buildRssPage([{ title: "Test Goodreads Sync Unowned Book" }])],
    });

    await syncGoodreadsTbr("1993628");

    const found = await prisma.book.findMany({
      where: { title: "Test Goodreads Sync Unowned Book" },
    });
    expect(found).toEqual([]);
  });

  it("preserves an existing item's id and coverImagePath when it's matched by ISBN across a sync", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Old Title",
        author: "Old Author",
        isbn: "9780765326355",
        coverImagePath: "some-cover.jpg",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          {
            title: "Test Goodreads Sync New Title",
            author: "New Author",
            isbn13: "9780765326355",
          },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(existing.id);
    expect(items[0].coverImagePath).toBe("some-cover.jpg");
    expect(items[0].title).toBe("Test Goodreads Sync New Title");
    expect(items[0].author).toBe("New Author");
  });

  it("preserves an existing item's id and coverImagePath when matched by exact title (no ISBN)", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync The Way of Kings",
        author: "Brandon Sanderson",
        coverImagePath: "way-of-kings-cover.jpg",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync The Way of Kings", author: "Brandon Sanderson" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(existing.id);
    expect(items[0].coverImagePath).toBe("way-of-kings-cover.jpg");
  });

  it("preserves an existing item's id and coverImagePath when matched by real fuzzy scoring, not exact title equality", async () => {
    // Unlike the exact-title test above, this title pair is deliberately
    // NOT normalizeTitle-equal (a parenthetical edition note only
    // titleForms()'s series-suffix stripping removes), so this can only
    // pass via reconcileTbrItems actually falling through to
    // findBestTitleMatch -- confirmed empirically: normalizeTitle() on
    // these two strings differs, but titleMatchScore() still clears the
    // default 85 threshold (scores 100, via the stripped-suffix form).
    // Without this test, every other "no ISBN" test in this file happens
    // to use byte-identical titles and is fully resolved by the cheap
    // exact-match pass alone, leaving the real fuzzy-matching wiring
    // inside reconcileTbrItems untested.
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync The Way of Kings",
        author: "Brandon Sanderson",
        coverImagePath: "way-of-kings-fuzzy-cover.jpg",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          {
            title: "Test Goodreads Sync The Way of Kings (2010 Edition)",
            author: "Brandon Sanderson",
          },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(existing.id);
    expect(items[0].coverImagePath).toBe("way-of-kings-fuzzy-cover.jpg");
    expect(items[0].title).toBe("Test Goodreads Sync The Way of Kings (2010 Edition)");
  });

  it("resolves title ties deterministically across repeated syncs", async () => {
    // Two books that fuzzy-match the same shelf item equally well. Without a
    // stable orderBy on the candidate fetch, which one receives the status is
    // whatever order Postgres happened to return.
    await prisma.book.createMany({
      data: [
        { title: "Test Goodreads Sync Mistborn: The Final Empire" },
        { title: "Test Goodreads Sync Mistborn: The Well of Ascension" },
      ],
    });

    const readWinners: (string | null)[] = [];
    for (let run = 0; run < 3; run++) {
      await prisma.book.updateMany({
        where: { title: { startsWith: "Test Goodreads Sync" } },
        data: { readStatus: null },
      });
      mockShelfFetch({
        read: [buildRssPage([{ title: "Test Goodreads Sync Mistborn", author: "Brandon Sanderson" }])],
      });
      await syncGoodreadsTbr("1993628");
      const matched = await prisma.book.findMany({
        where: { title: { startsWith: "Test Goodreads Sync" }, readStatus: "READ" },
        select: { title: true },
        orderBy: { title: "asc" },
      });
      readWinners.push(matched.map((b) => b.title).join("|") || null);
    }

    expect(new Set(readWinners).size).toBe(1);
  });

  it("prefers an exact title match over an equally-scoring colon-prefix collision", async () => {
    // "Mistborn" scores 100 against "Mistborn: The Final Empire" via
    // titleForms()'s colon-split prefix form -- the same collision documented
    // above reconcileTbrItems. A book whose FULL title is exactly "Mistborn"
    // must win, even though the collision sits earlier in id order.
    const collision = await prisma.book.create({
      data: { title: "Test Goodreads Sync Mistborn: The Final Empire" },
    });
    const exact = await prisma.book.create({
      data: { title: "Test Goodreads Sync Mistborn" },
    });
    expect(collision.id < exact.id).toBe(true); // collision is scanned first

    mockShelfFetch({
      read: [buildRssPage([{ title: "Test Goodreads Sync Mistborn", author: "Brandon Sanderson" }])],
    });
    await syncGoodreadsTbr("1993628");

    const [collisionAfter, exactAfter] = await Promise.all([
      prisma.book.findUniqueOrThrow({ where: { id: collision.id }, select: { readStatus: true } }),
      prisma.book.findUniqueOrThrow({ where: { id: exact.id }, select: { readStatus: true } }),
    ]);
    expect(exactAfter.readStatus).toBe("READ");
    expect(collisionAfter.readStatus).toBeNull();
  });

  it("deletes an existing item's cover file when the item is removed from the shelf", async () => {
    const coverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Goodreads Sync Removed Book", coverImagePath: coverPath },
    });

    mockShelfFetch({ "to-read": [] });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany();
    expect(items.some((i) => i.title === "Test Goodreads Sync Removed Book")).toBe(false);
    await expect(readFile(path.join(uploadsDir, coverPath))).rejects.toThrow();
  });

  it("creates a fresh row for a shelf item with no matching existing row", async () => {
    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Brand New Book" }])],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: "Test Goodreads Sync Brand New Book" },
    });
    expect(items).toHaveLength(1);
    expect(items[0].coverImagePath).toBeNull();
    expect(items[0].coverCheckedAt).toBeNull();
  });

  it("does not silently drop a book when two incoming shelf items share the same ISBN as one existing row", async () => {
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Goodreads Sync Old Duplicate ISBN Book", isbn: "9780000000099" },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Duplicate ISBN Book A", isbn13: "9780000000099" },
          { title: "Test Goodreads Sync Duplicate ISBN Book B", isbn13: "9780000000099" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Duplicate ISBN Book" } },
    });
    expect(items).toHaveLength(2);
    expect(items.some((i) => i.title === "Test Goodreads Sync Duplicate ISBN Book A")).toBe(true);
    expect(items.some((i) => i.title === "Test Goodreads Sync Duplicate ISBN Book B")).toBe(true);
  });

  it("recovers an existing ISBN-bearing row by exact title match when its incoming ISBN no longer matches", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Isbn Drift Book",
        isbn: "9780000000088",
        coverImagePath: "isbn-drift-cover.jpg",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([{ title: "Test Goodreads Sync Isbn Drift Book" }]), // no isbn13 this time
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: "Test Goodreads Sync Isbn Drift Book" },
    });
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(existing.id);
    expect(items[0].coverImagePath).toBe("isbn-drift-cover.jpg");
  });

  it("resets coverCheckedAt when a matched row's isbn changes, allowing an immediate retry with the corrected isbn", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Isbn Drift Cover Reset Book",
        isbn: "9780000000001",
        coverCheckedAt: new Date(), // already checked-and-failed under the OLD isbn
        coverFetchFailureReason: null,
      },
    });

    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780000000002-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        // Same title, corrected isbn -- exact-title match, not fuzzy.
        buildRssPage([
          { title: "Test Goodreads Sync Isbn Drift Cover Reset Book", isbn13: "9780000000002" },
        ]),
      ],
    });
    // mockShelfFetch installs the RSS-serving fetch mock first -- capture
    // that as the delegate before layering the cover-request interceptor on
    // top, matching this file's established pattern (see e.g. "fetches and
    // stores a cover for a new TBR item that has an ISBN").
    const shelfFetch = global.fetch;
    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("covers.openlibrary.org")) {
        return {
          ok: true,
          type: "basic",
          status: 200,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      return shelfFetch(input as never);
    }) as typeof global.fetch;

    await syncGoodreadsTbr("1993628");

    // Proves the reset actually lifted the block: lookupIsbn was called with
    // the CORRECTED isbn (not blocked by the stale coverCheckedAt from the
    // old isbn's failed attempt), and the retry succeeded in the same sync.
    expect(lookupIsbn).toHaveBeenCalledWith("9780000000002");
    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: existing.id } });
    expect(updated.isbn).toBe("9780000000002");
    expect(updated.coverImagePath).not.toBeNull();

    if (updated.coverImagePath) {
      await deleteCoverImage(updated.coverImagePath);
    }
  });

  it("does not reset coverCheckedAt when isbn changes on a row that already has a cover", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Isbn Drift Existing Cover Book",
        isbn: "9780000000003",
        coverImagePath: "already-has-a-cover.jpg",
        coverCheckedAt: new Date(),
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Isbn Drift Existing Cover Book", isbn13: "9780000000004" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: existing.id } });
    expect(updated.isbn).toBe("9780000000004");
    expect(updated.coverCheckedAt).not.toBeNull(); // untouched -- already has a cover
    expect(updated.coverImagePath).toBe("already-has-a-cover.jpg");
  });

  it("fetches and stores a cover for a new TBR item that has an ISBN", async () => {
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780765326355-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Cover Fetch Book", isbn13: "9780765326355" },
        ]),
      ],
    });
    // mockShelfFetch replaces global.fetch for the RSS calls; saveCoverFromUrl
    // also calls global.fetch for the actual image bytes, so wrap the RSS
    // router to additionally serve a fake image response for the cover URL.
    const rssFetch = global.fetch;
    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("covers.openlibrary.org")) {
        return {
          ok: true,
          type: "basic",
          status: 200,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      return rssFetch(input as never);
    }) as typeof global.fetch;

    await syncGoodreadsTbr("1993628");

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync Cover Fetch Book" },
    });
    expect(item.coverImagePath).not.toBeNull();
    expect(item.coverCheckedAt).not.toBeNull();
    if (item.coverImagePath) {
      await deleteCoverImage(item.coverImagePath);
    }
  });

  it("cleans up its own saved file when a concurrent run claims the row first", async () => {
    // Simulates the cron and a manual "Refresh now" overlapping: another
    // process's write lands between this run's cover fetch and its own
    // guarded update, so the optimistic guard must back off and this run's
    // own newly-saved file must not be left orphaned on disk.
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780000000199-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([{ title: "Test Goodreads Sync Race Book", isbn13: "9780000000199" }]),
      ],
    });
    const rssFetch = global.fetch;
    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("covers.openlibrary.org")) {
        // Simulate a concurrent run winning the race and claiming this
        // row's coverCheckedAt first -- right before fetchMissingTbrCovers
        // reaches its own guarded update for the item reconcileTbrItems
        // already created earlier in this same sync call.
        const existing = await prisma.goodreadsTbrItem.findFirstOrThrow({
          where: { title: "Test Goodreads Sync Race Book" },
        });
        await prisma.goodreadsTbrItem.update({
          where: { id: existing.id },
          data: { coverCheckedAt: new Date("2020-01-01T00:00:00.000Z") },
        });
        return {
          ok: true,
          type: "basic",
          status: 200,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      return rssFetch(input as never);
    }) as typeof global.fetch;
    const filesBefore = new Set(await readdir(uploadsDir));

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync Race Book" },
    });
    // The competing write's value stands -- this run's own guarded update
    // must have seen coverCheckedAt no longer null and backed off.
    expect(updated.coverCheckedAt?.toISOString()).toBe("2020-01-01T00:00:00.000Z");
    expect(updated.coverImagePath).toBeNull();
    const filesAfter = await readdir(uploadsDir);
    expect(filesAfter.filter((f) => !filesBefore.has(f))).toEqual([]);
  });

  it("sets coverCheckedAt without a coverImagePath when Open Library has no cover", async () => {
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: null,
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([{ title: "Test Goodreads Sync No Cover Available", isbn13: "9780000000001" }]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync No Cover Available" },
    });
    expect(item.coverImagePath).toBeNull();
    expect(item.coverCheckedAt).not.toBeNull();
  });

  it("never re-attempts a cover fetch once coverCheckedAt is set, even with no coverImagePath", async () => {
    await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Already Checked",
        isbn: "9780000000002",
        coverCheckedAt: new Date(),
      },
    });
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780000000002-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([{ title: "Test Goodreads Sync Already Checked", isbn13: "9780000000002" }]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    expect(lookupIsbn).not.toHaveBeenCalled();
  });

  it("caps the number of cover fetches attempted in a single sync run", async () => {
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: null,
    });
    const items = Array.from({ length: 30 }, (_, i) => ({
      title: `Test Goodreads Sync Cap Book ${i}`,
      isbn13: `978000000${String(i).padStart(4, "0")}`,
    }));
    mockShelfFetch({ "to-read": [buildRssPage(items)] });

    await syncGoodreadsTbr("1993628");

    expect(lookupIsbn).toHaveBeenCalledTimes(25);
  });

  it("sets coverFetchFailureReason when the TBR item's cover is in an unsupported format", async () => {
    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780000000099-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Unsupported Cover Format", isbn13: "9780000000099" },
        ]),
      ],
    });
    // mockShelfFetch installs the RSS-serving fetch mock FIRST -- capture
    // that as the delegate before layering the cover-request interceptor on
    // top, so shelf requests still resolve correctly. This mirrors the
    // existing "fetches and stores a cover for a new TBR item that has an
    // ISBN" test's wrapping pattern -- the item must arrive via the shelf
    // feed itself (not a direct prisma.create), since reconcileTbrItems
    // deletes any pre-existing row that isn't matched on the incoming shelf
    // before fetchMissingTbrCovers ever runs.
    const rssFetch = global.fetch;
    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("covers.openlibrary.org")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/gif" }),
          arrayBuffer: async () => Buffer.from("not-really-a-gif"),
        } as unknown as Response;
      }
      return rssFetch(input as never);
    }) as typeof global.fetch;

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync Unsupported Cover Format" },
    });
    expect(updated.coverImagePath).toBeNull();
    expect(updated.coverCheckedAt).not.toBeNull();
    expect(updated.coverFetchFailureReason).toBe("unsupported_format");
  });

  it("clears a stale coverFetchFailureReason when a retry succeeds", async () => {
    // Simulates what Task 5's ISBN-drift reset will later produce: a row
    // that already recorded an unsupported-format failure from a prior
    // attempt, but has since had coverCheckedAt cleared back to null so
    // it's eligible to be retried by fetchMissingTbrCovers's query.
    // Seeded directly (not via the shelf feed) since it must exist BEFORE
    // reconcileTbrItems runs; its title/isbn match what the shelf below
    // reports so reconcile matches (by ISBN) rather than deletes it, and
    // reconcile itself never touches coverCheckedAt/coverFetchFailureReason
    // either way.
    await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Retry Clears Reason",
        isbn: "9780000000098",
        coverImagePath: null,
        coverCheckedAt: null,
        coverFetchFailureReason: "unsupported_format",
      },
    });

    vi.mocked(lookupIsbn).mockResolvedValue({
      title: null,
      author: null,
      publisher: null,
      publishYear: null,
      coverUrl: "https://covers.openlibrary.org/b/isbn/9780000000098-M.jpg",
    });
    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Retry Clears Reason", isbn13: "9780000000098" },
        ]),
      ],
    });
    const rssFetch = global.fetch;
    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.includes("covers.openlibrary.org")) {
        return {
          ok: true,
          type: "basic",
          status: 200,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      return rssFetch(input as never);
    }) as typeof global.fetch;

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync Retry Clears Reason" },
    });
    expect(updated.coverImagePath).not.toBeNull();
    expect(updated.coverFetchFailureReason).toBeNull();
    if (updated.coverImagePath) {
      await deleteCoverImage(updated.coverImagePath);
    }
  });

  it("stops attempting further fuzzy fallback once the cap is hit, defers the rest, and skips deletion for the run", async () => {
    // A pre-existing row that is NOT on the incoming shelf below -- if
    // deletion runs normally, this gets removed. If the cap correctly
    // makes the whole run skip deletion, it must survive.
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Goodreads Sync Cap Stale Survivor", author: "Someone" },
    });

    // 51 brand-new, isbn-less, mutually distinct titles -- none of them
    // matches anything existing (there's nothing else on the shelf or in
    // the table besides the stale survivor above, and titleMatchScore
    // between these distinct titles and "Cap Stale Survivor" is well
    // under threshold), so every single one reaches the fuzzy tier. With
    // FUZZY_FALLBACK_CAP at 50, the 51st must be deferred.
    const items = Array.from({ length: 51 }, (_, i) => ({ title: fuzzyCapTitle(i) }));
    mockShelfFetch({ "to-read": [buildRssPage(items)] });

    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => {});

    await syncGoodreadsTbr("1993628");

    const created = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Fuzzy Cap" } },
    });
    expect(created).toHaveLength(50);

    // Deletion was skipped for this run -- the stale survivor is still there.
    const survivor = await prisma.goodreadsTbrItem.findFirst({
      where: { title: "Test Goodreads Sync Cap Stale Survivor" },
    });
    expect(survivor).not.toBeNull();

    // 51 fuzzy-needing items with a cap of 50 -- exactly 1 is deferred.
    expect(warnSpy).toHaveBeenCalledWith(
      expect.stringContaining("fuzzy-fallback cap (50) with 1 shelf item(s) deferred"),
    );
  });

  it("lets a deferred item reconcile on a later sync once the cap isn't hit", async () => {
    // Reuses fuzzyCapTitle (not a "Book ${i}" numeric-suffix pattern) for
    // the same reason as the previous test, PLUS a second reason specific
    // to this test: on the second sync below, the deferred item's fuzzy
    // search pool includes whichever of the 50 already-created siblings
    // haven't been matched-and-excluded YET in that run's iteration order
    // -- if sibling titles were too similar to each other (verified they
    // are NOT, with this generator), the deferred item could wrongly
    // fuzzy-match an unrelated sibling instead of correctly falling
    // through to "create new."
    const items = Array.from({ length: 51 }, (_, i) => ({
      title: fuzzyCapTitle(i).replace("Fuzzy Cap", "Deferred Reconcile"),
    }));
    mockShelfFetch({ "to-read": [buildRssPage(items)] });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await syncGoodreadsTbr("1993628");
    const afterFirstSync = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Deferred Reconcile" } },
    });
    expect(afterFirstSync).toHaveLength(50);

    // Same 51 shelf items again -- the 50 already-created rows now match
    // via the cheap exact-title tier (no fuzzy fallback needed at all),
    // leaving only the 1 previously-deferred item to reach the fuzzy
    // tier this run, well under the cap.
    mockShelfFetch({ "to-read": [buildRssPage(items)] });

    await syncGoodreadsTbr("1993628");
    const afterSecondSync = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Deferred Reconcile" } },
    });
    expect(afterSecondSync).toHaveLength(51);
  });

  it("protects a deferred item's TRUE fuzzy match from deletion on the capped run, then reconciles onto that same row (not a duplicate) once the cap clears", async () => {
    // This is the actual data-loss scenario the cap's deletion-skip exists
    // to prevent (per the design doc's own rationale): an existing row that
    // a deferred shelf item would have fuzzy-matched, if deletion ran
    // normally on the capped run, would look "unmatched" (the deferred item
    // never got to compare against it) and be wrongly deleted -- destroying
    // its preserved cover. Unlike the "Cap Stale Survivor" test above (an
    // UNRELATED stale row that nothing this run would ever have matched),
    // this row IS the true match for the 51st shelf item; the risk is real
    // only because that comparison never gets a chance to run in the capped
    // run.
    //
    // Verified via titleMatchScore (see this task's scratch verification):
    // ORIGINAL vs NEAR_MISS scores 100 (stripSeriesSuffix drops the
    // parenthetical, same mechanism as the "Way of Kings (2010 Edition)"
    // fuzzy test above), and both score well under the 85 threshold against
    // every filler title and every other fixture title used elsewhere in
    // this file.
    const ORIGINAL_TITLE = "Test Goodreads Sync Cap Protect The Silent Orchard";
    const NEAR_MISS_TITLE = "Test Goodreads Sync Cap Protect The Silent Orchard (Anniversary Edition)";

    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: ORIGINAL_TITLE,
        author: "Old Author",
        coverImagePath: "cap-protect-cover.jpg",
      },
    });

    // 50 mutually-distinct, isbn-less filler titles (fills the cap) plus the
    // near-miss variant of the existing row's title as the 51st item, so it
    // is the one deferred. The near-miss item's author deliberately differs
    // from the existing row's, so the second sync's assertions can prove
    // the update-on-match path (not just id/cover preservation) ran too.
    const fillerItems = Array.from({ length: 50 }, (_, i) => ({
      title: fuzzyCapTitle(i).replace("Fuzzy Cap", "Cap Protect Filler"),
    }));
    const shelfItems = [...fillerItems, { title: NEAR_MISS_TITLE, author: "New Author" }];
    mockShelfFetch({ "to-read": [buildRssPage(shelfItems)] });
    vi.spyOn(console, "warn").mockImplementation(() => {});

    await syncGoodreadsTbr("1993628");

    // The capped run must NOT delete the existing row, even though nothing
    // in this run's exact-match tiers touched it -- deletion-skip is what
    // protects it.
    const afterFirstSync = await prisma.goodreadsTbrItem.findFirst({
      where: { id: existing.id },
    });
    expect(afterFirstSync).not.toBeNull();
    expect(afterFirstSync!.id).toBe(existing.id);
    expect(afterFirstSync!.coverImagePath).toBe("cap-protect-cover.jpg");

    // Same shelf again -- the 50 fillers now match themselves via the cheap
    // exact-title tier, freeing the cap for the one real fuzzy item.
    mockShelfFetch({ "to-read": [buildRssPage(shelfItems)] });

    await syncGoodreadsTbr("1993628");

    const capProtectRows = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Cap Protect The Silent Orchard" } },
    });
    // Reconciled onto the SAME existing row -- no duplicate created.
    expect(capProtectRows).toHaveLength(1);
    expect(capProtectRows[0].id).toBe(existing.id);
    expect(capProtectRows[0].title).toBe(NEAR_MISS_TITLE);
    expect(capProtectRows[0].author).toBe("New Author");
    expect(capProtectRows[0].coverImagePath).toBe("cap-protect-cover.jpg");
  });

  it("does not let an imperfect isbn-less decoy match steal an isbn-drifted item's true match (regression: caught in code review)", async () => {
    // An early version of the performance fix trusted ANY above-threshold
    // tier-1 (isbn-less-pool) match, not just a perfect one. That silently
    // reintroduced the isbn-drift data-loss bug whenever an unrelated
    // isbn-less row happened to score above threshold against the shelf
    // item's title -- exactly what this test constructs.
    const decoy = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync The Way of Kingdoms",
        coverImagePath: "decoy-cover.jpg",
      }, // isbn-less, imperfect (96) match against the shelf item below
    });
    const trueMatch = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync The Way of Kings",
        isbn: "9780000000077",
        coverImagePath: "true-match-cover.jpg",
      },
    });

    // Both books are still on the shelf this sync -- "The Way of Kings" is
    // listed FIRST, with its isbn dropped (drifted/disappeared from the
    // feed), and the decoy's own unchanged shelf entry comes second. This
    // order matters: if the decoy's own perfect self-match were processed
    // first, it would already be claimed (and correctly excluded) by the
    // time "The Way of Kings" is processed, masking the bug this test
    // exists to catch -- caught while writing this test.
    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync The Way of Kings" },
          { title: "Test Goodreads Sync The Way of Kingdoms" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync The Way of King" } },
    });
    expect(items).toHaveLength(2);
    // Each row keeps its own id, cover, AND title -- the decoy's near-match
    // score (96, not 100) must not let it steal the true match's shelf
    // entry (which would leave both rows' titles cross-contaminated even
    // though coverImagePath is never touched by an update, so a
    // cover/id-only assertion wouldn't have caught this).
    const trueMatchRow = items.find((i) => i.id === trueMatch.id);
    const decoyRow = items.find((i) => i.id === decoy.id);
    expect(trueMatchRow?.title).toBe("Test Goodreads Sync The Way of Kings");
    expect(trueMatchRow?.coverImagePath).toBe("true-match-cover.jpg");
    expect(decoyRow?.title).toBe("Test Goodreads Sync The Way of Kingdoms");
    expect(decoyRow?.coverImagePath).toBe("decoy-cover.jpg");
  });

  it("does not cross-match two different books that share a series name before a colon (regression: caught in code review)", async () => {
    // titleMatchScore takes the max over every titleForms() variant,
    // including a colon-split prefix -- so "Mistborn: The Final Empire" and
    // "Mistborn: The Well of Ascension" score a PERFECT 100 against each
    // other via the shared "Mistborn" form, despite being two different
    // books. An earlier version of this fix trusted any tier-1 match that
    // scored exactly 100, assuming that meant "the normalized title
    // strings are identical" -- which is false; this is exactly the case
    // that assumption gets wrong. Fixed by using a literal normalizeTitle
    // string-equality check (immune to per-form scoring) instead of relying
    // on titleMatchScore's 100 at all.
    const finalEmpire = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Mistborn: The Final Empire",
        coverImagePath: "final-empire-cover.jpg",
      }, // isbn-less
    });
    const wellOfAscension = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Mistborn: The Well of Ascension",
        isbn: "9780000000066",
        coverImagePath: "well-of-ascension-cover.jpg",
      },
    });

    // "The Well of Ascension" is listed FIRST with its isbn dropped this
    // sync (drift), then "The Final Empire" -- same ordering concern as the
    // decoy test above.
    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Mistborn: The Well of Ascension" },
          { title: "Test Goodreads Sync Mistborn: The Final Empire" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Mistborn" } },
    });
    expect(items).toHaveLength(2);
    const finalEmpireRow = items.find((i) => i.id === finalEmpire.id);
    const wellOfAscensionRow = items.find((i) => i.id === wellOfAscension.id);
    expect(finalEmpireRow?.title).toBe("Test Goodreads Sync Mistborn: The Final Empire");
    expect(finalEmpireRow?.coverImagePath).toBe("final-empire-cover.jpg");
    expect(wellOfAscensionRow?.title).toBe("Test Goodreads Sync Mistborn: The Well of Ascension");
    expect(wellOfAscensionRow?.coverImagePath).toBe("well-of-ascension-cover.jpg");
  });

  it("keeps a book added in the app (MANUAL) that isn't on the Goodreads shelf", async () => {
    const manual = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Goodreads Sync Manual Book To Buy", source: "MANUAL" },
    });
    await prisma.goodreadsTbrItem.create({
      data: { title: "Test Goodreads Sync Shelf Book Removed" },
    });

    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Other Shelf Book" }])],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany();
    const manualAfter = items.find((i) => i.id === manual.id);
    expect(manualAfter?.title).toBe("Test Goodreads Sync Manual Book To Buy");
    expect(manualAfter?.source).toBe("MANUAL");
    // The ordinary shelf row that left the shelf is still deleted.
    expect(items.some((i) => i.title === "Test Goodreads Sync Shelf Book Removed")).toBe(false);
  });

  it("adopts a MANUAL row (same id, no duplicate) when the same book appears on the shelf by exact title", async () => {
    const manual = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Adopted Book",
        source: "MANUAL",
        coverImagePath: "adopted-cover.jpg",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([{ title: "Test Goodreads Sync Adopted Book", author: "Some Author" }]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: "Test Goodreads Sync Adopted Book" },
    });
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(manual.id);
    expect(items[0].source).toBe("GOODREADS");
    expect(items[0].author).toBe("Some Author");
    expect(items[0].coverImagePath).toBe("adopted-cover.jpg");
  });

  it("adopts a MANUAL row matched by ISBN", async () => {
    const manual = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Typed Title",
        isbn: "9780000000123",
        source: "MANUAL",
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Goodreads Title", isbn13: "9780000000123" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync" } },
    });
    expect(items).toHaveLength(1);
    expect(items[0].id).toBe(manual.id);
    expect(items[0].title).toBe("Test Goodreads Sync Goodreads Title");
    expect(items[0].source).toBe("GOODREADS");
  });

  it("never adopts a MANUAL row through a fuzzy match (colon-prefix collision would overwrite a typed-in book)", async () => {
    const manual = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Mistborn: The Well of Ascension",
        source: "MANUAL",
      },
    });

    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Mistborn: The Final Empire" }])],
    });

    await syncGoodreadsTbr("1993628");

    const items = await prisma.goodreadsTbrItem.findMany({
      where: { title: { startsWith: "Test Goodreads Sync Mistborn" } },
    });
    expect(items).toHaveLength(2);
    const manualAfter = items.find((i) => i.id === manual.id);
    expect(manualAfter?.title).toBe("Test Goodreads Sync Mistborn: The Well of Ascension");
    expect(manualAfter?.source).toBe("MANUAL");
    const shelfRow = items.find((i) => i.id !== manual.id);
    expect(shelfRow?.title).toBe("Test Goodreads Sync Mistborn: The Final Empire");
    expect(shelfRow?.source).toBe("GOODREADS");
  });

  it("sets owned:true on a newly-created shelf item that matches an existing owned Book", async () => {
    await prisma.book.create({
      data: { title: "Test Goodreads Sync Owned Match" },
    });

    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync Owned Match" }])],
    });

    await syncGoodreadsTbr("1993628");

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync Owned Match" },
    });
    expect(item.owned).toBe(true);
  });

  it("sets owned:false on a newly-created shelf item with no matching owned Book", async () => {
    mockShelfFetch({
      "to-read": [buildRssPage([{ title: "Test Goodreads Sync No Owned Match" }])],
    });

    await syncGoodreadsTbr("1993628");

    const item = await prisma.goodreadsTbrItem.findFirstOrThrow({
      where: { title: "Test Goodreads Sync No Owned Match" },
    });
    expect(item.owned).toBe(false);
  });

  it("recomputes owned when an existing item's title changes to match an owned Book", async () => {
    await prisma.book.create({
      data: { title: "Test Goodreads Sync Retitled Match" },
    });
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Old Title",
        isbn: "9780000000201",
        owned: false,
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          { title: "Test Goodreads Sync Retitled Match", isbn13: "9780000000201" },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: existing.id } });
    expect(updated.title).toBe("Test Goodreads Sync Retitled Match");
    expect(updated.owned).toBe(true);
  });

  it("does not change owned when an existing item's title is unchanged", async () => {
    const existing = await prisma.goodreadsTbrItem.create({
      data: {
        title: "Test Goodreads Sync Unchanged Title",
        author: "Old Author",
        isbn: "9780000000202",
        owned: true,
      },
    });

    mockShelfFetch({
      "to-read": [
        buildRssPage([
          {
            title: "Test Goodreads Sync Unchanged Title",
            author: "New Author",
            isbn13: "9780000000202",
          },
        ]),
      ],
    });

    await syncGoodreadsTbr("1993628");

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: existing.id } });
    expect(updated.author).toBe("New Author");
    expect(updated.owned).toBe(true);
  });

  it("stays fast when many isbn-less shelf items each need a fallback title match against a large existing table (regression: production CPU incident)", async () => {
    // Real book titles commonly have colons/subtitles/series suffixes,
    // which titleForms() expands into multiple normalized variants each --
    // that multiplier is what made the original incident's cost so much
    // higher than a naive estimate; a short, punctuation-free synthetic
    // title (tried first while building this test) badly understates it,
    // so this uses shapes closer to real titles instead.
    function realisticTitle(i: number): string {
      const templates = [
        (n: number) => `The Chronicles of Something ${n}: A Tale of Adventure`,
        (n: number) =>
          `An Extremely Long Descriptive Title About Various Topics ${n}: A Subtitle Here`,
        (n: number) => `The Book of ${n} (The Great Series, Book ${n % 12})`,
      ];
      return `Test Goodreads Sync Perf ${templates[i % templates.length](i)}`;
    }

    const isbnBearingCount = 400;
    const isbnLessCount = 60;

    const isbnBearingExisting = Array.from({ length: isbnBearingCount }, (_, i) => ({
      title: realisticTitle(i),
      isbn: `978111${String(i).padStart(7, "0")}`,
    }));
    const isbnLessExisting = Array.from({ length: isbnLessCount }, (_, i) => ({
      title: realisticTitle(i + isbnBearingCount),
    }));
    await prisma.goodreadsTbrItem.createMany({
      data: [...isbnBearingExisting, ...isbnLessExisting],
    });

    // isbn-less items go FIRST in feed order, before any isbn-bearing item
    // has been matched-and-removed from the pool -- a real Goodreads feed
    // has no guaranteed ordering, and putting isbn-bearing items first
    // would let their O(1) isbn matches drain most of the pool before any
    // fuzzy matching even starts, silently making a buggy full-pool
    // fallback look just as fast as the fix (this was tried and caught
    // while writing this test).
    const shelfItems = [
      ...isbnLessExisting.map((item) => ({ title: item.title })),
      ...isbnBearingExisting.map((item) => ({ title: item.title, isbn13: item.isbn })),
    ];
    mockShelfFetch({ "to-read": [buildRssPage(shelfItems)] });

    const start = Date.now();
    await syncGoodreadsTbr("1993628");
    const elapsedMs = Date.now() - start;

    // This shape (60 isbn-less shelf items, all exact-title matches against
    // the isbn-less existing rows) resolves entirely through the cheap
    // normalizeTitle exact-match pass -- consistently under 500ms measured
    // during this fix's development. A version that always falls through to
    // real fuzzy scoring (findBestTitleMatch) for every one of those 60
    // items, against the full 460-row table, took several seconds at this
    // same scale/title-shape during that same investigation. 2000ms is a
    // wide margin on both sides of that gap -- won't flake on a slow CI
    // machine, but reliably catches a regression back to full-pool
    // scanning.
    expect(elapsedMs).toBeLessThan(2000);
  }, 15000);
});
