// The bulk edit: change many catalog books at once by bringing back an
// edited Catalog download (see src/lib/bulkEditFields.ts for how each cell
// is read and which columns are locked). Preview runs every check and saves
// nothing; Apply saves what passed.
//
// Writes go one book at a time, and only while each changed field still
// holds the value the bulk edit read, so a hand edit or a sync that lands
// meanwhile is never overwritten (the tag import's rule). A field the row
// leaves alone is never written. Then the same follow-ups run as on the
// book's own page: TBR ownership after a title change, the duplicate groups
// and ISBN review after a title, author or ISBN change, and categories after
// a genre or themes change.

import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookIdsInSeries, ensureBookCategories, refreshBookCategories } from "@/lib/categories";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { CATALOG_EXPORT_SELECT, toCatalogExportBook } from "@/lib/exportData";
import { isbnForms, isbnKey } from "@/lib/isbn";
import { printIsbnProblem } from "@/lib/isbnReview";
import { getShelfTagVocabulary } from "@/lib/shelfTags";
import { getTagVocabulary } from "@/lib/tags";
import { markTbrItemsOwnedByTitles, recheckOwnedTbrItems } from "@/lib/tbrGap";
import {
  planBulkEditRow,
  showChange,
  type BulkEditBook,
  type BulkEditChange,
  type CellProblem,
  type ParsedBulkEdit,
  type ShownChange,
} from "@/lib/bulkEditFields";

export interface BulkEditBookChange {
  line: number;
  id: string;
  // The copy's book, for a row of the Copies list (whose id is the copy's).
  bookId?: string;
  title: string;
  changes: ShownChange[];
}

export interface BulkEditCellReport {
  line: number;
  id: string;
  bookId?: string;
  title: string;
  column: string;
  message: string;
}

export interface BulkEditReport {
  changed: BulkEditBookChange[];
  // Rows that change nothing (every cell as the book has it, or blank).
  unchanged: number;
  // Blank cells in editable columns, left as they are.
  blankCells: number;
  // Cells in locked columns that would change something, refused.
  refused: BulkEditCellReport[];
  // Cells the app can't take, skipped.
  errors: BulkEditCellReport[];
  notFound: { line: number; id: string }[];
  noId: number[];
  repeated: { line: number; id: string; firstLine: number }[];
  // Books changed by someone else (an edit, a sync) after the bulk edit read
  // them; left as they now are.
  changedMeanwhile: { line: number; id: string; title: string }[];
  editableColumns: string[];
  lockedColumns: string[];
  ignoredColumns: string[];
}

const BULK_EDIT_SELECT = {
  ...CATALOG_EXPORT_SELECT,
  categoryManual: true,
  copies: {
    select: { id: true, format: true, isbn: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  },
} as const satisfies Prisma.BookSelect;

async function loadBooks(ids: string[]): Promise<Map<string, BulkEditBook>> {
  const rows = await prisma.book.findMany({ where: { id: { in: ids } }, select: BULK_EDIT_SELECT });
  return new Map(
    rows.map((row) => [
      row.id,
      {
        ...toCatalogExportBook(row),
        finishedOnTyped: row.finishedOn,
        categoryManual: row.categoryManual,
        printCopies: row.copies.map((c) => ({ id: c.id, isbn: c.isbn })),
      },
    ]),
  );
}

// The title of the catalog book, other than `exceptBookId`, that has this
// ISBN on it or on one of its copies, in whichever form (ISBN-10 or ISBN-13)
// it was stored.
export async function isbnOwner(db: Pick<typeof prisma, "book">, isbn: string, exceptBookId: string): Promise<string | null> {
  const forms = { in: isbnForms(isbn) };
  const book = await db.book.findFirst({
    where: {
      id: { not: exceptBookId },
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
// saves giving its ISBN-10 and ISBN-13 spellings wait for each other.
export async function lockIsbn(tx: Pick<typeof prisma, "$queryRaw">, isbn: string): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM (SELECT pg_advisory_xact_lock(hashtext(${`isbn:${isbnKey(isbn)}`}))) AS lock`;
}

export function ownerMessage(owner: string): string {
  return `This ISBN is already on "${owner}" in the catalog. ISBNs tell books apart, so one book can't take another's.`;
}

// The new ISBNs a book's changes give it.
function newIsbns(changes: readonly BulkEditChange[]): { column: string; isbn: string }[] {
  return changes.flatMap((c) =>
    (c.field === "isbn" || c.field === "print_isbns") && c.after !== null ? [{ column: c.field, isbn: c.after }] : [],
  );
}

// The book's update and the WHERE that keeps it from overwriting an edit
// that landed after the read.
function bookWrite(changes: readonly BulkEditChange[]): {
  data: Prisma.BookUpdateManyMutationInput;
  where: Prisma.BookWhereInput;
} {
  const data: Prisma.BookUpdateManyMutationInput = {};
  const where: Prisma.BookWhereInput = {};
  for (const c of changes) {
    switch (c.field) {
      case "title":
        data.title = c.after;
        where.title = c.before;
        break;
      case "author":
        data.author = c.after;
        where.author = c.before;
        break;
      case "status":
        data.readStatus = c.after;
        data.readStatusManual = true;
        where.readStatus = c.before;
        break;
      case "rating":
        data.rating = c.after;
        data.ratingManual = true;
        where.rating = c.before;
        break;
      case "finished_date":
        data.finishedOn = c.after;
        where.finishedOn = c.before;
        break;
      case "isbn":
        data.isbn = c.after;
        where.isbn = c.before;
        break;
      case "genre":
        data.genre = c.after;
        data.tagsManual = true;
        where.genre = c.before;
        break;
      case "themes":
        data.themes = c.after;
        data.tagsManual = true;
        where.themes = { equals: c.before };
        break;
      case "tags":
        data.shelfTags = c.after;
        where.shelfTags = { equals: c.before };
        break;
      case "category":
        if (c.choice === "auto") data.categoryManual = false;
        else {
          data.category = c.choice === "none" ? null : c.choice;
          data.categoryManual = true;
        }
        where.category = c.before;
        where.categoryManual = c.beforeManual;
        break;
      case "series":
        data.seriesName = c.after;
        data.seriesManual = true;
        where.seriesName = c.before;
        break;
      case "series_position":
        data.seriesPosition = c.after;
        data.seriesManual = true;
        where.seriesPosition = c.before;
        break;
      case "language":
        data.language = c.after;
        where.language = c.before;
        break;
      case "print_isbns":
        // Written on the copy itself (see saveBook).
        break;
    }
  }
  return { data, where };
}

class Conflict extends Error {}
class IsbnRefused extends Error {
  constructor(
    readonly column: string,
    message: string,
  ) {
    super(message);
  }
}

// Saves one book's changes in one transaction: the book's own fields, then
// its print copy's ISBN. Any new ISBN is locked first and checked again
// inside, so two saves at once can't give one ISBN to two books.
async function saveBook(bookId: string, changes: readonly BulkEditChange[]): Promise<"saved" | "gone" | "conflict" | CellProblem> {
  try {
    await prisma.$transaction(async (tx) => {
      const isbns = newIsbns(changes).sort((a, b) => isbnKey(a.isbn).localeCompare(isbnKey(b.isbn)));
      for (const { isbn } of isbns) await lockIsbn(tx, isbn);
      for (const { column, isbn } of isbns) {
        const owner = await isbnOwner(tx, isbn, bookId);
        if (owner) throw new IsbnRefused(column, ownerMessage(owner));
        if (column === "print_isbns") {
          const clash = await printIsbnProblem(bookId, isbn, tx);
          if (clash) throw new IsbnRefused(column, clash);
        }
      }
      const { data, where } = bookWrite(changes);
      if (Object.keys(data).length > 0) {
        const { count } = await tx.book.updateMany({ where: { ...where, id: bookId }, data });
        if (count === 0) throw new Conflict();
      }
      for (const c of changes) {
        if (c.field !== "print_isbns") continue;
        const { count } = await tx.physicalCopy.updateMany({
          where: { id: c.copyId, bookId, isbn: c.before },
          data: { isbn: c.after },
        });
        if (count === 0) throw new Conflict();
      }
    });
    return "saved";
  } catch (err) {
    if (err instanceof IsbnRefused) return { column: err.column, message: err.message };
    if (!(err instanceof Conflict)) throw err;
    const stillThere = await prisma.book.count({ where: { id: bookId } });
    return stillThere > 0 ? "conflict" : "gone";
  }
}

// Checks every row; with commit, saves the ones that change something.
export async function runBulkEdit(parsed: ParsedBulkEdit, options: { commit: boolean }): Promise<BulkEditReport> {
  const report: BulkEditReport = {
    changed: [],
    unchanged: 0,
    blankCells: 0,
    refused: [],
    errors: [],
    notFound: [],
    noId: [],
    repeated: [],
    changedMeanwhile: [],
    editableColumns: parsed.editableColumns,
    lockedColumns: parsed.lockedColumns,
    ignoredColumns: parsed.ignoredColumns,
  };

  const firstLineById = new Map<string, number>();
  const candidates = parsed.rows.filter((row) => {
    if (!row.id) {
      report.noId.push(row.line);
      return false;
    }
    const first = firstLineById.get(row.id);
    if (first !== undefined) {
      report.repeated.push({ line: row.line, id: row.id, firstLine: first });
      return false;
    }
    firstLineById.set(row.id, row.line);
    return true;
  });

  const columns = new Set<string>(parsed.editableColumns);
  // The category column compares with each book's worked-out category, as
  // the download shows it.
  if (columns.has("category")) await ensureBookCategories();
  const [books, tagVocabulary, shelfTagVocabulary] = await Promise.all([
    loadBooks(candidates.map((row) => row.id)),
    columns.has("genre") || columns.has("themes")
      ? getTagVocabulary()
      : Promise.resolve({ genres: new Map<string, string>(), themes: new Map<string, string>() }),
    columns.has("tags") ? getShelfTagVocabulary() : Promise.resolve(new Map<string, string>()),
  ]);
  const ctx = { tagVocabulary, shelfTagVocabulary };

  // An ISBN given to one book earlier in the file can't go on another.
  const isbnInFile = new Map<string, { line: number; id: string }>();
  // Follow-ups after saving.
  const newTitles: string[] = [];
  let refreshDuplicates = false;
  const refreshCategoriesFor: string[] = [];
  const leftSeries: string[] = [];
  const pending: {
    row: (typeof candidates)[number];
    book: BulkEditBook;
    changes: BulkEditChange[];
    cellReport: (p: CellProblem) => BulkEditCellReport;
  }[] = [];

  for (const row of candidates) {
    const book = books.get(row.id);
    if (!book) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    const plan = planBulkEditRow(row, book, parsed.editableColumns, parsed.lockedColumns, ctx);
    report.blankCells += plan.blank;
    const cellReport = (p: CellProblem) => ({ line: row.line, id: row.id, title: book.title, ...p });
    report.refused.push(...plan.refused.map(cellReport));

    // ISBN checks that need the rest of the file or the database.
    const errors = [...plan.errors];
    const changes: BulkEditChange[] = [];
    for (const change of plan.changes) {
      if ((change.field === "isbn" || change.field === "print_isbns") && change.after !== null) {
        const key = isbnKey(change.after);
        const earlier = isbnInFile.get(key);
        if (earlier && earlier.id !== row.id) {
          errors.push({ column: change.field, message: `Same ISBN as line ${earlier.line}, a different book.` });
          continue;
        }
        const owner = await isbnOwner(prisma, change.after, book.id);
        if (owner) {
          errors.push({ column: change.field, message: ownerMessage(owner) });
          continue;
        }
        isbnInFile.set(key, { line: row.line, id: row.id });
      }
      changes.push(change);
    }
    report.errors.push(...errors.map(cellReport));

    if (changes.length === 0) {
      if (errors.length === 0 && plan.refused.length === 0) report.unchanged++;
      continue;
    }

    pending.push({ row, book, changes, cellReport });
  }

  // Every row is checked against the catalog as it was read before any is
  // saved, so Apply saves exactly what Preview showed: a row that Preview
  // refused (an ISBN still on another book) stays refused even when an
  // earlier row in the file frees it.
  for (const { row, book, changes, cellReport } of pending) {
    if (!options.commit) {
      report.changed.push({ line: row.line, id: book.id, title: book.title, changes: changes.map(showChange) });
      continue;
    }
    const result = await saveBook(book.id, changes);
    if (result === "gone") {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    if (result === "conflict") {
      report.changedMeanwhile.push({ line: row.line, id: row.id, title: book.title });
      continue;
    }
    if (typeof result === "object") {
      report.errors.push(cellReport(result));
      continue;
    }
    for (const c of changes) {
      if (c.field === "title") newTitles.push(c.after);
      if (c.field === "title" || c.field === "author" || c.field === "isbn" || c.field === "print_isbns") {
        refreshDuplicates = true;
      }
      // Any category change too: a hand-set Young Adult gets the category
      // inside Young Adult worked out, and any other drops it.
      if (c.field === "genre" || c.field === "themes" || c.field === "category") {
        refreshCategoriesFor.push(book.id);
      }
      // A series goes to one category, so the book and the series it
      // left are worked out again.
      if (c.field === "series") {
        refreshCategoriesFor.push(book.id);
        if (c.before) leftSeries.push(c.before);
      }
    }
    report.changed.push({ line: row.line, id: book.id, title: book.title, changes: changes.map(showChange) });
  }

  if (options.commit) {
    // Recheck first (drop TBR rows an old title kept owned), then mark the
    // rows the new titles cover, as editing one book's title does.
    if (newTitles.length > 0) {
      await recheckOwnedTbrItems();
      await markTbrItemsOwnedByTitles(newTitles);
    }
    for (const name of leftSeries) refreshCategoriesFor.push(...(await bookIdsInSeries(name)));
    if (refreshCategoriesFor.length > 0) await refreshBookCategories(refreshCategoriesFor);
    // Also brings the ISBN review flags up to date.
    if (refreshDuplicates) await refreshDuplicateGroupsCache();
  }
  return report;
}

