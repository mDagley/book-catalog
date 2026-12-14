import { prisma } from "@/lib/prisma";
import { resolveListingCover } from "@/lib/listingCover";
import { SAFE_COVER_FILENAME } from "@/lib/coverStorage";
import { FORMAT_LABELS } from "@/components/CopyFormFields";
import type { Prisma, ReadStatus } from "@prisma/client";

// Data for the read-only public shelf (/shelf, /shelf/tbr), which anyone with
// the link can open without the owner's password.
//
// Every query here uses an explicit Prisma `select`, and every result is
// rebuilt field by field into the small types below, so only allow-listed
// fields can ever reach a public page. A field added to the schema later
// stays private until it is added here on purpose.
//
// Shown: title, author, cover, owned formats, read status, rating, and for
// the TBR whether a book is still to buy.
// Never shown: ids, ISBNs, copy notes, publisher/year, Audiobookshelf ids,
// cover fetch details, sync dates, retailer matches, prices and price
// history.

export interface PublicBook {
  title: string;
  author: string | null;
  coverFile: string | null;
  // Display labels, e.g. ["Hardcover", "Ebook"].
  formats: string[];
  readStatus: ReadStatus | null;
  rating: number | null;
}

export interface PublicTbrItem {
  title: string;
  author: string | null;
  coverFile: string | null;
  // True when it isn't owned in any form yet (the "to buy" list).
  toBuy: boolean;
}

export const PUBLIC_PAGE_SIZE = 60;

const BOOK_SELECT = {
  title: true,
  author: true,
  readStatus: true,
  rating: true,
  hasEbook: true,
  hasAudiobook: true,
  copies: { select: { format: true, coverImagePath: true }, orderBy: { createdAt: "asc" } },
  ebookCopies: { select: { coverImagePath: true }, orderBy: { createdAt: "asc" } },
  audiobookCopies: { select: { coverImagePath: true }, orderBy: { createdAt: "asc" } },
} as const satisfies Prisma.BookSelect;

type SelectedBook = Prisma.BookGetPayload<{ select: typeof BOOK_SELECT }>;

export function toPublicBook(book: SelectedBook): PublicBook {
  const physicalLabels = [...new Set(book.copies.map((copy) => FORMAT_LABELS[copy.format] ?? "Other"))];
  return {
    title: book.title,
    author: book.author,
    coverFile: resolveListingCover(book),
    formats: [
      ...physicalLabels,
      ...(book.hasEbook ? ["Ebook"] : []),
      ...(book.hasAudiobook ? ["Audiobook"] : []),
    ],
    readStatus: book.readStatus,
    rating: book.rating,
  };
}

function catalogWhere(query: string): Prisma.BookWhereInput {
  const trimmed = query.trim();
  if (!trimmed) return {};
  return {
    OR: [
      { title: { contains: trimmed, mode: "insensitive" } },
      { author: { contains: trimmed, mode: "insensitive" } },
    ],
  };
}

// One page of the catalog, sorted by title, with an optional title/author
// search. `page` counts from 1; anything else falls back to 1.
export async function getPublicCatalogPage(
  query: string,
  page: number,
  pageSize: number = PUBLIC_PAGE_SIZE,
): Promise<{ books: PublicBook[]; total: number; page: number; pageCount: number }> {
  const where = catalogWhere(query);
  const total = await prisma.book.count({ where });
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Number.isInteger(page) && page >= 1 ? Math.min(page, pageCount) : 1;
  const rows = await prisma.book.findMany({
    where,
    select: BOOK_SELECT,
    orderBy: [{ title: "asc" }, { id: "asc" }],
    skip: (safePage - 1) * pageSize,
    take: pageSize,
  });
  return { books: rows.map(toPublicBook), total, page: safePage, pageCount };
}

// The whole Goodreads to-read shelf plus books added in the app to buy,
// sorted by title: still-to-buy items first, then ones already owned.
export async function getPublicTbr(): Promise<PublicTbrItem[]> {
  const rows = await prisma.goodreadsTbrItem.findMany({
    select: { title: true, author: true, coverImagePath: true, owned: true },
    orderBy: [{ owned: "asc" }, { title: "asc" }, { id: "asc" }],
  });
  return rows.map((row) => ({
    title: row.title,
    author: row.author,
    coverFile: row.coverImagePath,
    toBuy: !row.owned,
  }));
}

// A cover file may be served publicly only if it is well-formed and a book
// copy or TBR item actually uses it -- so an unrelated upload (or one left
// behind after a cover was replaced) is never reachable without the password.
export async function isPublicCoverFile(filename: string): Promise<boolean> {
  if (!SAFE_COVER_FILENAME.test(filename)) return false;
  const where = { coverImagePath: filename };
  const counts = await Promise.all([
    prisma.physicalCopy.count({ where }),
    prisma.ebookCopy.count({ where }),
    prisma.audiobookCopy.count({ where }),
    prisma.goodreadsTbrItem.count({ where }),
  ]);
  return counts.some((count) => count > 0);
}
