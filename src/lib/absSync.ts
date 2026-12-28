// src/lib/absSync.ts
import { refreshBookCategories } from "@/lib/categories";
import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeIsbn } from "@/lib/isbn";
import { findBestTitleMatch } from "@/lib/matching";
import { deleteCoverImage, saveCoverImage, UnsupportedCoverFormatError } from "@/lib/coverStorage";
import { markTbrItemsOwnedByTitles, recheckOwnedTbrItems } from "@/lib/tbrGap";
import { parseAbsSeriesName, parseSeriesFromTitle, type AbsSeries } from "@/lib/series";
import { canonicalizeTags, getTagVocabulary, tagsFromLabels } from "@/lib/tags";
import { fetchWithTimeout } from "@/lib/fetchWithTimeout";
import { BOOK_ISBNS_SELECT, bookIsbns } from "@/lib/editions";
import { refreshIsbnReview } from "@/lib/isbnReview";
import { applyAbsHistory, fetchAbsHistory, type AbsHistory } from "@/lib/absHistory";
import { deleteSpineFile } from "@/lib/spineImages";

// Per-request limit for calls to the Audiobookshelf server. Generous for a
// single page of 100 items on a self-hosted box, but short enough that an
// unresponsive server fails the sync with a clear error instead of hanging
// until the reverse proxy times the whole refresh request out.
const ABS_FETCH_TIMEOUT_MS = 30_000;

// True when `err` is specifically a Postgres unique-constraint violation on
// absItemId -- meaning a concurrent sync run (cron overlapping a manual
// refresh) already linked this exact ABS item to a book between this pass's
// initial already-linked check and this write. That's not a real error,
// just a race this pass lost; the item is already correctly linked
// somewhere. Narrowed to the absItemId constraint specifically (rather than
// any P2002) so an unrelated uniqueness violation doesn't get silently
// swallowed here. The driver-adapter error's constraint field names are
// double-quoted column identifiers (e.g. `"absItemId"`), confirmed against
// a real constraint violation on this project's Postgres adapter.
function isConcurrentAbsItemLink(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== "P2002") return false;
  const meta = err.meta as
    | { driverAdapterError?: { cause?: { constraint?: { fields?: string[] } } } }
    | undefined;
  const fields = meta?.driverAdapterError?.cause?.constraint?.fields ?? [];
  return fields.some((f) => f.replace(/"/g, "") === "absItemId");
}

export interface AbsLibrary {
  id: string;
  name: string;
}

export interface AbsBookItem {
  absItemId: string;
  title: string;
  author: string | null;
  isbn: string | null;
  // Audiobookshelf's narratorName: every narrator, comma-separated.
  narrator: string | null;
  // An audiobook's length in seconds (Audiobookshelf's media.duration), or
  // null when it reports none. Ebooks have none.
  duration?: number | null;
  // The first series Audiobookshelf lists for the item (its seriesName), or
  // null when it lists none.
  series?: AbsSeries | null;
  // Audiobookshelf's genres for the item, in its order (issue #112).
  genres?: string[];
}

type AbsMediaType = "EBOOK" | "AUDIOBOOK";

const MAX_PAGES = 500; // 500 * 100 = 50,000 items per library, matching the
// audiobook-compare reference script's own safety cap.
const PAGE_LIMIT = 100;

const LIBRARY_NAME_SUBSTRINGS: [string, AbsMediaType][] = [
  ["panda ebooks", "EBOOK"],
  ["panda audiobooks", "AUDIOBOOK"],
];

// Case-insensitive SUBSTRING match, not exact match — mirrors the reference
// audiobook-compare/list_libraries.py script's own name-filtering behavior,
// so a library named e.g. "Panda EBooks (Archive)" still syncs rather than
// being silently skipped over a naming variation.
function getMediaTypeForLibrary(libraryName: string): AbsMediaType | null {
  const lower = libraryName.toLowerCase();
  for (const [substring, mediaType] of LIBRARY_NAME_SUBSTRINGS) {
    if (lower.includes(substring)) return mediaType;
  }
  return null;
}

export async function fetchAbsLibraries(baseUrl: string, token: string): Promise<AbsLibrary[]> {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/libraries`,
    { headers: { Authorization: `Bearer ${token}` } },
    ABS_FETCH_TIMEOUT_MS,
    "Audiobookshelf",
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch ABS libraries: HTTP ${response.status}`);
  }
  const data = await response.json();
  return (data.libraries ?? []).map((lib: { id: string; name: string }) => ({
    id: lib.id,
    name: lib.name,
  }));
}

export async function fetchAbsLibraryItems(
  baseUrl: string,
  token: string,
  libraryId: string,
): Promise<AbsBookItem[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const allItems: AbsBookItem[] = [];

  for (let page = 0; page < MAX_PAGES; page++) {
    const url = `${baseUrl}/api/libraries/${libraryId}/items?limit=${PAGE_LIMIT}&page=${page}`;
    const response = await fetchWithTimeout(url, { headers }, ABS_FETCH_TIMEOUT_MS, "Audiobookshelf");
    if (!response.ok) {
      throw new Error(
        `Failed to fetch ABS library items (library ${libraryId}, page ${page}): HTTP ${response.status}`,
      );
    }
    const data = await response.json();
    const results = data.results ?? [];
    if (results.length === 0) break;

    for (const item of results) {
      const metadata = item.media?.metadata ?? {};
      const title = typeof metadata.title === "string" ? metadata.title.trim() : "";
      if (!title) continue;
      allItems.push({
        absItemId: item.id,
        title,
        // Audiobookshelf sends an empty string for an item with no author;
        // stored as null so it reads as "no author" everywhere.
        author:
          typeof metadata.authorName === "string" ? metadata.authorName.trim() || null : null,
        isbn:
          typeof metadata.isbn === "string" || typeof metadata.isbn === "number"
            ? normalizeIsbn(String(metadata.isbn)) || null
            : null,
        narrator:
          typeof metadata.narratorName === "string" ? metadata.narratorName.trim() || null : null,
        duration:
          typeof item.media?.duration === "number" && Number.isFinite(item.media.duration) && item.media.duration > 0
            ? item.media.duration
            : null,
        series: parseAbsSeriesName(metadata.seriesName),
        genres: Array.isArray(metadata.genres)
          ? metadata.genres
              .filter((g: unknown): g is string => typeof g === "string")
              .map((g: string) => g.trim())
              .filter(Boolean)
          : [],
      });
    }

    if (allItems.length >= (data.total ?? Infinity)) break;
  }

  return allItems;
}

interface SyncBook {
  id: string;
  title: string;
}

const SYNC_BOOK_SELECT = { id: true, title: true } as const;

// Creates one EbookCopy/AudiobookCopy row for this item WITHOUT touching the
// matched book's title/author/isbn -- per the design spec, ABS metadata is
// never written onto an existing Book, both to avoid a differently-formatted
// ABS title overwriting a good existing one, and to limit the damage of a
// false-positive fuzzy match. Title never changes here, so (unlike the old
// array-based version) there's nothing to refresh on the in-memory `books`
// list afterward -- only a newly CREATED book needs to be added to it.
//
// The item's own ISBN IS stored, on the new copy: that's this edition's ISBN,
// which is copy-level data, not the book's identity.
async function linkItemToExistingBook(
  book: SyncBook,
  mediaType: AbsMediaType,
  absItemId: string,
  isbn: string | null,
  narrator: string | null,
  durationSeconds: number | null = null,
  absTitle: string | null = null,
): Promise<void> {
  if (mediaType === "EBOOK") {
    await prisma.$transaction([
      prisma.ebookCopy.create({ data: { bookId: book.id, absItemId, isbn, absTitle } }),
      prisma.book.update({
        where: { id: book.id },
        data: { hasEbook: true, lastAbsSyncedAt: new Date() },
      }),
    ]);
    return;
  }
  await prisma.$transaction([
    prisma.audiobookCopy.create({
      data: { bookId: book.id, absItemId, isbn, narrator, durationSeconds, absTitle },
    }),
    prisma.book.update({
      where: { id: book.id },
      data: { hasAudiobook: true, lastAbsSyncedAt: new Date() },
    }),
  ]);
}

async function createBookForItem(item: AbsBookItem, mediaType: AbsMediaType): Promise<SyncBook> {
  // A "(Series, #N)" title suffix first, then Audiobookshelf's own series.
  // seriesManual stays at its false default: this is a derived value, not a
  // hand-edit.
  const series = parseSeriesFromTitle(item.title) ?? item.series ?? null;
  const seriesFields = {
    seriesName: series?.seriesName ?? null,
    seriesPosition: series?.seriesPosition ?? null,
  };

  if (mediaType === "EBOOK") {
    return prisma.book.create({
      data: {
        title: item.title,
        author: item.author,
        isbn: item.isbn,
        ...seriesFields,
        hasEbook: true,
        lastAbsSyncedAt: new Date(),
        ebookCopies: { create: { absItemId: item.absItemId, isbn: item.isbn, absTitle: item.title } },
      },
      select: SYNC_BOOK_SELECT,
    });
  }
  return prisma.book.create({
    data: {
      title: item.title,
      author: item.author,
      isbn: item.isbn,
      ...seriesFields,
      hasAudiobook: true,
      lastAbsSyncedAt: new Date(),
      audiobookCopies: {
        create: {
          absItemId: item.absItemId,
          isbn: item.isbn,
          narrator: item.narrator,
          durationSeconds: item.duration ?? null,
          absTitle: item.title,
        },
      },
    },
    select: SYNC_BOOK_SELECT,
  });
}

// Deletes any EbookCopy/AudiobookCopy row whose ABS item ID wasn't seen in
// this sync pass, then recomputes hasEbook/hasAudiobook for every book that
// actually lost a row, deleting the Book entirely if it ends up with no
// ebook copies, no audiobook copies, and no physical copies -- mirroring the
// zero-copy cleanup already established for physical-only books. A book
// that had no rows deleted is never touched at all (no wasted writes),
// naturally preserving the old array-based code's "unchanged: skip"
// optimization.
//
// `syncedMediaTypes` gates pruning PER media type: a media type's rows are
// only ever candidates for deletion if at least one item of that specific
// type was actually fetched this pass. This protects against two failure
// modes with one mechanism -- a library renamed/missing so it no longer
// matches the "panda ebooks"/"panda audiobooks" substrings, AND a
// correctly-matched library that happens to return zero items this pass
// (e.g. a transient ABS hiccup) -- either of which would otherwise look
// identical to "the user deleted every book of that type" and wipe real
// ownership data for a media type that was simply never confirmed this pass.
async function removeStaleAbsLinks(
  seenItemIds: Set<string>,
  syncedMediaTypes: Set<AbsMediaType>,
): Promise<void> {
  const affectedBookIds = new Set<string>();

  // Filtered in-process against the Set rather than passed as a `notIn`
  // filter -- a large library sync can put tens of thousands of IDs into
  // `seenItemIds` (MAX_PAGES * PAGE_LIMIT = 50,000 per media type), and a
  // `NOT IN` over that many values risks slow query planning / large
  // parameter payloads. A plain `findMany` of existing copies plus an
  // in-memory Set lookup avoids ever putting the full seen-set into SQL.
  if (syncedMediaTypes.has("EBOOK")) {
    const allEbookCopies = await prisma.ebookCopy.findMany({
      select: { id: true, bookId: true, absItemId: true, coverImagePath: true },
    });
    const staleEbookCopies = allEbookCopies.filter((c) => !seenItemIds.has(c.absItemId));
    if (staleEbookCopies.length > 0) {
      await prisma.ebookCopy.deleteMany({
        where: { id: { in: staleEbookCopies.map((c) => c.id) } },
      });
      for (const c of staleEbookCopies) {
        affectedBookIds.add(c.bookId);
        if (c.coverImagePath) {
          await deleteCoverImage(c.coverImagePath);
        }
      }
    }
  }

  if (syncedMediaTypes.has("AUDIOBOOK")) {
    const allAudiobookCopies = await prisma.audiobookCopy.findMany({
      select: { id: true, bookId: true, absItemId: true, coverImagePath: true },
    });
    const staleAudiobookCopies = allAudiobookCopies.filter((c) => !seenItemIds.has(c.absItemId));
    if (staleAudiobookCopies.length > 0) {
      await prisma.audiobookCopy.deleteMany({
        where: { id: { in: staleAudiobookCopies.map((c) => c.id) } },
      });
      for (const c of staleAudiobookCopies) {
        affectedBookIds.add(c.bookId);
        if (c.coverImagePath) {
          await deleteCoverImage(c.coverImagePath);
        }
      }
    }
  }

  if (affectedBookIds.size === 0) return;
  const affectedIds = Array.from(affectedBookIds);

  // Aggregated per-table (one query each, not one per book) instead of
  // three count() queries per affected book -- a sync that drops stale
  // links for many books at once would otherwise fire 3xN queries here.
  const [ebookGroups, audiobookGroups, physicalGroups] = await Promise.all([
    prisma.ebookCopy.groupBy({
      by: ["bookId"],
      where: { bookId: { in: affectedIds } },
      _count: { bookId: true },
    }),
    prisma.audiobookCopy.groupBy({
      by: ["bookId"],
      where: { bookId: { in: affectedIds } },
      _count: { bookId: true },
    }),
    prisma.physicalCopy.groupBy({
      by: ["bookId"],
      where: { bookId: { in: affectedIds } },
      _count: { bookId: true },
    }),
  ]);
  const ebookCounts = new Map(ebookGroups.map((g) => [g.bookId, g._count.bookId]));
  const audiobookCounts = new Map(audiobookGroups.map((g) => [g.bookId, g._count.bookId]));
  const physicalCounts = new Map(physicalGroups.map((g) => [g.bookId, g._count.bookId]));

  let anyBookDeleted = false;

  for (const bookId of affectedIds) {
    const ebookCount = ebookCounts.get(bookId) ?? 0;
    const audiobookCount = audiobookCounts.get(bookId) ?? 0;
    const physicalCount = physicalCounts.get(bookId) ?? 0;

    if (ebookCount === 0 && audiobookCount === 0 && physicalCount === 0) {
      const deleted = await prisma.book.delete({ where: { id: bookId }, select: { spineImagePath: true } });
      await deleteSpineFile(deleted.spineImagePath);
      anyBookDeleted = true;
      continue;
    }

    await prisma.book.update({
      where: { id: bookId },
      data: {
        hasEbook: ebookCount > 0,
        hasAudiobook: audiobookCount > 0,
        lastAbsSyncedAt: new Date(),
      },
    });
  }

  // Once, after the loop -- recheckOwnedTbrItems rescans all owned TBR rows
  // against all Books, so calling it per deleted book would be quadratic for
  // no benefit. Skipped entirely when nothing was deleted (a sync that only
  // recomputed hasEbook/hasAudiobook can't have changed which titles exist).
  if (anyBookDeleted) {
    await recheckOwnedTbrItems();
  }
}

const ABS_COVER_FETCH_CAP = 25;

// Fetches a cover directly from Audiobookshelf's own REST API, using the
// same trusted, already-authenticated connection this file uses for
// everything else -- deliberately NOT saveCoverFromUrl's public-URL path,
// which is SSRF-hardened against arbitrary user-supplied hosts (allowlisted
// to covers.openlibrary.org/archive.org only) and would reject a
// self-hosted ABS server outright. absItemId always comes from our own DB
// (never user input), and baseUrl/token are admin-configured env vars, so
// that allowlist doesn't apply to this call site.
async function fetchAbsCoverAndSave(
  baseUrl: string,
  token: string,
  absItemId: string,
): Promise<{ coverImagePath: string } | { reason?: "unsupported_format" }> {
  try {
    // A timeout here falls into the catch below like any other cover
    // failure (the book is kept, just without a cover) -- but without one,
    // a single hung cover download would stall the entire sync.
    const response = await fetchWithTimeout(
      `${baseUrl}/api/items/${absItemId}/cover`,
      { headers: { Authorization: `Bearer ${token}` } },
      ABS_FETCH_TIMEOUT_MS,
      "Audiobookshelf",
    );
    if (!response.ok) return {};

    const arrayBuffer = await response.arrayBuffer();
    const rawContentType = response.headers.get("content-type") ?? "image/jpeg";
    const contentType = rawContentType.split(";")[0].trim();
    const base64 = Buffer.from(arrayBuffer).toString("base64");
    const coverImagePath = await saveCoverImage(`data:${contentType};base64,${base64}`);
    return { coverImagePath };
  } catch (err) {
    if (err instanceof UnsupportedCoverFormatError) {
      return { reason: "unsupported_format" };
    }
    return {};
  }
}

// Backfills a cover for any EbookCopy/AudiobookCopy that has never had a
// cover-fetch attempt (coverCheckedAt null) and doesn't already have one --
// capped per run, same rationale as fetchMissingTbrCovers in
// tbrCovers.ts: the first sync after this shipped has every existing
// copy missing both fields, so fetching all of them in one run would be a
// long-running burst against the ABS server. coverCheckedAt is always set
// after an attempt, success or not, so a permanently-missing cover is never
// retried.
async function backfillAbsCovers(baseUrl: string, token: string): Promise<void> {
  // Each query is bounded at the DB level (take + a stable orderBy) rather
  // than fetching every missing-cover row and slicing in JS -- on a large
  // library the unbounded version would read every pending row on every
  // sync run just to keep 25, and without an explicit order the "first 25"
  // would be arbitrary/unstable across runs.
  const [missingEbookCovers, missingAudiobookCovers] = await Promise.all([
    prisma.ebookCopy.findMany({
      where: { coverImagePath: null, coverCheckedAt: null },
      select: { id: true, absItemId: true },
      orderBy: { id: "asc" },
      take: ABS_COVER_FETCH_CAP,
    }),
    prisma.audiobookCopy.findMany({
      where: { coverImagePath: null, coverCheckedAt: null },
      select: { id: true, absItemId: true },
      orderBy: { id: "asc" },
      take: ABS_COVER_FETCH_CAP,
    }),
  ]);

  // Interleaved (not concatenated-then-sliced) so a large backlog in one
  // media type can't starve the other of any attempts this run -- each
  // type gets roughly half the per-run budget when both have a backlog.
  const pending: { table: "ebook" | "audiobook"; id: string; absItemId: string }[] = [];
  for (
    let i = 0;
    pending.length < ABS_COVER_FETCH_CAP &&
    (i < missingEbookCovers.length || i < missingAudiobookCovers.length);
    i++
  ) {
    if (i < missingEbookCovers.length && pending.length < ABS_COVER_FETCH_CAP) {
      pending.push({ table: "ebook", ...missingEbookCovers[i] });
    }
    if (i < missingAudiobookCovers.length && pending.length < ABS_COVER_FETCH_CAP) {
      pending.push({ table: "audiobook", ...missingAudiobookCovers[i] });
    }
  }

  for (const copy of pending) {
    const result = await fetchAbsCoverAndSave(baseUrl, token, copy.absItemId);
    const data = {
      coverCheckedAt: new Date(),
      ...("coverImagePath" in result
        ? { coverImagePath: result.coverImagePath, coverFetchFailureReason: null }
        : { coverFetchFailureReason: result.reason ?? null }),
    };
    // Optimistic guard: only write if this row still has coverCheckedAt ===
    // null -- see the identical rationale in fetchMissingTbrCovers
    // (tbrCovers.ts).
    const updateResult =
      copy.table === "ebook"
        ? await prisma.ebookCopy.updateMany({
            where: { id: copy.id, coverCheckedAt: null },
            data,
          })
        : await prisma.audiobookCopy.updateMany({
            where: { id: copy.id, coverCheckedAt: null },
            data,
          });
    if (updateResult.count === 0 && "coverImagePath" in result) {
      await deleteCoverImage(result.coverImagePath);
    }
  }
}

// Syncs the "Panda EBooks" and "Panda Audiobooks" ABS libraries directly onto
// Book rows (see docs/superpowers/specs/2026-07-14-catalog-data-model-unification-design.md
// and docs/superpowers/specs/2026-07-16-unify-copy-types-design.md).
// All ABS API calls happen before any database write, so a fetch failure
// partway through throws without touching the database at all.
export async function syncAbsCache(baseUrl: string, token: string): Promise<{ synced: number }> {
  const libraries = await fetchAbsLibraries(baseUrl, token);

  const relevantLibraries = libraries
    .map((lib) => ({ lib, mediaType: getMediaTypeForLibrary(lib.name) }))
    .filter(
      (entry): entry is { lib: AbsLibrary; mediaType: AbsMediaType } => entry.mediaType !== null,
    );

  const pendingItems: { item: AbsBookItem; mediaType: AbsMediaType }[] = [];
  for (const { lib, mediaType } of relevantLibraries) {
    const items = await fetchAbsLibraryItems(baseUrl, token, lib.id);
    for (const item of items) {
      pendingItems.push({ item, mediaType });
    }
  }

  // The owner's progress and listening sessions, fetched with everything else
  // before any write. A failure here (an older Audiobookshelf, or a token
  // without access to them) only skips the history for this pass; it never
  // stops the catalog itself from syncing.
  let history: AbsHistory | null = null;
  try {
    history = await fetchAbsHistory(baseUrl, token);
  } catch (err) {
    console.warn(
      `Skipping Audiobookshelf read statuses and listening sessions this sync: ${
        err instanceof Error ? err.message : String(err)
      }`,
    );
  }

  // Backfilling covers for existing copies is independent of whether this
  // pass found any new/changed items -- it targets rows that were already
  // linked in a previous sync and just never had a cover-fetch attempt.
  // Deliberately runs BEFORE the "zero pending items" early-return below, so
  // a library sync that finds nothing new this pass (or a transient ABS
  // hiccup that returns zero items) still makes backfill progress instead
  // of being silently skipped every time.
  await backfillAbsCovers(baseUrl, token);

  // A sync that fetched zero items at all is treated as suspicious rather
  // than "the user deleted their whole ABS ebook/audiobook collection" --
  // running the removal pass here would strip every currently-linked Book
  // and delete every ebook/audiobook-only Book in one shot, which is a much
  // likelier sign of a misconfigured library name or a transient ABS hiccup
  // than a real mass deletion. Skip straight to a no-op instead.
  if (pendingItems.length === 0) {
    return { synced: 0 };
  }

  const booksWithIsbns = await prisma.book.findMany({
    select: { ...SYNC_BOOK_SELECT, ...BOOK_ISBNS_SELECT },
    orderBy: { createdAt: "asc" },
  });
  const books: SyncBook[] = booksWithIsbns.map(({ id, title }) => ({ id, title }));
  // Every known ISBN (each book's main ISBN and every edition's), so an
  // item whose ISBN the catalog already has links to that book before any
  // fuzzy title guess. Oldest book wins a shared ISBN, the same rule
  // createBookWithCopyData uses.
  const bookByIsbn = new Map<string, SyncBook>();
  booksWithIsbns.forEach((book, i) => {
    for (const isbn of bookIsbns(book)) {
      if (!bookByIsbn.has(isbn)) bookByIsbn.set(isbn, books[i]);
    }
  });

  const [existingEbookCopies, existingAudiobookCopies] = await Promise.all([
    prisma.ebookCopy.findMany({ select: { absItemId: true, isbn: true, bookId: true, absTitle: true } }),
    prisma.audiobookCopy.findMany({
      select: {
        absItemId: true,
        isbn: true,
        bookId: true,
        narrator: true,
        durationSeconds: true,
        absTitle: true,
      },
    }),
  ]);
  const linkedEbookIds = new Set<string>(existingEbookCopies.map((c) => c.absItemId));
  const linkedAudiobookIds = new Set<string>(existingAudiobookCopies.map((c) => c.absItemId));
  const linkedIdSetFor = (mediaType: AbsMediaType): Set<string> =>
    mediaType === "EBOOK" ? linkedEbookIds : linkedAudiobookIds;
  // Each already-linked copy's stored ISBN, so a copy linked before copies
  // had ISBNs (or whose ISBN changed in Audiobookshelf) gets this edition's
  // ISBN filled in, without rewriting the many copies that are unchanged.
  const ebookIsbnById = new Map(existingEbookCopies.map((c) => [c.absItemId, c.isbn]));
  const audiobookIsbnById = new Map(existingAudiobookCopies.map((c) => [c.absItemId, c.isbn]));
  const ebookBookById = new Map(existingEbookCopies.map((c) => [c.absItemId, c.bookId]));
  const audiobookBookById = new Map(existingAudiobookCopies.map((c) => [c.absItemId, c.bookId]));
  const bookById = new Map(books.map((book) => [book.id, book]));
  const narratorById = new Map(existingAudiobookCopies.map((c) => [c.absItemId, c.narrator]));
  const durationById = new Map(existingAudiobookCopies.map((c) => [c.absItemId, c.durationSeconds]));
  const ebookTitleById = new Map(existingEbookCopies.map((c) => [c.absItemId, c.absTitle]));
  const audiobookTitleById = new Map(existingAudiobookCopies.map((c) => [c.absItemId, c.absTitle]));

  // Fills in or corrects already-linked copies' ISBNs BEFORE matching any
  // new item, so a new item carrying one of those ISBNs links to that book
  // (rather than a title guess or a new book) wherever it falls in the list.
  // Only an ISBN Audiobookshelf actually reports is written -- an item with
  // no ISBN never clears one.
  // The same goes for an audiobook's narrator and length, so recordings
  // linked before those were kept get theirs filled in.
  for (const { item, mediaType } of pendingItems) {
    if (!linkedIdSetFor(mediaType).has(item.absItemId)) continue;
    const where = { absItemId: item.absItemId };
    if (mediaType === "AUDIOBOOK" && item.narrator && narratorById.get(item.absItemId) !== item.narrator) {
      await prisma.audiobookCopy.updateMany({ where, data: { narrator: item.narrator } });
      narratorById.set(item.absItemId, item.narrator);
    }
    if (mediaType === "AUDIOBOOK" && item.duration && durationById.get(item.absItemId) !== item.duration) {
      await prisma.audiobookCopy.updateMany({ where, data: { durationSeconds: item.duration } });
      durationById.set(item.absItemId, item.duration);
    }
    // The item's Audiobookshelf title, kept so a copy linked to the wrong
    // book can be spotted (issue #85). Written only when it changed.
    const storedTitles = mediaType === "EBOOK" ? ebookTitleById : audiobookTitleById;
    if (item.title && storedTitles.get(item.absItemId) !== item.title) {
      const titleData = { absTitle: item.title };
      if (mediaType === "EBOOK") await prisma.ebookCopy.updateMany({ where, data: titleData });
      else await prisma.audiobookCopy.updateMany({ where, data: titleData });
      storedTitles.set(item.absItemId, item.title);
    }
    if (!item.isbn) continue;
    const storedIsbns = mediaType === "EBOOK" ? ebookIsbnById : audiobookIsbnById;
    if (storedIsbns.get(item.absItemId) === item.isbn) continue;
    const data = { isbn: item.isbn };
    if (mediaType === "EBOOK") await prisma.ebookCopy.updateMany({ where, data });
    else await prisma.audiobookCopy.updateMany({ where, data });
    storedIsbns.set(item.absItemId, item.isbn);
    const owner = bookById.get(
      (mediaType === "EBOOK" ? ebookBookById : audiobookBookById).get(item.absItemId) ?? "",
    );
    if (owner && !bookByIsbn.has(item.isbn)) bookByIsbn.set(item.isbn, owner);
  }

  const seenItemIds = new Set<string>();
  // Titles of books this pass actually created. Accumulated so the TBR
  // ownership update runs as ONE scan after the loop rather than one scan per
  // created book -- a first sync creates hundreds, and per-book scans would
  // put real fuzzy-match CPU load inside a single request.
  const createdTitles: string[] = [];
  let synced = 0;

  for (const { item, mediaType } of pendingItems) {
    seenItemIds.add(item.absItemId);

    const linkedIds = linkedIdSetFor(mediaType);
    if (linkedIds.has(item.absItemId)) {
      // Its ISBN was already brought up to date before this loop.
      synced++;
      continue;
    }

    try {
      const match =
        (item.isbn ? bookByIsbn.get(item.isbn) : undefined) ?? findBestTitleMatch(books, item.title);
      if (match) {
        await linkItemToExistingBook(
          match,
          mediaType,
          item.absItemId,
          item.isbn,
          item.narrator,
          item.duration ?? null,
          item.title,
        );
        if (item.isbn && !bookByIsbn.has(item.isbn)) bookByIsbn.set(item.isbn, match);
      } else {
        const created = await createBookForItem(item, mediaType);
        books.push(created);
        if (item.isbn && !bookByIsbn.has(item.isbn)) bookByIsbn.set(item.isbn, created);
        // Collected, not marked here -- see the single markTbrItemsOwnedByTitles
        // call after this loop.
        createdTitles.push(created.title);
      }
    } catch (err) {
      if (!isConcurrentAbsItemLink(err)) throw err;
    }
    linkedIds.add(item.absItemId);

    synced++;
  }

  // One pass for every title created above. No-ops when nothing was created,
  // which is the steady-state case.
  await markTbrItemsOwnedByTitles(createdTitles);

  const syncedMediaTypes = new Set<AbsMediaType>(pendingItems.map((p) => p.mediaType));

  await removeStaleAbsLinks(seenItemIds, syncedMediaTypes);

  await fillMissingSeriesFromAbs(pendingItems);
  await fillMissingTagsFromAbs(pendingItems);

  // Last, so copies linked this pass get their progress right away and an
  // unlinked copy's sessions go with it.
  if (history) {
    await applyAbsHistory(history);
  }

  // Ebook and audiobook ISBNs may have been filled in or corrected above,
  // which changes which books' ISBNs need a look (issue #137). The
  // scheduled sync doesn't refresh the duplicate groups, so this is done
  // here rather than left to refreshDuplicateGroupsCache.
  await refreshIsbnReview();

  return { synced };
}

// Books linked to an Audiobookshelf item get that item's series when they
// have none: books made from Audiobookshelf before it was read, or matched
// to a book whose title had no "(Series, #N)" suffix, otherwise never show
// a series. Only an EMPTY series is filled, and never on a book whose series
// was set or cleared by hand (seriesManual), so nothing typed is overwritten.
// Steady state is one read and no writes.
async function fillMissingSeriesFromAbs(
  pendingItems: { item: AbsBookItem; mediaType: AbsMediaType }[],
): Promise<void> {
  const seriesByItemId = new Map<string, AbsSeries>();
  for (const { item } of pendingItems) {
    if (item.series) seriesByItemId.set(item.absItemId, item.series);
  }
  if (seriesByItemId.size === 0) return;

  const itemIds = [...seriesByItemId.keys()];
  const books = await prisma.book.findMany({
    where: {
      seriesName: null,
      seriesManual: false,
      OR: [
        { ebookCopies: { some: { absItemId: { in: itemIds } } } },
        { audiobookCopies: { some: { absItemId: { in: itemIds } } } },
      ],
    },
    select: {
      id: true,
      ebookCopies: { select: { absItemId: true } },
      audiobookCopies: { select: { absItemId: true } },
    },
  });

  const filled: string[] = [];
  for (const book of books) {
    // An audiobook's series first, then an ebook's.
    const series = [...book.audiobookCopies, ...book.ebookCopies]
      .map((copy) => seriesByItemId.get(copy.absItemId))
      .find((found) => found !== undefined);
    if (!series) continue;
    // seriesName: null in the WHERE again, so a hand-edit made while the
    // sync ran is never overwritten.
    const { count } = await prisma.book.updateMany({
      where: { id: book.id, seriesName: null, seriesManual: false },
      data: { seriesName: series.seriesName, seriesPosition: series.seriesPosition },
    });
    if (count > 0) filled.push(book.id);
  }
  // A series goes to one category, so joining one can move a book.
  await refreshBookCategories(filled);
}

// Books linked to an Audiobookshelf item get that item's genres as their
// genre and themes (issue #112): the first genre Audiobookshelf lists becomes
// the book's genre, the rest its themes. Only a book with no genre and no
// themes is filled, and never one whose tags were set by hand or by the tag
// import (tagsManual), so nothing typed is overwritten; a filled book stays
// as it is on later syncs. Tags take the spelling already used elsewhere.
// Steady state is one read and no writes.
async function fillMissingTagsFromAbs(
  pendingItems: { item: AbsBookItem; mediaType: AbsMediaType }[],
): Promise<void> {
  const genresByItemId = new Map<string, string[]>();
  for (const { item } of pendingItems) {
    if (item.genres && item.genres.length > 0) genresByItemId.set(item.absItemId, item.genres);
  }
  if (genresByItemId.size === 0) return;

  const itemIds = [...genresByItemId.keys()];
  const books = await prisma.book.findMany({
    where: {
      genre: null,
      themes: { isEmpty: true },
      tagsManual: false,
      OR: [
        { ebookCopies: { some: { absItemId: { in: itemIds } } } },
        { audiobookCopies: { some: { absItemId: { in: itemIds } } } },
      ],
    },
    select: {
      id: true,
      ebookCopies: { select: { absItemId: true } },
      audiobookCopies: { select: { absItemId: true } },
    },
  });
  if (books.length === 0) return;

  const vocabulary = await getTagVocabulary();
  const filled: string[] = [];
  for (const book of books) {
    // An audiobook's genres first, then an ebook's.
    const genres = [...book.audiobookCopies, ...book.ebookCopies]
      .map((copy) => genresByItemId.get(copy.absItemId))
      .find((found) => found !== undefined);
    if (!genres) continue;
    // Each Audiobookshelf label stays one tag, even one with a comma.
    const tags = canonicalizeTags(tagsFromLabels(genres), vocabulary);
    // The empty-tag conditions again, so a hand-edit made while the sync ran
    // is never overwritten.
    const { count } = await prisma.book.updateMany({
      where: { id: book.id, genre: null, themes: { isEmpty: true }, tagsManual: false },
      data: { genre: tags.genre, themes: tags.themes },
    });
    if (count > 0) filled.push(book.id);
  }
  await refreshBookCategories(filled);
}
