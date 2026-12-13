import { describe, it, expect, vi, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  parseCsv,
  parseSheetRows,
  parseSheetFormat,
  parseSheetDate,
  syncSheetImports,
} from "@/lib/sheetImport";

const originalFetch = global.fetch;
const TITLE_PREFIX = "Test Sheet Import";
const ROW_PREFIX = "test-sheet-";

afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  const scoped = { book: { title: { startsWith: TITLE_PREFIX } } };
  await prisma.physicalCopy.deleteMany({ where: scoped });
  await prisma.ebookCopy.deleteMany({ where: scoped });
  await prisma.digitalPurchase.deleteMany({ where: scoped });
  await prisma.book.deleteMany({ where: { title: { startsWith: TITLE_PREFIX } } });
  await prisma.sheetImportRow.deleteMany({ where: { rowId: { startsWith: ROW_PREFIX } } });
});

function mockSheetFetch(csv: string, contentType = "text/csv; charset=utf-8"): void {
  global.fetch = vi.fn().mockResolvedValue({
    ok: true,
    headers: new Headers({ "content-type": contentType }),
    text: async () => csv,
  } as Response);
}

const HEADER = "ID,Title,Author,ISBN,Format,Store,Date";

describe("parseCsv", () => {
  it("handles quoted fields, escaped quotes, embedded commas and line breaks", () => {
    const csv = 'a,"b, c","say ""hi""","line\nbreak"\r\nd,e,f,g';
    expect(parseCsv(csv)).toEqual([
      ["a", "b, c", 'say "hi"', "line\nbreak"],
      ["d", "e", "f", "g"],
    ]);
  });

  it("keeps empty trailing fields and ignores a final line break", () => {
    expect(parseCsv("a,,\n")).toEqual([["a", "", ""]]);
  });

  it("strips a leading byte-order mark", () => {
    expect(parseCsv("﻿ID,Title")).toEqual([["ID", "Title"]]);
  });
});

describe("parseSheetFormat", () => {
  it.each([
    ["Hardcover", "HARDCOVER"],
    ["paperback", "PAPERBACK"],
    ["Mass  market", "MASS_MARKET"],
    ["Other", "OTHER"],
    ["Ebook", "EBOOK"],
    ["Kindle", "EBOOK"],
    ["Audiobook", "AUDIOBOOK"],
  ])("maps %s to %s", (input, expected) => {
    expect(parseSheetFormat(input)).toBe(expected);
  });

  it("returns null for an unknown format", () => {
    expect(parseSheetFormat("scroll")).toBeNull();
  });
});

describe("parseSheetDate", () => {
  it("parses YYYY-MM-DD as midnight UTC", () => {
    expect(parseSheetDate("2026-12-13")?.toISOString()).toBe("2026-12-13T00:00:00.000Z");
  });

  it("treats other formats and impossible dates as no date", () => {
    expect(parseSheetDate("12/13/2026")).toBeNull();
    expect(parseSheetDate("2026-02-30")).toBeNull();
    expect(parseSheetDate("")).toBeNull();
  });
});

describe("parseSheetRows", () => {
  it("reads columns by header name in any order", () => {
    const { rows, skipped } = parseSheetRows([
      ["format", "TITLE", "id", "author"],
      ["Paperback", "Some Book", "r1", "Someone"],
    ]);
    expect(skipped).toEqual([]);
    expect(rows).toEqual([
      {
        line: 2,
        rowId: "r1",
        title: "Some Book",
        author: "Someone",
        isbn: "",
        format: "PAPERBACK",
        store: null,
        purchasedAt: null,
      },
    ]);
  });

  it("throws when a required column is missing", () => {
    expect(() => parseSheetRows([["Title", "Format"]])).toThrow(/missing column\(s\): id/);
  });

  it("skips blank rows silently and reports invalid ones with their sheet row number", () => {
    const { rows, skipped } = parseSheetRows([
      ["ID", "Title", "Format"],
      ["", "", ""],
      ["", "No Id", "Paperback"],
      ["r2", "", "Paperback"],
      ["r3", "Bad Format", "scroll"],
      ["r4", "Good", "Ebook"],
      ["r4", "Dup", "Ebook"],
    ]);
    expect(rows.map((r) => r.rowId)).toEqual(["r4"]);
    expect(skipped).toEqual([
      { line: 3, reason: "missing ID" },
      { line: 4, reason: "missing Title" },
      { line: 5, reason: 'unknown Format "scroll"' },
      { line: 7, reason: "duplicate ID r4" },
    ]);
  });
});

describe("syncSheetImports", () => {
  it("creates a book with a physical copy for a physical row, once", async () => {
    mockSheetFetch(
      `${HEADER}\n${ROW_PREFIX}1,${TITLE_PREFIX} Physical New,Jane Doe,,Hardcover,,2026-12-13\n`,
    );

    const first = await syncSheetImports("https://example.com/sheet.csv");
    expect(first.imported).toBe(1);

    const second = await syncSheetImports("https://example.com/sheet.csv");
    expect(second.imported).toBe(0);

    const books = await prisma.book.findMany({
      where: { title: `${TITLE_PREFIX} Physical New` },
      include: { copies: true },
    });
    expect(books).toHaveLength(1);
    expect(books[0].author).toBe("Jane Doe");
    expect(books[0].copies.map((c) => c.format)).toEqual(["HARDCOVER"]);
  });

  it("records an ebook purchase as a new book with hasEbook set", async () => {
    mockSheetFetch(
      `${HEADER}\n${ROW_PREFIX}2,${TITLE_PREFIX} Ebook New,,,Ebook,Amazon Kindle,2026-10-23\n`,
    );

    await syncSheetImports("https://example.com/sheet.csv");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: `${TITLE_PREFIX} Ebook New` },
      include: { digitalPurchases: true, ebookCopies: true },
    });
    expect(book.hasEbook).toBe(true);
    expect(book.hasAudiobook).toBe(false);
    expect(book.ebookCopies).toHaveLength(0);
    expect(book.digitalPurchases).toHaveLength(1);
    expect(book.digitalPurchases[0]).toMatchObject({ format: "EBOOK", store: "Amazon Kindle" });
    expect(book.digitalPurchases[0].purchasedAt?.toISOString()).toBe("2026-10-23T00:00:00.000Z");
  });

  it("attaches an audiobook purchase to an existing physical book by title", async () => {
    const existing = await prisma.book.create({
      data: {
        title: `${TITLE_PREFIX} Existing Physical`,
        copies: { create: { format: "PAPERBACK" } },
      },
    });
    mockSheetFetch(`${HEADER}\n${ROW_PREFIX}3,${TITLE_PREFIX} Existing Physical,,,Audiobook,,\n`);

    await syncSheetImports("https://example.com/sheet.csv");

    const updated = await prisma.book.findUniqueOrThrow({
      where: { id: existing.id },
      include: { digitalPurchases: true },
    });
    expect(updated.hasAudiobook).toBe(true);
    expect(updated.digitalPurchases.map((p) => p.format)).toEqual(["AUDIOBOOK"]);
    expect(
      await prisma.book.count({ where: { title: `${TITLE_PREFIX} Existing Physical` } }),
    ).toBe(1);
  });

  it("attaches a physical row to an ebook created earlier in the same run", async () => {
    mockSheetFetch(
      `${HEADER}\n` +
        `${ROW_PREFIX}6,${TITLE_PREFIX} Same Run,,,Ebook,,\n` +
        `${ROW_PREFIX}7,${TITLE_PREFIX} Same Run,,,Paperback,,\n`,
    );

    const result = await syncSheetImports("https://example.com/sheet.csv");
    expect(result.imported).toBe(2);

    const books = await prisma.book.findMany({
      where: { title: `${TITLE_PREFIX} Same Run` },
      include: { copies: true, digitalPurchases: true },
    });
    expect(books).toHaveLength(1);
    expect(books[0].copies.map((c) => c.format)).toEqual(["PAPERBACK"]);
    expect(books[0].digitalPurchases.map((p) => p.format)).toEqual(["EBOOK"]);
  });

  it("prefers an exact title over an older book in the same series", async () => {
    const older = await prisma.book.create({
      data: { title: `${TITLE_PREFIX} Saga: Book One`, hasEbook: true },
    });
    const newer = await prisma.book.create({
      data: { title: `${TITLE_PREFIX} Saga: Book Two`, hasEbook: true },
    });
    mockSheetFetch(`${HEADER}\n${ROW_PREFIX}8,${TITLE_PREFIX} Saga: Book Two,,,Audiobook,,\n`);

    await syncSheetImports("https://example.com/sheet.csv");

    expect(await prisma.digitalPurchase.count({ where: { bookId: newer.id } })).toBe(1);
    expect(await prisma.digitalPurchase.count({ where: { bookId: older.id } })).toBe(0);
  });

  it("keeps the oldest match when an existing book becomes digitally owned mid-run", async () => {
    const older = await prisma.book.create({
      data: {
        title: `${TITLE_PREFIX} Twice Owned`,
        isbn: "9780000000017",
        copies: { create: { format: "HARDCOVER" } },
      },
    });
    const newer = await prisma.book.create({
      data: { title: `${TITLE_PREFIX} Twice Owned`, hasEbook: true },
    });
    mockSheetFetch(
      `${HEADER}\n` +
        `${ROW_PREFIX}9,${TITLE_PREFIX} Twice Owned,,9780000000017,Ebook,,\n` +
        `${ROW_PREFIX}10,${TITLE_PREFIX} Twice Owned,,,Paperback,,\n`,
    );

    const result = await syncSheetImports("https://example.com/sheet.csv");
    expect(result.imported).toBe(2);

    // The ebook row matched the older book by ISBN, so the physical row
    // joins that older book too rather than the newer one.
    expect(await prisma.physicalCopy.count({ where: { bookId: older.id } })).toBe(2);
    expect(await prisma.physicalCopy.count({ where: { bookId: newer.id } })).toBe(0);
  });

  it("keeps distinct titles with no Latin letters apart", async () => {
    // These normalize to an empty string, so they can't use the title prefix
    // the shared cleanup relies on.
    const titles = ["三体测试书", "雪国测试书"];
    try {
      const existing = await prisma.book.create({ data: { title: titles[0], hasEbook: true } });
      mockSheetFetch(`${HEADER}\n${ROW_PREFIX}11,${titles[1]},,,Ebook,,\n`);

      await syncSheetImports("https://example.com/sheet.csv");

      expect(await prisma.digitalPurchase.count({ where: { bookId: existing.id } })).toBe(0);
      expect(await prisma.book.count({ where: { title: titles[1] } })).toBe(1);
    } finally {
      const scoped = { book: { title: { in: titles } } };
      await prisma.digitalPurchase.deleteMany({ where: scoped });
      await prisma.book.deleteMany({ where: { title: { in: titles } } });
    }
  });

  it("rechecks the catalog before creating a book its snapshot missed", async () => {
    // Stands in for a book another sync created after this run loaded its
    // pools: the first catalog load doesn't see it.
    const existing = await prisma.book.create({
      data: { title: `${TITLE_PREFIX} Created Meanwhile`, hasEbook: true },
    });
    vi.spyOn(prisma.book, "findMany").mockResolvedValueOnce([]);
    mockSheetFetch(`${HEADER}\n${ROW_PREFIX}12,${TITLE_PREFIX} Created Meanwhile,,,Ebook,,\n`);

    await syncSheetImports("https://example.com/sheet.csv");

    expect(await prisma.book.count({ where: { title: `${TITLE_PREFIX} Created Meanwhile` } })).toBe(1);
    expect(await prisma.digitalPurchase.count({ where: { bookId: existing.id } })).toBe(1);
  });

  it("rolls back a row's book when its import marker can't be recorded", async () => {
    // The marker already exists, but the up-front check is made to miss it,
    // so the marker insert fails on its primary key inside the transaction.
    await prisma.sheetImportRow.create({ data: { rowId: `${ROW_PREFIX}5`, bookId: "none" } });
    vi.spyOn(prisma.sheetImportRow, "findMany").mockResolvedValueOnce([]);
    mockSheetFetch(`${HEADER}\n${ROW_PREFIX}5,${TITLE_PREFIX} Rolled Back,,,Ebook,,\n`);

    const result = await syncSheetImports("https://example.com/sheet.csv");
    expect(result.imported).toBe(0);
    expect(result.failed).toHaveLength(1);
    expect(await prisma.book.count({ where: { title: `${TITLE_PREFIX} Rolled Back` } })).toBe(0);
  });

  it("leaves a failed row unrecorded so it is retried on the next run", async () => {
    // Force a database failure on the first attempt only.
    vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("db down"));
    mockSheetFetch(`${HEADER}\n${ROW_PREFIX}4,${TITLE_PREFIX} Retry Me,,,Ebook,,\n`);

    const first = await syncSheetImports("https://example.com/sheet.csv");
    expect(first.imported).toBe(0);
    expect(first.failed).toEqual([{ line: 2, reason: "db down" }]);
    expect(await prisma.sheetImportRow.count({ where: { rowId: `${ROW_PREFIX}4` } })).toBe(0);

    const second = await syncSheetImports("https://example.com/sheet.csv");
    expect(second.imported).toBe(1);
  });

  it("rejects a sign-in web page in place of CSV with a clear error", async () => {
    mockSheetFetch("<html>Sign in</html>", "text/html; charset=utf-8");
    await expect(syncSheetImports("https://example.com/sheet.csv")).rejects.toThrow(
      /web page, not CSV/,
    );
  });
});
