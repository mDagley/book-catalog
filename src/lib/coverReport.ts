import { prisma } from "@/lib/prisma";
import { listStoredCoverFiles } from "@/lib/coverStorage";
import { resolveListingCover } from "@/lib/listingCover";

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
  // page shows a broken image instead of the panda placeholder.
  fileMissing: number;
  missing: number;
  causes: CoverCause[];
}

export interface CoverReport {
  uploadsFolderFound: boolean;
  storedFiles: number;
  catalog: CoverListReport;
  toBuy: CoverListReport;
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
  printWithIsbn: "Print copies only, has an ISBN, no cover picked",
  printNoIsbn: "Print copies only, no ISBN, no cover picked",
  digitalWaiting: "Ebook or audiobook, waiting for the next Audiobookshelf sync",
  digitalUnsupported: "Audiobookshelf has a cover in a format the app can't save",
  digitalNotFound: "Ebook or audiobook, Audiobookshelf had no cover",
  noCopies: "No copies at all",
} as const;

export const TBR_CAUSES = {
  fileMissing: "Cover file is gone from the uploads folder",
  noIsbn: "No ISBN, so no lookup is tried",
  waiting: "Has an ISBN, waiting for the next lookup",
  unsupported: "Open Library has a cover in a format the app can't save",
  notFound: "Open Library had no cover for the ISBN",
} as const;

interface DigitalCopy {
  coverCheckedAt: Date | null;
  coverFetchFailureReason: string | null;
}

export async function getCoverReport(): Promise<CoverReport> {
  const { folderFound, files } = await listStoredCoverFiles();

  const books = await prisma.book.findMany({
    select: {
      id: true,
      title: true,
      author: true,
      isbn: true,
      copies: { select: { coverImagePath: true, isbn: true }, orderBy: { createdAt: "asc" } },
      ebookCopies: {
        select: { coverImagePath: true, coverCheckedAt: true, coverFetchFailureReason: true },
        orderBy: { createdAt: "asc" },
      },
      audiobookCopies: {
        select: { coverImagePath: true, coverCheckedAt: true, coverFetchFailureReason: true },
        orderBy: { createdAt: "asc" },
      },
    },
    orderBy: { title: "asc" },
  });

  const catalogTallies = makeTallies(CATALOG_CAUSES);
  let catalogWithCover = 0;
  for (const book of books) {
    const example = { id: book.id, title: book.title, author: book.author, href: `/books/${book.id}` };
    const cover = resolveListingCover(book);
    if (cover !== null) {
      if (files.has(cover)) catalogWithCover++;
      else add(catalogTallies, "fileMissing", example);
      continue;
    }
    const digital: DigitalCopy[] = [...book.ebookCopies, ...book.audiobookCopies];
    if (digital.length > 0) {
      if (digital.some((c) => c.coverCheckedAt === null)) add(catalogTallies, "digitalWaiting", example);
      else if (digital.some((c) => c.coverFetchFailureReason === "unsupported_format"))
        add(catalogTallies, "digitalUnsupported", example);
      else add(catalogTallies, "digitalNotFound", example);
    } else if (book.copies.length > 0) {
      const hasIsbn = Boolean(book.isbn) || book.copies.some((c) => Boolean(c.isbn));
      add(catalogTallies, hasIsbn ? "printWithIsbn" : "printNoIsbn", example);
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
      if (files.has(item.coverImagePath)) tbrWithCover++;
      else add(tbrTallies, "fileMissing", example);
    } else if (!item.isbn) {
      add(tbrTallies, "noIsbn", example);
    } else if (item.coverCheckedAt === null) {
      add(tbrTallies, "waiting", example);
    } else if (item.coverFetchFailureReason === "unsupported_format") {
      add(tbrTallies, "unsupported", example);
    } else {
      add(tbrTallies, "notFound", example);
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
    uploadsFolderFound: folderFound,
    storedFiles: files.size,
    catalog: summarize(books.length, catalogWithCover, catalogTallies),
    toBuy: summarize(tbrItems.length, tbrWithCover, tbrTallies),
  };
}
