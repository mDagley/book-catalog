// src/lib/absSync.test.ts
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { Prisma } from "@prisma/client";
import { readFile, readdir } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { fetchAbsLibraries, fetchAbsLibraryItems, syncAbsCache } from "@/lib/absSync";
import { searchCatalog } from "@/lib/search";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";

const originalFetch = global.fetch;
const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const ONE_PX_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
// Explicitly cleaned up in afterEach (not left to cleanupTestAbsSyncBooks,
// which only touches DB rows) so a test whose own assertion fails --
// i.e. the fix under test regressing -- doesn't leak the file it wrote.
const savedCoverPaths: string[] = [];

async function cleanupTestAbsSyncBooks(): Promise<void> {
  await prisma.ebookCopy.deleteMany({ where: { book: { title: { startsWith: "Test Abs Sync" } } } });
  await prisma.audiobookCopy.deleteMany({
    where: { book: { title: { startsWith: "Test Abs Sync" } } },
  });
  await prisma.physicalCopy.deleteMany({
    where: { book: { title: { startsWith: "Test Abs Sync" } } },
  });
  await prisma.book.deleteMany({ where: { title: { startsWith: "Test Abs Sync" } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: "Test Abs Sync" } } });
}

afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  await cleanupTestAbsSyncBooks();
  for (const p of savedCoverPaths) {
    await deleteCoverImage(p);
  }
  savedCoverPaths.length = 0;
});

describe("fetchAbsLibraries", () => {
  it("returns id/name pairs for every library", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        libraries: [
          { id: "lib1", name: "Panda EBooks" },
          { id: "lib2", name: "Panda Audiobooks" },
          { id: "lib3", name: "Someone Else's Comics" },
        ],
      }),
    } as Response);

    const libraries = await fetchAbsLibraries("https://abs.example.com", "token");

    expect(libraries).toEqual([
      { id: "lib1", name: "Panda EBooks" },
      { id: "lib2", name: "Panda Audiobooks" },
      { id: "lib3", name: "Someone Else's Comics" },
    ]);
    expect(global.fetch).toHaveBeenCalledWith(
      "https://abs.example.com/api/libraries",
      expect.objectContaining({ headers: { Authorization: "Bearer token" } }),
    );
  });
});

describe("fetchAbsLibraryItems", () => {
  it("paginates until an empty results page", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [
            {
              id: "item-1",
              media: { metadata: { title: "Book One", authorName: "Author One", isbn: "111" } },
            },
          ],
          total: 2,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [
            {
              id: "item-2",
              media: { metadata: { title: "Book Two", authorName: "Author Two", isbn: null } },
            },
          ],
          total: 2,
        }),
      } as Response);
    global.fetch = fetchMock;

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items).toEqual([
      { absItemId: "item-1", title: "Book One", author: "Author One", isbn: "111", narrator: null, duration: null, series: null, genres: [] },
      { absItemId: "item-2", title: "Book Two", author: "Author Two", isbn: null, narrator: null, duration: null, series: null, genres: [] },
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("stops immediately when the first page is empty", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ results: [], total: 0 }),
    } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items).toEqual([]);
  });

  it("normalizes a hyphenated, lowercase-x ISBN the same way Book rows are normalized", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: "item-1",
            media: {
              metadata: { title: "Some Book", authorName: "Some Author", isbn: "0-439-65548-x" },
            },
          },
        ],
        total: 1,
      }),
    } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items).toEqual([
      { absItemId: "item-1", title: "Some Book", author: "Some Author", isbn: "043965548X", narrator: null, duration: null, series: null, genres: [] },
    ]);
  });

  it("coerces a numeric ISBN to a string instead of throwing", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          {
            id: "item-1",
            media: {
              metadata: { title: "Some Book", authorName: "Some Author", isbn: 9780765326355 },
            },
          },
        ],
        total: 1,
      }),
    } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items).toEqual([
      { absItemId: "item-1", title: "Some Book", author: "Some Author", isbn: "9780765326355", narrator: null, duration: null, series: null, genres: [] },
    ]);
  });

  it("keeps an audiobook's length in seconds when Audiobookshelf reports one", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [
          { id: "item-1", media: { duration: 36125.5, metadata: { title: "Long Listen" } } },
          { id: "item-2", media: { duration: 0, metadata: { title: "No Length" } } },
        ],
        total: 2,
      }),
    } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items.map((i) => i.duration)).toEqual([36125.5, null]);
  });

  it("stores a blank author as null rather than an empty string", async () => {
    global.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        results: [{ id: "item-1", media: { metadata: { title: "Some Book", authorName: "  " } } }],
        total: 1,
      }),
    } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items[0].author).toBeNull();
  });

  it("skips items with a blank or missing title instead of storing an empty string", async () => {
    global.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          results: [
            { id: "item-blank", media: { metadata: { title: "   ", authorName: "A" } } },
            { id: "item-missing", media: { metadata: { authorName: "B" } } },
            { id: "item-ok", media: { metadata: { title: "Real Title" } } },
          ],
          total: 3,
        }),
      } as Response)
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ results: [] }),
      } as Response);

    const items = await fetchAbsLibraryItems("https://abs.example.com", "token", "lib1");

    expect(items.map((i) => i.absItemId)).toEqual(["item-ok"]);
  });
});

function mockLibrariesAndItems(
  itemsByLibraryId: Record<string, unknown[]>,
  libraries: { id: string; name: string }[],
) {
  global.fetch = vi.fn().mockImplementation((url: string) => {
    if (url.endsWith("/api/libraries")) {
      return Promise.resolve({ ok: true, json: async () => ({ libraries }) } as Response);
    }
    // The owner's history (src/lib/absHistory.ts): none, unless a test in
    // absHistory.test.ts serves its own.
    if (url.endsWith("/api/me")) {
      return Promise.resolve({ ok: true, json: async () => ({ mediaProgress: [] }) } as Response);
    }
    if (url.includes("/api/me/listening-sessions")) {
      return Promise.resolve({
        ok: true,
        json: async () => ({ sessions: [], total: 0, numPages: 0, page: 0 }),
      } as Response);
    }
    for (const [libId, results] of Object.entries(itemsByLibraryId)) {
      if (url.includes(libId)) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ results, total: results.length }),
        } as Response);
      }
    }
    throw new Error(`Unexpected URL in test: ${url}`);
  });
}

describe("syncAbsCache", () => {
  beforeEach(async () => {
    await cleanupTestAbsSyncBooks();
  });

  it("skips fuzzy matching when the item's ID is already linked (fast path)", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Abs Sync Fast Path Book",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-fastpath-1" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-fastpath-1",
            media: { metadata: { title: "Completely Unrelated Title" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    const result = await syncAbsCache("https://abs.example.com", "token");

    expect(result).toEqual({ synced: 1 });
    const unchanged = await prisma.book.findUniqueOrThrow({
      where: { id: book.id },
      include: { ebookCopies: true },
    });
    expect(unchanged.title).toBe("Test Abs Sync Fast Path Book");
    expect(unchanged.ebookCopies.map((c) => c.absItemId)).toEqual(["test-fastpath-1"]);
    // Kept so a link to the wrong book shows on the Missing covers page (#85).
    expect(unchanged.ebookCopies.map((c) => c.absTitle)).toEqual(["Completely Unrelated Title"]);
    const total = await prisma.book.count({ where: { title: { startsWith: "Test Abs Sync" } } });
    expect(total).toBe(1);
  });

  it("links a first-time fuzzy match into an existing Book without altering its title or author", async () => {
    await prisma.book.create({
      data: { title: "Test Abs Sync Mistborn", author: "Brandon Sanderson" },
    });

    mockLibrariesAndItems(
      {
        "audio-lib": [
          {
            id: "test-fuzzy-1",
            media: { metadata: { title: "Test Abs Sync Mistborn", authorName: "Someone Else" } },
          },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Mistborn" },
      include: { audiobookCopies: true },
    });
    expect(book.author).toBe("Brandon Sanderson");
    expect(book.hasAudiobook).toBe(true);
    expect(book.audiobookCopies.map((c) => c.absItemId)).toEqual(["test-fuzzy-1"]);
    expect(book.audiobookCopies.map((c) => c.absTitle)).toEqual(["Test Abs Sync Mistborn"]);
    const total = await prisma.book.count({ where: { title: { startsWith: "Test Abs Sync" } } });
    expect(total).toBe(1);
  });

  it("creates a new Book when no existing title matches", async () => {
    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-new-1",
            media: {
              metadata: {
                title: "Test Abs Sync Brand New Book",
                authorName: "New Author",
                isbn: "9780765326355",
              },
            },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Brand New Book" },
      include: { ebookCopies: true },
    });
    expect(book.hasEbook).toBe(true);
    expect(book.ebookCopies.map((c) => c.absItemId)).toEqual(["test-new-1"]);
    expect(book.author).toBe("New Author");
    expect(book.isbn).toBe("9780765326355");
    const copies = await prisma.physicalCopy.count({ where: { bookId: book.id } });
    expect(copies).toBe(0);
  });

  it("parses series out of the title when creating a new Book from an ABS item", async () => {
    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-series-parse-1",
            media: {
              metadata: {
                title: "Test Abs Sync Series Parse (Test Abs Sync Trilogy, #2)",
                authorName: "Some Author",
              },
            },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Series Parse (Test Abs Sync Trilogy, #2)" },
    });
    expect(book.seriesName).toBe("Test Abs Sync Trilogy");
    expect(book.seriesPosition).toBe(2);
    expect(book.seriesManual).toBe(false);
  });

  it("takes the series from Audiobookshelf when creating a Book whose title has none", async () => {
    mockLibrariesAndItems(
      {
        "audio-lib": [
          {
            id: "test-abs-series-new",
            media: {
              metadata: {
                title: "Test Abs Sync Anne Of The Gables",
                seriesName: "Test Abs Sync Gables #1, Another Series #4",
              },
            },
          },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const book = await prisma.book.findFirstOrThrow({ where: { title: "Test Abs Sync Anne Of The Gables" } });
    expect(book.seriesName).toBe("Test Abs Sync Gables");
    expect(book.seriesPosition).toBe(1);
    expect(book.seriesManual).toBe(false);
  });

  it("fills an empty series on an already-linked Book, but never a hand-set or hand-cleared one", async () => {
    const empty = await prisma.book.create({
      data: {
        title: "Test Abs Sync Empty Series",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-series-empty" } },
      },
    });
    const cleared = await prisma.book.create({
      data: {
        title: "Test Abs Sync Cleared Series",
        seriesManual: true,
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-series-cleared" } },
      },
    });
    const kept = await prisma.book.create({
      data: {
        title: "Test Abs Sync Kept Series",
        seriesName: "Typed Series",
        seriesPosition: 3,
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-series-kept" } },
      },
    });

    mockLibrariesAndItems(
      {
        "audio-lib": [
          { id: "test-abs-series-empty", media: { metadata: { title: "Empty", seriesName: "Test Abs Sync Saga #2.5" } } },
          { id: "test-abs-series-cleared", media: { metadata: { title: "Cleared", seriesName: "Should Not Apply #1" } } },
          { id: "test-abs-series-kept", media: { metadata: { title: "Kept", seriesName: "Other Name #9" } } },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const after = await prisma.book.findMany({
      where: { id: { in: [empty.id, cleared.id, kept.id] } },
      select: { id: true, seriesName: true, seriesPosition: true },
    });
    const byId = new Map(after.map((b) => [b.id, b]));
    expect(byId.get(empty.id)).toMatchObject({ seriesName: "Test Abs Sync Saga", seriesPosition: 2.5 });
    expect(byId.get(cleared.id)).toMatchObject({ seriesName: null, seriesPosition: null });
    expect(byId.get(kept.id)).toMatchObject({ seriesName: "Typed Series", seriesPosition: 3 });
  });

  it("fills an empty genre and themes from Audiobookshelf's genres, but never hand-set tags (issue #112)", async () => {
    const empty = await prisma.book.create({
      data: {
        title: "Test Abs Sync Untagged",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-tags-empty" } },
      },
    });
    const manual = await prisma.book.create({
      data: {
        title: "Test Abs Sync Hand Cleared Tags",
        tagsManual: true,
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-tags-manual" } },
      },
    });
    const kept = await prisma.book.create({
      data: {
        title: "Test Abs Sync Kept Genre",
        genre: "Typed Genre",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-abs-tags-kept" } },
      },
    });

    mockLibrariesAndItems(
      {
        "audio-lib": [
          {
            id: "test-abs-tags-empty",
            media: {
              metadata: {
                title: "Empty",
                genres: [" Test Abs Sync Fantasy ", "Test Abs Sync Dragons, Wyverns & More", 7],
              },
            },
          },
          { id: "test-abs-tags-manual", media: { metadata: { title: "Manual", genres: ["Should Not Apply"] } } },
          { id: "test-abs-tags-kept", media: { metadata: { title: "Kept", genres: ["Other Genre", "Extra"] } } },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const after = await prisma.book.findMany({
      where: { id: { in: [empty.id, manual.id, kept.id] } },
      select: { id: true, genre: true, themes: true, tagsManual: true, category: true },
    });
    const byId = new Map(after.map((b) => [b.id, b]));
    expect(byId.get(empty.id)).toMatchObject({
      genre: "Test Abs Sync Fantasy",
      // Its category is worked out from the genre the sync filled in.
      category: "Fantasy",
      // A label with a comma stays one theme, its comma written as a slash.
      themes: ["Test Abs Sync Dragons / Wyverns & More"],
      tagsManual: false,
    });
    expect(byId.get(manual.id)).toMatchObject({ genre: null, themes: [] });
    expect(byId.get(kept.id)).toMatchObject({ genre: "Typed Genre", themes: [] });
  });

  it("marks a matching TBR item owned when a new Book is created from an ABS item", async () => {
    const tbr = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Abs Sync TBR Match New Book", author: "Someone" },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-tbr-match-new-book-1",
            media: { metadata: { title: "Test Abs Sync TBR Match New Book" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbr.id } });
    expect(updated.owned).toBe(true);
  });

  it("links two different audiobook editions of the same title onto one Book", async () => {
    mockLibrariesAndItems(
      {
        "audio-lib": [
          { id: "test-edition-1", media: { metadata: { title: "Test Abs Sync Two Editions" } } },
          { id: "test-edition-2", media: { metadata: { title: "Test Abs Sync Two Editions" } } },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const books = await prisma.book.findMany({
      where: { title: "Test Abs Sync Two Editions" },
      include: { audiobookCopies: true },
    });
    expect(books).toHaveLength(1);
    expect(books[0].audiobookCopies.map((c) => c.absItemId).sort()).toEqual([
      "test-edition-1",
      "test-edition-2",
    ]);
  });

  it("matches a target library by case-insensitive substring, not exact name", async () => {
    mockLibrariesAndItems(
      {
        "ebook-lib": [
          { id: "test-substring-1", media: { metadata: { title: "Test Abs Sync Substring Book" } } },
        ],
        "other-lib": [],
      },
      [
        { id: "ebook-lib", name: "PANDA EBOOKS (Archive)" },
        { id: "other-lib", name: "Someone Else's Comics" },
      ],
    );

    const result = await syncAbsCache("https://abs.example.com", "token");

    expect(result).toEqual({ synced: 1 });
    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Substring Book" },
    });
    expect(book.hasEbook).toBe(true);
  });

  it("drops a stale linked ID for one edition while keeping another still-present edition", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Abs Sync Partial Stale Removal",
        hasAudiobook: true,
        audiobookCopies: {
          create: [{ absItemId: "test-partial-keep" }, { absItemId: "test-partial-stale" }],
        },
      },
    });

    mockLibrariesAndItems(
      {
        "audio-lib": [
          {
            id: "test-partial-keep",
            media: { metadata: { title: "Test Abs Sync Partial Stale Removal" } },
          },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.book.findUniqueOrThrow({
      where: { id: book.id },
      include: { audiobookCopies: true },
    });
    expect(updated.audiobookCopies.map((c) => c.absItemId)).toEqual(["test-partial-keep"]);
    expect(updated.hasAudiobook).toBe(true);
  });

  it("deletes a Book that ends up with no ebook, audiobook, or physical copy links", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Fully Removed",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-remove-1" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-remove-other",
            media: { metadata: { title: "Test Abs Sync Unrelated Survivor" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const remaining = await prisma.book.findMany({
      where: { title: "Test Abs Sync Fully Removed" },
    });
    expect(remaining).toHaveLength(0);
  });

  it("unmarks a TBR item's owned flag when its Book is deleted for having zero copies left", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync TBR Unmark On Delete",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-tbr-unmark-stale" } },
      },
    });
    const tbr = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Abs Sync TBR Unmark On Delete", author: "Someone", owned: true },
    });

    // "test-tbr-unmark-stale" is deliberately omitted from this pass's ebook
    // items so its copy goes stale and the Book gets deleted (zero copies of
    // any kind left). An unrelated "survivor" ebook item is included so the
    // EBOOK media type counts as synced this pass -- removeStaleAbsLinks
    // only prunes a media type when at least one item of that type was
    // actually fetched, so an empty ebook response here would prune nothing
    // and this test would prove nothing.
    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-tbr-unmark-other",
            media: { metadata: { title: "Test Abs Sync TBR Unmark Survivor" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const remaining = await prisma.book.findMany({
      where: { title: "Test Abs Sync TBR Unmark On Delete" },
    });
    expect(remaining).toHaveLength(0);

    const updated = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbr.id } });
    expect(updated.owned).toBe(false);
  });

  it("keeps a Book that still has a physical copy even after losing every linked ABS item", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Abs Sync Kept With Physical Copy",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-keep-1" } },
        copies: { create: { format: "HARDCOVER" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-keep-other",
            media: { metadata: { title: "Test Abs Sync Unrelated Survivor Two" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.book.findUniqueOrThrow({
      where: { id: book.id },
      include: { ebookCopies: true },
    });
    expect(updated.hasEbook).toBe(false);
    expect(updated.ebookCopies).toEqual([]);
  });

  it("does not remove any links when a sync fetches zero items across every matching library", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Survives Empty Sync",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-empty-guard-1" } },
      },
    });

    mockLibrariesAndItems({ "ebook-lib": [] }, [{ id: "ebook-lib", name: "Panda EBooks" }]);

    const result = await syncAbsCache("https://abs.example.com", "token");

    expect(result).toEqual({ synced: 0 });
    const unchanged = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Survives Empty Sync" },
      include: { ebookCopies: true },
    });
    expect(unchanged.hasEbook).toBe(true);
    expect(unchanged.ebookCopies.map((c) => c.absItemId)).toEqual(["test-empty-guard-1"]);
  });

  it("does not remove any links when no ABS library matches the ebook/audiobook name substrings", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Survives No Matching Library",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-no-library-1" } },
      },
    });

    mockLibrariesAndItems({}, [{ id: "other-lib", name: "Someone Else's Comics" }]);

    const result = await syncAbsCache("https://abs.example.com", "token");

    expect(result).toEqual({ synced: 0 });
    const unchanged = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Survives No Matching Library" },
    });
    expect(unchanged.hasAudiobook).toBe(true);
  });

  it("does not remove audiobook links when only the ebook library returns items this pass", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Abs Sync Partial Type Guard",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-partial-type-ebook-1" } },
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-partial-type-audio-stale" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-partial-type-ebook-1",
            media: { metadata: { title: "Test Abs Sync Partial Type Guard" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.book.findUniqueOrThrow({
      where: { id: book.id },
      include: { ebookCopies: true, audiobookCopies: true },
    });
    expect(updated.ebookCopies.map((c) => c.absItemId)).toEqual(["test-partial-type-ebook-1"]);
    expect(updated.hasEbook).toBe(true);
    expect(updated.audiobookCopies.map((c) => c.absItemId)).toEqual([
      "test-partial-type-audio-stale",
    ]);
    expect(updated.hasAudiobook).toBe(true);
  });

  it("does not remove ebook links when the audiobook library returns items but the ebook library returns none", async () => {
    const book = await prisma.book.create({
      data: {
        title: "Test Abs Sync Partial Type Guard Two",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-partial-type-ebook-stale" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [],
        "audio-lib": [
          {
            id: "test-partial-type-audio-unrelated",
            media: { metadata: { title: "Test Abs Sync Partial Type Guard Two Unrelated Audio" } },
          },
        ],
      },
      [
        { id: "ebook-lib", name: "Panda EBooks" },
        { id: "audio-lib", name: "Panda Audiobooks" },
      ],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.book.findUniqueOrThrow({
      where: { id: book.id },
      include: { ebookCopies: true },
    });
    expect(updated.ebookCopies.map((c) => c.absItemId)).toEqual(["test-partial-type-ebook-stale"]);
    expect(updated.hasEbook).toBe(true);
  });

  it("does not create a duplicate row or crash when a concurrent sync run already linked the item", async () => {
    const existing = await prisma.book.create({
      data: { title: "Test Abs Sync Race Book" },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          { id: "test-race-1", media: { metadata: { title: "Test Abs Sync Race Book" } } },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    // Simulate another sync run (e.g. cron overlapping a manual refresh)
    // linking this exact ABS item to a different book right as this pass's
    // own write is about to happen -- the real unique constraint on
    // absItemId is what turns this into a P2002 the code must swallow.
    const other = await prisma.book.create({ data: { title: "Test Abs Sync Race Concurrent" } });
    const transactionSpy = vi
      .spyOn(prisma, "$transaction")
      .mockImplementationOnce(async (arg) => {
        await prisma.ebookCopy.create({ data: { bookId: other.id, absItemId: "test-race-1" } });
        return prisma.$transaction(arg as never);
      });

    const result = await syncAbsCache("https://abs.example.com", "token");

    expect(result).toEqual({ synced: 1 });
    const copies = await prisma.ebookCopy.findMany({ where: { absItemId: "test-race-1" } });
    expect(copies).toHaveLength(1);
    expect(copies[0].bookId).toBe(other.id);
    const unchanged = await prisma.book.findUniqueOrThrow({ where: { id: existing.id } });
    expect(unchanged.hasEbook).toBe(false);
    transactionSpy.mockRestore();
  });

  it("does not swallow a P2002 that isn't the absItemId constraint", async () => {
    await prisma.book.create({ data: { title: "Test Abs Sync Unrelated Constraint" } });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-unrelated-p2002",
            media: { metadata: { title: "Test Abs Sync Unrelated Constraint" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    const fakeError = new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "test",
      meta: { driverAdapterError: { cause: { constraint: { fields: ['"title"'] } } } },
    });
    const transactionSpy = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(fakeError);

    await expect(syncAbsCache("https://abs.example.com", "token")).rejects.toThrow(
      "Unique constraint failed",
    );
    transactionSpy.mockRestore();
  });

  it("throws if the ABS instance is unreachable, without touching existing Book rows", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Still Here",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-unreachable-1" } },
      },
    });

    global.fetch = vi.fn().mockRejectedValue(new Error("network error"));

    await expect(syncAbsCache("https://abs.example.com", "token")).rejects.toThrow();

    const stillThere = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs Sync Still Here" },
      include: { ebookCopies: true },
    });
    expect(stillThere.ebookCopies.map((c) => c.absItemId)).toEqual(["test-unreachable-1"]);
  });

  it("deletes the cover file when a stale ebook copy is removed", async () => {
    const coverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    savedCoverPaths.push(coverPath);
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Stale Ebook Cover Cleanup",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-stale-ebook-cover-1", coverImagePath: coverPath } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-stale-ebook-cover-other",
            media: { metadata: { title: "Test Abs Sync Stale Ebook Cover Unrelated" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    await expect(readFile(path.join(uploadsDir, coverPath))).rejects.toThrow();
  });

  it("deletes the cover file when a stale audiobook copy is removed", async () => {
    const coverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    savedCoverPaths.push(coverPath);
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Stale Audiobook Cover Cleanup",
        hasAudiobook: true,
        audiobookCopies: {
          create: { absItemId: "test-stale-audiobook-cover-1", coverImagePath: coverPath },
        },
      },
    });

    mockLibrariesAndItems(
      {
        "audio-lib": [
          {
            id: "test-stale-audiobook-cover-other",
            media: { metadata: { title: "Test Abs Sync Stale Audiobook Cover Unrelated" } },
          },
        ],
      },
      [{ id: "audio-lib", name: "Panda Audiobooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    await expect(readFile(path.join(uploadsDir, coverPath))).rejects.toThrow();
  });

  it("backfills a cover for an existing EbookCopy missing one", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Backfill Ebook",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "backfill-ebook-1" } },
      },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      if (url.includes("/api/items/backfill-ebook-1/cover")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.ebookCopy.findFirstOrThrow({
      where: { absItemId: "backfill-ebook-1" },
    });
    expect(updated.coverImagePath).not.toBeNull();
    expect(updated.coverCheckedAt).not.toBeNull();
    if (updated.coverImagePath) {
      savedCoverPaths.push(updated.coverImagePath);
    }
  });

  it("cleans up its own saved file when a concurrent run claims the row first", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Race Winner Elsewhere",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "race-ebook-1" } },
      },
    });
    const copy = await prisma.ebookCopy.findFirstOrThrow({
      where: { absItemId: "race-ebook-1" },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      if (url.includes("/api/items/race-ebook-1/cover")) {
        // Simulate a concurrent run (e.g. the cron and a manual "Refresh
        // now" overlapping) winning the race and claiming this row first,
        // right before this run's own guarded update executes.
        await prisma.ebookCopy.update({
          where: { id: copy.id },
          data: { coverCheckedAt: new Date("2020-01-01T00:00:00.000Z") },
        });
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof global.fetch;
    const filesBefore = new Set(await readdir(uploadsDir));

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.ebookCopy.findFirstOrThrow({ where: { id: copy.id } });
    expect(updated.coverCheckedAt?.toISOString()).toBe("2020-01-01T00:00:00.000Z");
    expect(updated.coverImagePath).toBeNull();
    const filesAfter = await readdir(uploadsDir);
    expect(filesAfter.filter((f) => !filesBefore.has(f))).toEqual([]);
  });

  it("sets coverCheckedAt without a coverImagePath when the ABS cover endpoint returns a non-OK response", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync No Cover Available",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "backfill-audiobook-404" } },
      },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      if (url.includes("/api/items/backfill-audiobook-404/cover")) {
        return { ok: false, status: 404 } as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.audiobookCopy.findFirstOrThrow({
      where: { absItemId: "backfill-audiobook-404" },
    });
    expect(updated.coverImagePath).toBeNull();
    expect(updated.coverCheckedAt).not.toBeNull();
  });

  it("sets coverFetchFailureReason when the ABS cover is in an unsupported format", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Unsupported Cover Format",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "backfill-unsupported-format" } },
      },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      if (url.includes("/api/items/backfill-unsupported-format/cover")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/gif" }),
          arrayBuffer: async () => Buffer.from("not-really-a-gif"),
        } as unknown as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.ebookCopy.findFirstOrThrow({
      where: { absItemId: "backfill-unsupported-format" },
    });
    expect(updated.coverImagePath).toBeNull();
    expect(updated.coverCheckedAt).not.toBeNull();
    expect(updated.coverFetchFailureReason).toBe("unsupported_format");
  });

  it("clears a stale coverFetchFailureReason when a retry succeeds", async () => {
    // Simulates what Task 5's ISBN-drift reset will later produce: a row
    // that already recorded an unsupported-format failure from a prior
    // attempt, but has since had coverCheckedAt cleared back to null so
    // it's eligible to be retried by this same backfill query.
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Retry Clears Reason",
        hasEbook: true,
        ebookCopies: {
          create: {
            absItemId: "backfill-retry-clears-reason",
            coverImagePath: null,
            coverCheckedAt: null,
            coverFetchFailureReason: "unsupported_format",
          },
        },
      },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      if (url.includes("/api/items/backfill-retry-clears-reason/cover")) {
        return {
          ok: true,
          headers: new Headers({ "content-type": "image/png" }),
          arrayBuffer: async () =>
            Buffer.from(
              "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
              "base64",
            ),
        } as unknown as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    }) as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    const updated = await prisma.ebookCopy.findFirstOrThrow({
      where: { absItemId: "backfill-retry-clears-reason" },
    });
    expect(updated.coverImagePath).not.toBeNull();
    expect(updated.coverFetchFailureReason).toBeNull();
    if (updated.coverImagePath) {
      savedCoverPaths.push(updated.coverImagePath);
    }
  });

  it("never re-attempts a cover fetch once coverCheckedAt is set", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Already Checked",
        hasEbook: true,
        ebookCopies: {
          create: { absItemId: "backfill-already-checked", coverCheckedAt: new Date() },
        },
      },
    });

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      throw new Error(`Unexpected fetch in test: ${url}`);
    });
    global.fetch = fetchMock as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining("backfill-already-checked/cover"),
      expect.anything(),
    );
  });

  it("interleaves ebook and audiobook cover backfill instead of draining ebooks first", async () => {
    // 30 ebook copies missing covers (more than ABS_COVER_FETCH_CAP's 25) and
    // 1 audiobook copy missing one. Under the old concatenate-then-slice
    // behavior, the audiobook candidate would never be reached (the first
    // 25 slots are entirely ebooks). Interleaving must give it a slot.
    const book = await prisma.book.create({
      data: { title: "Test Abs Sync Interleave Backfill Book", hasEbook: true, hasAudiobook: true },
    });
    for (let i = 0; i < 30; i++) {
      await prisma.ebookCopy.create({
        data: { bookId: book.id, absItemId: `interleave-ebook-${i}` },
      });
    }
    await prisma.audiobookCopy.create({
      data: { bookId: book.id, absItemId: "interleave-audiobook-1" },
    });

    global.fetch = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input.toString();
      if (url.endsWith("/api/libraries")) {
        return { ok: true, json: async () => ({ libraries: [] }) } as Response;
      }
      // Every cover request "succeeds" with a 404 -- this test only cares
      // about which absItemIds get REQUESTED, not what comes back.
      return { ok: false, status: 404 } as Response;
    }) as typeof global.fetch;

    await syncAbsCache("https://abs.example.com", "token");

    const updatedAudiobook = await prisma.audiobookCopy.findUniqueOrThrow({
      where: { absItemId: "interleave-audiobook-1" },
    });
    expect(updatedAudiobook.coverCheckedAt).not.toBeNull();
  });
});

describe("syncAbsCache + searchCatalog integration", () => {
  it("makes a physical book's newly-linked ebook show up in search with both badges", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs Sync Integration Physical And Ebook",
        copies: { create: { format: "PAPERBACK" } },
      },
    });

    mockLibrariesAndItems(
      {
        "ebook-lib": [
          {
            id: "test-integration-ebook-1",
            media: { metadata: { title: "Test Abs Sync Integration Physical And Ebook" } },
          },
        ],
      },
      [{ id: "ebook-lib", name: "Panda EBooks" }],
    );

    await syncAbsCache("https://abs.example.com", "token");

    const results = await searchCatalog({
      query: "Test Abs Sync Integration Physical And Ebook",
    });

    expect(results).toHaveLength(1);
    expect(results[0].physicalCopies).toHaveLength(1);
    expect(results[0].hasEbook).toBe(true);
    expect(results[0].hasAudiobook).toBe(false);
  });
});
