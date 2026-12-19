import { prisma } from "@/lib/prisma";
import type { CatalogCandidate } from "@/lib/readingTracker";
import { createPool } from "@/lib/readingImport";

// The catalog book a reading tracker entry with this title and author is
// surely the same as, by the rule the bulk import links with: the same
// title (not a different volume or an adaptation) and authors that are
// both given and agree. Anything less sure (a similar title, a missing
// author) gives null, and the entry's page offers those books with a Link
// button instead, so a link is never guessed (issue #96).
//
// When the catalog holds the book more than once, the oldest record is
// used. Lives apart from readingTracker.ts because createPool's module
// imports that one.
export async function sureCatalogBook(
  title: string,
  author: string | null,
): Promise<CatalogCandidate | null> {
  const books = await prisma.book.findMany({
    select: { id: true, title: true, author: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  // Every record that is surely the book, whichever title form matched
  // ("Beach Read" or "Beach Read: A Novel"), then the oldest of them.
  const order = new Map(books.map((book, i) => [book.id, i]));
  const same = createPool(books, false).allSame(title, author);
  same.sort((a, b) => order.get(a.id)! - order.get(b.id)!);
  return same[0] ?? null;
}
