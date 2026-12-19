import type { ReadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { bookReadDate } from "@/lib/readDate";
import { createPool, serializeTrackerWrites, type PoolItem } from "@/lib/readingImport";
import { isReadingRating } from "@/lib/readingTrackerFields";

// A one-time copy from the catalog into the reading tracker (issue #92).
// Books read before the tracker existed have their status, rating and read
// date only on the catalog Book, and the Fable import skipped them as
// "already in the catalog", so the tracker never got an entry for them.
//
// For every catalog book marked Read, Currently Reading or Did Not Finish,
// this adds one tracker entry linked to that book, carrying its status, its
// rating and (for Read) the day it was read. It runs only when the owner
// presses the button on /reading/import, and a preview first shows exactly
// what it would add.
//
// It never changes or removes anything: no catalog Book, copy or purchase
// is touched, and no existing tracker entry is changed. A book is left out
// when the tracker already has it, either an entry linked to that book or
// one saved under the same title and author, so running it twice adds
// nothing the second time, and a re-read already logged in the tracker is
// never doubled. A book that only might already be in the tracker is left
// out and listed for the owner to check, never guessed.
//
// To Read books are not copied: the catalog's To Read covers every owned
// unread book, and the tracker is for what the owner reads. On Hold isn't a
// tracker status, so those are not copied either.

const COPIED_STATUSES = ["READ", "READING", "DID_NOT_FINISH"] as const satisfies readonly ReadStatus[];
type CopiedStatus = (typeof COPIED_STATUSES)[number];

// When one book is saved in the catalog more than once, the record furthest
// along is copied: Read first, then Did Not Finish, then Currently Reading.
const STATUS_ORDER: Record<CopiedStatus, number> = { READ: 0, DID_NOT_FINISH: 1, READING: 2 };

export interface CatalogCopyBook {
  id: string;
  title: string;
  author: string | null;
  status: ReadStatus | null;
}

export interface CatalogCopyItem extends CatalogCopyBook {
  rating: number | null;
  // YYYY-MM-DD, or null when no read date is known.
  finishedOn: string | null;
}

export interface CatalogCopyReport {
  // Books added to the tracker (or, in a preview, that would be).
  added: CatalogCopyItem[];
  // Left out: the tracker already has this book.
  inTracker: { book: CatalogCopyBook; entry: PoolItem }[];
  // Left out: another catalog record of the same book was copied instead.
  twins: { book: CatalogCopyBook; copied: CatalogCopyBook }[];
  // Left out for the owner to check: might already be in the tracker, or
  // might be the same book as another catalog record being copied.
  unclear: { book: CatalogCopyBook; match: PoolItem; where: "tracker" | "catalog"; reason: string }[];
  // The same book saved in the catalog more than once with different read
  // statuses (issue #91): the same title, and authors that agree (`sure`) or
  // an author missing on one record (only possibly the same book). Nothing
  // is changed; listed so they can be merged or corrected.
  conflicts: { a: CatalogCopyBook; b: CatalogCopyBook; sure: boolean }[];
}

// The calendar day a Date falls on in the server's time zone, as a
// date-only value (midnight UTC), the way the tracker stores days. A book's
// Audiobookshelf finished date is a moment in time, and its book page shows
// that moment's day in the server's time zone, so the copy keeps that day.
function localDay(date: Date): Date {
  return new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
}

function isCopied(status: ReadStatus | null): status is CopiedStatus {
  return (COPIED_STATUSES as readonly (ReadStatus | null)[]).includes(status);
}

function bookSummary(book: CatalogCopyBook): CatalogCopyBook {
  return { id: book.id, title: book.title, author: book.author, status: book.status };
}

// Works out what the copy would add, and with commit true adds it. With
// commit false nothing is written.
export async function runCatalogCopy({ commit }: { commit: boolean }): Promise<CatalogCopyReport> {
  return commit ? serializeTrackerWrites(() => planCatalogCopy(true)) : planCatalogCopy(false);
}

async function planCatalogCopy(commit: boolean): Promise<CatalogCopyReport> {
  const [books, entries] = await Promise.all([
    prisma.book.findMany({
      select: {
        id: true,
        title: true,
        author: true,
        readStatus: true,
        rating: true,
        finishedOn: true,
        ebookCopies: { select: { absFinishedAt: true } },
        audiobookCopies: { select: { absFinishedAt: true } },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    }),
    prisma.readingEntry.findMany({ select: { id: true, title: true, author: true, bookId: true } }),
  ]);

  const report: CatalogCopyReport = { added: [], inTracker: [], twins: [], unclear: [], conflicts: [] };

  // Same book, different statuses, across the whole catalog.
  const all = books.map((b) => ({ id: b.id, title: b.title, author: b.author, status: b.readStatus }));
  const catalog = createPool(all, false);
  // One pool per status (No status included), so a book is only ever
  // compared with records saved under a different status: pairs with the
  // same status can't conflict and never reach the fuzzy check.
  const seenByStatus = new Map<ReadStatus | null, ReturnType<typeof createPool<CatalogCopyBook>>>();
  for (const book of all) {
    for (const [status, pool] of seenByStatus) {
      if (status === book.status) continue;
      const paired = new Set<string>();
      for (const { item: other, sure } of pool.sameTitle(book.title, book.author)) {
        paired.add(other.id);
        report.conflicts.push({ a: other, b: book, sure });
      }
      // Near titles by an author that agrees ("Pillars of the Earth, The"),
      // listed as only possibly the same book. Adaptations are left out.
      for (const other of pool.nearTitle(book.title, book.author)) {
        if (paired.has(other.id)) continue;
        paired.add(other.id);
        report.conflicts.push({ a: other, b: book, sure: false });
      }
    }
    let pool = seenByStatus.get(book.status);
    if (!pool) {
      pool = createPool<CatalogCopyBook>([], true);
      seenByStatus.set(book.status, pool);
    }
    pool.add(book);
  }

  const tracker = createPool(entries, true);
  const entryByBook = new Map<string, PoolItem>();
  for (const entry of entries) {
    if (entry.bookId && !entryByBook.has(entry.bookId)) entryByBook.set(entry.bookId, entry);
  }

  const candidates = books
    .filter((b) => isCopied(b.readStatus))
    .sort((a, b) => {
      const byStatus = STATUS_ORDER[a.readStatus as CopiedStatus] - STATUS_ORDER[b.readStatus as CopiedStatus];
      if (byStatus !== 0) return byStatus;
      // A rated record before an unrated one.
      return (a.rating === null ? 1 : 0) - (b.rating === null ? 1 : 0);
    });

  // Fuzzy too, so a near title among the records already being copied is
  // left for the owner to check rather than copied twice.
  const batch = createPool<CatalogCopyBook>([], true);
  const toCreate: {
    title: string;
    author: string | null;
    status: CopiedStatus;
    rating: number | null;
    finishedOn: Date | null;
    source: "OWNED";
    bookId: string;
  }[] = [];

  for (const book of candidates) {
    const status = book.readStatus as CopiedStatus;
    const summary = bookSummary({ ...book, status });

    // A tracker entry linked to this record, or to another catalog record of
    // the same book (any status), stands for the book.
    const linked =
      entryByBook.get(book.id) ??
      catalog
        .allSame(book.title, book.author)
        .map((twin) => entryByBook.get(twin.id))
        .find((e) => e !== undefined);
    if (linked) {
      report.inTracker.push({ book: summary, entry: linked });
      continue;
    }
    const inTracker = tracker.judge(book.title, book.author);
    if (inTracker?.kind === "same") {
      report.inTracker.push({ book: summary, entry: inTracker.match });
      continue;
    }
    const twin = batch.allSame(book.title, book.author)[0];
    if (twin) {
      report.twins.push({ book: summary, copied: twin });
      continue;
    }
    if (inTracker?.kind === "unclear") {
      report.unclear.push({ book: summary, match: inTracker.match, where: "tracker", reason: inTracker.reason });
      continue;
    }
    // Might be the same book as a catalog record already being copied, for
    // example the same title with an author missing on one of them.
    const inBatch = batch.judge(book.title, book.author);
    if (inBatch) {
      report.unclear.push({
        book: summary,
        match: inBatch.match,
        where: "catalog",
        reason: inBatch.kind === "unclear" ? inBatch.reason : "Looks like the same book",
      });
      continue;
    }

    const rating = book.rating !== null && isReadingRating(book.rating) ? book.rating : null;
    const readDate = status === "READ" ? bookReadDate(book) : null;
    const finishedOn = readDate
      ? readDate.source === "manual"
        ? readDate.date
        : localDay(readDate.date)
      : null;

    batch.add(summary);
    report.added.push({
      ...summary,
      rating,
      finishedOn: finishedOn ? finishedOn.toISOString().slice(0, 10) : null,
    });
    toCreate.push({
      title: book.title,
      author: book.author,
      status,
      rating,
      finishedOn,
      source: "OWNED",
      bookId: book.id,
    });
  }

  if (commit && toCreate.length > 0) {
    await prisma.readingEntry.createMany({ data: toCreate });
  }
  return report;
}
