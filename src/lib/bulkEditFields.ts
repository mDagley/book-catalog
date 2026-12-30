// The parts of the bulk edit (src/lib/bulkEdit.ts) that need no database:
// reading the uploaded catalog CSV and working out, cell by cell, what each
// row would change on its book. The owner (or Muse) downloads the catalog at
// /export, edits it in a spreadsheet, and brings it back at
// /export/bulk-edit.
//
// The rules, in short:
// - Rows are matched by the id column, never by title, so a row can only
//   ever change the one book it came from. The id can't be changed: a row
//   whose id matches no book changes nothing.
// - A cell that says what the book already has changes nothing, so the
//   download can be brought back as it is. A blank cell changes nothing
//   either, and a column left out of the file is left alone; the word
//   (clear) in a cell empties that field.
// - Some columns are worked out by the app or come from somewhere else, so
//   they can't be changed here (LOCKED_COLUMNS, with the reason the preview
//   shows). A changed cell in one is refused and the rest of the row still
//   goes through.
// - Each editable cell is checked the way the book's own edit page checks
//   it; a cell with a problem is skipped and the rest of the row still goes
//   through.

import type { ReadStatus } from "@prisma/client";
import { READ_STATUS_OPTIONS } from "@/components/ReadingProgressFields";
import { catalogRow, CATALOG_HEADER, dateOnly, type CatalogExportBook } from "@/lib/csvExport";
import { parseCsv } from "@/lib/readingImport";
import { isbnProblem } from "@/lib/isbnImport";
import { isbnKey, normalizeIsbn } from "@/lib/isbn";
import { printIsbnClash } from "@/lib/isbnReview";
import { isReadingRating } from "@/lib/readingTrackerFields";
import { canonicalizeTags, parseTagInput, splitThemes, type TagVocabulary } from "@/lib/tags";
import { MAX_SHELF_TAGS, parseShelfTagInput, shelfTagKey } from "@/lib/shelfTagFields";
import { CATEGORIES, parseCategory, type Category } from "@/lib/categoryRules";

export const MAX_BULK_EDIT_ROWS = 5000;

// Typed in a cell to empty that field. A blank cell changes nothing.
export const CLEAR_WORD = "(clear)";

export const EDITABLE_COLUMNS = [
  "title",
  "author",
  "status",
  "rating",
  "finished_date",
  "isbn",
  "print_isbns",
  "genre",
  "themes",
  "tags",
  "category",
  "series",
  "series_position",
  "language",
] as const;
export type EditableColumn = (typeof EDITABLE_COLUMNS)[number];

export const COLUMN_LABELS: Record<EditableColumn, string> = {
  title: "Title",
  author: "Author",
  status: "Status",
  rating: "Rating",
  finished_date: "Finished date",
  isbn: "ISBN",
  print_isbns: "Print ISBN",
  genre: "Genre",
  themes: "Themes",
  tags: "Tags",
  category: "Category",
  series: "Series",
  series_position: "Series position",
  language: "Language",
};

const COPIES_REASON =
  "Worked out from the copies the book has. Add or remove a copy on the book's own page.";
const ABS_ISBN_REASON =
  "Comes from Audiobookshelf and is written again at every sync. Correct it in Audiobookshelf.";

// The download's columns that can't be changed here, and why. The id is the
// row's key, so it's kept apart from these.
export const LOCKED_COLUMNS: Record<string, string> = {
  formats: COPIES_REASON,
  print_copies: COPIES_REASON,
  ebook_copies: COPIES_REASON,
  audiobook_copies: COPIES_REASON,
  total_copies: COPIES_REASON,
  ebook_isbns: ABS_ISBN_REASON,
  audiobook_isbns: ABS_ISBN_REASON,
  isbn_review: "Worked out from the ISBNs. Correct the ISBNs and it updates itself.",
  young_adult_category:
    "Worked out from the genre and themes of a Young Adult book. Change those, and it follows.",
};

export const ID_REASON =
  "The id is how each row finds its book, so it can't be changed. Keep each row's id as it was downloaded.";

export interface BulkEditRow {
  line: number;
  id: string;
  // Column name -> the cell as written in the file (untrimmed). Only the
  // editable and locked columns the file has.
  cells: Record<string, string>;
}

export interface ParsedSheet<Column extends string = string> {
  rows: BulkEditRow[];
  editableColumns: Column[];
  lockedColumns: string[];
  ignoredColumns: string[];
}

export type ParsedBulkEdit = ParsedSheet<EditableColumn>;

// "Finished Date", "finished-date" and "finished_date" all name one column.
function columnName(header: string): string {
  return header.trim().toLowerCase().replace(/[\s-]+/g, "_");
}

export interface SheetSpec<Column extends string> {
  // Which download this is, for the messages.
  download: string;
  editable: readonly Column[];
  locked: Record<string, string>;
  // Columns that only another download has, and what to say about it.
  otherDownloads: { columns: readonly string[]; message: string }[];
}

// Reads an edited download: the header row, then each row's id and the cells
// of the columns this bulk edit knows. Shared by the catalog and the decor.
export function parseSheet<Column extends string>(
  text: string,
  spec: SheetSpec<Column>,
): ParsedSheet<Column> | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Choose the edited file or paste its rows first." };
  const [header, ...body] = parseCsv(trimmed);
  const needs = `The first row needs an id column, as in the ${spec.download} download from the Download lists page.`;
  if (!header) return { error: needs };
  const names = header.map(columnName);
  const other = spec.otherDownloads.find((o) => o.columns.some((column) => names.includes(column)));
  if (other) return { error: other.message };
  const idIndex = names.indexOf("id");
  if (idIndex === -1) return { error: needs };
  const repeated = names.find((name, i) => name !== "" && names.indexOf(name) !== i);
  if (repeated) return { error: `The ${repeated} column is in the first row twice. Keep one of them.` };
  const editableColumns = spec.editable.filter((name) => names.includes(name));
  if (editableColumns.length === 0) {
    return { error: `The first row needs at least one column to change: ${spec.editable.join(", ")}.` };
  }
  const lockedColumns = names.filter((name) => name in spec.locked);
  const known = new Set<string>(["id", ...spec.editable, ...Object.keys(spec.locked)]);
  const used = [...editableColumns, ...lockedColumns];
  const rows: BulkEditRow[] = [];
  body.forEach((cells, i) => {
    // Line numbers count the header as line 1.
    const line = i + 2;
    if (cells.every((cell) => cell.trim() === "")) return;
    const byName: Record<string, string> = {};
    for (const name of used) byName[name] = cells[names.indexOf(name)] ?? "";
    rows.push({ line, id: (cells[idIndex] ?? "").trim(), cells: byName });
  });
  if (rows.length === 0) return { error: "There are no rows under the first row." };
  if (rows.length > MAX_BULK_EDIT_ROWS) {
    return { error: `That's more than ${MAX_BULK_EDIT_ROWS} rows. Split it into smaller batches.` };
  }
  const ignoredColumns = header
    .map((name) => name.trim())
    .filter((name, index) => name !== "" && !known.has(names[index]));
  return { rows, editableColumns, lockedColumns, ignoredColumns };
}

export function parseBulkEditText(text: string): ParsedBulkEdit | { error: string } {
  return parseSheet(text, {
    download: "Catalog",
    editable: EDITABLE_COLUMNS,
    locked: LOCKED_COLUMNS,
    otherDownloads: [
      {
        columns: ["book_id", "copy", "publish_year"],
        message: "This looks like the Copies download. Choose Copies under Which list.",
      },
      {
        columns: ["added_in_app", "release_date"],
        message: "This looks like the TBR download. The bulk edit takes the Catalog, Copies or Decor download.",
      },
      {
        columns: ["catalog_book_id"],
        message: "This looks like the Reading tracker download. The bulk edit takes the Catalog, Copies or Decor download.",
      },
      {
        columns: ["picture", "on_shelf", "goes_with_categories"],
        message: "This looks like the Decor download. Choose Decor under Which list.",
      },
    ],
  });
}

// The downloads put an apostrophe in front of a cell that starts with =, +,
// - or @ so a spreadsheet won't run it (see csvCell in csvExport.ts). That
// apostrophe isn't part of the value, so it comes off again here (the same
// rule as the tag import).
export function unguardCell(cell: string): string {
  return /^'+[=+\-@\t\r]/.test(cell) ? cell.slice(1) : cell;
}

export function isClear(cell: string): boolean {
  return cell.trim().toLowerCase() === CLEAR_WORD;
}

// ---------- The current book ----------

// A book as the bulk edit sees it: what the download showed, plus what the
// writes need.
export interface BulkEditBook extends CatalogExportBook {
  // The date typed on the book's page (Book.finishedOn). The download's
  // finishedOn falls back to the Audiobookshelf finish date when it's empty.
  finishedOnTyped: Date | null;
  categoryManual: boolean;
  printCopies: { id: string; isbn: string | null }[];
}

// ---------- What a row changes ----------

export type CategoryChoice = Category | "none" | "auto";

export type BulkEditChange =
  | { field: "title"; before: string; after: string }
  | { field: "author" | "genre" | "language"; before: string | null; after: string | null }
  | { field: "series"; before: string | null; after: string | null }
  | { field: "status"; before: ReadStatus | null; after: ReadStatus | null }
  | { field: "rating"; before: number | null; after: number | null }
  | { field: "series_position"; before: number | null; after: number | null }
  // before is the typed date (Book.finishedOn); shown is what the download showed.
  | { field: "finished_date"; before: Date | null; after: Date | null; shown: Date | null }
  | { field: "isbn"; before: string | null; after: string | null }
  | { field: "print_isbns"; copyId: string; before: string | null; after: string | null }
  | { field: "themes" | "tags"; before: string[]; after: string[] }
  | {
      field: "category";
      before: string | null;
      beforeManual: boolean;
      choice: CategoryChoice;
    };

export interface CellProblem {
  column: string;
  message: string;
}

export interface RowPlan {
  changes: BulkEditChange[];
  // Cells that would change a locked column, with the reason.
  refused: CellProblem[];
  // Cells with a value the app can't take.
  errors: CellProblem[];
  // Blank cells in editable columns, left as they are.
  blank: number;
}

export interface PlanContext {
  // Tag spellings already stored. New tags join them, so later rows in the
  // same file take the first spelling (see canonicalizeTags).
  tagVocabulary: TagVocabulary;
  shelfTagVocabulary: Map<string, string>;
}

const STATUS_BY_WORD: Map<string, ReadStatus> = new Map(
  READ_STATUS_OPTIONS.flatMap((opt) => [
    [statusWord(opt.label), opt.value as ReadStatus],
    [statusWord(opt.value), opt.value as ReadStatus],
  ]),
);
STATUS_BY_WORD.set("dnf", "DID_NOT_FINISH");

function statusWord(text: string): string {
  return text.trim().toLowerCase().replace(/[\s_-]+/g, " ");
}

const STATUS_CHOICES = READ_STATUS_OPTIONS.map((opt) => opt.label).join(", ");

// A finished date as YYYY-MM-DD, or as M/D/YYYY, which is how a spreadsheet
// saves a date it has reformatted (US order, as the owner's spreadsheets use).
export function parseDateCell(raw: string): Date | { error: string } {
  const text = raw.trim();
  let year: number;
  let month: number;
  let day: number;
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(text);
  if (m) {
    [year, month, day] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else if ((m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(text))) {
    [month, day, year] = [Number(m[1]), Number(m[2]), Number(m[3])];
  } else {
    return { error: "Write the date as YYYY-MM-DD, for example 2026-12-28." };
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return { error: "That isn't a real date." };
  }
  return date;
}

function parseNumberCell(raw: string): number | null {
  const text = raw.trim();
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(text)) return null;
  return Number(text);
}

function sameList(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((item, i) => item === b[i]);
}

// A locked cell compared loosely, so a spreadsheet's reformatting (case,
// spacing, the order of a list, 2.0 for 2) isn't taken for a change.
export function lockedKey(text: string): string {
  return unguardCell(text)
    .split(/[;,]/)
    .map((part) => {
      const piece = part.trim().toLowerCase();
      const n = parseNumberCell(piece);
      return n === null ? piece : String(n);
    })
    .filter((part) => part !== "")
    .sort()
    .join(";");
}

function lockedCellChanged(column: string, cell: string, book: BulkEditBook): boolean {
  if (cell.trim() === "") return false;
  const shown = catalogRow(book)[CATALOG_HEADER.indexOf(column as (typeof CATALOG_HEADER)[number])];
  return lockedKey(cell) !== lockedKey(shown === null ? "" : String(shown));
}

// The category cell: a category, auto (back to the one its genre points to)
// or none (no category). Same words as the category upload on /categories.
function parseCategoryCell(raw: string): CategoryChoice | null {
  const lower = raw.trim().toLowerCase();
  if (lower === "auto" || lower === "none" || lower === CLEAR_WORD) return lower === "auto" ? "auto" : "none";
  return parseCategory(raw);
}

// Works out what one row changes on its book. Pure apart from the tag
// vocabularies in ctx, which gain the row's new tags.
export function planBulkEditRow(
  row: BulkEditRow,
  book: BulkEditBook,
  columns: readonly EditableColumn[],
  lockedColumns: readonly string[],
  ctx: PlanContext,
): RowPlan {
  const plan: RowPlan = { changes: [], refused: [], errors: [], blank: 0 };
  const error = (column: string, message: string) => plan.errors.push({ column, message });

  for (const column of lockedColumns) {
    if (lockedCellChanged(column, row.cells[column] ?? "", book)) {
      plan.refused.push({ column, message: LOCKED_COLUMNS[column] });
    }
  }

  // Text cells: the formula guard comes off and spaces are trimmed.
  const text = (column: EditableColumn) => unguardCell(row.cells[column] ?? "").trim();

  for (const column of columns) {
    const raw = row.cells[column] ?? "";
    if (raw.trim() === "") {
      plan.blank++;
      continue;
    }
    const clear = isClear(raw);
    switch (column) {
      case "title": {
        if (clear) {
          error(column, "A book needs a title, so it can't be cleared.");
          break;
        }
        const after = text(column);
        if (after !== book.title) plan.changes.push({ field: "title", before: book.title, after });
        break;
      }
      case "author":
      case "series":
      case "language": {
        const before = column === "author" ? book.author : column === "series" ? (book.seriesName ?? null) : (book.language ?? null);
        const after = clear ? null : text(column);
        if (column === "language" && after !== null && after.length > 100) {
          error(column, "A language must be 100 characters or fewer.");
          break;
        }
        if (after !== before) plan.changes.push({ field: column, before, after });
        break;
      }
      case "status": {
        let after: ReadStatus | null = null;
        if (!clear) {
          const found = STATUS_BY_WORD.get(statusWord(raw));
          if (!found) {
            error(column, `"${raw.trim()}" isn't a status. Use one of ${STATUS_CHOICES}, or ${CLEAR_WORD}.`);
            break;
          }
          after = found;
        }
        const before = (book.readStatus as ReadStatus | null) ?? null;
        if (after !== before) plan.changes.push({ field: "status", before, after });
        break;
      }
      case "rating":
      case "series_position": {
        let after: number | null = null;
        if (!clear) {
          after = parseNumberCell(raw);
          if (after === null) {
            error(column, column === "rating" ? "A rating is a number from 0.5 to 5." : "A series position is a number, like 2 or 1.5.");
            break;
          }
          if (column === "rating" && !isReadingRating(after)) {
            error(column, "A rating is from 0.5 to 5, in half-star steps.");
            break;
          }
        }
        const before = column === "rating" ? book.rating : (book.seriesPosition ?? null);
        if (after !== before) plan.changes.push({ field: column, before, after });
        break;
      }
      case "finished_date": {
        const shown = book.finishedOn;
        if (clear) {
          if (book.finishedOnTyped === null) {
            if (shown !== null) {
              plan.refused.push({
                column,
                message: "This date comes from Audiobookshelf, where the book is marked finished, so it can't be cleared here.",
              });
            }
            break;
          }
          plan.changes.push({ field: "finished_date", before: book.finishedOnTyped, after: null, shown });
          break;
        }
        const parsed = parseDateCell(raw);
        if (!(parsed instanceof Date)) {
          error(column, parsed.error);
          break;
        }
        if (dateOnly(parsed) !== dateOnly(shown)) {
          plan.changes.push({ field: "finished_date", before: book.finishedOnTyped, after: parsed, shown });
        }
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
          after === null ? book.isbn === null : book.isbn !== null && isbnKey(book.isbn) === isbnKey(after);
        if (!same) plan.changes.push({ field: "isbn", before: book.isbn, after });
        break;
      }
      case "print_isbns": {
        const shownKeys = Array.from(new Set((book.printIsbns ?? []).map(isbnKey))).sort();
        const cellParts = clear ? [] : raw.split(/[;,]/).map((part) => part.trim()).filter(Boolean);
        const bad = cellParts.map(isbnProblem).find((problem) => problem !== null);
        if (bad) {
          error(column, bad);
          break;
        }
        const cellKeys = Array.from(new Set(cellParts.map(isbnKey))).sort();
        if (sameList(cellKeys, shownKeys)) break;
        if (book.printCopies.length === 0) {
          plan.refused.push({ column, message: "This book has no print copy to give an ISBN to. Add the copy on the book's own page." });
          break;
        }
        if (book.printCopies.length > 1) {
          plan.refused.push({
            column,
            message: `This book has ${book.printCopies.length} print copies, so the file can't say which copy gets which ISBN. Change them with the Copies list here, on the book's own page or on the Copy ISBNs page.`,
          });
          break;
        }
        if (cellKeys.length > 1) {
          error(column, "This book has one print copy, so give it one ISBN.");
          break;
        }
        const copy = book.printCopies[0];
        const after = cellParts.length === 1 ? normalizeIsbn(cellParts[0]) : null;
        if (after !== null) {
          const clash = printIsbnClash(after, {
            ebookIsbns: book.ebookIsbns ?? [],
            audiobookIsbns: book.audiobookIsbns ?? [],
          });
          if (clash) {
            error(column, clash);
            break;
          }
        }
        plan.changes.push({ field: "print_isbns", copyId: copy.id, before: copy.isbn, after });
        break;
      }
      case "genre": {
        let after: string | null = null;
        if (!clear) {
          const parsed = parseTagInput(text(column), "");
          if ("error" in parsed) {
            error(column, parsed.error);
            break;
          }
          after = canonicalizeTags(parsed, ctx.tagVocabulary).genre;
        }
        if (after !== book.genre) plan.changes.push({ field: "genre", before: book.genre, after });
        break;
      }
      case "themes": {
        let after: string[] = [];
        if (!clear) {
          const value = row.cells[column] ?? "";
          // Each theme may carry the formula guard of its own.
          const parsed = parseTagInput("", splitThemes(value).map(unguardCell).join("; "));
          if ("error" in parsed) {
            error(column, parsed.error);
            break;
          }
          after = canonicalizeTags(parsed, ctx.tagVocabulary).themes;
        }
        if (!sameList(after, book.themes)) plan.changes.push({ field: "themes", before: book.themes, after });
        break;
      }
      case "tags": {
        let after: string[] = [];
        if (!clear) {
          const parsed = parseShelfTagInput(unguardCell(raw), { allowOverLimit: true });
          if ("error" in parsed) {
            error(column, parsed.error);
            break;
          }
          // Over the limit only with tags the book already has (a merge can
          // leave a book over it), the same rule as the book's page.
          if (parsed.tags.length > MAX_SHELF_TAGS) {
            const had = new Set(book.shelfTags.map(shelfTagKey));
            if (!parsed.tags.every((tag) => had.has(shelfTagKey(tag)))) {
              error(column, `Use ${MAX_SHELF_TAGS} tags or fewer.`);
              break;
            }
          }
          after = canonicalizeShelfTagList(parsed.tags, ctx.shelfTagVocabulary);
        }
        if (!sameList(after, book.shelfTags)) plan.changes.push({ field: "tags", before: book.shelfTags, after });
        break;
      }
      case "category": {
        const choice = parseCategoryCell(raw);
        if (!choice) {
          error(column, `"${raw.trim()}" isn't one of the categories (${CATEGORIES.join(", ")}), auto or none.`);
          break;
        }
        const wanted = choice === "none" || choice === "auto" ? null : choice;
        // A book that follows its genre and already has the category the
        // cell names keeps following it, so the download brought back as it
        // is sets nothing by hand (the category upload's rule).
        const same =
          choice === "auto"
            ? !book.categoryManual
            : (book.category ?? null) === wanted && (book.categoryManual || wanted !== null);
        if (!same) {
          plan.changes.push({
            field: "category",
            before: book.category ?? null,
            beforeManual: book.categoryManual,
            choice,
          });
        }
        break;
      }
    }
  }

  // A series position with no series name can never be shown, so it's
  // refused, as on the book's page.
  const series = plan.changes.find(
    (c): c is Extract<BulkEditChange, { field: "series" }> => c.field === "series",
  );
  const position = plan.changes.find(
    (c): c is Extract<BulkEditChange, { field: "series_position" }> => c.field === "series_position",
  );
  const finalName = series ? series.after : (book.seriesName ?? null);
  const finalPosition = position ? position.after : (book.seriesPosition ?? null);
  if (!finalName && finalPosition !== null && (series || position)) {
    plan.changes = plan.changes.filter((c) => c.field !== "series" && c.field !== "series_position");
    error(series ? "series" : "series_position", "A series position needs a series name. Clear both, or keep the name.");
  }
  return plan;
}

// canonicalizeShelfTags, kept here so this module needs no database code:
// each tag takes the spelling already stored, and new ones join the list.
function canonicalizeShelfTagList(tags: readonly string[], vocabulary: Map<string, string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const key = shelfTagKey(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = vocabulary.get(key);
    if (existing) out.push(existing);
    else {
      vocabulary.set(key, tag);
      out.push(tag);
    }
  }
  return out;
}

// ---------- Showing a change ----------

export const EMPTY_LABEL = "(empty)";

function shownValue(value: string | number | null | readonly string[] | Date): string {
  if (value === null) return EMPTY_LABEL;
  if (value instanceof Date) return dateOnly(value);
  if (Array.isArray(value)) return value.length > 0 ? value.join(", ") : EMPTY_LABEL;
  if (typeof value === "string") return value === "" ? EMPTY_LABEL : value;
  return String(value);
}

const STATUS_LABEL: Record<string, string> = Object.fromEntries(READ_STATUS_OPTIONS.map((o) => [o.value, o.label]));

export interface ShownChange {
  label: string;
  before: string;
  after: string;
  note?: string;
}

export function showChange(change: BulkEditChange): ShownChange {
  const label = COLUMN_LABELS[change.field];
  switch (change.field) {
    case "status":
      return {
        label,
        before: change.before ? STATUS_LABEL[change.before] : EMPTY_LABEL,
        after: change.after ? STATUS_LABEL[change.after] : EMPTY_LABEL,
      };
    case "finished_date":
      return {
        label,
        before: shownValue(change.shown),
        after: shownValue(change.after),
        ...(change.after === null ? { note: "The Audiobookshelf finish date shows again, if there is one." } : {}),
      };
    case "category": {
      const before = change.before ? `${change.before}${change.beforeManual ? " (set by hand)" : ""}` : EMPTY_LABEL;
      const after =
        change.choice === "auto"
          ? "auto"
          : change.choice === "none"
            ? "none"
            : change.choice;
      const note =
        change.choice === "auto"
          ? "Worked out again from the genre and themes."
          : change.choice === "none"
            ? "Kept off every category shelf."
            : "Set by hand, so it stays whatever the genre says.";
      return { label, before, after, note };
    }
    default:
      return { label, before: shownValue(change.before), after: shownValue(change.after) };
  }
}
