// Shelf scan (issue #108): add several books at once from a photo of a
// shelf or a stack, or from a typed list of what's on it.
//
// Two ways in, one review step:
//   1. A photo, read by Claude's vision model when ANTHROPIC_API_KEY is set
//      on the server. Without the key the photo step is simply off.
//   2. A typed list, one book per line ("Title by Author" or just a title),
//      which works with no key at all.
// Either way each line is looked up with the same outside search the
// add-book page uses (Open Library, then Google Books) and checked against
// the catalog. Nothing is saved here: the review page shows every match and
// only the books ticked there are added (see actions/shelfScan.ts), so a
// misread never silently becomes a wrong record.

import Anthropic from "@anthropic-ai/sdk";
import { searchBooks, type BookSuggestion } from "@/lib/bookLookup";
import { createTitleIndex } from "@/lib/matching";
import { prisma } from "@/lib/prisma";

// Readezvous' pitch is "up to ~10 books per snap"; a wide shelf photo can
// hold more, so allow a little headroom without letting one scan fan out
// into dozens of outside lookups.
export const SHELF_SCAN_MAX_BOOKS = 20;
// Matches kept per line for the review page's "pick another" choice.
export const SHELF_SCAN_SUGGESTIONS = 3;
// Outside lookups run a few at a time, so 20 lines don't take 20 round trips
// in a row, without hammering Open Library.
const LOOKUP_CONCURRENCY = 4;
// Largest photo the route accepts. The page shrinks photos to about 1600px
// on the long side before sending, which lands well under this.
export const SHELF_SCAN_MAX_PHOTO_BYTES = 8 * 1024 * 1024;
export const SHELF_SCAN_PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
export type ShelfPhotoType = (typeof SHELF_SCAN_PHOTO_TYPES)[number];

// Reads a photo's real type from its first bytes, so a mislabeled upload
// can't be sent to the photo reader as something it isn't.
export function sniffImageType(bytes: Uint8Array): ShelfPhotoType | null {
  const starts = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (starts(0xff, 0xd8, 0xff)) return "image/jpeg";
  if (starts(0x89, 0x50, 0x4e, 0x47)) return "image/png";
  if (starts(0x47, 0x49, 0x46, 0x38)) return "image/gif";
  if (starts(0x52, 0x49, 0x46, 0x46) && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

// Overridable so a cheaper model can be tried without a code change.
export const DEFAULT_SHELF_SCAN_MODEL = "claude-opus-5-6";

export interface ShelfCandidate {
  // What was read off the spine (or typed), before any lookup.
  title: string;
  author: string;
  // "low" when the spine was only partly legible. Low-confidence lines start
  // unticked on the review page.
  confidence: "high" | "low";
}

export interface CatalogHit {
  bookId: string;
  title: string;
  author: string | null;
}

export interface ShelfMatch extends ShelfCandidate {
  suggestions: BookSuggestion[];
  // A book already in the catalog that this line looks like, so the review
  // page can leave it unticked instead of adding a second copy by accident.
  inCatalog: CatalogHit | null;
  // The top suggestion has the title (and author, when one was read) of
  // what was read. Only then can the line start ticked: a lookup that
  // returned some other book must be picked on purpose.
  topIsSameBook: boolean;
}

export function isPhotoReadingEnabled(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY?.trim());
}

function clean(value: unknown, max = 300): string {
  return typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";
}

function dedupe(candidates: ShelfCandidate[], cap: number = SHELF_SCAN_MAX_BOOKS): ShelfCandidate[] {
  const seen = new Set<string>();
  const out: ShelfCandidate[] = [];
  for (const candidate of candidates) {
    const key = `${candidate.title.toLowerCase()}|${candidate.author.toLowerCase()}`;
    if (!candidate.title || seen.has(key)) continue;
    seen.add(key);
    out.push(candidate);
    if (out.length >= cap) break;
  }
  return out;
}

// One book per line. "Title by Author", "Title - Author" (any dash) or
// "Title / Author" split into the two parts; anything else is all title.
// Blank lines and list bullets are ignored.
export function parseTypedList(text: string): ShelfCandidate[] {
  return dedupe(typedLines(text));
}

// How many different books a typed list names before the cap, so the page
// can say when some were left out instead of dropping them silently.
export function countTypedBooks(text: string): number {
  return dedupe(typedLines(text), Infinity).length;
}

function typedLines(text: string): ShelfCandidate[] {
  const candidates: ShelfCandidate[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = clean(rawLine.replace(/^\s*(?:[-*•]|\d+[.)])\s+/, ""));
    if (!line) continue;
    // A title in quotes is taken whole ("One by One" stays one title);
    // otherwise split at the last dash or slash, or else the last " by ".
    const match =
      /^["“](.+?)["”](?:\s*(?:by|[-–—/])\s*(.+))?$/i.exec(line) ??
      /^(.+)\s+[-–—/]\s+(.+)$/.exec(line) ??
      /^(.+)\s+by\s+(.+)$/i.exec(line);
    candidates.push({
      title: clean(match ? match[1] : line),
      author: clean(match?.[2] ?? ""),
      confidence: "high",
    });
  }
  return candidates;
}

// Validates the model's JSON reply. Anything malformed is dropped rather
// than trusted: a bad reply just means fewer lines to review.
export function parseVisionReply(text: string): ShelfCandidate[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const books = (data as { books?: unknown } | null)?.books;
  if (!Array.isArray(books)) return [];
  return dedupe(
    books.map((book) => {
      const entry = (book ?? {}) as Record<string, unknown>;
      return {
        title: clean(entry.title),
        author: clean(entry.author),
        confidence: entry.confidence === "low" ? "low" : "high",
      };
    }),
  );
}

const VISION_PROMPT = `This is a photo of books, usually spines on a shelf or a stack, sometimes covers.
List each book whose title you can read, in order from left to right (or top to bottom for a stack).
For each one give the title and the author exactly as printed. Leave author empty if it isn't visible; don't guess it from what you know.
Set confidence to "low" when part of the title is cut off, blurry or hidden, and "high" when you can read it clearly.
Skip anything that isn't a book, and books with no readable title.
List at most ${SHELF_SCAN_MAX_BOOKS} books.`;

const VISION_SCHEMA = {
  type: "object",
  properties: {
    books: {
      type: "array",
      items: {
        type: "object",
        properties: {
          title: { type: "string" },
          author: { type: "string" },
          confidence: { type: "string", enum: ["high", "low"] },
        },
        required: ["title", "author", "confidence"],
        additionalProperties: false,
      },
    },
  },
  required: ["books"],
  additionalProperties: false,
};

export class ShelfScanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ShelfScanError";
  }
}

export function isShelfScanError(error: unknown): error is ShelfScanError {
  return error instanceof Error && error.name === "ShelfScanError";
}

// The subset of the SDK client this module uses, so tests can pass a fake.
export interface VisionClient {
  beta: { messages: { create: Anthropic["beta"]["messages"]["create"] } };
}

export async function readShelfPhoto(
  imageBase64: string,
  mediaType: ShelfPhotoType,
  client: VisionClient = new Anthropic(),
): Promise<ShelfCandidate[]> {
  let response: Anthropic.Beta.BetaMessage;
  try {
    response = (await client.beta.messages.create({
      model: process.env.SHELF_SCAN_MODEL?.trim() || DEFAULT_SHELF_SCAN_MODEL,
      max_tokens: 16000,
      // If the main model declines a photo, the API retries it on a fallback
      // model inside the same call instead of failing the scan.
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: {
        effort: "medium",
        format: { type: "json_schema", schema: VISION_SCHEMA },
      },
      messages: [
        {
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: mediaType, data: imageBase64 } },
            { type: "text", text: VISION_PROMPT },
          ],
        },
      ],
    })) as Anthropic.Beta.BetaMessage;
  } catch (error) {
    if (error instanceof Anthropic.AuthenticationError) {
      throw new ShelfScanError("The photo reader's API key was turned down. Check ANTHROPIC_API_KEY on the server.");
    }
    if (error instanceof Anthropic.RateLimitError) {
      throw new ShelfScanError("The photo reader is busy right now. Try again in a minute.");
    }
    if (error instanceof Anthropic.APIError) {
      throw new ShelfScanError("The photo reader couldn't be reached. Try again, or type the titles instead.");
    }
    throw error;
  }

  if (response.stop_reason !== "end_turn") {
    throw new ShelfScanError("The photo couldn't be read. Try a closer, sharper photo, or type the titles instead.");
  }
  const text = response.content
    .filter((block): block is Anthropic.Beta.BetaTextBlock => block.type === "text")
    .map((block) => block.text)
    .join("");
  return parseVisionReply(text);
}

// Runs fn over items a few at a time, keeping the results in order.
export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  let next = 0;
  async function worker() {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

// A name as lowercase words, accents dropped, any script kept.
function nameWords(name: string | null | undefined): string[] {
  return (name ?? "").normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
}

// True when two author names are the same person as far as the text shows:
// the same words, or the same last name where one first name is just an
// initial that fits the other ("M. Miller" and "Madeline Miller", but never
// "John Smith" and "Jane Smith"). Null when either name is missing.
export function authorsMatch(a: string | null | undefined, b: string | null | undefined): boolean | null {
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0) return null;
  if (x.join(" ") === y.join(" ")) return true;
  if (x.length === 1 || y.length === 1) return false;
  const initialFits = (x[0].length === 1 || y[0].length === 1) && x[0][0] === y[0][0];
  return initialFits && x[x.length - 1] === y[y.length - 1];
}

// The whole title compared plainly: case, punctuation and a leading article
// don't count, but subtitles and volume numbers do, so "Mistborn: The Final
// Empire" never stands in for "Mistborn: The Well of Ascension".
export function sameFullTitle(a: string, b: string): boolean {
  const norm = (s: string) => nameWords(s).filter((w, i) => !(i === 0 && ["the", "a", "an"].includes(w))).join(" ");
  const x = norm(a);
  return x !== "" && x === norm(b);
}

// Looks up every line and checks each against the catalog. Never throws for
// a failed outside lookup: that line just comes back with no suggestions.
export async function matchShelfCandidates(
  candidates: ShelfCandidate[],
  search: (query: string) => Promise<BookSuggestion[]> = searchBooks,
): Promise<ShelfMatch[]> {
  const books = await prisma.book.findMany({
    select: { id: true, title: true, author: true },
    orderBy: { createdAt: "asc" },
  });
  const index = createTitleIndex(books);
  const findInCatalog = (title: string, author: string | null): CatalogHit | null => {
    // An unknown author on either side can't rule a catalog match out.
    const hit = index.findAll(title).find((book) => authorsMatch(book.author, author) !== false);
    return hit ? { bookId: hit.id, title: hit.title, author: hit.author } : null;
  };

  return mapLimit(candidates, LOOKUP_CONCURRENCY, async (candidate) => {
    const query = [candidate.title, candidate.author].filter(Boolean).join(" ");
    const suggestions = (await search(query).catch(() => [])).slice(0, SHELF_SCAN_SUGGESTIONS);
    const top = suggestions[0];
    const inCatalog =
      (top ? findInCatalog(top.title, top.author) : null) ??
      findInCatalog(candidate.title, candidate.author || null);
    // Stricter than the catalog check: the exact title, and the author too
    // when one was read, before a line may start ticked.
    const topIsSameBook = Boolean(
      top &&
        sameFullTitle(candidate.title, top.title) &&
        (!candidate.author || authorsMatch(top.author, candidate.author) === true),
    );
    return { ...candidate, suggestions, inCatalog, topIsSameBook };
  });
}

// One book the review page asks to add. Everything here came from the page,
// so it's re-checked: createBookWithCopyData validates the format and year,
// and saveCoverFromUrl only downloads from Open Library's cover hosts.
export interface ShelfAddItem {
  title: string;
  author: string;
  isbn: string;
  format: string;
  publisher: string;
  publishYear: string;
  coverUrl: string | null;
  // True when the title came from a lookup pick rather than what was read
  // or typed, so an exact title match attaches a copy to the existing book.
  fromLookup: boolean;
}

export interface ShelfAddResult {
  title: string;
  bookId?: string;
  error?: string;
}

export interface ShelfAddState {
  error?: string;
  results?: ShelfAddResult[];
}

function text(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export function parseShelfItems(raw: string): ShelfAddItem[] | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: "Nothing to add." };
  }
  if (!Array.isArray(data) || data.length === 0) return { error: "Tick at least one book to add." };
  if (data.length > SHELF_SCAN_MAX_BOOKS) {
    return { error: `Add at most ${SHELF_SCAN_MAX_BOOKS} books at a time.` };
  }
  return data.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    return {
      title: text(item.title),
      author: text(item.author),
      isbn: text(item.isbn),
      format: text(item.format),
      publisher: text(item.publisher),
      publishYear: text(item.publishYear),
      coverUrl: text(item.coverUrl) || null,
      fromLookup: item.fromLookup === true,
    };
  });
}
