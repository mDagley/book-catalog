// The Copy ISBNs page (/isbns, issue #137): which books' ISBNs need a look,
// the downloads Muse (or anyone) fills in with each print copy's own ISBN,
// and putting a book-level ISBN onto the copy it belongs to by hand.
//
// Corrections are uploaded through the same import as the ISBN fill
// (runIsbnImport in isbnImport.ts, "catalog" list): rows are print copies,
// matched by their id column, and the isbn column is the copy's ISBN.

import { prisma } from "@/lib/prisma";
import { toCsv } from "@/lib/csvExport";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { isIsbnReviewReason, printIsbnProblem, type IsbnReviewReason } from "@/lib/isbnReview";

export const COPY_ISBN_LISTS = ["review", "print"] as const;
export type CopyIsbnList = (typeof COPY_ISBN_LISTS)[number];

export function parseCopyIsbnList(value: string): CopyIsbnList | null {
  return (COPY_ISBN_LISTS as readonly string[]).includes(value) ? (value as CopyIsbnList) : null;
}

export const PRINT_FORMAT_NAMES: Record<string, string> = {
  HARDCOVER: "Hardcover",
  PAPERBACK: "Paperback",
  MASS_MARKET: "Mass market",
  OTHER: "Other",
};

// id and isbn are the two columns the upload reads; the rest are there to
// tell the copy apart and see what's wrong with it, and are ignored when the
// file comes back.
export const COPY_ISBN_HEADER = [
  "id",
  "title",
  "author",
  "format",
  "publisher",
  "publish_year",
  "isbn",
  "book_isbn",
  "ebook_isbns",
  "audiobook_isbns",
  "review",
] as const;

export interface CopyIsbnBook {
  id: string;
  title: string;
  author: string | null;
  isbn: string | null;
  isbnReview: string[];
  copies: { id: string; isbn: string | null; format: string; publisher: string | null; publishYear: number | null }[];
  ebookCopies: { isbn: string | null }[];
  audiobookCopies: { isbn: string | null }[];
}

const COPY_ISBN_SELECT = {
  id: true,
  title: true,
  author: true,
  isbn: true,
  isbnReview: true,
  copies: {
    select: { id: true, isbn: true, format: true, publisher: true, publishYear: true },
    orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }],
  },
  ebookCopies: { select: { isbn: true }, orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
  audiobookCopies: { select: { isbn: true }, orderBy: [{ createdAt: "asc" as const }, { id: "asc" as const }] },
};

function joinIsbns(copies: { isbn: string | null }[]): string {
  return Array.from(new Set(copies.flatMap((c) => (c.isbn ? [c.isbn] : [])))).join("; ");
}

export function reviewReasons(book: Pick<CopyIsbnBook, "isbnReview">): IsbnReviewReason[] {
  return book.isbnReview.filter(isIsbnReviewReason);
}

// One row per print copy, in the order the books come.
export function copyIsbnRows(books: readonly CopyIsbnBook[]): (string | number | null)[][] {
  return books.flatMap((book) =>
    book.copies.map((copy) => [
      copy.id,
      book.title,
      book.author,
      PRINT_FORMAT_NAMES[copy.format] ?? copy.format,
      copy.publisher,
      copy.publishYear,
      copy.isbn,
      book.isbn,
      joinIsbns(book.ebookCopies),
      joinIsbns(book.audiobookCopies),
      reviewReasons(book).join("; "),
    ]),
  );
}

// "review": the print copies of the books listed for a look; "print": every
// print copy in the catalog, for checking each one against the book itself.
export async function loadCopyIsbnBooks(list: CopyIsbnList): Promise<CopyIsbnBook[]> {
  return prisma.book.findMany({
    where: list === "review" ? { isbnReview: { isEmpty: false } } : { copies: { some: {} } },
    select: COPY_ISBN_SELECT,
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
}

export async function buildCopyIsbnCsv(list: CopyIsbnList): Promise<{ csv: string; rows: number }> {
  const rows = copyIsbnRows(await loadCopyIsbnBooks(list));
  return { csv: toCsv(COPY_ISBN_HEADER, rows), rows: rows.length };
}

export function copyIsbnFilename(list: CopyIsbnList, now: Date = new Date()): string {
  const day = now.toISOString().slice(0, 10);
  return list === "review" ? `copy-isbns-to-review-${day}.csv` : `print-copy-isbns-${day}.csv`;
}

// Copies the book-level ISBN onto one of its print copies that has no ISBN,
// when the owner says that's the copy it belongs to. The book-level ISBN
// stays as it is. Refused when it's one of the book's ebook or audiobook
// ISBNs, or the copy already has one.
export async function moveBookIsbnToCopy(
  bookId: string,
  copyId: string,
): Promise<{ ok: true } | { error: string }> {
  const book = await prisma.book.findUnique({ where: { id: bookId }, select: { isbn: true } });
  if (!book) return { error: "That book is gone." };
  if (!book.isbn) return { error: "The book has no ISBN of its own to move." };
  const clash = await printIsbnProblem(bookId, book.isbn);
  if (clash) return { error: clash };
  const { count } = await prisma.physicalCopy.updateMany({
    where: { id: copyId, bookId, OR: [{ isbn: null }, { isbn: "" }] },
    data: { isbn: book.isbn },
  });
  if (count === 0) return { error: "That copy already has an ISBN, or isn't this book's." };
  // Also brings the review flags up to date (see refreshIsbnReview).
  await refreshDuplicateGroupsCache();
  return { ok: true };
}
