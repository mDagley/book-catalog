import type { Prisma } from "@prisma/client";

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
