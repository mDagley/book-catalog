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
import type { BookFormat } from "@/lib/books";
import { normalizeIsbn } from "@/lib/isbn";
import { createTitleIndex, normalizeTitle, type TitleIndex } from "@/lib/matching";
import { markTbrItemsOwnedByTitles } from "@/lib/tbrGap";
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

// A sheet row's own book match, decided BEFORE any write so the writes for a
// row (plus its SheetImportRow marker) fit in one short transaction.
type RowPlan =
  | { kind: "attach"; bookId: string; title: string }
  | { kind: "create" };

interface PoolBook {
  id: string;
  title: string;
  // Creation rank: the book's position in the createdAt-ordered catalog
  // load, or past the end for books created during this run.
  order: number;
}

// The candidate pool GROWS during a sync (books created by earlier rows, and
// existing books that become digitally owned, are added), so this keeps an
// incrementally-extended index rather than a frozen snapshot -- the same
// shape as ownedPhysicalSync's createPoolMatcher. The title index is built
// lazily on the first fuzzy lookup and reused until add() invalidates it,
// instead of rebuilding titleForms()/charCounts() for the whole catalog on
// every row.
//
// Books are kept in creation order however they arrive, so both tiers keep
// the OLDEST match on a tie -- the same rule as createBookWithCopyData's
// createdAt-ordered lookups.
interface PoolMatcher {
  find(title: string): PoolBook | null;
  add(book: PoolBook): void;
}

// The exact-tier key: the normalized title, or the original title itself
// when normalizing leaves nothing (see find()).
function exactKey(title: string): string {
  return normalizeTitle(title) || `raw:${title.trim().toLowerCase()}`;
}

function createPoolMatcher(pool: PoolBook[]): PoolMatcher {
  const books: PoolBook[] = [];
  const ids = new Set<string>();
  const byNormalizedTitle = new Map<string, PoolBook>();
  let cachedIndex: TitleIndex<PoolBook> | null = null;
  const add = (book: PoolBook) => {
    if (ids.has(book.id)) return;
    ids.add(book.id);
    let at = books.length;
    while (at > 0 && books[at - 1].order > book.order) at--;
    books.splice(at, 0, book);
    const key = exactKey(book.title);
    const current = byNormalizedTitle.get(key);
    if (!current || current.order > book.order) byNormalizedTitle.set(key, book);
    cachedIndex = null;
  };
  for (const book of pool) add(book);
  return {
    add,
    find(title: string): PoolBook | null {
      // Exact tier first: two books in one series ("Saga: Book One" and
      // "Saga: Book Two") can both score 100 in the fuzzy tier through their
      // shared pre-colon form, so an exact title must win outright.
      const exact = byNormalizedTitle.get(exactKey(title));
      if (exact) return exact;
      // A title with no Latin letters or digits (三体, 雪国) normalizes to an
      // empty string, and every such title would look identical to the
      // fuzzy tier too -- so only an exact match of the original counts.
      if (!normalizeTitle(title)) return null;
      cachedIndex ??= createTitleIndex(books);
      return cachedIndex.findBest(title);
    },
  };
}

interface SyncPools {
  // Every book: a purchase of a title already owned in any format belongs on
  // that same Book row, which is also how the ABS sync attaches a new
  // ebook/audiobook to an existing physical book.
  digital: PoolMatcher;
  // Only books owned digitally: a physical row reattaches to an existing
  // ebook/audiobook entry by title, but physical-only books are never
  // deduplicated against each other -- the same rule as
  // createBookWithCopyData's fuzzy fallback.
  physical: PoolMatcher;
  // Creation rank of every book seen this run, by id.
  order: Map<string, number>;
}

async function loadPools(): Promise<SyncPools> {
  const books = await prisma.book.findMany({
    select: { id: true, title: true, hasEbook: true, hasAudiobook: true },
    orderBy: { createdAt: "asc" },
  });
  const ranked = books.map((b, order) => ({ ...b, order }));
  const toPoolBook = ({ id, title, order }: PoolBook): PoolBook => ({ id, title, order });
  return {
    digital: createPoolMatcher(ranked.map(toPoolBook)),
    physical: createPoolMatcher(
      ranked.filter((b) => b.hasEbook || b.hasAudiobook).map(toPoolBook),
    ),
    order: new Map(ranked.map((b) => [b.id, b.order])),
  };
}

// Matches by ISBN first (oldest first, same rule as createBookWithCopyData),
// then by title against the row's pool. Before concluding a row is a new
// book, the pools are reloaded and checked again: they are a snapshot from
// the start of the run, and a manual Goodreads refresh running at the same
// time can create the same title in between -- the race ownedPhysicalSync's
// fresh recheck guards against (duplicate rows seen in production).
async function planRow(row: SheetRow, pools: SyncPools): Promise<RowPlan> {
  const isbn = normalizeIsbn(row.isbn) || null;
  if (isbn) {
    const byIsbn = await prisma.book.findFirst({
      where: { isbn },
      orderBy: { createdAt: "asc" },
      select: { id: true, title: true },
    });
    if (byIsbn) return { kind: "attach", bookId: byIsbn.id, title: byIsbn.title };
  }
  const isDigital = row.format === "EBOOK" || row.format === "AUDIOBOOK";
  const pool = () => (isDigital ? pools.digital : pools.physical);
  let match = pool().find(row.title);
  if (!match) {
    Object.assign(pools, await loadPools());
    match = pool().find(row.title);
  }
  return match ? { kind: "attach", bookId: match.id, title: match.title } : { kind: "create" };
}

// Writes one row's book, copy or purchase AND its SheetImportRow marker in a
// single transaction, so a failure (or the process stopping) between them
// can never leave an imported row unrecorded and re-imported next run
// (Copilot review finding on PR #57). Never edits or removes anything else.
async function writeRow(row: SheetRow, plan: RowPlan): Promise<{ bookId: string }> {
  const isDigital = row.format === "EBOOK" || row.format === "AUDIOBOOK";
  const flag = row.format === "EBOOK" ? { hasEbook: true } : { hasAudiobook: true };
  const purchase = {
    format: row.format as "EBOOK" | "AUDIOBOOK",
    store: row.store,
    purchasedAt: row.purchasedAt,
  };
  const copy = {
    format: row.format as BookFormat,
    publisher: null,
    publishYear: null,
    specialNotes: null,
    coverImagePath: null,
  };

  return prisma.$transaction(async (tx) => {
    let bookId: string;
    if (plan.kind === "attach") {
      bookId = plan.bookId;
      if (isDigital) {
        await tx.digitalPurchase.create({ data: { ...purchase, bookId } });
        await tx.book.update({ where: { id: bookId }, data: flag });
      } else {
        await tx.physicalCopy.create({ data: { ...copy, bookId } });
      }
    } else {
      const series = parseSeriesFromTitle(row.title);
      const book = await tx.book.create({
        data: {
          title: row.title,
          author: row.author || null,
          isbn: normalizeIsbn(row.isbn) || null,
          // seriesManual stays false: this is a derived value, not a hand-edit.
          seriesName: series?.seriesName ?? null,
          seriesPosition: series?.seriesPosition ?? null,
          ...(isDigital
            ? { ...flag, digitalPurchases: { create: purchase } }
            : { copies: { create: copy } }),
        },
        select: { id: true },
      });
      bookId = book.id;
    }
    await tx.sheetImportRow.create({ data: { rowId: row.rowId, bookId } });
    return { bookId };
  });
}

export interface SheetImportResult {
  imported: number;
  skipped: SkippedSheetRow[];
  failed: SkippedSheetRow[];
}

// Reads the sheet and imports every row whose ID hasn't been imported
// before. Only ever adds books, copies and purchases; never edits or removes
// anything.
export async function syncSheetImports(csvUrl: string): Promise<SheetImportResult> {
  const csv = await fetchSheetCsv(csvUrl);
  const { rows, skipped } = parseSheetRows(parseCsv(csv));

  for (const s of skipped) {
    console.warn(`Books to add sheet: skipped row ${s.line} (${s.reason})`);
  }

  const alreadyImported = new Set(
    (
      await prisma.sheetImportRow.findMany({
        where: { rowId: { in: rows.map((r) => r.rowId) } },
        select: { rowId: true },
      })
    ).map((r) => r.rowId),
  );
  const pending = rows.filter((r) => !alreadyImported.has(r.rowId));
  // Steady state: every row already imported, so no catalog scan at all.
  if (pending.length === 0) {
    return { imported: 0, skipped, failed: [] };
  }

  const pools = await loadPools();
  const createdTitles: string[] = [];
  let imported = 0;
  const failed: SkippedSheetRow[] = [];
  for (const row of pending) {
    try {
      const plan = await planRow(row, pools);
      const { bookId } = await writeRow(row, plan);
      imported++;
      // Only after the transaction commits, so a rolled-back row never
      // becomes a match candidate for later rows.
      const isDigital = row.format === "EBOOK" || row.format === "AUDIOBOOK";
      if (plan.kind === "create") {
        createdTitles.push(row.title);
        const order = pools.order.size;
        pools.order.set(bookId, order);
        pools.digital.add({ id: bookId, title: row.title, order });
      }
      if (isDigital) {
        // Now owned digitally, so a later physical row may attach to it. An
        // existing book keeps its original creation rank in that pool.
        pools.physical.add({
          id: bookId,
          title: plan.kind === "create" ? row.title : plan.title,
          order: pools.order.get(bookId) ?? pools.order.size,
        });
      }
    } catch (error) {
      // Rolled back and not recorded in SheetImportRow, so the row is
      // retried next run.
      console.error(`Books to add sheet: row ${row.line} (ID ${row.rowId}) failed:`, error);
      failed.push({
        line: row.line,
        reason: error instanceof Error ? error.message : "import failed",
      });
    }
  }

  // One TBR ownership pass for the whole run, as the ABS and owned-physical
  // syncs do -- see markTbrItemsOwnedByTitles for why sync paths must batch.
  await markTbrItemsOwnedByTitles(createdTitles);

  // New books can duplicate an already-owned title, same as the other
  // syncs -- see the data freshness model note on refreshDuplicateGroupsCache().
  if (imported > 0) {
    await refreshDuplicateGroupsCache();
  }

  return { imported, skipped, failed };
}
