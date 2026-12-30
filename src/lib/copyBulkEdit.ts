// The copies bulk edit (issue #168): change many print copies at once by
// bringing back an edited Copies download (/export/copies), the same way as
// the catalog bulk edit (src/lib/bulkEdit.ts, whose cell rules this shares:
// rows matched by id, a cell as the copy already has it or a blank cell
// changes nothing, (clear) empties a field, locked columns refused).
//
// Each row is one print copy, matched by the copy's own id, so a row can
// only ever change the copy it came from; it can't move a copy to another
// book. The book's own columns (title, author, series) are there to tell
// copies apart and can't be changed here.
//
// A copy is written only while every field the row changes still holds the
// value the bulk edit read, so an edit on the book's page that lands
// meanwhile is never overwritten. A new ISBN follows the catalog bulk
// edit's rules: one already on another book, or on this book's ebook or
// audiobook, is refused.

import type { Format } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isbnOwner, lockIsbn, ownerMessage, type BulkEditReport } from "@/lib/bulkEdit";
import {
  EMPTY_LABEL,
  isClear,
  lockedKey,
  parseSheet,
  unguardCell,
  type ParsedSheet,
  type ShownChange,
} from "@/lib/bulkEditFields";
import { MAX_EDITION_LENGTH } from "@/lib/copies";
import { copiesRow, COPIES_HEADER, physicalFormatName, type CopyExportRow } from "@/lib/csvExport";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { COPY_EXPORT_SELECT, copyNumbers, toCopyExportRow } from "@/lib/exportData";
import { isbnProblem } from "@/lib/isbnImport";
import { isbnKey, normalizeIsbn } from "@/lib/isbn";
import { printIsbnProblem } from "@/lib/isbnReview";

export const COPY_EDITABLE_COLUMNS = ["format", "edition", "publisher", "publish_year", "isbn"] as const;
export type CopyColumn = (typeof COPY_EDITABLE_COLUMNS)[number];

const BOOK_REASON =
  "The book's, shown so you can tell copies apart. Change it in the Catalog list or on the book's own page.";

export const COPY_LOCKED_COLUMNS: Record<string, string> = {
  book_id: "Which book the copy belongs to. A copy can't be moved to another book here.",
  title: BOOK_REASON,
  author: BOOK_REASON,
  series: BOOK_REASON,
  series_position: BOOK_REASON,
  copy: "Worked out from the order the book's copies were added.",
};

const COPY_COLUMN_LABELS: Record<CopyColumn, string> = {
  format: "Format",
  edition: "Edition",
  publisher: "Publisher",
  publish_year: "Publish year",
  isbn: "ISBN",
};

// The longest publisher name kept, so a stray pasted paragraph is caught.
export const MAX_PUBLISHER_LENGTH = 200;

const FORMAT_CHOICES = "Hardcover, Paperback, Mass Market or Other print";

// The download writes Hardcover, Paperback, Mass Market and Other print. The
// copy form's own words and the stored values read too.
const FORMAT_BY_WORD: Map<string, Format> = new Map([
  ["hardcover", "HARDCOVER"],
  ["hardback", "HARDCOVER"],
  ["paperback", "PAPERBACK"],
  ["trade paperback", "PAPERBACK"],
  ["mass market", "MASS_MARKET"],
  ["mass market paperback", "MASS_MARKET"],
  ["other print", "OTHER"],
  ["other", "OTHER"],
]);

export function parseFormatCell(raw: string): Format | null {
  const word = unguardCell(raw).trim().toLowerCase().replace(/[\s_-]+/g, " ");
  return FORMAT_BY_WORD.get(word) ?? null;
}

// A year as the copy form takes it: a whole number. A spreadsheet may save
// 2019 as 2019.0.
export function parseYearCell(raw: string): number | null {
  const m = /^(\d{1,4})(\.0+)?$/.exec(raw.trim());
  if (!m) return null;
  const year = Number(m[1]);
  return year >= 1 ? year : null;
}

export type ParsedCopyBulkEdit = ParsedSheet<CopyColumn>;

export function parseCopyBulkEditText(text: string): ParsedCopyBulkEdit | { error: string } {
  return parseSheet(text, {
    download: "Copies",
    editable: COPY_EDITABLE_COLUMNS,
    locked: COPY_LOCKED_COLUMNS,
    otherDownloads: [
      {
        columns: ["formats", "print_copies", "print_isbns", "total_copies"],
        message: "This looks like the Catalog download, not the Copies download. Choose Catalog under Which list.",
      },
      {
        columns: ["picture", "on_shelf", "goes_with_categories"],
        message: "This looks like the Decor download. Choose Decor under Which list.",
      },
      {
        columns: ["added_in_app", "release_date", "catalog_book_id"],
        message: "This looks like the TBR or Reading tracker download. The Copies bulk edit takes the Copies download.",
      },
    ],
  });
}

export type CopyChange =
  | { field: "format"; before: Format; after: Format }
  | { field: "edition" | "publisher" | "isbn"; before: string | null; after: string | null }
  | { field: "publish_year"; before: number | null; after: number | null };

export interface CopyPlan {
  changes: CopyChange[];
  refused: { column: string; message: string }[];
  errors: { column: string; message: string }[];
  blank: number;
}

function lockedCellChanged(column: string, cell: string, copy: CopyExportRow): boolean {
  if (cell.trim() === "") return false;
  const shown = copiesRow(copy)[COPIES_HEADER.indexOf(column as (typeof COPIES_HEADER)[number])];
  return lockedKey(cell) !== lockedKey(shown === null ? "" : String(shown));
}

// Works out what one row changes on its copy. Pure: the ISBN checks that
// need the database or the rest of the file are done by runCopyBulkEdit.
export function planCopyRow(
  row: ParsedCopyBulkEdit["rows"][number],
  copy: CopyExportRow,
  columns: readonly CopyColumn[],
  lockedColumns: readonly string[],
): CopyPlan {
  const plan: CopyPlan = { changes: [], refused: [], errors: [], blank: 0 };
  const error = (column: string, message: string) => plan.errors.push({ column, message });

  for (const column of lockedColumns) {
    if (lockedCellChanged(column, row.cells[column] ?? "", copy)) {
      plan.refused.push({ column, message: COPY_LOCKED_COLUMNS[column] });
    }
  }

  for (const column of columns) {
    const raw = row.cells[column] ?? "";
    if (raw.trim() === "") {
      plan.blank++;
      continue;
    }
    const clear = isClear(raw);
    switch (column) {
      case "format": {
        if (clear) {
          error(column, `A print copy needs a format, so it can't be cleared. Use one of ${FORMAT_CHOICES}.`);
          break;
        }
        const after = parseFormatCell(raw);
        if (!after) {
          error(column, `"${raw.trim()}" isn't a print format. Use one of ${FORMAT_CHOICES}.`);
          break;
        }
        if (after !== copy.format) plan.changes.push({ field: "format", before: copy.format as Format, after });
        break;
      }
      case "edition":
      case "publisher": {
        let after: string | null = null;
        if (!clear) {
          const text = unguardCell(raw);
          after = column === "edition" ? text.replace(/\s+/g, " ").trim() : text.trim();
          const max = column === "edition" ? MAX_EDITION_LENGTH : MAX_PUBLISHER_LENGTH;
          if (after.length > max) {
            error(column, `${COPY_COLUMN_LABELS[column]} must be ${max} characters or fewer.`);
            break;
          }
        }
        const before = column === "edition" ? copy.edition : copy.publisher;
        if (after !== before) plan.changes.push({ field: column, before, after });
        break;
      }
      case "publish_year": {
        let after: number | null = null;
        if (!clear) {
          after = parseYearCell(raw);
          if (after === null) {
            error(column, "A publish year is a whole number, like 2019.");
            break;
          }
        }
        if (after !== copy.publishYear) plan.changes.push({ field: "publish_year", before: copy.publishYear, after });
        break;
      }
      case "isbn": {
        let after: string | null = null;
        if (!clear) {
          const problem = isbnProblem(raw);
          if (problem) {
            error(column, problem);
            break;
          }
          after = normalizeIsbn(raw);
        }
        const same =
          after === null ? copy.isbn === null : copy.isbn !== null && isbnKey(copy.isbn) === isbnKey(after);
        if (!same) plan.changes.push({ field: "isbn", before: copy.isbn, after });
        break;
      }
    }
  }
  return plan;
}

export function showCopyChange(change: CopyChange): ShownChange {
  const label = COPY_COLUMN_LABELS[change.field];
  if (change.field === "format") {
    return { label, before: physicalFormatName(change.before), after: physicalFormatName(change.after) };
  }
  const shown = (value: string | number | null) => (value === null || value === "" ? EMPTY_LABEL : String(value));
  return { label, before: shown(change.before), after: shown(change.after) };
}

// How a copy is named in the preview: the book's title, and which copy when
// the book has more than one.
export function copyTitle(copy: CopyExportRow): string {
  return copy.copyCount > 1 ? `${copy.title} (copy ${copy.copyNumber} of ${copy.copyCount})` : copy.title;
}

class Conflict extends Error {}
class IsbnRefused extends Error {}

// Saves one copy's changes. A new ISBN is locked first and checked again
// inside the transaction, so two saves at once can't give one ISBN to two
// books.
async function saveCopy(copy: CopyExportRow, changes: readonly CopyChange[]): Promise<"saved" | "gone" | "conflict" | string> {
  const data: Record<string, unknown> = {};
  const where: Record<string, unknown> = { id: copy.id, bookId: copy.bookId };
  for (const c of changes) {
    const key = c.field === "publish_year" ? "publishYear" : c.field;
    data[key] = c.after;
    where[key] = c.before;
  }
  const isbn = changes.find((c) => c.field === "isbn")?.after as string | null | undefined;
  try {
    await prisma.$transaction(async (tx) => {
      if (isbn) {
        await lockIsbn(tx, isbn);
        const owner = await isbnOwner(tx, isbn, copy.bookId);
        if (owner) throw new IsbnRefused(ownerMessage(owner));
        const clash = await printIsbnProblem(copy.bookId, isbn, tx);
        if (clash) throw new IsbnRefused(clash);
      }
      const { count } = await tx.physicalCopy.updateMany({ where, data });
      if (count === 0) throw new Conflict();
    });
    return "saved";
  } catch (err) {
    if (err instanceof IsbnRefused) return err.message;
    if (!(err instanceof Conflict)) throw err;
    const stillThere = await prisma.physicalCopy.count({ where: { id: copy.id } });
    return stillThere > 0 ? "conflict" : "gone";
  }
}

// Checks every row; with commit, saves the ones that change something.
export async function runCopyBulkEdit(parsed: ParsedCopyBulkEdit, options: { commit: boolean }): Promise<BulkEditReport> {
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

  const stored = await prisma.physicalCopy.findMany({
    where: { id: { in: candidates.map((row) => row.id) } },
    select: COPY_EXPORT_SELECT,
  });
  const places = await copyNumbers(stored.map((c) => c.bookId));
  const byId = new Map(stored.map((c) => [c.id, toCopyExportRow(c, places.get(c.id))]));

  // An ISBN given to one book's copy earlier in the file can't go on another
  // book's. Two copies of one book may share it (two copies of one edition).
  const isbnInFile = new Map<string, { line: number; bookId: string }>();
  let refreshDuplicates = false;
  const pending: {
    row: (typeof candidates)[number];
    copy: CopyExportRow;
    title: string;
    changes: CopyChange[];
    cell: (p: { column: string; message: string }) => BulkEditReport["errors"][number];
  }[] = [];

  for (const row of candidates) {
    const copy = byId.get(row.id);
    if (!copy) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    const title = copyTitle(copy);
    const plan = planCopyRow(row, copy, parsed.editableColumns, parsed.lockedColumns);
    report.blankCells += plan.blank;
    const cell = (p: { column: string; message: string }) => ({ line: row.line, id: row.id, bookId: copy.bookId, title, ...p });
    report.refused.push(...plan.refused.map(cell));

    const errors = [...plan.errors];
    const changes: CopyChange[] = [];
    for (const change of plan.changes) {
      if (change.field === "isbn" && change.after !== null) {
        const key = isbnKey(change.after);
        const earlier = isbnInFile.get(key);
        if (earlier && earlier.bookId !== copy.bookId) {
          errors.push({ column: "isbn", message: `Same ISBN as line ${earlier.line}, a copy of a different book.` });
          continue;
        }
        const owner = await isbnOwner(prisma, change.after, copy.bookId);
        if (owner) {
          errors.push({ column: "isbn", message: ownerMessage(owner) });
          continue;
        }
        const clash = await printIsbnProblem(copy.bookId, change.after);
        if (clash) {
          errors.push({ column: "isbn", message: clash });
          continue;
        }
        isbnInFile.set(key, { line: row.line, bookId: copy.bookId });
      }
      changes.push(change);
    }
    report.errors.push(...errors.map(cell));

    if (changes.length === 0) {
      if (errors.length === 0 && plan.refused.length === 0) report.unchanged++;
      continue;
    }
    pending.push({ row, copy, title, changes, cell });
  }

  // Every row is checked against the copies as they were read before any is
  // saved, so Apply saves exactly what Preview showed: a row that Preview
  // refused (an ISBN still on another book) stays refused even when an
  // earlier row in the file frees it.
  for (const { row, copy, title, changes, cell } of pending) {
    if (options.commit) {
      const result = await saveCopy(copy, changes);
      if (result === "gone") {
        report.notFound.push({ line: row.line, id: row.id });
        continue;
      }
      if (result === "conflict") {
        report.changedMeanwhile.push({ line: row.line, id: row.id, title });
        continue;
      }
      if (result !== "saved") {
        report.errors.push(cell({ column: "isbn", message: result }));
        continue;
      }
      if (changes.some((c) => c.field === "isbn")) refreshDuplicates = true;
    }
    report.changed.push({ line: row.line, id: row.id, bookId: copy.bookId, title, changes: changes.map(showCopyChange) });
  }

  // A new or removed ISBN can settle whether two look-alike books are the
  // same book, and updates the ISBN review flags.
  if (options.commit && refreshDuplicates) await refreshDuplicateGroupsCache();
  return report;
}
