import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { saveCoverFromUrl } from "@/lib/books";

// Per-run cap, so a big backlog fills in over several 30-minute cron runs
// instead of one long burst against Open Library.
export const TBR_COVER_FETCH_CAP = 25;

export type TbrCoverFailureReason = "lookup_failed" | "not_found" | "download_failed" | "unsupported_format";

// Fetches an Open Library cover for any TBR item that has an ISBN and has
// never had a cover-fetch attempt (coverCheckedAt null). coverCheckedAt is
// always set after an attempt, whether or not a cover was found, so a
// permanently missing cover is never retried. Runs from the 30-minute cron
// only, not from "Refresh now", so up to 25 slow lookups can never hold up
// that request until the proxy times it out. It used to run inside the
// Goodreads sync, removed when Goodreads retired its shelf feeds in
// October 2026.
export async function fetchMissingTbrCovers(): Promise<void> {
  // Stable order, so "the first TBR_COVER_FETCH_CAP pending rows" is the
  // same set from run to run.
  const pending = await prisma.goodreadsTbrItem.findMany({
    where: { coverImagePath: null, coverCheckedAt: null, isbn: { not: null } },
    select: { id: true, isbn: true },
    orderBy: { id: "asc" },
    take: TBR_COVER_FETCH_CAP,
  });

  for (const item of pending) {
    const lookup = await lookupIsbn(item.isbn!);
    let coverImagePath: string | undefined;
    // Why no cover was saved (issue #87): Open Library couldn't be reached,
    // answered with no cover, or gave one that couldn't be downloaded or is
    // in a format the app can't save. Rows checked before these were kept
    // have null here even though they have no cover.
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
    // Optimistic guard: only write if no concurrent run (the cron and a
    // manual "Refresh now" overlapping) claimed this row first. If we lost
    // the race, the other run's write stands and the file we just saved is
    // unreferenced, so it's deleted rather than left on disk.
    const { count } = await prisma.goodreadsTbrItem.updateMany({
      // The ISBN too: if it was changed while the lookup ran (the ISBN fill,
      // issue #125), this result is for the old edition and is dropped.
      where: { id: item.id, coverCheckedAt: null, isbn: item.isbn },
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
