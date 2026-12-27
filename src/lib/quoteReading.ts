// What a page photo reading returns (issue #109), with no SDK or database
// imports, so the quote form in the browser can use it.

import { QUOTE_MAX_LENGTH } from "@/lib/quoteLimits";

export interface PageReading {
  // All the body text on the page, paragraphs kept, in reading order.
  pageText: string;
  // Only the part she marked (highlighted, underlined, bracketed, pointed
  // at), or "" when nothing on the page is marked.
  marked: string;
  // The printed page number, or "" when none shows.
  pageNumber: string;
  // "partly" when some words were cut off, blurry or hidden, so the form
  // can ask her to check the text closely.
  legibility: "clear" | "partly";
}

// What the form puts in the Quote box first: the marked part when there is
// one, otherwise the whole page for her to trim.
export function startingQuoteText(reading: PageReading): string {
  return (reading.marked || reading.pageText).slice(0, QUOTE_MAX_LENGTH);
}

