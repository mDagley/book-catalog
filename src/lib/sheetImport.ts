// Imports new books from the "Books to add" Google Sheet.
//
// The sheet is filled in outside this app (by an assistant working from
// photos of new physical books and from ebook/audiobook purchase receipts),
// published to the web as CSV, and read here on the same 30-minute schedule
// as the Goodreads syncs. Reading a published CSV means this app never has to
// hand out a write credential to whatever fills the sheet in: the sheet is
// the only thing it ever writes to.
//
// Each row carries its own ID, and every imported ID is recorded in
// SheetImportRow, so a row is applied exactly once however many times the
// sheet is read. A row that fails validation or errors is NOT recorded, so
// fixing it in the sheet gets it imported on the next run.
//
// Expected columns (header row, any order, case-insensitive):
//   ID, Title, Author, ISBN, Format, Store, Date
// Format is one of: Hardcover, Paperback, Mass market, Other, Ebook, Audiobook.
// Date is YYYY-MM-DD (the purchase date; optional).

import { prisma } from "@/lib/prisma";
import { createBookWithCopyData, type BookFormat } from "@/lib/books";
import { normalizeIsbn } from "@/lib/isbn";
import { findBestTitleMatch } from "@/lib/matching";
import { markTbrItemsOwnedByTitle } from "@/lib/tbrGap";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { parseSeriesFromTitle } from "@/lib/series";
import { fetchWithTimeout } from "@/lib/fetchWithTimeout";

const SHEET_FETCH_TIMEOUT_MS = 30_000;

export type SheetFormat = BookFormat | "EBOOK" | "AUDIOBOOK";

export interface SheetRow {
  // 1-based row number in the sheet, for log messages.
  line: number;
  rowId: string;
  title: string;
  author: string;
  isbn: string;
  format: SheetFormat;
  store: string | null;
  purchasedAt: Date | null;
}

export interface SkippedSheetRow {
  line: number;
  reason: string;
}

// Minimal RFC 4180 CSV parser: quoted fields, "" escapes, commas and line
// breaks inside quotes, and CRLF or LF row endings. Google Sheets' CSV
// export never needs more than that, so no dependency for it.
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  // Google's export has no BOM today, but a hand-made CSV often does.
  const input = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (inQuotes) {
      if (ch === '"') {
        if (input[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      row.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
      if (ch === "\r" && input[i + 1] === "\n") i++;
    } else {
      field += ch;
    }
  }
  // Last row, when the file doesn't end in a line break.
  if (field !== "" || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

const FORMAT_ALIASES: Record<string, SheetFormat> = {
  hardcover: "HARDCOVER",
  hardback: "HARDCOVER",
  paperback: "PAPERBACK",
  "trade paperback": "PAPERBACK",
  "mass market": "MASS_MARKET",
  "mass market paperback": "MASS_MARKET",
  mass_market: "MASS_MARKET",
  other: "OTHER",
  ebook: "EBOOK",
  "e-book": "EBOOK",
  kindle: "EBOOK",
  audiobook: "AUDIOBOOK",
  "audio book": "AUDIOBOOK",
  audio: "AUDIOBOOK",
};

export function parseSheetFormat(value: string): SheetFormat | null {
  return FORMAT_ALIASES[value.trim().toLowerCase().replace(/\s+/g, " ")] ?? null;
}

// Only YYYY-MM-DD is accepted (stored as midnight UTC). Anything else is
// treated as "no date" rather than an error: the date is informational and
// shouldn't hold back importing the book itself.
export function parseSheetDate(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, m, d] = match.map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  if (date.getUTCFullYear() !== y || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) {
    return null;
  }
  return date;
}

const REQUIRED_COLUMNS = ["id", "title", "format"] as const;

// Turns parsed CSV rows (header first) into validated SheetRows. `line` in a
// skipped entry is the 1-based sheet row number, so it can be found in the
// sheet directly.
export function parseSheetRows(csvRows: string[][]): {
  rows: SheetRow[];
  skipped: SkippedSheetRow[];
} {
  if (csvRows.length === 0) {
    throw new Error("Books to add sheet is empty (no header row)");
  }
  const header = csvRows[0].map((h) => h.trim().toLowerCase());
  const col = (name: string) => header.indexOf(name);
  const missing = REQUIRED_COLUMNS.filter((name) => col(name) === -1);
  if (missing.length > 0) {
    throw new Error(`Books to add sheet is missing column(s): ${missing.join(", ")}`);
  }

  const idx = {
    id: col("id"),
    title: col("title"),
    author: col("author"),
    isbn: col("isbn"),
    format: col("format"),
    store: col("store"),
    date: col("date"),
  };
  const cell = (row: string[], i: number) => (i === -1 ? "" : (row[i] ?? "").trim());

  const rows: SheetRow[] = [];
  const skipped: SkippedSheetRow[] = [];
  const seenIds = new Set<string>();

  for (let r = 1; r < csvRows.length; r++) {
    const raw = csvRows[r];
    const line = r + 1;
    if (raw.every((v) => v.trim() === "")) continue;

    const rowId = cell(raw, idx.id);
    const title = cell(raw, idx.title);
    const formatText = cell(raw, idx.format);

    if (!rowId) {
      skipped.push({ line, reason: "missing ID" });
      continue;
    }
    if (seenIds.has(rowId)) {
      skipped.push({ line, reason: `duplicate ID ${rowId}` });
      continue;
    }
    seenIds.add(rowId);
    if (!title) {
      skipped.push({ line, reason: "missing Title" });
      continue;
    }
    const format = parseSheetFormat(formatText);
    if (!format) {
      skipped.push({ line, reason: `unknown Format "${formatText}"` });
      continue;
    }

    rows.push({
      line,
      rowId,
      title,
      author: cell(raw, idx.author),
      isbn: cell(raw, idx.isbn),
      format,
      store: cell(raw, idx.store) || null,
      purchasedAt: parseSheetDate(cell(raw, idx.date)),
    });
  }

  return { rows, skipped };
}

export async function fetchSheetCsv(csvUrl: string): Promise<string> {
  const response = await fetchWithTimeout(csvUrl, {}, SHEET_FETCH_TIMEOUT_MS, "Google Sheets");
  if (!response.ok) {
    throw new Error(`Failed to fetch Books to add sheet: HTTP ${response.status}`);
  }
  // A sheet that isn't published (or a link to the editor instead of the CSV
  // export) answers with Google's HTML sign-in page, not CSV -- catch that
  // here with a clear message instead of failing on "missing column(s)".
  const contentType = response.headers.get("content-type") ?? "";
  if (contentType.includes("text/html")) {
    throw new Error(
      "Books to add sheet returned a web page, not CSV -- check that BOOKS_TO_ADD_CSV_URL is the sheet's published CSV link",
    );
  }
  return response.text();
}

// Records an ebook or audiobook purchase. Matches an existing book by ISBN
// (oldest first, same rule as createBookWithCopyData), then by fuzzy title
// against EVERY book -- unlike a physical scan, a purchase of a title already
// owned in any format belongs on that same Book row, which is also how the
// ABS sync attaches a new ebook/audiobook to an existing physical book.
async function importDigitalPurchase(row: SheetRow & { format: "EBOOK" | "AUDIOBOOK" }): Promise<{
  bookId: string;
}> {
  const isbn = normalizeIsbn(row.isbn) || null;
  const flag = row.format === "EBOOK" ? { hasEbook: true } : { hasAudiobook: true };
  const purchase = { format: row.format, store: row.store, purchasedAt: row.purchasedAt };

  let existing: { id: string } | null = null;
  if (isbn) {
    existing = await prisma.book.findFirst({
      where: { isbn },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
  }
  if (!existing) {
    const candidates = await prisma.book.findMany({
      select: { id: true, title: true },
      orderBy: { createdAt: "asc" },
    });
    existing = findBestTitleMatch(candidates, row.title);
  }

  if (existing) {
    await prisma.$transaction([
      prisma.digitalPurchase.create({ data: { ...purchase, bookId: existing.id } }),
      prisma.book.update({ where: { id: existing.id }, data: flag }),
    ]);
    return { bookId: existing.id };
  }

  const series = parseSeriesFromTitle(row.title);
  const book = await prisma.book.create({
    data: {
      title: row.title,
      author: row.author || null,
      isbn,
      // seriesManual stays false: this is a derived value, not a hand-edit.
      seriesName: series?.seriesName ?? null,
      seriesPosition: series?.seriesPosition ?? null,
      ...flag,
      digitalPurchases: { create: purchase },
    },
    select: { id: true },
  });
  await markTbrItemsOwnedByTitle(row.title);
  return { bookId: book.id };
}

async function importRow(row: SheetRow): Promise<{ bookId: string }> {
  if (row.format === "EBOOK" || row.format === "AUDIOBOOK") {
    return importDigitalPurchase({ ...row, format: row.format });
  }
  const result = await createBookWithCopyData({
    title: row.title,
    author: row.author,
    isbn: row.isbn,
    format: row.format,
    publisher: "",
    publishYear: "",
    specialNotes: "",
  });
  if ("error" in result) {
    throw new Error(result.error);
  }
  return result;
}

export interface SheetImportResult {
  imported: number;
  skipped: SkippedSheetRow[];
  failed: SkippedSheetRow[];
}

// Reads the sheet and imports every row whose ID hasn't been imported
// before. Only ever adds books and copies; never edits or removes anything.
export async function syncSheetImports(csvUrl: string): Promise<SheetImportResult> {
  const csv = await fetchSheetCsv(csvUrl);
  const { rows, skipped } = parseSheetRows(parseCsv(csv));

  const alreadyImported = new Set(
    (
      await prisma.sheetImportRow.findMany({
        where: { rowId: { in: rows.map((r) => r.rowId) } },
        select: { rowId: true },
      })
    ).map((r) => r.rowId),
  );

  let imported = 0;
  const failed: SkippedSheetRow[] = [];
  for (const row of rows) {
    if (alreadyImported.has(row.rowId)) continue;
    try {
      const { bookId } = await importRow(row);
      await prisma.sheetImportRow.create({ data: { rowId: row.rowId, bookId } });
      imported++;
    } catch (error) {
      // Not recorded in SheetImportRow, so the row is retried next run.
      console.error(`Books to add sheet: row ${row.line} (ID ${row.rowId}) failed:`, error);
      failed.push({
        line: row.line,
        reason: error instanceof Error ? error.message : "import failed",
      });
    }
  }

  for (const s of skipped) {
    console.warn(`Books to add sheet: skipped row ${s.line} (${s.reason})`);
  }

  // New books can duplicate an already-owned title, same as the other
  // syncs -- see the data freshness model note on refreshDuplicateGroupsCache().
  if (imported > 0) {
    await refreshDuplicateGroupsCache();
  }

  return { imported, skipped, failed };
}
