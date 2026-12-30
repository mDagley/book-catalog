import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";

// Finds books whose physical copies are repeats of one "Other" copy, the
// leftover of the original import (issue #84), and collapses each to one.
//
// Only a book whose physical copies are ALL format OTHER and identical in
// every other saved field (publisher, year, notes, ISBN, edition) is changed, and
// only when the copies to remove have no cover or the kept copy's cover.
// A book with two or more "Other" copies that differ in any way, or that
// also has a copy in another format, is only listed for a person to check.
// Nothing here runs on its own: the cleanup page lists what would change
// and acts only when its button is pressed.

interface CopyRow {
  id: string;
  format: string;
  publisher: string | null;
  publishYear: number | null;
  specialNotes: string | null;
  coverImagePath: string | null;
  isbn: string | null;
  edition: string | null;
  spineImagePath: string | null;
  createdAt: Date;
}

export interface CleanupBook {
  bookId: string;
  title: string;
  author: string | null;
  copyCount: number;
}

export interface CollapsibleBook extends CleanupBook {
  keepId: string;
  removeIds: string[];
}

export interface CopyCleanupPlan {
  collapsible: CollapsibleBook[];
  ambiguous: CleanupBook[];
  copiesToRemove: number;
}

function blank(value: string | null): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed === "" ? null : trimmed;
}

// Every saved field but the cover, which is compared separately below.
function signature(copy: CopyRow): string {
  return JSON.stringify([
    copy.format,
    blank(copy.publisher),
    copy.publishYear,
    blank(copy.specialNotes),
    blank(copy.isbn),
    blank(copy.edition),
  ]);
}

async function buildPlan(db: Prisma.TransactionClient | typeof prisma): Promise<CopyCleanupPlan> {
  const multi = await db.physicalCopy.groupBy({
    by: ["bookId"],
    where: { format: "OTHER" },
    _count: { _all: true },
    having: { bookId: { _count: { gt: 1 } } },
  });
  const books = await db.book.findMany({
    where: { id: { in: multi.map((m) => m.bookId) } },
    select: {
      id: true,
      title: true,
      author: true,
      copies: {
        select: {
          id: true,
          format: true,
          publisher: true,
          publishYear: true,
          specialNotes: true,
          coverImagePath: true,
          isbn: true,
          edition: true,
          spineImagePath: true,
          createdAt: true,
        },
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      },
    },
    orderBy: { title: "asc" },
  });

  const collapsible: CollapsibleBook[] = [];
  const ambiguous: CleanupBook[] = [];
  for (const book of books) {
    const base = { bookId: book.id, title: book.title, author: book.author, copyCount: book.copies.length };
    const signatures = new Set(book.copies.map(signature));
    const allOther = book.copies.every((c) => c.format === "OTHER");
    const [keep, ...rest] = book.copies;
    // The copies to remove may have no cover, or the kept copy's own cover,
    // but never a cover of their own: the catalog cover lookup puts a found
    // cover on the oldest copy, which is the one kept here.
    // A copy with its own spine photo (issue #166) is never removed either.
    const coversAgree = rest.every(
      (c) => (c.coverImagePath === null || c.coverImagePath === keep.coverImagePath) && c.spineImagePath === null,
    );
    if (allOther && signatures.size === 1 && coversAgree) {
      collapsible.push({ ...base, keepId: keep.id, removeIds: rest.map((c) => c.id) });
    } else {
      ambiguous.push(base);
    }
  }
  return {
    collapsible,
    ambiguous,
    copiesToRemove: collapsible.reduce((n, b) => n + b.removeIds.length, 0),
  };
}

export function getCopyCleanupPlan(): Promise<CopyCleanupPlan> {
  return buildPlan(prisma);
}

// Works the plan out again inside one transaction, so a copy edited since
// the page loaded is judged as it is now, then removes the extra copies.
// Each book keeps its oldest copy, so no book loses its last copy, and the
// removed copies have no cover of their own, so no
// cover file is deleted and no ISBN leaves the book.
//
// Before the plan is worked out, every copy of every book that has two or
// more "Other" copies is locked (FOR UPDATE) until the transaction ends, so
// an edit or delete of one of those copies, the kept one included, waits
// until the cleanup is done and can't change a copy between the check and
// the delete. A book is changed only when every copy the plan saw was one
// of the locked copies, so a copy added or changed to "Other" after the lock
// leaves that book alone until the next press.
export async function collapseIdenticalOtherCopies(): Promise<{ books: number; copiesRemoved: number }> {
  return prisma.$transaction(async (tx) => {
    const locked = await tx.$queryRaw<{ id: string }[]>`
      SELECT "id" FROM "PhysicalCopy"
      WHERE "bookId" IN (
        SELECT "bookId" FROM "PhysicalCopy"
        WHERE "format" = 'OTHER'
        GROUP BY "bookId"
        HAVING count(*) > 1
      )
      FOR UPDATE`;
    const lockedIds = new Set(locked.map((row) => row.id));
    const plan = await buildPlan(tx);
    const collapsible = plan.collapsible.filter((book) =>
      [book.keepId, ...book.removeIds].every((id) => lockedIds.has(id)),
    );
    let copiesRemoved = 0;
    for (const book of collapsible) {
      const { count } = await tx.physicalCopy.deleteMany({
        where: { id: { in: book.removeIds }, bookId: book.bookId },
      });
      copiesRemoved += count;
    }
    return { books: collapsible.length, copiesRemoved };
  });
}
