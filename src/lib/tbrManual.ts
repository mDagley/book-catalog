import type { TbrPriority } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { isSameListTitle, isTitleMatch } from "@/lib/matching";
import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { deleteCoverImage } from "@/lib/coverStorage";
import { parseDateOnly } from "@/lib/preorderFields";
import { prepareTags } from "@/lib/tags";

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
  // "YYYY-MM-DD", or "" (or left out) when not known.
  releaseDate?: string;
  // Genre and comma-separated themes (issue #112), optional.
  genre?: string;
  themes?: string;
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

// Sets or clears one TBR row's release date ("YYYY-MM-DD", or "" to clear).
// Returns false when there was no row with that id or the date isn't real.
export async function setTbrReleaseDateById(id: string, raw: string): Promise<boolean> {
  const releaseDate = parseDateOnly(raw, "Release date");
  if (releaseDate !== null && !(releaseDate instanceof Date)) return false;
  const { count } = await prisma.goodreadsTbrItem.updateMany({ where: { id }, data: { releaseDate } });
  return count > 0;
}

// Sets one TBR row's genre and themes (issue #112); "" clears either. They
// take the spelling already used elsewhere (see src/lib/tags.ts). Returns an
// error for tags that are too long or too many, or false-ish when the row is
// gone.
export async function setTbrTagsById(
  id: string,
  rawGenre: string,
  rawThemes: string,
): Promise<{ ok: true } | { error: string }> {
  const tags = await prepareTags(rawGenre, rawThemes);
  if ("error" in tags) return tags;
  const { count } = await prisma.goodreadsTbrItem.updateMany({
    where: { id },
    data: { genre: tags.genre, themes: tags.themes },
  });
  return count > 0 ? { ok: true } : { error: "That book is no longer on your TBR" };
}

export type AddManualTbrResult =
  | { error: string }
  // `alreadyOwnedAs` is set when the new row matched a book already in the
  // catalog: it is still saved (the fuzzy title match can be wrong, and the
  // user can always remove it), but it's marked owned, so it won't show on
  // the not-yet-owned list -- the form says so instead of silently
  // swallowing it.
  | { id: string; alreadyOwnedAs: string | null };

// Adds run one at a time. The duplicate check below and the insert after it
// are two separate queries with no unique constraint behind them (titles are
// matched after normalizeTitle, which the database can't index), so two
// submits close together -- a double tap, or a submit before the page has
// finished loading -- could both pass the check and save the same book twice.
// That is how "Yesteryear" ended up on the list twice (issue #78). An
// in-process queue is enough because the app runs as a single Node process,
// the same assumption src/lib/priceTrackingLock.ts makes, and it avoids
// holding a database transaction open across the checks.
let addQueue: Promise<unknown> = Promise.resolve();

export function addManualTbrItem(input: ManualTbrInput): Promise<AddManualTbrResult> {
  const run = addQueue.then(() => addManualTbrItemNow(input));
  // A failed add must not stop the adds queued behind it.
  addQueue = run.catch(() => undefined);
  return run;
}

async function addManualTbrItemNow(input: ManualTbrInput): Promise<AddManualTbrResult> {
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
  const releaseDate = parseDateOnly(input.releaseDate ?? "", "Release date");
  if (releaseDate !== null && !(releaseDate instanceof Date)) {
    return releaseDate;
  }
  const tags = await prepareTags(input.genre ?? "", input.themes ?? "");
  if ("error" in tags) {
    return { error: `${tags.error}.` };
  }

  // One TBR list, so no second row for a book that's already on it, whether
  // it came from Goodreads or was added here earlier. Exact checks only
  // (ISBN, or normalized title ignoring a "(Series, #1)" ending) -- a fuzzy
  // check could block a different book in the same series ("Series: Book 1"
  // vs "Series: Book 2").
  const existing = await prisma.goodreadsTbrItem.findMany({
    select: { title: true, isbn: true },
  });
  const duplicate = existing.find(
    (item) =>
      (isbn !== null && item.isbn !== null && normalizeIsbn(item.isbn) === isbn) ||
      isSameListTitle(item.title, title),
  );
  if (duplicate) {
    return { error: `"${duplicate.title}" is already on your TBR.` };
  }

  // Same rule every other TBR row is held to: owned means a catalog Book
  // with a matching title exists (see markTbrItemsOwnedByTitles).
  const books = await prisma.book.findMany({ select: { title: true }, orderBy: { id: "asc" } });
  const ownedMatch = books.find((book) => isTitleMatch(title, book.title)) ?? null;

  const created = await prisma.goodreadsTbrItem.create({
    data: {
      title,
      author,
      isbn,
      priority,
      releaseDate,
      genre: tags.genre,
      themes: tags.themes,
      source: "MANUAL",
      owned: ownedMatch !== null,
    },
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
