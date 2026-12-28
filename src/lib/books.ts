import { bookIdsInSeries, refreshBookCategories } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { prepareTags, type ParsedTags } from "@/lib/tags";
import { saveCoverImage, SAFE_COVER_FILENAME, UnsupportedCoverFormatError } from "@/lib/coverStorage";
import { findBestTitleMatch } from "@/lib/matching";
import { authorsMatch, sameShelfTitle } from "@/lib/nameMatch";
import { normalizeIsbn } from "@/lib/isbn";
import { bookHasIsbnWhere } from "@/lib/editions";
import { printIsbnProblem } from "@/lib/isbnReview";
import { markTbrItemsOwnedByTitle, recheckOwnedTbrItems } from "@/lib/tbrGap";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { parseSeriesFromTitle } from "@/lib/series";

export interface BookFormState {
  error?: string;
}

export const VALID_FORMATS = ["HARDCOVER", "PAPERBACK", "MASS_MARKET", "OTHER"] as const;
export type BookFormat = (typeof VALID_FORMATS)[number];

interface CopyFieldsInput {
  format: string;
  publisher: string;
  publishYear: string;
  specialNotes: string;
}

interface ParsedCopyFields {
  format: BookFormat;
  publisher: string | null;
  publishYear: number | null;
  specialNotes: string | null;
}


export function parseCopyFields(
  input: CopyFieldsInput,
): ParsedCopyFields | { error: string } {
  if (!VALID_FORMATS.includes(input.format as BookFormat)) {
    return { error: "A valid format is required" };
  }

  let publishYear: number | null = null;
  if (input.publishYear.trim()) {
    publishYear = parseInt(input.publishYear, 10);
    if (Number.isNaN(publishYear)) {
      return { error: "Publish year must be a number" };
    }
  }

  return {
    format: input.format as BookFormat,
    publisher: input.publisher.trim() || null,
    publishYear,
    specialNotes: input.specialNotes.trim() || null,
  };
}

export async function createBookWithCopyData(
  input: {
    title: string;
    author: string;
    isbn: string;
    coverImagePath?: string;
    // Set when the title came from the add-book page's lookup (a canonical
    // work title). Then an exact, case-insensitive title match against ANY
    // existing book -- not only digitally owned ones -- attaches the new
    // copy to it, so picking a second edition of a print book you already
    // have adds a copy instead of a duplicate Book. Kept off for hand-typed
    // titles so manual entry behaves exactly as before.
    matchExistingTitle?: boolean;
    // Used by the shelf scan, which adds books in a batch she has only
    // glanced over: the fuzzy match against owned ebooks/audiobooks joins a
    // book only when the authors agree and the whole title is the same (a
    // "(Series, #N)" ending aside), so "Mistborn: The Well of Ascension"
    // never lands on "Mistborn: The Final Empire". Off by default, so the
    // add-book page and scan page behave exactly as before.
    strictMatch?: boolean;
    // Genre and comma-separated themes typed on the add form (issue #112).
    // A new book gets them; a copy added to a book already in the catalog
    // fills that book's genre or themes only where it has none.
    genre?: string;
    themes?: string;
  } & CopyFieldsInput,
): Promise<{ bookId: string } | { error: string }> {
  const title = input.title.trim();
  const isbn = normalizeIsbn(input.isbn) || null;

  const parsedCopy = parseCopyFields(input);
  if ("error" in parsedCopy) {
    return parsedCopy;
  }

  const tags = await prepareTags(input.genre ?? "", input.themes ?? "");
  if ("error" in tags) {
    return tags;
  }

  const coverImagePath = input.coverImagePath?.trim() || null;
  if (coverImagePath && !SAFE_COVER_FILENAME.test(coverImagePath)) {
    return { error: "Invalid cover image reference" };
  }

  // The ISBN belongs to the edition being added, so it's stored on the new
  // copy as well as (for a brand-new book) the book-level ISBN. When the
  // copy joins a book that already exists, it can't take that book's
  // ebook or audiobook ISBN (issue #137, see printIsbnProblem).
  const copyData = { ...parsedCopy, coverImagePath, isbn };

  // Check for an ISBN match before validating the title: a rescan that attaches
  // a new copy to an already-existing book must not require a title, since the
  // existing book's title is authoritative and is never overwritten here.
  if (isbn) {
    // Book.isbn has no unique constraint, so if duplicate rows ever share an
    // ISBN, order deterministically (oldest first) rather than letting the
    // DB pick an arbitrary match. Checks every edition's ISBN, not only the
    // book's main one, so rescanning a second edition you already own
    // finds its book.
    const existingBook = await prisma.book.findFirst({
      where: bookHasIsbnWhere(isbn),
      orderBy: { createdAt: "asc" },
    });
    if (existingBook) {
      const clash = await printIsbnProblem(existingBook.id, isbn);
      if (clash) return { error: clash };
      await prisma.physicalCopy.create({
        data: { ...copyData, bookId: existingBook.id },
      });
      await fillEmptyTags(existingBook.id, tags);
      return { bookId: existingBook.id };
    }
  }

  if (!title) {
    return { error: "Title is required" };
  }

  // Lookup picks carry a real author, so a book by someone else is never the
  // same book: used by the exact-title match below and by the fuzzy
  // fallback after it. A book with no author on either side still matches.
  const lookupAuthor =
    input.matchExistingTitle || input.strictMatch ? input.author.trim().toLowerCase() : "";
  const authorCompatible = (bookAuthor: string | null) =>
    input.strictMatch
      ? // A known author on the shelf pick must be the book's author too; an
        // older book with no author on record doesn't get the copy.
        !lookupAuthor || authorsMatch(bookAuthor, input.author) === true
      : !lookupAuthor || !bookAuthor || bookAuthor.trim().toLowerCase() === lookupAuthor;

  // Set when a shelf pick could be more than one existing book, so no later
  // step guesses between them.
  let ambiguous = false;
  if (input.matchExistingTitle) {
    const sameTitle = await prisma.book.findMany({
      where: { title: { equals: title, mode: "insensitive" } },
      select: { id: true, author: true },
      orderBy: { createdAt: "asc" },
    });
    const compatible = sameTitle.filter((book) => authorCompatible(book.author));
    // A shelf pick with no author can't tell two same-titled books apart, so
    // it joins one only when there's just one; otherwise it's a new record.
    ambiguous = Boolean(input.strictMatch && !lookupAuthor && compatible.length > 1);
    const existing = ambiguous ? undefined : compatible[0];
    if (existing) {
      const clash = isbn ? await printIsbnProblem(existing.id, isbn) : null;
      if (clash) return { error: clash };
      await prisma.physicalCopy.create({
        data: { ...copyData, bookId: existing.id },
      });
      await fillEmptyTags(existing.id, tags);
      return { bookId: existing.id };
    }
  }

  const author = input.author.trim() || null;

  // Fuzzy title match fallback: a physical edition's ISBN almost always
  // differs from an ebook/audiobook edition's ISBN, so the ISBN check above
  // alone can't find a book you already own digitally when scanning in a
  // physical copy of the same title -- without this, every such scan would
  // create a duplicate Book row instead of attaching to the existing one.
  // Mirrors the same fuzzy-match-then-attach pattern absSync.ts already uses
  // for ABS items (both now share findBestTitleMatch from matching.ts). As
  // with that, the matched book's title/author/isbn are never overwritten
  // here, both to protect a good existing title from a differently-formatted
  // scan input, and to limit the damage of a false-positive fuzzy match.
  //
  // Candidates are restricted to books already known to be owned digitally
  // (hasEbook/hasAudiobook) -- this fallback exists specifically to reattach
  // a scanned physical copy to an already-owned ebook/audiobook entry, not
  // to deduplicate physical-only books against each other. Narrowing the
  // pool this way both avoids scanning every Book row on every no-ISBN-match
  // creation and reduces the odds of a false-positive fuzzy match wrongly
  // merging two unrelated physical-only books that happen to share a
  // similar title. `orderBy: createdAt asc` matches the ISBN branch above:
  // if more than one candidate ties for best score, the oldest wins
  // deterministically rather than depending on unspecified DB row order.
  const candidates = await prisma.book.findMany({
    where: { OR: [{ hasEbook: true }, { hasAudiobook: true }] },
    select: { id: true, title: true, author: true },
    orderBy: { createdAt: "asc" },
  });
  const pool = candidates.filter(
    (book) => authorCompatible(book.author) && (!input.strictMatch || sameShelfTitle(book.title, title)),
  );
  // For the shelf scan, only an unambiguous match is joined: one book that
  // passes the strict checks, and no ambiguity carried from above.
  const titleMatch =
    input.strictMatch && (ambiguous || pool.length > 1) ? null : findBestTitleMatch(pool, title);
  if (titleMatch) {
    const clash = isbn ? await printIsbnProblem(titleMatch.id, isbn) : null;
    if (clash) return { error: clash };
    await prisma.physicalCopy.create({
      data: { ...copyData, bookId: titleMatch.id },
    });
    await fillEmptyTags(titleMatch.id, tags);
    return { bookId: titleMatch.id };
  }

  const series = parseSeriesFromTitle(title);

  const book = await prisma.book.create({
    data: {
      title,
      author,
      isbn,
      // seriesManual stays false: this is a derived value, not a hand-edit.
      seriesName: series?.seriesName ?? null,
      seriesPosition: series?.seriesPosition ?? null,
      genre: tags.genre,
      themes: tags.themes,
      // Typed on the add form, so the Audiobookshelf sync leaves them be.
      tagsManual: tags.genre !== null || tags.themes.length > 0,
      copies: { create: copyData },
    },
  });

  // Only this fall-through path creates a genuinely new Book -- the ISBN and
  // fuzzy-title matches above attach a copy to an already-existing book and
  // never introduce a new owned title, so they don't get this hook.
  await markTbrItemsOwnedByTitle(title);
  // A book in a series joins its series' category even with no genre.
  if (tags.genre || tags.themes.length > 0 || book.seriesName) await refreshBookCategories([book.id]);

  return { bookId: book.id };
}

// Gives a book the genre and themes typed when adding a copy to it, each only
// where the book has none, so tags already on the book are never replaced.
async function fillEmptyTags(bookId: string, tags: ParsedTags): Promise<void> {
  if (!tags.genre && tags.themes.length === 0) return;
  if (tags.genre) {
    await prisma.book.updateMany({
      where: { id: bookId, genre: null },
      data: { genre: tags.genre, tagsManual: true },
    });
  }
  if (tags.themes.length > 0) {
    await prisma.book.updateMany({
      where: { id: bookId, themes: { isEmpty: true } },
      data: { themes: tags.themes, tagsManual: true },
    });
  }
  await refreshBookCategories([bookId]);
}

// Open Library is the only source CoverPicker ever populates selectedCoverDataUrl
// from when selectedCoverSource is "url" (see src/lib/isbnLookup.ts). Since the
// form field is just a plain hidden input, a request submitted outside the normal
// UI (devtools/curl) could otherwise point the server at an arbitrary URL, so we
// restrict fetches to Open Library's covers CDN (and its known redirect targets
// below) to avoid SSRF.
//
// archive.org (and its subdomains) are included because covers.openlibrary.org's
// own redirects land there for a real subset of covers -- confirmed against the
// live API, a cover can 302 twice: covers.openlibrary.org -> archive.org's bulk
// cover-zip storage (e.g. https://archive.org/download/m_covers_0008/....zip/....jpg)
// -> a specific numbered storage shard (e.g. https://ia600703.us.archive.org/...).
// That shard subdomain varies per item/availability, so a fixed hostname list
// isn't possible -- any *.archive.org subdomain must be allowed, not just the
// bare domain. Without this, picking the Open Library cover for exactly those
// books failed with "Unsupported cover image host" even though nothing was
// actually wrong.
function isAllowedCoverHost(hostname: string): boolean {
  return (
    hostname === "covers.openlibrary.org" ||
    hostname === "archive.org" ||
    hostname.endsWith(".archive.org")
  );
}

// Confirmed against the live API: a real cover can need two redirect hops
// (covers.openlibrary.org -> archive.org/download/... -> a numbered
// ia*.us.archive.org shard) before reaching the actual image. One hop
// wasn't enough -- reported in practice as "Unsupported cover image host"
// (rejected at the second hop, before this fix widened the host check) even
// for real, working ISBNs. Follow up to three hops, re-validating the
// destination against the same allowlist each time, rather than flatly
// rejecting a redirect chain past the first hop.
const MAX_COVER_FETCH_REDIRECTS = 3;

// A deadline for the whole download, every redirect hop and the body read
// included, so a slow image host can't hold up a cover lookup run.
export const COVER_FETCH_TIMEOUT_MS = 20_000;

function isAllowedCoverUrl(url: string): boolean {
  try {
    const { hostname, protocol } = new URL(url);
    return protocol === "https:" && isAllowedCoverHost(hostname);
  } catch {
    return false;
  }
}

export async function saveCoverFromUrl(
  url: string,
): Promise<{ coverImagePath: string } | { error: string; reason?: "unsupported_format" }> {
  try {
    const signal = AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS);
    let currentUrl = url;

    for (let redirects = 0; ; redirects++) {
      if (!isAllowedCoverUrl(currentUrl)) {
        return { error: "Unsupported cover image host" };
      }

      const response = await fetch(currentUrl, { redirect: "manual", signal });
      // Only the status codes that actually carry Location-header redirect
      // semantics — a blanket 3xx check would also match 304 Not Modified
      // (no Location header, different meaning entirely) and incorrectly
      // treat it as a redirect with a missing Location, failing the fetch.
      const isRedirect =
        response.type === "opaqueredirect" ||
        [301, 302, 303, 307, 308].includes(response.status);

      if (isRedirect) {
        const location = response.headers.get("location");
        if (!location || redirects >= MAX_COVER_FETCH_REDIRECTS) {
          return { error: "Failed to fetch cover image" };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (!response.ok) {
        return { error: "Failed to fetch cover image" };
      }

      const arrayBuffer = await response.arrayBuffer();
      const rawContentType = response.headers.get("content-type") ?? "image/jpeg";
      const contentType = rawContentType.split(";")[0].trim();
      const base64 = Buffer.from(arrayBuffer).toString("base64");
      const coverImagePath = await saveCoverImage(`data:${contentType};base64,${base64}`);
      return { coverImagePath };
    }
  } catch (err) {
    if (err instanceof UnsupportedCoverFormatError) {
      return { error: "Unsupported cover image format", reason: "unsupported_format" };
    }
    return { error: "Failed to fetch cover image" };
  }
}

export async function updateBookData(
  bookId: string,
  input: { title: string; author: string; isbn: string },
): Promise<{ ok: true } | { error: string }> {
  const title = input.title.trim();
  if (!title) {
    return { error: "Title is required" };
  }

  const existing = await prisma.book.findUniqueOrThrow({
    where: { id: bookId },
    select: { title: true, author: true, isbn: true },
  });
  const author = input.author.trim() || null;
  const isbn = normalizeIsbn(input.isbn) || null;

  await prisma.book.update({
    where: { id: bookId },
    data: { title, author, isbn },
  });

  // Both hooks run only on a real title change, and only AFTER the update
  // commits -- recheckOwnedTbrItems reads the live Book table, so running
  // it first would still see the old title and no-op. Recheck first (drop
  // TBR rows the old title was keeping owned), then mark (pick up rows
  // the new title now covers). TBR matching is title-only, so
  // author/isbn changes don't affect it.
  if (existing.title !== title) {
    await recheckOwnedTbrItems();
    await markTbrItemsOwnedByTitle(title);
  }

  // Duplicate grouping depends on title, AND (for the narrow
  // physical-only sync-race case, see authorsMatchNonNull/isbnCompatible
  // in duplicates.ts) on author and isbn too -- an author/isbn-only edit
  // with no title change can still flip that case, so this can't be
  // folded into the title-only guard above.
  if (existing.title !== title || existing.author !== author || existing.isbn !== isbn) {
    await refreshDuplicateGroupsCache();
  }

  return { ok: true };
}

// Saving series by hand always sets seriesManual, including when clearing
// both fields -- "I deliberately removed this" is itself a hand-edit, and
// matches the readStatusManual/ratingManual convention where un-setting a
// value never silently hands control back to the sync.
//
// There is intentionally no "let parsing manage this again" control: unlike
// read status and rating, which really do keep changing on Goodreads, a
// title's series suffix is fixed at creation, so there would be nothing for
// un-setting the flag to resume.
export async function updateSeriesData(
  bookId: string,
  input: { seriesName: string; seriesPosition: string },
): Promise<{ ok: true } | { error: string }> {
  const seriesName = input.seriesName.trim();
  const rawPosition = input.seriesPosition.trim();

  let seriesPosition: number | null = null;
  if (rawPosition) {
    seriesPosition = Number(rawPosition);
    if (!Number.isFinite(seriesPosition)) {
      return { error: "Series position must be a number" };
    }
  }

  // A position with no series name is unusable data: the detail page's
  // series section keys off seriesName, so the number could never be shown,
  // and it would silently re-apply if a name were added later. Rejected
  // rather than quietly dropped -- discarding what someone typed without
  // telling them is worse than refusing it. Clearing BOTH fields is still
  // allowed; that's a deliberate un-recording, not an inconsistent state.
  if (!seriesName && seriesPosition !== null) {
    return { error: "A series position needs a series name" };
  }

  const before = await prisma.book.findUnique({ where: { id: bookId }, select: { seriesName: true } });
  await prisma.book.update({
    where: { id: bookId },
    data: {
      seriesName: seriesName || null,
      seriesPosition,
      seriesManual: true,
    },
  });
  // A series goes to one category, so the book and the series it left are
  // worked out again.
  const leftBehind = before?.seriesName ? await bookIdsInSeries(before.seriesName) : [];
  await refreshBookCategories([bookId, ...leftBehind]);

  return { ok: true };
}
