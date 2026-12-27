// Shared outside-source book lookup: title search with Open Library as the
// main source and Google Books as a backup, plus Open Library's per-work
// edition list so the caller can pick the exact edition owned.
//
// Kept separate from isbnLookup.ts (single-ISBN lookups used by the barcode
// scan page and the TBR cover fetch) so neither changes behavior here. Any
// caller that needs book details from outside the catalog -- the add-book
// form's suggestions today, the sheet import or the TBR later -- should go
// through this module rather than calling the services directly.

import { normalizeIsbn, isValidIsbn } from "@/lib/isbn";
import { suggestGenre } from "@/lib/tagFields";

export type PhysicalFormat = "HARDCOVER" | "PAPERBACK" | "MASS_MARKET" | "OTHER";

export interface EditionDetails {
  title: string;
  isbn: string | null;
  publisher: string | null;
  publishYear: number | null;
  // Mapped onto the app's physical Format enum when the source names a
  // print format; null for ebook/audiobook editions or an unknown format
  // (the add-book form only records print copies).
  format: PhysicalFormat | null;
  // The source's own wording (e.g. "Mass Market Paperback", "Ebook"), so the
  // picker can show what the edition is even when `format` is null.
  formatLabel: string | null;
  coverUrl: string | null;
}

export interface BookSuggestion {
  source: "openlibrary" | "googlebooks";
  // Open Library work id (e.g. "OL45804W"); pass to listWorkEditions.
  workId: string | null;
  title: string;
  author: string | null;
  firstPublishYear: number | null;
  coverUrl: string | null;
  editionCount: number | null;
  // Set for Google Books results, which are single editions with no work
  // grouping; null for Open Library works (fetch editions separately).
  edition: EditionDetails | null;
  // A genre suggested from the work's subjects (Open Library) or categories
  // (Google Books), or null (issue #112). See suggestGenre in tagFields.ts.
  genre: string | null;
}

export const MIN_SEARCH_LENGTH = 2;
const SEARCH_LIMIT = 8;
const EDITIONS_LIMIT = 50;
const FETCH_TIMEOUT_MS = 10_000;

const OPEN_LIBRARY = "https://openlibrary.org";
const GOOGLE_BOOKS = "https://www.googleapis.com/books/v1/volumes";

const WORK_ID = /^OL\d+W$/;

export function isValidWorkId(value: string): boolean {
  return WORK_ID.test(value);
}

function openLibraryCoverUrl(coverId: unknown): string | null {
  // Open Library uses -1 (and occasionally 0) for "no cover".
  return typeof coverId === "number" && coverId > 0
    ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
    : null;
}

function yearFrom(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string") return null;
  const match = /\d{4}/.exec(value);
  return match ? parseInt(match[0], 10) : null;
}

function firstString(value: unknown): string | null {
  if (Array.isArray(value)) {
    const first = value.find((v) => typeof v === "string" && v.trim());
    return typeof first === "string" ? first.trim() : null;
  }
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

// The first value that is a valid ISBN, skipping junk entries ahead of it
// (sources sometimes list placeholders like "unknown" first).
function cleanIsbn(value: unknown): string | null {
  const values = Array.isArray(value) ? value : [value];
  for (const raw of values) {
    if (typeof raw !== "string") continue;
    const isbn = normalizeIsbn(raw);
    if (isbn && isValidIsbn(isbn)) return isbn;
  }
  return null;
}

export function mapPhysicalFormat(label: string | null): PhysicalFormat | null {
  if (!label) return null;
  const text = label.toLowerCase();
  if (/e-?book|kindle|epub|digital|audio|cd|mp3|electronic/.test(text)) return null;
  if (text.includes("mass market")) return "MASS_MARKET";
  if (/hard ?(cover|back)|hardbound|library binding/.test(text)) return "HARDCOVER";
  if (/paper ?(back|bound)|soft ?cover|trade paper/.test(text)) return "PAPERBACK";
  return "OTHER";
}

async function getJson(url: string): Promise<unknown | null> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  }
}

interface OpenLibraryDoc {
  key?: unknown;
  title?: unknown;
  author_name?: unknown;
  first_publish_year?: unknown;
  cover_i?: unknown;
  edition_count?: unknown;
  subject?: unknown;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string") : [];
}

async function searchOpenLibrary(query: string): Promise<BookSuggestion[] | null> {
  const fields = "key,title,author_name,first_publish_year,cover_i,edition_count,subject";
  const url = `${OPEN_LIBRARY}/search.json?q=${encodeURIComponent(query)}&fields=${fields}&limit=${SEARCH_LIMIT}`;
  const data = (await getJson(url)) as { docs?: OpenLibraryDoc[] } | null;
  if (!data || !Array.isArray(data.docs)) return null;

  const results: BookSuggestion[] = [];
  for (const doc of data.docs) {
    const title = firstString(doc.title);
    const key = typeof doc.key === "string" ? doc.key.replace(/^\/works\//, "") : "";
    if (!title || !isValidWorkId(key)) continue;
    results.push({
      source: "openlibrary",
      workId: key,
      title,
      author: firstString(doc.author_name),
      firstPublishYear: yearFrom(doc.first_publish_year),
      coverUrl: openLibraryCoverUrl(doc.cover_i),
      editionCount: typeof doc.edition_count === "number" ? doc.edition_count : null,
      edition: null,
      genre: suggestGenre(stringList(doc.subject)),
    });
  }
  return results;
}

interface GoogleVolume {
  volumeInfo?: {
    title?: unknown;
    subtitle?: unknown;
    authors?: unknown;
    publisher?: unknown;
    publishedDate?: unknown;
    printType?: unknown;
    categories?: unknown;
    industryIdentifiers?: { type?: unknown; identifier?: unknown }[];
  };
}

function googleIsbn(volume: GoogleVolume): string | null {
  const ids = volume.volumeInfo?.industryIdentifiers ?? [];
  for (const type of ["ISBN_13", "ISBN_10"]) {
    const match = ids.find((id) => id.type === type);
    const isbn = cleanIsbn(match?.identifier);
    if (isbn) return isbn;
  }
  return null;
}

async function searchGoogleBooks(query: string): Promise<BookSuggestion[] | null> {
  const key = process.env.GOOGLE_BOOKS_API_KEY;
  const keyParam = key ? `&key=${encodeURIComponent(key)}` : "";
  const url = `${GOOGLE_BOOKS}?q=${encodeURIComponent(query)}&maxResults=${SEARCH_LIMIT}&printType=books${keyParam}`;
  const data = (await getJson(url)) as { items?: GoogleVolume[] } | null;
  if (!data) return null;

  const results: BookSuggestion[] = [];
  for (const volume of data.items ?? []) {
    const info = volume.volumeInfo ?? {};
    const title = firstString(info.title);
    if (!title) continue;
    const publishYear = yearFrom(info.publishedDate);
    results.push({
      source: "googlebooks",
      workId: null,
      title,
      author: firstString(info.authors),
      firstPublishYear: publishYear,
      // Google's thumbnail host isn't on the app's cover-download allowlist
      // (see isAllowedCoverHost in books.ts), so no cover from this source.
      coverUrl: null,
      editionCount: null,
      edition: {
        title,
        isbn: googleIsbn(volume),
        publisher: firstString(info.publisher),
        publishYear,
        // Google Books doesn't say hardcover vs paperback.
        format: null,
        formatLabel: null,
        coverUrl: null,
      },
      genre: suggestGenre(stringList(info.categories)),
    });
  }
  return results;
}

// Title (or title + author) search. Open Library first; Google Books only
// when Open Library fails or finds nothing. Never throws.
export async function searchBooks(rawQuery: string): Promise<BookSuggestion[]> {
  const query = rawQuery.trim();
  if (query.length < MIN_SEARCH_LENGTH) return [];

  const openLibrary = await searchOpenLibrary(query);
  if (openLibrary && openLibrary.length > 0) return openLibrary;

  return (await searchGoogleBooks(query)) ?? openLibrary ?? [];
}

interface OpenLibraryEdition {
  title?: unknown;
  publishers?: unknown;
  publish_date?: unknown;
  isbn_13?: unknown;
  isbn_10?: unknown;
  physical_format?: unknown;
  covers?: unknown;
}

export interface EditionPage {
  editions: EditionDetails[];
  // Offset of the next page, or null when this page reached the end.
  nextOffset: number | null;
}

export const EDITIONS_PAGE_SIZE = EDITIONS_LIMIT;

// One page of the editions Open Library lists for a work, so the caller can
// pick the one actually owned and ask for more when a work has many. Never
// throws.
export async function listWorkEditions(workId: string, offset = 0): Promise<EditionPage> {
  const empty: EditionPage = { editions: [], nextOffset: null };
  if (!isValidWorkId(workId) || !Number.isInteger(offset) || offset < 0) return empty;
  const url = `${OPEN_LIBRARY}/works/${workId}/editions.json?limit=${EDITIONS_LIMIT}&offset=${offset}`;
  const data = (await getJson(url)) as { entries?: OpenLibraryEdition[]; size?: unknown } | null;
  if (!data || !Array.isArray(data.entries)) return empty;

  const editions: EditionDetails[] = [];
  for (const entry of data.entries) {
    const title = firstString(entry.title);
    if (!title) continue;
    const formatLabel = firstString(entry.physical_format);
    editions.push({
      title,
      isbn: cleanIsbn(entry.isbn_13) ?? cleanIsbn(entry.isbn_10),
      publisher: firstString(entry.publishers),
      publishYear: yearFrom(entry.publish_date),
      format: mapPhysicalFormat(formatLabel),
      formatLabel,
      coverUrl: Array.isArray(entry.covers) ? openLibraryCoverUrl(entry.covers[0]) : null,
    });
  }

  // Newest first within the page, undated last. This orders one page only;
  // older or newer editions on later pages come with "Show more editions".
  editions.sort((a, b) => {
    if (a.publishYear === b.publishYear) return 0;
    if (a.publishYear === null) return 1;
    if (b.publishYear === null) return -1;
    return b.publishYear - a.publishYear;
  });

  const next = offset + data.entries.length;
  const total = typeof data.size === "number" ? data.size : null;
  const hasMore = data.entries.length === EDITIONS_LIMIT && (total === null || next < total);
  return { editions, nextOffset: hasMore ? next : null };
}
