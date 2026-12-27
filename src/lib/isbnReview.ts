// Each copy carries its own format's ISBN (issue #137). The book-level ISBN
// (Book.isbn) is left over from before copies had one, and in many books it
// is an audiobook's or ebook's ISBN, or another print edition's. This file
// holds the two rules for living with it:
//
// - placeBookIsbn: when it's clear which copy the book-level ISBN describes,
//   it can move onto that copy. The migration 20261227170000_copy_isbns
//   runs the same rule in SQL, and a merge uses it (duplicates.ts).
// - isbnReviewReasons: why a book's ISBNs need a look. Saved on the book
//   (Book.isbnReview) whenever ISBNs may have changed, by refreshIsbnReview,
//   and listed on the Copy ISBNs page (/isbns), where corrected ISBNs can be
//   uploaded.

import { prisma } from "@/lib/prisma";

export const ISBN_REVIEW_REASONS = ["unplaced", "print_has_audiobook_isbn", "print_has_ebook_isbn"] as const;
export type IsbnReviewReason = (typeof ISBN_REVIEW_REASONS)[number];

export const ISBN_REVIEW_LABELS: Record<IsbnReviewReason, string> = {
  unplaced: "The book's ISBN isn't on any of its copies, and it isn't clear which copy it belongs to.",
  print_has_audiobook_isbn: "A print copy has the same ISBN as the audiobook, so it's the audiobook's ISBN.",
  print_has_ebook_isbn: "A print copy has the same ISBN as the ebook, so it's the ebook's ISBN.",
};

export interface IsbnCopy {
  id: string;
  isbn: string | null;
}

export interface BookWithCopyIsbns {
  isbn: string | null;
  copies: IsbnCopy[];
  ebookCopies: IsbnCopy[];
  audiobookCopies: IsbnCopy[];
}

function blank(isbn: string | null): boolean {
  return !isbn;
}

function onACopy(book: BookWithCopyIsbns, isbn: string): boolean {
  return [...book.copies, ...book.ebookCopies, ...book.audiobookCopies].some((c) => c.isbn === isbn);
}

// The print copy the book-level ISBN can move onto, or null when it's
// already on a copy, the book has none, or it isn't clear which copy it
// describes. Clear means: it's on none of the book's copies, exactly one
// print copy has no ISBN, and every ebook and audiobook copy has one. Those
// come from Audiobookshelf's own metadata for that edition, so the
// book-level ISBN isn't theirs, and the blank print copy is the only copy it
// can describe. A blank ebook or audiobook copy is never given it:
// Audiobookshelf is where their ISBNs come from.
export function placeBookIsbn(book: BookWithCopyIsbns): IsbnCopy | null {
  if (!book.isbn || onACopy(book, book.isbn)) return null;
  const blankPrint = book.copies.filter((c) => blank(c.isbn));
  if (blankPrint.length !== 1) return null;
  if ([...book.ebookCopies, ...book.audiobookCopies].some((c) => blank(c.isbn))) return null;
  return blankPrint[0];
}

// Why this book's ISBNs need a look, in ISBN_REVIEW_REASONS order; empty
// when nothing does. Mirrors the SQL in 20261227170000_copy_isbns.
export function isbnReviewReasons(book: BookWithCopyIsbns): IsbnReviewReason[] {
  const reasons: IsbnReviewReason[] = [];
  const hasCopies = book.copies.length + book.ebookCopies.length + book.audiobookCopies.length > 0;
  if (book.isbn && hasCopies && !onACopy(book, book.isbn)) reasons.push("unplaced");
  const printIsbns = new Set(book.copies.flatMap((c) => (c.isbn ? [c.isbn] : [])));
  if (book.audiobookCopies.some((c) => c.isbn && printIsbns.has(c.isbn))) reasons.push("print_has_audiobook_isbn");
  if (book.ebookCopies.some((c) => c.isbn && printIsbns.has(c.isbn))) reasons.push("print_has_ebook_isbn");
  return reasons;
}

// The ISBN a print copy's cover search starts from: its own, else the
// book-level one, skipping either when it's one of the book's ebook or
// audiobook ISBNs (an audiobook ISBN finds the audiobook's cover).
export function printCopyLookupIsbn(
  copyIsbn: string | null,
  book: { isbn: string | null; ebookCopies: { isbn: string | null }[]; audiobookCopies: { isbn: string | null }[] },
): string | null {
  const otherFormats = new Set([...book.ebookCopies, ...book.audiobookCopies].map((c) => c.isbn));
  return [copyIsbn, book.isbn].find((isbn): isbn is string => Boolean(isbn) && !otherFormats.has(isbn)) ?? null;
}

export const PRINT_HAS_AUDIOBOOK_ISBN =
  "That's this book's audiobook ISBN. A print copy needs the ISBN printed on the book.";
export const PRINT_HAS_EBOOK_ISBN = "That's this book's ebook ISBN. A print copy needs the ISBN printed on the book.";

// Why a print copy can't take this ISBN, or null when it can: it's already
// one of the same book's audiobook or ebook ISBNs. An ISBN names one format
// of one edition, so a print copy with an audiobook's ISBN is the mismatch
// issue #137 is about. `isbn` must already be normalized.
export function printIsbnClash(
  isbn: string,
  other: { ebookIsbns: readonly (string | null)[]; audiobookIsbns: readonly (string | null)[] },
): string | null {
  if (other.audiobookIsbns.includes(isbn)) return PRINT_HAS_AUDIOBOOK_ISBN;
  if (other.ebookIsbns.includes(isbn)) return PRINT_HAS_EBOOK_ISBN;
  return null;
}

// printIsbnClash, reading the book's ebook and audiobook ISBNs first. `db`
// can be a transaction, so the check and the write see the same rows.
export async function printIsbnProblem(
  bookId: string,
  isbn: string,
  db: Pick<typeof prisma, "ebookCopy" | "audiobookCopy"> = prisma,
): Promise<string | null> {
  const [ebook, audiobook] = await Promise.all([
    db.ebookCopy.findMany({ where: { bookId, isbn }, select: { isbn: true } }),
    db.audiobookCopy.findMany({ where: { bookId, isbn }, select: { isbn: true } }),
  ]);
  return printIsbnClash(isbn, {
    ebookIsbns: ebook.map((c) => c.isbn),
    audiobookIsbns: audiobook.map((c) => c.isbn),
  });
}

const ISBN_SELECT = {
  id: true,
  isbn: true,
  isbnReview: true,
  copies: { select: { id: true, isbn: true } },
  ebookCopies: { select: { id: true, isbn: true } },
  audiobookCopies: { select: { id: true, isbn: true } },
} as const;

function sameReasons(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((reason, i) => reason === b[i]);
}

// Works out every book's review reasons again and saves the ones that
// changed. Called wherever ISBNs can change, alongside the duplicate groups
// (refreshDuplicateGroupsCache in duplicates.ts, which runs after every
// sync, ISBN edit, import and merge), so the Copy ISBNs page only reads.
export async function refreshIsbnReview(): Promise<{ flagged: number; changed: number }> {
  const books = await prisma.book.findMany({ select: ISBN_SELECT });
  const updates = books
    .map((book) => ({ id: book.id, before: book.isbnReview, after: isbnReviewReasons(book) }))
    .filter((u) => !sameReasons(u.before, u.after));
  for (const update of updates) {
    await prisma.book.updateMany({ where: { id: update.id }, data: { isbnReview: update.after } });
  }
  return { flagged: books.filter((b) => isbnReviewReasons(b).length > 0).length, changed: updates.length };
}

export function isIsbnReviewReason(value: string): value is IsbnReviewReason {
  return (ISBN_REVIEW_REASONS as readonly string[]).includes(value);
}
