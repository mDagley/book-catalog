import { prisma } from "@/lib/prisma";
import { listStoredCoverFiles } from "@/lib/coverStorage";
import { resolveListingCover } from "@/lib/listingCover";
import { isSameLinkedTitle } from "@/lib/matching";
import { catalogLookupIsbn } from "@/lib/catalogCovers";

// A read-only count of which books show no cover, and why (issue #80).
//
// Why this is computed on page load rather than stored at sync time (see the
// data freshness note in CLAUDE.md): it's a diagnostic page, opened rarely,
// that reads a few tables and lists the uploads folder once. It writes
// nothing and changes no lookup behaviour, so there is no state to persist.

export const EXAMPLES_PER_CAUSE = 5;

export interface CoverExample {
  id: string;
  title: string;
  author: string | null;
  href: string;
}

export interface CoverCause {
  key: string;
  label: string;
  count: number;
  examples: CoverExample[];
}

export interface CoverListReport {
  total: number;
  withCover: number;
  // The row points at a cover file that isn't in the uploads folder, so the
  // page shows a broken image instead of the panda placeholder. Always 0
  // when the folder couldn't be read.
  fileMissing: number;
  missing: number;
  causes: CoverCause[];
}

// An ebook or audiobook copy whose Audiobookshelf title doesn't match the
// book it's linked to, so its cover (and the ownership it records) may
// belong to another book (issue #85). Usually linked by a shared ISBN.
export interface LinkMismatch {
  bookId: string;
  bookTitle: string;
  absTitle: string;
  format: "Ebook" | "Audiobook";
}

export const LINK_MISMATCH_LIMIT = 50;

export interface CoverReport {
  linkMismatches: LinkMismatch[];
  linkMismatchCount: number;
  // Copies synced before Audiobookshelf titles were kept; filled in by the
  // next sync.
  linksNotCheckedYet: number;
  // "unreadable" means the folder exists but couldn't be listed. Then no row
  // is counted as "cover file gone", since that can't be told.
  uploadsFolder: "found" | "missing" | "unreadable";
  storedFiles: number;
  catalog: CoverListReport;
  toBuy: CoverListReport;
  // Catalog books with a print copy that show Audiobookshelf's ebook or
  // audiobook art because no print cover has been saved yet (issue #176),
  // split by where the print cover lookup stands. Covers the owner saved by
  // hand aren't counted: those are meant to show.
  printShowingArt: { total: number; causes: CoverCause[] };
}

interface Tally {
  label: string;
  count: number;
  examples: CoverExample[];
}

function makeTallies(labels: Record<string, string>): Map<string, Tally> {
  return new Map(
    Object.entries(labels).map(([key, label]) => [key, { label, count: 0, examples: [] }]),
  );
}

function add(tallies: Map<string, Tally>, key: string, example: CoverExample): void {
  const tally = tallies.get(key)!;
  tally.count++;
  if (tally.examples.length < EXAMPLES_PER_CAUSE) tally.examples.push(example);
}

function toCauses(tallies: Map<string, Tally>): CoverCause[] {
  return [...tallies.entries()].map(([key, t]) => ({ key, ...t }));
}

export const CATALOG_CAUSES = {
  fileMissing: "Cover file is gone from the uploads folder",
  // Split by what the catalog cover lookup (catalogCovers.ts) saved on the
  // book's oldest print copy. Books with ebook or audiobook copies too are
  // looked up the same way, so these cover them as well, even while an
  // ebook or audiobook copy waits for its Audiobookshelf cover.
  printWithIsbn: "Has a print copy and an ISBN, waiting for the cover lookup",
  printNotFound: "Has a print copy and an ISBN, Open Library has no cover for it",
  printFailed: "Has a print copy and an ISBN, the lookup or download failed (worth trying again)",
  printUnsupported: "Has a print copy and an ISBN, Open Library's cover is in a format the app can't save",
  printRemoved: "Has a print copy and an ISBN, a cover was found but later removed",
  printNoIsbn: "Print copies only, no usable ISBN, no cover picked",
  digitalWaiting: "Ebook or audiobook, waiting for the next Audiobookshelf sync",
  digitalUnsupported: "Audiobookshelf has a cover in a format the app can't save",
  // Also where failed downloads and saves land: backfillAbsCovers marks
  // those checked with no failure reason, so this isn't proof there is none.
  digitalNotFound: "Ebook or audiobook, the Audiobookshelf cover lookup found nothing or failed",
  noCopies: "No copies at all",
} as const;

export const PRINT_ART_CAUSES = {
  waiting: "Waiting for the print cover lookup (up to 25 books every 30 minutes)",
  notFound: "Open Library has no cover for its print ISBN (try Find covers by title)",
  failed: "The print cover lookup or download failed (try Find covers by title)",
  removed: "A print cover was found but later removed",
  noIsbn: "No print ISBN (try Find covers by title, or add the print copy's ISBN)",
} as const;

export const TBR_CAUSES = {
  fileMissing: "Cover file is gone from the uploads folder",
  noIsbn: "No ISBN, so no lookup is tried",
  waiting: "Has an ISBN, waiting for the next lookup",
  unsupported: "Open Library has a cover in a format the app can't save",
  // The split below comes from the reason fetchMissingTbrCovers saves
  // (issue #87). Rows looked up before it saved one have no reason, and
  // can't be split without looking them up again.
  notFound: "Has an ISBN, Open Library has no cover for it",
  failed: "Has an ISBN, the lookup or download failed (worth trying again)",
  checkedBefore: "Has an ISBN, looked up before the app saved why: found nothing or failed",
} as const;

interface DigitalCopy {
  coverImagePath: string | null;
  coverSetByHand: boolean;
  coverCheckedAt: Date | null;
  coverFetchFailureReason: string | null;
}

export async function getCoverReport(): Promise<CoverReport> {
  const stored = await listStoredCoverFiles();
  // A file counts as gone only when the folder was listed (or doesn't exist).
  const fileGone = (name: string): boolean =>
    stored.status === "found" ? !stored.files.has(name) : stored.status === "missing";

  const books = await prisma.book.findMany({
    select: {
      id: true,
      title: true,
      author: true,
      isbn: true,
      copies: {
        select: {
          id: true,
          coverImagePath: true,
          isbn: true,
          coverCheckedIsbn: true,
          coverFetchFailureReason: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
      ebookCopies: {
        select: {
          coverImagePath: true,
          coverSetByHand: true,
          coverCheckedAt: true,
          coverFetchFailureReason: true,
          absTitle: true,
          isbn: true,
        },
        orderBy: { createdAt: "asc" },
      },
      audiobookCopies: {
        select: {
          coverImagePath: true,
          coverSetByHand: true,
          coverCheckedAt: true,
          coverFetchFailureReason: true,
          absTitle: true,
          isbn: true,
        },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { title: "asc" },
  });

  const catalogTallies = makeTallies(CATALOG_CAUSES);
  const artTallies = makeTallies(PRINT_ART_CAUSES);
  let catalogWithCover = 0;
  const linkMismatches: LinkMismatch[] = [];
  let linkMismatchCount = 0;
  let linksNotCheckedYet = 0;
  for (const book of books) {
    for (const [format, copies] of [
      ["Ebook", book.ebookCopies],
      ["Audiobook", book.audiobookCopies],
    ] as const) {
      for (const copy of copies) {
        if (copy.absTitle === null) {
          linksNotCheckedYet++;
        } else if (!isSameLinkedTitle(copy.absTitle, book.title)) {
          linkMismatchCount++;
          if (linkMismatches.length < LINK_MISMATCH_LIMIT) {
            linkMismatches.push({ bookId: book.id, bookTitle: book.title, absTitle: copy.absTitle, format });
          }
        }
      }
    }
    const example = { id: book.id, title: book.title, author: book.author, href: `/books/${book.id}` };
    const cover = resolveListingCover(book);
    const digital: DigitalCopy[] = [...book.ebookCopies, ...book.audiobookCopies];
    if (cover !== null) {
      if (!fileGone(cover)) catalogWithCover++;
      else add(catalogTallies, "fileMissing", example);
      const showingArt =
        book.copies.length > 0 &&
        book.copies.every((c) => c.coverImagePath === null) &&
        !digital.some((c) => c.coverImagePath !== null && c.coverSetByHand);
      if (showingArt) {
        const lookupIsbn = catalogLookupIsbn(book);
        const target = book.copies[0];
        if (lookupIsbn === null) add(artTallies, "noIsbn", example);
        else if (target.coverCheckedIsbn !== lookupIsbn) add(artTallies, "waiting", example);
        else if (target.coverFetchFailureReason === "not_found") add(artTallies, "notFound", example);
        else if (target.coverFetchFailureReason === null) add(artTallies, "removed", example);
        else add(artTallies, "failed", example);
      }
      continue;
    }
    // The ISBN the catalog cover lookup would use; null when the book has no
    // print copy or no valid ISBN.
    const lookupIsbn = catalogLookupIsbn(book);
    // A book with a print ISBN is looked up by it whatever its ebook and
    // audiobook copies hold (issue #176), so the print lookup comes first.
    if (lookupIsbn !== null) {
      // Checked only if the oldest print copy was looked up by the ISBN the
      // book has now; a corrected ISBN waits for its own lookup.
      const target = book.copies[0];
      if (target.coverCheckedIsbn !== lookupIsbn) add(catalogTallies, "printWithIsbn", example);
      else if (target.coverFetchFailureReason === "not_found") add(catalogTallies, "printNotFound", example);
      else if (target.coverFetchFailureReason === "unsupported_format")
        add(catalogTallies, "printUnsupported", example);
      else if (target.coverFetchFailureReason === null) add(catalogTallies, "printRemoved", example);
      else add(catalogTallies, "printFailed", example);
    } else if (digital.some((c) => c.coverCheckedAt === null)) {
      add(catalogTallies, "digitalWaiting", example);
    } else if (digital.length > 0) {
      if (digital.some((c) => c.coverFetchFailureReason === "unsupported_format"))
        add(catalogTallies, "digitalUnsupported", example);
      else add(catalogTallies, "digitalNotFound", example);
    } else if (book.copies.length > 0) {
      add(catalogTallies, "printNoIsbn", example);
    } else {
      add(catalogTallies, "noCopies", example);
    }
  }

  const tbrItems = await prisma.goodreadsTbrItem.findMany({
    where: { owned: false },
    select: {
      id: true,
      title: true,
      author: true,
      isbn: true,
      coverImagePath: true,
      coverCheckedAt: true,
      coverFetchFailureReason: true,
    },
    orderBy: { title: "asc" },
  });

  const tbrTallies = makeTallies(TBR_CAUSES);
  let tbrWithCover = 0;
  for (const item of tbrItems) {
    const example = {
      id: item.id,
      title: item.title,
      author: item.author,
      href: `/tbr?q=${encodeURIComponent(item.title)}`,
    };
    if (item.coverImagePath !== null) {
      if (!fileGone(item.coverImagePath)) tbrWithCover++;
      else add(tbrTallies, "fileMissing", example);
    } else if (!item.isbn) {
      add(tbrTallies, "noIsbn", example);
    } else if (item.coverCheckedAt === null) {
      add(tbrTallies, "waiting", example);
    } else if (item.coverFetchFailureReason === "unsupported_format") {
      add(tbrTallies, "unsupported", example);
    } else if (item.coverFetchFailureReason === "not_found") {
      add(tbrTallies, "notFound", example);
    } else if (
      item.coverFetchFailureReason === "lookup_failed" ||
      item.coverFetchFailureReason === "download_failed"
    ) {
      add(tbrTallies, "failed", example);
    } else {
      add(tbrTallies, "checkedBefore", example);
    }
  }

  const summarize = (total: number, withCover: number, tallies: Map<string, Tally>): CoverListReport => {
    const fileMissing = tallies.get("fileMissing")!.count;
    return {
      total,
      withCover,
      fileMissing,
      missing: total - withCover - fileMissing,
      causes: toCauses(tallies),
    };
  };

  return {
    linkMismatches,
    linkMismatchCount,
    linksNotCheckedYet,
    uploadsFolder: stored.status,
    storedFiles: stored.status === "found" ? stored.files.size : 0,
    catalog: summarize(books.length, catalogWithCover, catalogTallies),
    toBuy: summarize(tbrItems.length, tbrWithCover, tbrTallies),
    printShowingArt: {
      total: [...artTallies.values()].reduce((sum, t) => sum + t.count, 0),
      causes: toCauses(artTallies),
    },
  };
}
