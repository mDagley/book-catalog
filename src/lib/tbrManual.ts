import type { TbrPriority } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isTitleMatch, normalizeTitle } from "@/lib/matching";
import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { deleteCoverImage } from "@/lib/coverStorage";

// Adding and removing TBR books in the app. New rows live in the same
// GoodreadsTbrItem table as the rows the Goodreads sync brought in before it
// was removed (Goodreads retired its shelf feeds in October 2026), marked
// source MANUAL, so the /tbr page, price tracking, cover fetching (for rows
// with an ISBN) and the ownership hooks treat both kinds the same way.

export interface ManualTbrInput {
  title: string;
  author: string;
  isbn: string;
  // "HIGH", "MEDIUM", "LOW", or "" (or left out) for not set.
  priority?: string;
}

export const TBR_PRIORITY_VALUES = ["HIGH", "MEDIUM", "LOW"] as const satisfies readonly TbrPriority[];

export const TBR_PRIORITY_LABELS: Record<TbrPriority, string> = {
  HIGH: "High",
  MEDIUM: "Medium",
  LOW: "Low",
};

// A priority from a form: the enum value, null for "" (not set), or
// undefined for anything else, which callers treat as an error.
export function parseTbrPriority(raw: string): TbrPriority | null | undefined {
  const value = raw.trim();
  if (value === "") return null;
  return (TBR_PRIORITY_VALUES as readonly string[]).includes(value)
    ? (value as TbrPriority)
    : undefined;
}

// Sets or clears one TBR row's priority. Returns false when there was no
// row with that id or the value isn't a priority.
export async function setTbrPriorityById(id: string, raw: string): Promise<boolean> {
  const priority = parseTbrPriority(raw);
  if (priority === undefined) return false;
  const { count } = await prisma.goodreadsTbrItem.updateMany({ where: { id }, data: { priority } });
  return count > 0;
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
  const priority = parseTbrPriority(input.priority ?? "");
  if (priority === undefined) {
    return { error: "Pick high, medium, low, or no priority." };
  }

  // One TBR list, so no second row for a book that's already on it, whether
  // it came from Goodreads or was added here earlier. Exact checks only
  // (ISBN, or normalized title) -- a fuzzy check could block a different
  // book in the same series ("Series: Book 1" vs "Series: Book 2").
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
    data: { title, author, isbn, priority, source: "MANUAL", owned: ownedMatch !== null },
    select: { id: true },
  });
  return { id: created.id, alreadyOwnedAs: ownedMatch?.title ?? null };
}

// Removes a book from the TBR, whether it was added here or came from
// Goodreads. With no Goodreads sync any more, the app is the only place to
// take a book off the list. Returns false when there was no row with that id.
export async function removeTbrItemById(id: string): Promise<boolean> {
  const item = await prisma.goodreadsTbrItem.findUnique({
    where: { id },
    select: { coverImagePath: true },
  });
  if (!item) return false;

  const { count } = await prisma.goodreadsTbrItem.deleteMany({ where: { id } });
  if (count === 0) return false;
  if (item.coverImagePath) {
    await deleteCoverImage(item.coverImagePath);
  }
  return true;
}
