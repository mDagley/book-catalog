// The bulk ISBN fill (issue #125), the other half of the cover fill: download
// the books with no cover and no ISBN, fill in their ISBN column in a
// spreadsheet, and paste or upload it back. Once a book has an ISBN, the
// 30-minute cover lookup (catalogCovers.ts, tbrCovers.ts) fetches its cover.
//
// Same pattern as the tag import (tagImport.ts): rows are matched by their id
// column, never by title, so a row can only change the one copy or to-buy
// row it came from. Catalog rows are print copies (each edition keeps its
// own ISBN); to-buy rows are the to-buy rows themselves. A blank cell changes
// nothing, and "Only fill blanks" leaves an ISBN already there alone.
//
// An ISBN that already belongs to another book is refused: ISBNs are how the
// app tells books apart (editions.ts, the Audiobookshelf sync, to-buy
// ownership), so one typed onto the wrong row would tie two books together.

import { prisma } from "@/lib/prisma";
import { parseCsv } from "@/lib/readingImport";
import { catalogLookupIsbn, OTHER_FORMAT_ISBNS_SELECT } from "@/lib/catalogCovers";
import { isbnForms, isbnKey, isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { toCsv } from "@/lib/csvExport";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { printIsbnClash, printIsbnProblem } from "@/lib/isbnReview";
import type { BackfillList } from "@/lib/coverBackfill";

export const MAX_ISBN_IMPORT_ROWS = 5000;

export interface IsbnImportRow {
  line: number;
  id: string;
  isbn: string;
}

export interface ParsedIsbnImport {
  rows: IsbnImportRow[];
  ignoredColumns: string[];
}

export function parseIsbnImportText(text: string): ParsedIsbnImport | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Paste the rows or choose a file first." };
  const [header, ...body] = parseCsv(trimmed);
  const names = (header ?? []).map((name) => name.trim().toLowerCase());
  const idIndex = names.indexOf("id");
  const isbnIndex = names.indexOf("isbn");
  if (idIndex === -1 || isbnIndex === -1) {
    return { error: "The first row needs an id column and an isbn column, as in the download on this page." };
  }
  const rows: IsbnImportRow[] = [];
  body.forEach((cells, i) => {
    if (cells.every((cell) => cell.trim() === "")) return;
    rows.push({ line: i + 2, id: (cells[idIndex] ?? "").trim(), isbn: (cells[isbnIndex] ?? "").trim() });
  });
  if (rows.length === 0) return { error: "There are no rows under the first row." };
  if (rows.length > MAX_ISBN_IMPORT_ROWS) {
    return { error: `That's more than ${MAX_ISBN_IMPORT_ROWS} rows. Split it into smaller batches.` };
  }
  const ignoredColumns = (header ?? [])
    .map((name) => name.trim())
    .filter((_, index) => index !== idIndex && index !== isbnIndex && names[index] !== "");
  return { rows, ignoredColumns };
}

// Why a cell isn't an ISBN, in words that point at the usual spreadsheet
// mishaps, or null when it is one.
export function isbnProblem(cell: string): string | null {
  if (/^\d+(\.\d+)?e\+?\d+$/i.test(cell.trim())) {
    return "The spreadsheet turned this ISBN into a number like 9.78E+12. Format the column as text and type it again.";
  }
  if (!isValidIsbn(cell)) {
    const digits = normalizeIsbn(cell);
    return digits.length === 9 || digits.length === 12
      ? "Not an ISBN: one digit short. A spreadsheet may have dropped a leading 0."
      : "Not an ISBN: it needs 13 digits, or 10 with an X allowed last.";
  }
  return null;
}

export interface IsbnImportChange {
  line: number;
  id: string;
  title: string;
  before: string | null;
  isbn: string;
}

export interface IsbnImportReport {
  changed: IsbnImportChange[];
  // Blank cells, the same ISBN as now, or (with onlyEmpty) a row that
  // already had one.
  unchanged: number;
  notFound: { line: number; id: string }[];
  errors: { line: number; id: string; error: string }[];
  repeated: { line: number; id: string; firstLine: number }[];
  // The ISBN changed (an edit, a sync) after the import read it; left as is.
  changedMeanwhile: { line: number; id: string }[];
  ignoredColumns: string[];
}

interface Target {
  id: string;
  bookId: string | null;
  title: string;
  isbn: string | null;
  // Catalog rows only: the book's ebook and audiobook ISBNs, which a print
  // copy can't take (issue #137).
  ebookIsbns: (string | null)[];
  audiobookIsbns: (string | null)[];
}

async function loadTargets(list: BackfillList, ids: string[]): Promise<Map<string, Target>> {
  if (list === "catalog") {
    const copies = await prisma.physicalCopy.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        isbn: true,
        book: {
          select: {
            id: true,
            title: true,
            ebookCopies: { select: { isbn: true } },
            audiobookCopies: { select: { isbn: true } },
          },
        },
      },
    });
    return new Map(
      copies.map((c) => [
        c.id,
        {
          id: c.id,
          bookId: c.book.id,
          title: c.book.title,
          isbn: c.isbn,
          ebookIsbns: c.book.ebookCopies.map((e) => e.isbn),
          audiobookIsbns: c.book.audiobookCopies.map((a) => a.isbn),
        },
      ]),
    );
  }
  const items = await prisma.goodreadsTbrItem.findMany({
    where: { id: { in: ids }, owned: false },
    select: { id: true, title: true, isbn: true },
  });
  return new Map(
    items.map((i) => [i.id, { id: i.id, bookId: null, title: i.title, isbn: i.isbn, ebookIsbns: [], audiobookIsbns: [] }]),
  );
}

// The title of the catalog book, other than `exceptBookId`, that has this
// ISBN on it or on one of its copies, in whichever form (ISBN-10 or ISBN-13)
// it was stored. Shared with the bulk edit (bulkEdit.ts, copyBulkEdit.ts).
export async function isbnOwner(
  db: Pick<typeof prisma, "book">,
  isbn: string,
  exceptBookId: string | null,
): Promise<string | null> {
  const forms = { in: isbnForms(isbn) };
  const book = await db.book.findFirst({
    where: {
      ...(exceptBookId ? { id: { not: exceptBookId } } : {}),
      OR: [
        { isbn: forms },
        { copies: { some: { isbn: forms } } },
        { ebookCopies: { some: { isbn: forms } } },
        { audiobookCopies: { some: { isbn: forms } } },
      ],
    },
    select: { title: true },
  });
  return book?.title ?? null;
}

// Locks an ISBN for the rest of the transaction, by its ISBN-13 form, so
// every save that gives out an ISBN (this fill, the bulk edit) waits for any
// other save of either spelling. Shared with the bulk edit.
export async function lockIsbn(tx: Pick<typeof prisma, "$queryRaw">, isbn: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`isbn:${isbnKey(isbn)}`}))) AS lock`;
}

type SaveResult = "saved" | "gone" | "conflict" | { owner: string } | { clash: string };

// The ownership check and the write happen together under a lock on the
// ISBN, so two imports running at once can't both give it to different
// books.
async function saveIsbn(list: BackfillList, target: Target, isbn: string): Promise<SaveResult> {
  return prisma.$transaction(async (tx) => {
    await lockIsbn(tx, isbn);
    const owner = await isbnOwner(tx, isbn, target.bookId);
    if (owner) return { owner };
    if (list === "catalog" && target.bookId) {
      const clash = await printIsbnProblem(target.bookId, isbn, tx);
      if (clash) return { clash };
    }
    const where = { id: target.id, isbn: target.isbn };
    const { count } =
      list === "catalog"
        ? await tx.physicalCopy.updateMany({ where, data: { isbn } })
        : // A new ISBN gets its own cover lookup.
          await tx.goodreadsTbrItem.updateMany({
            where: { ...where, owned: false },
            data: { isbn, coverCheckedAt: null, coverFetchFailureReason: null },
          });
    if (count > 0) return "saved";
    const stillThere =
      list === "catalog"
        ? await tx.physicalCopy.count({ where: { id: target.id } })
        : await tx.goodreadsTbrItem.count({ where: { id: target.id, owned: false } });
    return stillThere > 0 ? "conflict" : "gone";
  });
}

function ownerError(list: BackfillList, owner: string): string {
  return list === "catalog"
    ? `This ISBN is already on "${owner}" in the catalog.`
    : `This ISBN is on "${owner}" in the catalog, so this book may already be owned.`;
}

// Checks every row; with commit, saves the ones that change something.
export async function runIsbnImport(
  list: BackfillList,
  parsed: ParsedIsbnImport,
  options: { commit: boolean; onlyEmpty: boolean },
): Promise<IsbnImportReport> {
  const report: IsbnImportReport = {
    changed: [],
    unchanged: 0,
    notFound: [],
    errors: [],
    repeated: [],
    changedMeanwhile: [],
    ignoredColumns: parsed.ignoredColumns,
  };
  const firstLineById = new Map<string, number>();
  const candidates: IsbnImportRow[] = [];
  for (const row of parsed.rows) {
    if (!row.id) {
      report.errors.push({ line: row.line, id: "", error: "No id" });
      continue;
    }
    const first = firstLineById.get(row.id);
    if (first !== undefined) {
      report.repeated.push({ line: row.line, id: row.id, firstLine: first });
      continue;
    }
    firstLineById.set(row.id, row.line);
    candidates.push(row);
  }

  const targets = await loadTargets(
    list,
    candidates.map((row) => row.id),
  );
  // An ISBN given to one book earlier in this file can't go on another.
  const takenInFile = new Map<string, { line: number; key: string }>();

  for (const row of candidates) {
    const target = targets.get(row.id);
    if (!target) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    if (!row.isbn) {
      report.unchanged++;
      continue;
    }
    const problem = isbnProblem(row.isbn);
    if (problem) {
      report.errors.push({ line: row.line, id: row.id, error: problem });
      continue;
    }
    const isbn = normalizeIsbn(row.isbn);
    const current = target.isbn ? normalizeIsbn(target.isbn) : null;
    // A junk value already there (not an ISBN) counts as blank.
    if (current === isbn || (options.onlyEmpty && target.isbn && isValidIsbn(target.isbn))) {
      report.unchanged++;
      continue;
    }
    const key = target.bookId ?? target.id;
    const earlier = takenInFile.get(isbnKey(isbn));
    if (earlier && earlier.key !== key) {
      report.errors.push({ line: row.line, id: row.id, error: `Same ISBN as line ${earlier.line}, a different book.` });
      continue;
    }
    const owner = await isbnOwner(prisma, isbn, target.bookId);
    if (owner) {
      report.errors.push({ line: row.line, id: row.id, error: ownerError(list, owner) });
      continue;
    }
    const clash = list === "catalog" ? printIsbnClash(isbn, target) : null;
    if (clash) {
      report.errors.push({ line: row.line, id: row.id, error: clash });
      continue;
    }
    takenInFile.set(isbnKey(isbn), { line: row.line, key });
    const change = { line: row.line, id: row.id, title: target.title, before: target.isbn, isbn };
    if (options.commit) {
      const result = await saveIsbn(list, target, isbn);
      if (result === "gone") {
        report.notFound.push({ line: row.line, id: row.id });
        continue;
      }
      if (result === "conflict") {
        report.changedMeanwhile.push({ line: row.line, id: row.id });
        continue;
      }
      if (typeof result === "object") {
        const error = "owner" in result ? ownerError(list, result.owner) : result.clash;
        report.errors.push({ line: row.line, id: row.id, error });
        continue;
      }
    }
    report.changed.push(change);
  }
  // ISBNs decide which books the Duplicates page offers to merge, and its
  // groups are saved, so they're worked out again after a catalog change
  // (as editing a copy's ISBN does).
  if (options.commit && list === "catalog" && report.changed.length > 0) {
    await refreshDuplicateGroupsCache();
  }
  return report;
}

const PHYSICAL_FORMAT_NAMES: Record<string, string> = {
  HARDCOVER: "Hardcover",
  PAPERBACK: "Paperback",
  MASS_MARKET: "Mass market",
  OTHER: "Other",
};

export const CATALOG_ISBN_HEADER = ["id", "title", "author", "format", "publisher", "publish_year", "isbn"] as const;
export const TBR_ISBN_HEADER = ["id", "title", "author", "isbn"] as const;

// The download: books that show no cover and that the ISBN lookup can't
// help because they have no usable ISBN. Catalog rows are their print
// copies; the isbn column holds whatever the copy has now (usually blank).
export async function buildIsbnFillCsv(list: BackfillList): Promise<{ csv: string; rows: number }> {
  if (list === "catalog") {
    const noCover = { coverImagePath: { not: null } };
    const books = await prisma.book.findMany({
      where: {
        copies: { some: {}, none: noCover },
        ebookCopies: { none: noCover },
        audiobookCopies: { none: noCover },
      },
      select: {
        id: true,
        title: true,
        author: true,
        isbn: true,
        copies: {
          select: { id: true, isbn: true, format: true, publisher: true, publishYear: true },
          orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        },
        ...OTHER_FORMAT_ISBNS_SELECT,
      },
      orderBy: [{ title: "asc" }, { id: "asc" }],
    });
    const rows = books
      .filter((book) => catalogLookupIsbn(book) === null)
      .flatMap((book) =>
        book.copies.map((copy) => [
          copy.id,
          book.title,
          book.author,
          PHYSICAL_FORMAT_NAMES[copy.format] ?? copy.format,
          copy.publisher,
          copy.publishYear,
          copy.isbn,
        ]),
      );
    return { csv: toCsv(CATALOG_ISBN_HEADER, rows), rows: rows.length };
  }
  const items = await prisma.goodreadsTbrItem.findMany({
    where: { owned: false, coverImagePath: null },
    select: { id: true, title: true, author: true, isbn: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  // A junk value ("unknown", a cut-off number) counts as no ISBN, as the
  // import treats it.
  const rows = items.filter((item) => !item.isbn || !isValidIsbn(item.isbn)).map((item) => [item.id, item.title, item.author, item.isbn]);
  return { csv: toCsv(TBR_ISBN_HEADER, rows), rows: rows.length };
}

export function isbnFillFilename(list: BackfillList, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return list === "catalog" ? `catalog-isbns-to-fill-${day}.csv` : `to-buy-isbns-to-fill-${day}.csv`;
}
