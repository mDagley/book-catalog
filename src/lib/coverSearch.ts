// Finds a likely Open Library cover for a book by its title and author
// (issue #125), for books the ISBN cover lookup can't help: no usable ISBN,
// or Open Library has no cover for the one they have. Nothing here saves
// anything; the bulk cover fill (coverBackfill.ts) shows each find for a
// yes before it downloads the cover, since a wrong cover is worse than the
// panda placeholder.

import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { haveDifferentVolumes, isAdaptation, stripSeriesSuffix, titleMatchScore, volumeNumber } from "@/lib/matching";
import { authorsMatch, sameFullTitle } from "@/lib/nameMatch";

const OPEN_LIBRARY = "https://openlibrary.org";
const FETCH_TIMEOUT_MS = 10_000;
const SEARCH_LIMIT = 5;

// Below this title score a result is treated as some other book.
export const MIN_TITLE_SCORE = 75;

export interface FoundEdition {
  title: string | null;
  // The source's own wording, such as "Paperback" or "Hardcover".
  formatLabel: string | null;
  publisher: string | null;
  publishYear: number | null;
  isbn: string | null;
}

export interface FoundCover {
  // Always https://covers.openlibrary.org/b/id/<n>-M.jpg.
  coverUrl: string;
  workId: string | null;
  matchedTitle: string;
  matchedAuthor: string | null;
  firstPublishYear: number | null;
  // The edition the cover belongs to, when Open Library says which one.
  edition: FoundEdition | null;
  // "high": same title and author. "low": close but not certain (a near
  // title, or no author to compare), so it starts unticked.
  confidence: "high" | "low";
}

export type CoverSearchResult =
  | { status: "found"; cover: FoundCover }
  | { status: "no_match" }
  // Open Library couldn't be asked; nothing is recorded, so the book is
  // searched again next run.
  | { status: "failed" };

const COVER_URL = /^https:\/\/covers\.openlibrary\.org\/b\/id\/\d+-M\.jpg$/;

// The only cover addresses the save step accepts from the page.
export function isFoundCoverUrl(value: string): boolean {
  return COVER_URL.test(value);
}

function coverUrlFor(coverId: unknown): string | null {
  return typeof coverId === "number" && Number.isInteger(coverId) && coverId > 0
    ? `https://covers.openlibrary.org/b/id/${coverId}-M.jpg`
    : null;
}

function firstString(value: unknown): string | null {
  const list = Array.isArray(value) ? value : [value];
  const first = list.find((v) => typeof v === "string" && v.trim());
  return typeof first === "string" ? first.trim() : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((v): v is string => typeof v === "string" && v.trim() !== "") : [];
}

function yearFrom(value: unknown): number | null {
  if (typeof value === "number" && Number.isInteger(value)) return value;
  if (typeof value !== "string") return null;
  const match = /\d{4}/.exec(value);
  return match ? parseInt(match[0], 10) : null;
}

function firstIsbn(...values: unknown[]): string | null {
  for (const value of values) {
    for (const raw of stringList(value)) {
      if (isValidIsbn(raw)) return normalizeIsbn(raw);
    }
  }
  return null;
}

async function getJson(url: string): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) });
    if (!response.ok) return { ok: false };
    return { ok: true, data: await response.json() };
  } catch {
    return { ok: false };
  }
}

// The title as searched: no trailing "(Series, #1)" note, which Open Library
// titles don't carry.
export function searchTitle(title: string): string {
  return stripSeriesSuffix(title).trim() || title.trim();
}

interface SearchDoc {
  key?: unknown;
  title?: unknown;
  author_name?: unknown;
  first_publish_year?: unknown;
  cover_i?: unknown;
  cover_edition_key?: unknown;
}

interface Scored {
  doc: SearchDoc;
  title: string;
  author: string | null;
  coverUrl: string;
  confidence: "high" | "low";
  score: number;
}

// A trailing Goodreads series note, "(Series, #1)": the series position,
// not a volume of the book itself.
const SERIES_NOTE = /\s*\([^()]*#\s*\d+(?:\.\d+)?\s*\)\s*$/;

function withoutSeriesNote(title: string): string {
  return title.replace(SERIES_NOTE, "").trim() || title.trim();
}

function subtitleOf(title: string): string | null {
  const index = title.indexOf(":");
  return index >= 0 ? title.slice(index + 1).trim() || null : null;
}

// "Jemisin, N. K." as "N. K. Jemisin", so a surname-first catalog author
// matches Open Library's order. Names with more than one comma, or that
// list several people, are left as they are.
export function surnameLast(name: string | null): string | null {
  if (!name) return name;
  const match = /^\s*([^,]+?)\s*,\s*([^,]+?)\s*$/.exec(name);
  if (!match || /\s(?:and|&)\s|;/i.test(name)) return name;
  return `${match[2]} ${match[1]}`;
}

// How well one search result fits the book, or null when it's some other
// book. Pure, so it's tested on its own.
export function scoreResult(
  book: { title: string; author: string | null },
  result: { title: string; authors: string[] },
): { confidence: "high" | "low"; score: number } | null {
  const wanted = searchTitle(book.title);
  const own = withoutSeriesNote(book.title);
  // Volume 2's cover on volume 1 would look right at a glance and be wrong.
  if ([book.title, own, wanted].some((title) => haveDifferentVolumes(title, result.title))) return null;
  // A graphic novel or manga edition is a different book from the novel.
  if (isAdaptation(book.title) !== isAdaptation(result.title)) return null;
  // Two different subtitles are two books, however alike the rest:
  // "Mistborn: The Final Empire" isn't "Mistborn: The Well of Ascension".
  const theirSubtitle = subtitleOf(result.title);
  if (
    theirSubtitle !== null &&
    [own, wanted].some((title) => {
      const ours = subtitleOf(title);
      return ours !== null && !sameFullTitle(ours, theirSubtitle);
    })
  ) {
    return null;
  }
  const exact = [book.title, own, wanted].some((title) => sameFullTitle(title, result.title));
  const titleScore = exact ? 100 : titleMatchScore(wanted, result.title);
  if (titleScore < MIN_TITLE_SCORE) return null;
  const author = surnameLast(book.author);
  const authorFit = author
    ? result.authors.reduce<boolean | null>((fit, name) => {
        const match = authorsMatch(author, surnameLast(name));
        return fit === true || match === true ? true : fit === false || match === false ? false : null;
      }, null)
    : null;
  // A different author named on both sides means a different book, however
  // close the title (many books share a title).
  if (authorFit === false) return null;
  // A book that names its volume ("Vol. 3", "Book 2") matched to a result
  // that names none could be any volume, so it's offered unticked.
  const volumeUnclear = volumeNumber(own) !== null && volumeNumber(result.title) === null;
  // Only the same full title and author start ticked; a near title (a
  // shared series name, a missing subtitle) waits for a tick.
  const confidence = authorFit === true && exact && !volumeUnclear ? "high" : "low";
  return { confidence, score: titleScore + (authorFit === true ? 10 : 0) };
}

async function fetchEdition(editionKey: string): Promise<FoundEdition | null> {
  if (!/^OL\d+M$/.test(editionKey)) return null;
  const result = await getJson(`${OPEN_LIBRARY}/books/${editionKey}.json`);
  if (!result.ok || !result.data || typeof result.data !== "object") return null;
  const data = result.data as Record<string, unknown>;
  return {
    title: firstString(data.title),
    formatLabel: firstString(data.physical_format),
    publisher: firstString(data.publishers),
    publishYear: yearFrom(data.publish_date),
    isbn: firstIsbn(data.isbn_13, data.isbn_10),
  };
}

// One search per book: title and author fields, so "The Deep" by one author
// doesn't come back as another's. Never throws.
export async function findCoverByTitle(book: { title: string; author: string | null }): Promise<CoverSearchResult> {
  const title = searchTitle(book.title);
  if (!title) return { status: "no_match" };
  const fields = "key,title,author_name,first_publish_year,cover_i,cover_edition_key";
  const params = new URLSearchParams({ title, fields, limit: String(SEARCH_LIMIT) });
  const author = surnameLast(book.author?.trim() || null);
  if (author) params.set("author", author);
  const result = await getJson(`${OPEN_LIBRARY}/search.json?${params.toString()}`);
  if (!result.ok) return { status: "failed" };
  const docs = (result.data as { docs?: unknown } | null)?.docs;
  if (!Array.isArray(docs)) return { status: "failed" };

  let best: Scored | null = null;
  for (const doc of docs as SearchDoc[]) {
    const docTitle = firstString(doc.title);
    const coverUrl = coverUrlFor(doc.cover_i);
    if (!docTitle || !coverUrl) continue;
    const authors = stringList(doc.author_name);
    const fit = scoreResult(book, { title: docTitle, authors });
    if (!fit) continue;
    if (!best || fit.score > best.score) {
      best = { doc, title: docTitle, author: authors[0] ?? null, coverUrl, ...fit };
    }
  }
  if (!best) return { status: "no_match" };

  const editionKey = firstString(best.doc.cover_edition_key);
  const workKey = typeof best.doc.key === "string" ? best.doc.key.replace(/^\/works\//, "") : "";
  const edition = editionKey ? await fetchEdition(editionKey) : null;
  return {
    status: "found",
    cover: {
      coverUrl: best.coverUrl,
      workId: /^OL\d+W$/.test(workKey) ? workKey : null,
      matchedTitle: best.title,
      matchedAuthor: best.author,
      firstPublishYear: yearFrom(best.doc.first_publish_year),
      edition,
      confidence: best.confidence,
    },
  };
}

// One line for the confirm step, such as "Paperback, Tor, 2019, ISBN
// 9780765326355", or null when Open Library didn't say which edition.
export function describeEdition(edition: FoundEdition | null): string | null {
  if (!edition) return null;
  const parts = [
    edition.formatLabel,
    edition.publisher,
    edition.publishYear ? String(edition.publishYear) : null,
    edition.isbn ? `ISBN ${edition.isbn}` : null,
  ].filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}
