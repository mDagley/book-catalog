// The shelf scan review step's choices, kept free of Prisma and the API
// client so the client page can import it (and tests can check it alone).

import type { BookSuggestion } from "@/lib/bookLookup";
import type { ShelfAddItem, ShelfMatch } from "@/lib/shelfScan";

export interface ReviewRow {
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

// A line starts ticked only when there's a confident read, a lookup match to
// add, and it isn't already in the catalog. Everything else waits for her.
export function defaultRow(match: ShelfMatch): ReviewRow {
  const hasMatch = match.suggestions.length > 0;
  return {
    match,
    include: hasMatch && match.confidence === "high" && !match.inCatalog,
    choice: hasMatch ? 0 : -1,
    title: match.title,
    author: match.author,
    format: "",
  };
}

function fromSuggestion(work: BookSuggestion, format: string): ShelfAddItem {
  const edition = work.edition;
  return {
    // The work's title, as the add-book lookup uses: edition titles often
    // carry series tags that would make one book look like two.
    title: work.title,
    author: work.author ?? "",
    isbn: edition?.isbn ?? "",
    format,
    publisher: edition?.publisher ?? "",
    publishYear: edition?.publishYear?.toString() ?? "",
    coverUrl: edition?.coverUrl ?? work.coverUrl,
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
