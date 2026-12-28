// CSV downloads of the catalog, the TBR list and the reading tracker (issue
// #101), so the owner or an agent working for them can keep a complete copy
// of the library without scrolling the Books list. This file only turns rows
// into CSV text; src/lib/exportData.ts loads the rows and the routes under
// src/app/export/ serve them, behind the login like every other page.
//
// Imports nothing that touches the database, so it can be unit tested on its
// own.

import { READ_STATUS_LABELS } from "@/components/ReadingProgressFields";
import { READING_SOURCE_LABELS, READING_STATUS_LABELS } from "@/lib/readingTrackerFields";
import { TBR_PRIORITY_OPTIONS } from "@/components/TbrPriorityOptions";

export const EXPORT_LISTS = ["catalog", "tbr", "reading"] as const;
export type ExportList = (typeof EXPORT_LISTS)[number];

// A cell that starts with one of these can run as a formula when the file is
// opened in a spreadsheet app, so such a cell gets a leading apostrophe
// (OWASP's advice for CSV downloads). Book titles almost never start this
// way.
const FORMULA_START = /^[=+\-@\t\r]/;

export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && FORMULA_START.test(text)) text = `'${text}`;
  if (/[",\r\n]/.test(text) || text !== text.trim()) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

// RFC 4180: comma-separated, CRLF between rows, a header row first, and a
// trailing CRLF so the last row ends like the others.
export function toCsv(header: readonly string[], rows: readonly (readonly (string | number | null | undefined)[])[]): string {
  return [header, ...rows].map((row) => row.map(csvCell).join(",")).join("\r\n") + "\r\n";
}

// A calendar date with no time of day (stored as UTC midnight), as YYYY-MM-DD.
export function dateOnly(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

const PHYSICAL_FORMAT_NAMES: Record<string, string> = {
  HARDCOVER: "Hardcover",
  PAPERBACK: "Paperback",
  MASS_MARKET: "Mass Market",
  OTHER: "Other print",
};

const PHYSICAL_FORMAT_ORDER = ["HARDCOVER", "PAPERBACK", "MASS_MARKET", "OTHER"];

const TBR_PRIORITY_LABELS: Record<string, string> = Object.fromEntries(
  TBR_PRIORITY_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export interface CatalogExportBook {
  id: string;
  title: string;
  author: string | null;
  // The book-level ISBN, kept for existing spreadsheets. Each copy's own
  // ISBN is in the per-format columns below (issue #137).
  isbn: string | null;
  // Each format's own ISBNs, from the copies (issue #137); left out = none.
  printIsbns?: string[];
  ebookIsbns?: string[];
  audiobookIsbns?: string[];
  // Why the book's ISBNs need a look (Book.isbnReview); left out = nothing.
  isbnReview?: string[];
  readStatus: string | null;
  rating: number | null;
  finishedOn: Date | null;
  physicalFormats: string[];
  ebookCopies: number;
  audiobookCopies: number;
  genre: string | null;
  themes: string[];
  // Hand-set tags (issue #116).
  shelfTags: string[];
  // The book's category (see src/lib/categoryRules.ts); left out = none.
  // The category upload on /categories reads this column back.
  category?: string | null;
  // For a Young Adult book, the category inside Young Adult. The upload
  // doesn't read this column.
  subcategory?: string | null;
}

// A genre or themes cell (issue #112). The tag import takes one apostrophe
// off a cell that starts with apostrophes and then =, +, - or @ (the formula
// guard csvCell adds), so a tag that itself starts that way gets an extra
// one here and reads back unchanged.
export function tagCell(text: string | null): string | null {
  return text !== null && /^'+[=+\-@\t\r]/.test(text) ? `'${text}` : text;
}

// Themes (or hand-set tags, issue #116) in one cell, separated by "; ". The
// tag import reads themes back, splitting on semicolons or commas.
export function themesCell(themes: readonly string[]): string {
  return tagCell(themes.join("; ")) ?? "";
}

export const CATALOG_HEADER = [
  "id",
  "title",
  "author",
  "status",
  "rating",
  "finished_date",
  "formats",
  "print_copies",
  "ebook_copies",
  "audiobook_copies",
  "total_copies",
  "isbn",
  "print_isbns",
  "ebook_isbns",
  "audiobook_isbns",
  "isbn_review",
  "genre",
  "themes",
  "tags",
  "category",
  "young_adult_category",
] as const;

// Several ISBNs in one cell, each once, separated by "; ".
function isbnsCell(isbns: readonly string[] | undefined): string {
  return Array.from(new Set(isbns ?? [])).join("; ");
}

// The formats a book is owned in, print first (in the copy form's order),
// then Ebook and Audiobook, each named once, separated by "; ".
export function catalogFormats(book: Pick<CatalogExportBook, "physicalFormats" | "ebookCopies" | "audiobookCopies">): string {
  const print = PHYSICAL_FORMAT_ORDER.filter((f) => book.physicalFormats.includes(f)).map(
    (f) => PHYSICAL_FORMAT_NAMES[f],
  );
  return [
    ...print,
    ...(book.ebookCopies > 0 ? ["Ebook"] : []),
    ...(book.audiobookCopies > 0 ? ["Audiobook"] : []),
  ].join("; ");
}

export function catalogCsv(books: readonly CatalogExportBook[]): string {
  return toCsv(
    CATALOG_HEADER,
    books.map((b) => {
      const print = b.physicalFormats.length;
      return [
        b.id,
        b.title,
        b.author,
        b.readStatus ? (READ_STATUS_LABELS[b.readStatus] ?? b.readStatus) : "",
        b.rating,
        dateOnly(b.finishedOn),
        catalogFormats(b),
        print,
        b.ebookCopies,
        b.audiobookCopies,
        print + b.ebookCopies + b.audiobookCopies,
        b.isbn,
        isbnsCell(b.printIsbns),
        isbnsCell(b.ebookIsbns),
        isbnsCell(b.audiobookIsbns),
        (b.isbnReview ?? []).join("; "),
        tagCell(b.genre),
        themesCell(b.themes),
        themesCell(b.shelfTags),
        b.category ?? "",
        b.subcategory ?? "",
      ];
    }),
  );
}

export interface TbrExportItem {
  id: string;
  title: string;
  author: string | null;
  isbn: string | null;
  priority: string | null;
  releaseDate: Date | null;
  source: string;
  genre: string | null;
  themes: string[];
  // Hand-set tags (issue #116).
  shelfTags: string[];
}

export const TBR_HEADER = [
  "id",
  "title",
  "author",
  "priority",
  "release_date",
  "added_in_app",
  "isbn",
  "genre",
  "themes",
  "tags",
] as const;

export function tbrCsv(items: readonly TbrExportItem[]): string {
  return toCsv(
    TBR_HEADER,
    items.map((t) => [
      t.id,
      t.title,
      t.author,
      t.priority ? (TBR_PRIORITY_LABELS[t.priority] ?? t.priority) : "",
      dateOnly(t.releaseDate),
      t.source === "MANUAL" ? "yes" : "no",
      t.isbn,
      tagCell(t.genre),
      themesCell(t.themes),
      themesCell(t.shelfTags),
    ]),
  );
}

export interface ReadingExportEntry {
  id: string;
  title: string;
  author: string | null;
  status: string;
  rating: number | null;
  finishedOn: Date | null;
  source: string | null;
  bookId: string | null;
  genre: string | null;
  themes: string[];
}

export const READING_HEADER = [
  "id",
  "title",
  "author",
  "status",
  "rating",
  "finished_date",
  "source",
  "catalog_book_id",
  "genre",
  "themes",
] as const;

export function readingCsv(entries: readonly ReadingExportEntry[]): string {
  return toCsv(
    READING_HEADER,
    entries.map((e) => [
      e.id,
      e.title,
      e.author,
      READING_STATUS_LABELS[e.status] ?? READ_STATUS_LABELS[e.status] ?? e.status,
      e.rating,
      dateOnly(e.finishedOn),
      e.source ? (READING_SOURCE_LABELS[e.source] ?? e.source) : "",
      e.bookId,
      tagCell(e.genre),
      themesCell(e.themes),
    ]),
  );
}

// e.g. book-catalog-tbr-2026-12-22.csv
export function exportFilename(list: ExportList, now: Date = new Date()): string {
  return `book-catalog-${list}-${now.toISOString().slice(0, 10)}.csv`;
}

// What each download holds, shown on the /export page and the help page so
// the two can't drift apart.
export const EXPORT_DESCRIPTIONS: Record<
  ExportList,
  { label: string; what: string; columns: readonly string[] }
> = {
  catalog: {
    label: "Catalog",
    what: "Every book you own, with its read status, rating, formats, copy counts, genre, themes, tags and category.",
    columns: CATALOG_HEADER,
  },
  tbr: {
    label: "TBR (not owned yet)",
    what: "Every book on the TBR list that you don't own yet, as the TBR page shows it, with its genre, themes and tags.",
    columns: TBR_HEADER,
  },
  reading: {
    label: "Reading tracker",
    what: "Every reading tracker entry, with its status, rating (half stars as .5), finished date, genre and themes.",
    columns: READING_HEADER,
  },
};
