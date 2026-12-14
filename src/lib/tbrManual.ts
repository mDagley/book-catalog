import { prisma } from "@/lib/prisma";
import { isTitleMatch, normalizeTitle } from "@/lib/matching";
import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { deleteCoverImage } from "@/lib/coverStorage";

// Adding a book to the TBR straight from the app, for books still to buy
// that aren't on the Goodreads "to-read" shelf. These rows live in the same
// GoodreadsTbrItem table as the shelf rows, marked source MANUAL, so the
// /tbr page, price tracking, cover fetching (for rows with an ISBN) and the
// ownership hooks all treat them exactly like Goodreads rows -- the only
// difference is that the Goodreads sync never deletes them (see
// reconcileTbrItems in goodreadsSync.ts).

export interface ManualTbrInput {
  title: string;
  author: string;
  isbn: string;
}

export type AddManualTbrResult =
  | { error: string }
  // `alreadyOwnedAs` is set when the new row matched a book already in the
  // catalog: it is still saved (the fuzzy title match can be wrong, and the
  // user can always remove it), but it's marked owned, so it won't show on
  // the not-yet-owned list -- the form says so instead of silently
  // swallowing it.
  | { id: string; alreadyOwnedAs: string | null };

export async function addManualTbrItem(input: ManualTbrInput): Promise<AddManualTbrResult> {
  const title = input.title.trim();
  const author = input.author.trim() || null;
  const rawIsbn = input.isbn.trim();

  if (!title) {
    return { error: "Title is required." };
  }
  if (rawIsbn && !isValidIsbn(rawIsbn)) {
    return { error: "That ISBN doesn't look right. Check it, or leave it blank." };
  }
  const isbn = rawIsbn ? normalizeIsbn(rawIsbn) : null;

  // One TBR list, so no second row for a book that's already on it, whether
  // it came from Goodreads or was added here earlier. Exact checks only
  // (ISBN, or normalized title) -- a fuzzy check could block a different
  // book in the same series (the colon-prefix collision documented in
  // goodreadsSync.ts).
  const normalized = normalizeTitle(title);
  const existing = await prisma.goodreadsTbrItem.findMany({
    select: { title: true, isbn: true },
  });
  const duplicate = existing.find(
    (item) =>
      (isbn !== null && item.isbn !== null && normalizeIsbn(item.isbn) === isbn) ||
      normalizeTitle(item.title) === normalized,
  );
  if (duplicate) {
    return { error: `"${duplicate.title}" is already on your TBR.` };
  }

  // Same rule every other TBR row is held to: owned means a catalog Book
  // with a matching title exists (see markTbrItemsOwnedByTitles).
  const books = await prisma.book.findMany({ select: { title: true }, orderBy: { id: "asc" } });
  const ownedMatch = books.find((book) => isTitleMatch(title, book.title)) ?? null;

  const created = await prisma.goodreadsTbrItem.create({
    data: { title, author, isbn, source: "MANUAL", owned: ownedMatch !== null },
    select: { id: true },
  });
  return { id: created.id, alreadyOwnedAs: ownedMatch?.title ?? null };
}

// Removes a book that was added in the app. Goodreads rows are refused: the
// next sync would just bring them back, so those are removed on Goodreads.
// Returns false when there was no manual row with that id.
export async function removeManualTbrItem(id: string): Promise<boolean> {
  const item = await prisma.goodreadsTbrItem.findUnique({
    where: { id },
    select: { source: true, coverImagePath: true },
  });
  if (!item || item.source !== "MANUAL") return false;

  // Scoped to MANUAL in the delete itself too, so a sync that adopted this
  // row between the read above and here (making it a Goodreads row) is not
  // deleted out from under Goodreads.
  const { count } = await prisma.goodreadsTbrItem.deleteMany({
    where: { id, source: "MANUAL" },
  });
  if (count === 0) return false;
  if (item.coverImagePath) {
    await deleteCoverImage(item.coverImagePath);
  }
  return true;
}
