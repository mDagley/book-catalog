import type { Prisma } from "@prisma/client";
import { isbnKey } from "@/lib/isbn";

// Multiple editions of one book: each copy row (PhysicalCopy, EbookCopy,
// AudiobookCopy) keeps its own edition's ISBN, while Book.isbn stays the
// book's main ISBN. Anything that asks "which book has this ISBN?" has to
// look in all four places, or a second edition's ISBN would never match --
// these helpers are that one shared rule.
//
// Deliberately free of any runtime Prisma import (types only), like
// src/lib/isbn.ts, so it can be used from client components too.

// Matches a book whose main ISBN, or any of its copies' ISBNs, equals
// `isbn` exactly. `isbn` must already be normalized (see normalizeIsbn).
export function bookHasIsbnWhere(isbn: string): Prisma.BookWhereInput {
  return {
    OR: [
      { isbn },
      { copies: { some: { isbn } } },
      { ebookCopies: { some: { isbn } } },
      { audiobookCopies: { some: { isbn } } },
    ],
  };
}

// The search-box version of bookHasIsbnWhere: a partial, case-insensitive
// match on any of the book's ISBNs.
export function bookIsbnContainsWhere(query: string): Prisma.BookWhereInput[] {
  const contains = { contains: query, mode: "insensitive" as const };
  return [
    { isbn: contains },
    { copies: { some: { isbn: contains } } },
    { ebookCopies: { some: { isbn: contains } } },
    { audiobookCopies: { some: { isbn: contains } } },
  ];
}

// Prisma `select` fragment that loads every ISBN bookIsbns() needs.
export const BOOK_ISBNS_SELECT = {
  isbn: true,
  copies: { select: { isbn: true } },
  ebookCopies: { select: { isbn: true } },
  audiobookCopies: { select: { isbn: true } },
} as const;

interface BookWithIsbns {
  isbn: string | null;
  copies?: { isbn: string | null }[];
  ebookCopies?: { isbn: string | null }[];
  audiobookCopies?: { isbn: string | null }[];
}

// Every distinct ISBN a book is known by, main ISBN first, then each
// edition's in physical/ebook/audiobook order.
export function bookIsbns(book: BookWithIsbns): string[] {
  const all = [
    book.isbn,
    ...(book.copies ?? []).map((c) => c.isbn),
    ...(book.ebookCopies ?? []).map((c) => c.isbn),
    ...(book.audiobookCopies ?? []).map((c) => c.isbn),
  ];
  return Array.from(new Set(all.filter((isbn): isbn is string => !!isbn)));
}

// Short format names for labelling ISBNs on a book's page. Kept here (not
// imported from CopyFormFields) so this file stays free of component imports.
const PHYSICAL_FORMAT_NAMES: Record<string, string> = {
  HARDCOVER: "Hardcover",
  PAPERBACK: "Paperback",
  MASS_MARKET: "Mass Market",
  OTHER: "Other print",
};

interface BookWithFormatIsbns {
  isbn: string | null;
  copies?: { isbn: string | null; format: string }[];
  ebookCopies?: { isbn: string | null }[];
  audiobookCopies?: { isbn: string | null }[];
}

export interface LabelledIsbn {
  isbn: string;
  // Which of the book's copies carry this ISBN ("Hardcover", "Ebook"...), in
  // physical/ebook/audiobook order without repeats. Empty when only the
  // book's main ISBN has it and no copy does.
  formats: string[];
}

// bookIsbns(), with each ISBN labelled by the formats it belongs to, so a
// book page can say which edition each ISBN is for.
export function labelledBookIsbns(book: BookWithFormatIsbns): LabelledIsbn[] {
  // Keyed by ISBN-13 form, so a book-level ISBN-10 shows the formats of
  // the copy carrying its ISBN-13 (and isn't called "on no copy").
  const formatsByIsbn = new Map<string, string[]>();
  const add = (isbn: string | null, format: string) => {
    if (!isbn) return;
    const key = isbnKey(isbn);
    const list = formatsByIsbn.get(key) ?? [];
    if (!list.includes(format)) list.push(format);
    formatsByIsbn.set(key, list);
  };
  for (const copy of book.copies ?? []) add(copy.isbn, PHYSICAL_FORMAT_NAMES[copy.format] ?? "Print");
  for (const copy of book.ebookCopies ?? []) add(copy.isbn, "Ebook");
  for (const copy of book.audiobookCopies ?? []) add(copy.isbn, "Audiobook");
  return bookIsbns(book).map((isbn) => ({ isbn, formats: formatsByIsbn.get(isbnKey(isbn)) ?? [] }));
}

// "978... (Hardcover, Ebook)"; an ISBN no copy carries is the book-level
// ISBN, which describes no copy (issue #137), and says so.
export function describeLabelledIsbn({ isbn, formats }: LabelledIsbn): string {
  return `${isbn} (${formats.length > 0 ? formats.join(", ") : "book-level, on no copy"})`;
}
