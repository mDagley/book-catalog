import { prisma } from "@/lib/prisma";
import type { ReadingEntry, ReadingProgress } from "@prisma/client";
import { isTitleMatch, titleMatchScore } from "@/lib/matching";
import { parseDateOnly } from "@/lib/preorderFields";
import {
  isReadingRating,
  NEEDS_RATING_VIEW,
  readingStatusTakesRating,
  READING_SOURCE_VALUES,
  READING_STATUS_VALUES,
  type ReadingListView,
  type ReadingSourceValue,
  type ReadingStatusValue,
} from "@/lib/readingTrackerFields";

// The reading tracker: books the owner read, is reading, wants to read or
// gave up on, owned or not. See the ReadingEntry model in
// prisma/schema.prisma for why an entry keeps its own title rather than
// living on a Book.
//
// Nothing here ever creates, changes or deletes a catalog Book or copy. The
// only catalog write is setting or clearing an entry's own bookId link.

export interface ReadingEntryInput {
  title: string;
  author: string;
  status: string;
  rating: string;
  source: string;
  finishedOn: string;
  notes: string;
}

interface ParsedReadingEntry {
  title: string;
  author: string | null;
  status: ReadingStatusValue;
  rating: number | null;
  source: ReadingSourceValue | null;
  finishedOn: Date | null;
  notes: string | null;
}

export function parseReadingEntryInput(
  input: ReadingEntryInput,
): ParsedReadingEntry | { error: string } {
  const title = input.title.trim();
  if (!title) return { error: "Title is required" };

  if (!(READING_STATUS_VALUES as readonly string[]).includes(input.status)) {
    return { error: "Choose a status" };
  }

  // A To Read book has no rating, so one sent with it is dropped, not
  // checked (see readingStatusTakesRating).
  const rawRating = readingStatusTakesRating(input.status) ? input.rating.trim() : "";
  let rating: number | null = null;
  if (rawRating) {
    const n = Number(rawRating);
    if (!isReadingRating(n)) {
      return { error: "Rating must be from 0.5 to 5, in half-star steps" };
    }
    rating = n;
  }

  const source = input.source.trim();
  if (source && !(READING_SOURCE_VALUES as readonly string[]).includes(source)) {
    return { error: "Choose a source from the list" };
  }

  const finishedOn = parseDateOnly(input.finishedOn, "Finished date");
  if (finishedOn !== null && !(finishedOn instanceof Date)) return finishedOn;

  return {
    title,
    author: input.author.trim() || null,
    status: input.status as ReadingStatusValue,
    rating,
    source: (source || null) as ReadingSourceValue | null,
    finishedOn,
    notes: input.notes.trim() || null,
  };
}

// Finds the catalog book a new or renamed entry should link to on its own
// (see sureCatalogBook in src/lib/readingAutoLink.ts), or null for none.
export type FindCatalogBook = (
  title: string,
  author: string | null,
) => Promise<{ id: string } | null>;

// Adds an entry. With findBook, an entry that is surely a catalog book is
// linked to it as it's saved (issue #96); `linked` says whether it was.
export async function createReadingEntry(
  input: ReadingEntryInput,
  findBook?: FindCatalogBook,
): Promise<{ id: string; linked: boolean } | { error: string }> {
  const parsed = parseReadingEntryInput(input);
  if ("error" in parsed) return parsed;
  const book = findBook ? await findBook(parsed.title, parsed.author) : null;
  const created = await prisma.readingEntry.create({
    data: { ...parsed, bookId: book?.id ?? null },
    select: { id: true },
  });
  return { id: created.id, linked: book !== null };
}

// Updates an entry. With findBook, an unlinked entry whose title or author
// changed is linked to the catalog book it now surely is (issue #96).
// Saving an unlinked entry with the same title and author never links it,
// so an entry unlinked by hand stays unlinked; its page still offers the
// matching books with a Link button. A linked entry keeps its link.
export async function updateReadingEntry(
  id: string,
  input: ReadingEntryInput,
  findBook?: FindCatalogBook,
): Promise<{ id: string; linked: boolean } | { error: string }> {
  const parsed = parseReadingEntryInput(input);
  if ("error" in parsed) return parsed;
  let bookId: string | undefined;
  if (findBook) {
    const current = await prisma.readingEntry.findUnique({
      where: { id },
      select: { title: true, author: true, bookId: true },
    });
    if (
      current &&
      current.bookId === null &&
      (current.title !== parsed.title || current.author !== parsed.author)
    ) {
      bookId = (await findBook(parsed.title, parsed.author))?.id;
    }
  }
  const { count } = await prisma.readingEntry.updateMany({ where: { id }, data: parsed });
  if (count === 0) return { error: "That book is no longer in your reading tracker" };
  let linked = false;
  if (bookId) {
    // Only while the entry is still unlinked and still has the title and
    // author the match was made for: a link made by hand meanwhile stays,
    // and an overlapping save that renamed it again isn't given this match.
    const result = await prisma.readingEntry.updateMany({
      where: { id, bookId: null, title: parsed.title, author: parsed.author },
      data: { bookId },
    });
    linked = result.count > 0;
  }
  return { id, linked };
}

export async function deleteReadingEntry(id: string): Promise<boolean> {
  const { count } = await prisma.readingEntry.deleteMany({ where: { id } });
  return count > 0;
}

export type ReadingEntryWithBook = ReadingEntry & {
  book: { id: string; title: string } | null;
  // At most one, the format updated last (issue #111).
  progress?: ReadingProgress[];
};

// Needs rating: Read books with no rating yet. Only Read; Currently
// Reading, To Read and Did Not Finish books never show there.
const NEEDS_RATING_WHERE = { status: "READ", rating: null } as const;

// One status view, the Needs rating queue, or every status, most recently
// changed first. Read books (and the Needs rating queue) come newest
// finished first instead.
export async function listReadingEntries(
  view: ReadingListView | null,
): Promise<ReadingEntryWithBook[]> {
  const where =
    view === NEEDS_RATING_VIEW
      ? NEEDS_RATING_WHERE
      : view
        ? { status: view }
        : { status: { in: [...READING_STATUS_VALUES] } };
  return prisma.readingEntry.findMany({
    where,
    orderBy:
      view === "READ" || view === NEEDS_RATING_VIEW
        ? [{ finishedOn: { sort: "desc", nulls: "last" } }, { updatedAt: "desc" }]
        : [{ updatedAt: "desc" }],
    include: {
      book: { select: { id: true, title: true } },
      // The format updated last, shown on the card (issue #111).
      progress: { orderBy: { updatedAt: "desc" }, take: 1 },
    },
  });
}

// How many entries each view holds, for the view links' counts.
export async function countReadingEntries(): Promise<Record<ReadingListView, number>> {
  const [groups, needsRating] = await Promise.all([
    prisma.readingEntry.groupBy({ by: ["status"], _count: { _all: true } }),
    prisma.readingEntry.count({ where: NEEDS_RATING_WHERE }),
  ]);
  const counts = Object.fromEntries(READING_STATUS_VALUES.map((s) => [s, 0])) as Record<
    ReadingListView,
    number
  >;
  for (const group of groups) {
    if ((READING_STATUS_VALUES as readonly string[]).includes(group.status)) {
      counts[group.status as ReadingStatusValue] = group._count._all;
    }
  }
  counts[NEEDS_RATING_VIEW] = needsRating;
  return counts;
}

export interface CatalogCandidate {
  id: string;
  title: string;
  author: string | null;
}

// One author's name as a set of lowercase words, Latin accents and
// punctuation dropped ("Jiménez, Abby" -> {abby, jimenez}). Letters of any
// script count, so "村上春樹" or "Лев Толстой" is a name too.
export function nameWords(name: string): Set<string> {
  return new Set(
    name
      .toLowerCase()
      .normalize("NFKD")
      .replace(/[\u0300-\u036f]/g, "")
      .split(/[^\p{L}\p{N}\p{M}]+/u)
      .filter(Boolean),
  );
}

// The separate people in an author field. Names are split on ";", "&",
// "and" and commas, except that a lone "Last, First" (one comma, a short
// name on each side) is one person written surname first.
export function authorNames(author: string | null): Set<string>[] {
  return authorPeople(author).map(nameWords);
}

// Words of a name that aren't initials ("Ursula K." -> 1).
function fullWords(name: string): number {
  return name.split(/\s+/).filter((w) => w.replace(/[.\s]/g, "").length > 1).length;
}

// The same split as authorNames, but each person's name as written, with a
// "Last, First" name turned round ("Jimenez, Abby" -> "Abby Jimenez",
// "Le Guin, Ursula K." -> "Ursula K. Le Guin"). Two full names around one
// comma ("Neil Gaiman, Terry Pratchett") are two people: a name is taken
// for surname-first only when one side is a single word, initials aside.
export function authorPeople(author: string | null): string[] {
  const people: string[] = [];
  for (const part of (author ?? "").split(/;|&|\band\b/i)) {
    const pieces = part.split(",").map((p) => p.trim()).filter(Boolean);
    const reversed =
      pieces.length === 2 &&
      pieces.every((p) => p.split(/\s+/).length <= 3) &&
      pieces.some((p) => fullWords(p) <= 1);
    const names = reversed ? [`${pieces[1]} ${pieces[0]}`] : pieces;
    for (const person of names) {
      if (nameWords(person).size > 0) people.push(person.replace(/\s+/g, " "));
    }
  }
  return people;
}

function isSubset(a: Set<string>, b: Set<string>): boolean {
  for (const word of a) if (!b.has(word)) return false;
  return true;
}

// Two author fields agree when they share a person: the same name in any
// word order ("Abby Jimenez" and "Jimenez, Abby"), or one written with
// more of the name ("Abby Jimenez" and "Abby L. Jimenez"). A shared first
// name alone isn't enough ("John Cheever" and "John Updike" don't agree).
// An empty author on either side never rules a book out.
export function authorsAgree(a: string | null, b: string | null): boolean {
  const namesA = authorNames(a);
  const namesB = authorNames(b);
  if (namesA.length === 0 || namesB.length === 0) return true;
  return namesA.some((nameA) =>
    namesB.some((nameB) => {
      const [smaller, larger] = nameA.size <= nameB.size ? [nameA, nameB] : [nameB, nameA];
      // A one-word name (a surname or a pen name) must match exactly.
      if (smaller.size === 1) return smaller.size === larger.size && isSubset(smaller, larger);
      return isSubset(smaller, larger);
    }),
  );
}

// Catalog books whose title matches the entry's (the same fuzzy title match
// the syncs and the duplicates page use), offered as books to link it to.
// When both sides have an author, the authors must also agree, so a common
// title by someone else isn't offered. At most five, best first.
export async function findCatalogMatches(entry: {
  title: string;
  author: string | null;
  bookId: string | null;
}): Promise<CatalogCandidate[]> {
  const books = await prisma.book.findMany({
    select: { id: true, title: true, author: true },
  });
  return books
    .filter((book) => book.id !== entry.bookId)
    .filter((book) => isTitleMatch(entry.title, book.title))
    .filter((book) => authorsAgree(entry.author, book.author))
    .map((book) => ({ book, score: titleMatchScore(entry.title, book.title) }))
    .sort((a, b) => b.score - a.score || a.book.title.localeCompare(b.book.title))
    .slice(0, 5)
    .map(({ book }) => book);
}

// Links an entry to a catalog book. Returns false when either is gone.
export async function linkReadingEntry(id: string, bookId: string): Promise<boolean> {
  const book = await prisma.book.findUnique({ where: { id: bookId }, select: { id: true } });
  if (!book) return false;
  const { count } = await prisma.readingEntry.updateMany({ where: { id }, data: { bookId } });
  return count > 0;
}

// Clears the link. The catalog book itself is left as it is.
export async function unlinkReadingEntry(id: string): Promise<boolean> {
  const { count } = await prisma.readingEntry.updateMany({
    where: { id, bookId: { not: null } },
    data: { bookId: null },
  });
  return count > 0;
}
