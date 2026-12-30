import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { saveCoverFromUrl } from "@/lib/books";
import { isbnKey, isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import type { TbrCoverFailureReason } from "@/lib/tbrCovers";
import {
  ensureHandPickedCoversMarked,
  HAND_PICKED_DIGITAL_COVER_COUNT,
  NO_HAND_PICKED_DIGITAL_COVER,
} from "@/lib/coverHand";

// Per-run cap, same as the to-buy lookup: a backlog of a few hundred books
// fills in over several 30-minute cron runs instead of one long burst
// against Open Library.
export const CATALOG_COVER_FETCH_CAP = 25;

// No new lookup starts once a run has spent this long, so the shared
// 30-minute job (Audiobookshelf sync, to-buy covers, these) can't run into
// its next tick. Each request also has its own deadline (isbnLookup.ts,
// saveCoverFromUrl in books.ts), so one slow lookup can't stall the run.
export const CATALOG_COVER_TIME_BUDGET_MS = 5 * 60 * 1000;

// The cron passes a deadline measured from the start of the whole shared
// job: this much after it starts, well inside the 30 minutes.
export const CATALOG_JOB_DEADLINE_MS = 20 * 60 * 1000;

// Time kept back for one more lookup: the lookup and download deadlines
// plus the database write.
const ONE_LOOKUP_MS = 60 * 1000;

interface LookupBook {
  isbn: string | null;
  copies: { id: string; isbn: string | null }[];
  // The book's ebook and audiobook ISBNs, which are never used for a print
  // cover (issue #137). Leave out only where a book has none.
  ebookCopies?: { isbn: string | null }[];
  audiobookCopies?: { isbn: string | null }[];
}

// The ISBN the catalog cover lookup uses for a book, normalized: the oldest
// print copy's own edition first, then any other print copy's, then the
// book-level ISBN. An ISBN that is also one of the book's ebook or
// audiobook ISBNs is skipped wherever it sits, since it names that format,
// not a print edition (issue #137: an audiobook ISBN found an audiobook's
// square cover for a hardcover). Malformed ISBNs are skipped too, so a bad
// one can't hide a good one. null when the book has no print copy or no
// usable ISBN. Copies must be ordered oldest first (createdAt, then id).
export function catalogLookupIsbn(book: LookupBook): string | null {
  if (book.copies.length === 0) return null;
  // Compared by ISBN-13 form, so an ISBN-10 counts as its ISBN-13.
  const otherFormats = new Set(
    [...(book.ebookCopies ?? []), ...(book.audiobookCopies ?? [])].flatMap((c) =>
      c.isbn ? [isbnKey(c.isbn)] : [],
    ),
  );
  const raw = [...book.copies.map((c) => c.isbn), book.isbn].find(
    (isbn): isbn is string => Boolean(isbn && isValidIsbn(isbn) && !otherFormats.has(isbnKey(isbn))),
  );
  return raw ? normalizeIsbn(raw) : null;
}

// Prisma `select` fragment for the ebook and audiobook ISBNs
// catalogLookupIsbn leaves out.
export const OTHER_FORMAT_ISBNS_SELECT = {
  ebookCopies: { select: { isbn: true } },
  audiobookCopies: { select: { isbn: true } },
} as const;

const noCover = { coverImagePath: { not: null } };
const copyOrder = [{ createdAt: "asc" as const }, { id: "asc" as const }];

// Looks up an Open Library cover, by ISBN, for catalog books that have at
// least one print copy and no print cover (issue #80). A cover from
// Audiobookshelf on an ebook or audiobook copy doesn't stop it: that art is
// square audiobook art, and the print cover shows in front of it once saved
// (issue #176). It only fills an empty field: a book with a cover on any
// print copy is never looked at, nor one whose ebook or audiobook cover the
// owner saved by hand (see coverHand.ts), and a cover is saved only onto a
// print copy whose cover is still empty.
//
// The cover goes on the book's oldest print copy (oldest by createdAt, then
// id), the same copy the Repeated Copies cleanup keeps, so a looked-up cover
// never stops that cleanup from collapsing identical "Other" copies. One
// file is saved for one copy, so deleting another copy can't delete it.
//
// The attempt is recorded on that copy (coverCheckedAt, the ISBN looked up,
// plus the reason when no cover was saved), so each book is looked up once
// per ISBN. Runs from the 30-minute cron, after the to-buy cover lookup.
export async function fetchMissingCatalogCovers(
  deadline: number = Date.now() + CATALOG_COVER_TIME_BUDGET_MS,
): Promise<void> {
  const stopAt = Math.min(deadline, Date.now() + CATALOG_COVER_TIME_BUDGET_MS) - ONE_LOOKUP_MS;
  if (Date.now() > stopAt) return;
  // Hand-picked ebook and audiobook covers from before they were marked are
  // found first, so no lookup hides one.
  await ensureHandPickedCoversMarked();
  // Every candidate is read (ids and ISBNs only) and filtered here before
  // the cap, so books with no usable ISBN, or already looked up for their
  // current ISBN, never take a slot in the run.
  const candidates = await prisma.book.findMany({
    where: {
      copies: { some: {}, none: noCover },
      ...NO_HAND_PICKED_DIGITAL_COVER,
      OR: [{ isbn: { not: null } }, { copies: { some: { isbn: { not: null } } } }],
    },
    select: {
      id: true,
      isbn: true,
      copies: { select: { id: true, isbn: true, coverCheckedIsbn: true }, orderBy: copyOrder },
      ...OTHER_FORMAT_ISBNS_SELECT,
    },
    orderBy: { id: "asc" },
  });

  const due = candidates
    .map((book) => ({ book, isbn: catalogLookupIsbn(book) }))
    .filter(
      (c): c is { book: (typeof candidates)[number]; isbn: string } =>
        c.isbn !== null && c.book.copies[0].coverCheckedIsbn !== c.isbn,
    )
    .slice(0, CATALOG_COVER_FETCH_CAP);

  for (const { book, isbn } of due) {
    if (Date.now() > stopAt) break;
    const target = book.copies[0];

    const lookup = await lookupIsbn(isbn);
    let coverImagePath: string | undefined;
    let failureReason: TbrCoverFailureReason | null = null;
    if (lookup.failed) {
      failureReason = "lookup_failed";
    } else if (!lookup.coverUrl) {
      failureReason = "not_found";
    } else {
      const result = await saveCoverFromUrl(lookup.coverUrl);
      if ("error" in result) {
        failureReason = result.reason ?? "download_failed";
      } else {
        coverImagePath = result.coverImagePath;
      }
    }

    // The lookup took a while, so the book is checked again before anything
    // is written: the copy row is locked, and the result is kept only if
    // that copy is still the book's oldest print copy, no print copy has a
    // cover now and no ebook or audiobook cover was saved by hand (a cover
    // picked by hand always wins), and the
    // ISBN the book would be looked up by is still the one just used (an
    // ISBN corrected meanwhile gets its own lookup next run). Otherwise the
    // downloaded file isn't used by anything and is deleted.
    let saved = false;
    try {
      saved = await prisma.$transaction(async (tx) => {
        const locked = await tx.$queryRaw<{ id: string }[]>`
          SELECT id FROM "PhysicalCopy" WHERE id = ${target.id} FOR UPDATE`;
        if (locked.length === 0) return false;
        const fresh = await tx.book.findUnique({
          where: { id: book.id },
          select: {
            isbn: true,
            copies: {
              select: { id: true, isbn: true, coverImagePath: true, coverCheckedIsbn: true },
              orderBy: copyOrder,
            },
            ...OTHER_FORMAT_ISBNS_SELECT,
            _count: { select: HAND_PICKED_DIGITAL_COVER_COUNT },
          },
        });
        if (
          !fresh ||
          fresh.copies[0]?.id !== target.id ||
          fresh.copies.some((c) => c.coverImagePath !== null) ||
          fresh._count.ebookCopies > 0 ||
          fresh._count.audiobookCopies > 0 ||
          catalogLookupIsbn(fresh) !== isbn ||
          fresh.copies[0].coverCheckedIsbn === isbn
        ) {
          return false;
        }
        await tx.physicalCopy.update({
          where: { id: target.id },
          data: {
            coverCheckedAt: new Date(),
            coverCheckedIsbn: isbn,
            coverFetchFailureReason: failureReason,
            ...(coverImagePath ? { coverImagePath } : {}),
          },
        });
        return true;
      });
    } catch (error) {
      // If the save failed, the download is deleted unless the copy turns
      // out to use it after all (a commit whose answer was lost).
      if (coverImagePath && !(await copyUsesCover(target.id, coverImagePath))) {
        await deleteCoverImage(coverImagePath);
      }
      throw error;
    }
    if (!saved && coverImagePath) {
      await deleteCoverImage(coverImagePath);
    }
  }
}

async function copyUsesCover(copyId: string, coverImagePath: string): Promise<boolean> {
  try {
    const copy = await prisma.physicalCopy.findUnique({ where: { id: copyId }, select: { coverImagePath: true } });
    return copy?.coverImagePath === coverImagePath;
  } catch {
    // Can't tell, so the file is kept rather than risk a broken cover.
    return true;
  }
}
