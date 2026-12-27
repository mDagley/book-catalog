// The shelf scan review step's choices, kept free of Prisma and the API
// client so the client page can import it (and tests can check it alone).

import type { BookSuggestion } from "@/lib/bookLookup";
import type { ShelfAddItem, ShelfMatch } from "@/lib/shelfScan";

export interface ReviewRow {
  // Unique per scan, so a late search result finds its own row and no other.
  id: number;
  match: ShelfMatch;
  include: boolean;
  // Index into match.suggestions, or -1 for "use what was read".
  choice: number;
  // Editable text for the "use what was read" choice and for searching again.
  title: string;
  author: string;
  // Empty means "same as the format picked for the whole batch".
  format: string;
}

// A line starts ticked only when it was read clearly, the top match is the
// same title (and author) as what was read, and it isn't already in the
// catalog. Everything else waits for her to tick it.
let nextRowId = 1;

export function defaultRow(match: ShelfMatch): ReviewRow {
  const hasMatch = match.suggestions.length > 0;
  return {
    id: nextRowId++,
    match,
    include: hasMatch && match.topIsSameBook && match.confidence === "high" && !match.inCatalog,
    // Preselect the top result only when it's the book that was read;
    // otherwise the row stays on what was read until she picks a result.
    choice: hasMatch && match.topIsSameBook ? 0 : -1,
    title: match.title,
    author: match.author,
    format: "",
  };
}

function fromSuggestion(work: BookSuggestion, format: string): ShelfAddItem {
  return {
    // The work's title, as the add-book lookup uses: edition titles often
    // carry series tags that would make one book look like two.
    title: work.title,
    author: work.author ?? "",
    // The review confirms the book and format, not an edition, so no ISBN,
    // publisher or year: a Google Books result can be an ebook edition, and
    // its ISBN would land on a print copy (and could match another book).
    isbn: "",
    format,
    publisher: "",
    publishYear: "",
    coverUrl: work.coverUrl,
    fromLookup: true,
  };
}

export function effectiveFormat(row: ReviewRow, batchFormat: string): string {
  return row.format || batchFormat;
}

export function itemFromRow(row: ReviewRow, batchFormat: string): ShelfAddItem {
  const format = effectiveFormat(row, batchFormat);
  const work = row.choice >= 0 ? row.match.suggestions[row.choice] : undefined;
  if (work) return fromSuggestion(work, format);
  return {
    title: row.title.trim(),
    author: row.author.trim(),
    isbn: "",
    format,
    publisher: "",
    publishYear: "",
    coverUrl: null,
    fromLookup: false,
  };
}

// The ticked rows as the add action expects them, or the first problem that
// should stop the add before anything is sent.
export function buildItems(rows: ReviewRow[], batchFormat: string): ShelfAddItem[] | { error: string } {
  const ticked = rows.filter((row) => row.include);
  if (ticked.length === 0) return { error: "Tick at least one book to add." };
  if (ticked.some((row) => !effectiveFormat(row, batchFormat))) {
    return { error: "Pick a format for these books first." };
  }
  const items = ticked.map((row) => itemFromRow(row, batchFormat));
  if (items.some((item) => !item.title)) return { error: "Every ticked book needs a title." };
  return items;
}
