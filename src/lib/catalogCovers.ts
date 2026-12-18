import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { saveCoverFromUrl } from "@/lib/books";
import { normalizeIsbn } from "@/lib/isbn";
import type { TbrCoverFailureReason } from "@/lib/tbrCovers";

// Per-run cap, same as the to-buy lookup: a backlog of a few hundred books
// fills in over several 30-minute cron runs instead of one long burst
// against Open Library.
export const CATALOG_COVER_FETCH_CAP = 25;

// Looks up an Open Library cover, by ISBN, for catalog books that show no
// cover at all and have at least one print copy (issue #80). It only fills
// an empty field: a book with a cover on any copy, print, ebook or
// audiobook, is never looked at, and a cover is saved only onto a print
// copy whose cover is still empty.
//
// The cover goes on the book's oldest print copy (oldest by createdAt, then
// id), the same copy the Repeated Copies cleanup keeps, so a looked-up cover
// never stops that cleanup from collapsing identical "Other" copies. One
// file is saved for one copy, so deleting another copy can't delete it.
//
// The attempt is recorded on that copy (coverCheckedAt, plus the reason when
// no cover was saved), so each book is looked up once. Runs from the
// 30-minute cron, after the to-buy cover lookup.
export async function fetchMissingCatalogCovers(): Promise<void> {
  const noCover = { coverImagePath: { not: null } };
  const books = await prisma.book.findMany({
    where: {
      copies: { some: {}, none: { OR: [noCover, { coverCheckedAt: { not: null } }] } },
      ebookCopies: { none: noCover },
      audiobookCopies: { none: noCover },
      OR: [{ isbn: { not: null } }, { copies: { some: { isbn: { not: null } } } }],
    },
    select: {
      id: true,
      isbn: true,
      copies: {
        select: { id: true, isbn: true },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
    orderBy: { id: "asc" },
    take: CATALOG_COVER_FETCH_CAP,
  });

  for (const book of books) {
    const target = book.copies[0];
    if (!target) continue;
    // The target copy's own edition first, then the book's main ISBN, then
    // any other copy's.
    const rawIsbn = [target.isbn, book.isbn, ...book.copies.map((c) => c.isbn)].find(
      (isbn): isbn is string => Boolean(isbn && normalizeIsbn(isbn)),
    );
    if (!rawIsbn) continue;

    const lookup = await lookupIsbn(normalizeIsbn(rawIsbn));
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

    // Written only if the copy is still unchecked and still has no cover, so
    // a cover picked by hand in the meantime is never replaced. If the write
    // lost, the downloaded file isn't used by anything and is deleted.
    const { count } = await prisma.physicalCopy.updateMany({
      where: { id: target.id, coverCheckedAt: null, coverImagePath: null },
      data: {
        coverCheckedAt: new Date(),
        coverFetchFailureReason: failureReason,
        ...(coverImagePath ? { coverImagePath } : {}),
      },
    });
    if (count === 0 && coverImagePath) {
      await deleteCoverImage(coverImagePath);
    }
  }
}
