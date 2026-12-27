import { sortSeriesMembers } from "@/lib/series";

// Where the owner stands in each series in the catalog (issue #105): the
// books in reading order, how many are read, what's next and which books
// were passed over.
//
// Deliberately Prisma-free, like src/lib/series.ts, so every rule here is a
// pure function with its own tests. src/app/series/page.tsx loads the books
// and hands them in.
//
// Only catalog books count: series name and number live on Book (parsed from
// Goodreads titles, read from Audiobookshelf, or set by hand on a book's
// edit page). Reading tracker entries that aren't linked to a catalog book
// have no series field, so they can't be placed in a series. The catalog may
// not hold every book of a series, so "3 of 5 read" means 3 of the 5 books
// of it in the catalog.

type ReadStatusValue = "TO_READ" | "READING" | "READ" | "DID_NOT_FINISH" | "ON_HOLD";

// Where one book of a series stands. "unread" covers To Read and no status.
export type SeriesBookState = "read" | "reading" | "on_hold" | "dnf" | "unread";

export const SERIES_BOOK_STATE_LABELS: Record<SeriesBookState, string> = {
  read: "Read",
  reading: "Reading",
  on_hold: "On hold",
  dnf: "Did not finish",
  unread: "Not read",
};

export interface SeriesBookInput {
  id: string;
  title: string;
  author: string | null;
  seriesName: string | null;
  seriesPosition: number | null;
  readStatus: ReadStatusValue | null;
  rating: number | null;
  // Reading tracker entries linked to this book.
  readingEntries: { status: ReadStatusValue; rating: number | null }[];
}

export interface SeriesBook {
  id: string;
  title: string;
  author: string | null;
  seriesPosition: number | null;
  state: SeriesBookState;
  rating: number | null;
  // Unread, numbered, and earlier in the series than a book the owner has
  // read, is reading, paused or gave up on.
  skipped: boolean;
  // The next unread book after the furthest one the owner got to.
  isNext: boolean;
  // The book or a linked entry says Reading, including a reread of a book
  // that already counts as read.
  readingNow: boolean;
}

// in_progress: started and still has unread books, or a book being read
// (a reread included).
// not_started: no book read, being read, paused or given up on.
// finished: every book is read or given up on, so nothing is left to read.
export type SeriesStage = "in_progress" | "not_started" | "finished";

export interface SeriesProgress {
  // Lower-case trimmed name, the grouping key.
  key: string;
  // Anchor id on /series, also used by the book page's link.
  slug: string;
  name: string;
  books: SeriesBook[];
  total: number;
  read: number;
  // Books being read right now, rereads included, in series order.
  current: SeriesBook[];
  next: SeriesBook | null;
  skipped: SeriesBook[];
  // Average of the ratings the series' books have, null when none do.
  averageRating: number | null;
  ratedCount: number;
  stage: SeriesStage;
  // True when no book of the series has a number, so order is by title and
  // nothing can count as skipped.
  unnumbered: boolean;
}

// The book's own read status, or a linked reading tracker entry, whichever is
// furthest along: a book counts as read when either says Read. The tracker
// keeps its own status and never changes the book's (see ReadingEntry in
// prisma/schema.prisma), so both are checked here.
export function seriesBookState(
  readStatus: ReadStatusValue | null,
  entryStatuses: ReadStatusValue[],
): SeriesBookState {
  const all = [readStatus, ...entryStatuses];
  if (all.includes("READ")) return "read";
  if (all.includes("READING")) return "reading";
  if (all.includes("ON_HOLD")) return "on_hold";
  if (all.includes("DID_NOT_FINISH")) return "dnf";
  return "unread";
}

// The book's own rating, else the first rated linked tracker entry's. The
// caller passes entries newest first (see src/app/series/page.tsx).
export function seriesBookRating(input: Pick<SeriesBookInput, "rating" | "readingEntries">): number | null {
  if (input.rating !== null) return input.rating;
  const rated = input.readingEntries.find((e) => e.rating !== null);
  return rated ? rated.rating : null;
}

export function seriesKey(name: string): string {
  return name.trim().toLowerCase();
}

// Anchor id for a series on /series, also built by the book page's link.
// Readable letters and digits, then a short hash of the whole grouping key,
// so two names that differ only in punctuation ("Wings & Fire", "Wings Fire")
// still get different ids and every link opens its own series.
export function seriesSlug(name: string): string {
  const key = seriesKey(name);
  const readable = key
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return `series-${readable || "untitled"}-${hashKey(key)}`;
}

// FNV-1a, 32 bits, as 8 hex digits: stable across runs and machines.
function hashKey(key: string): string {
  let hash = 0x811c9dc5;
  for (const char of key) {
    hash ^= char.codePointAt(0)!;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, "0");
}

// Books the owner has got to: read, reading, paused or given up on.
function isTouched(state: SeriesBookState): boolean {
  return state !== "unread";
}

// Works out one series from its books (already known to share a series).
export function buildSeriesProgress(name: string, inputs: SeriesBookInput[]): SeriesProgress {
  const ordered = sortSeriesMembers(
    inputs.map((input) => ({
      id: input.id,
      title: input.title,
      author: input.author,
      seriesPosition: input.seriesPosition,
      state: seriesBookState(
        input.readStatus,
        input.readingEntries.map((e) => e.status),
      ),
      rating: seriesBookRating(input),
      readingNow: [input.readStatus, ...input.readingEntries.map((e) => e.status)].includes("READING"),
    })),
  );

  // The highest number the owner got to. Un-numbered books sort last, so
  // they never make earlier books count as skipped. Positions are compared
  // as numbers, so two books sharing a number (two editions of #1, say)
  // never count one as before the other.
  let furthest = Number.NEGATIVE_INFINITY;
  for (const book of ordered) {
    if (book.seriesPosition !== null && isTouched(book.state)) {
      furthest = Math.max(furthest, book.seriesPosition);
    }
  }

  // The first unread book numbered past that point, or un-numbered.
  const nextIndex = ordered.findIndex(
    (book) => book.state === "unread" && (book.seriesPosition === null || book.seriesPosition > furthest),
  );

  const books: SeriesBook[] = ordered.map((book, index) => ({
    ...book,
    skipped: book.state === "unread" && book.seriesPosition !== null && book.seriesPosition < furthest,
    isNext: index === nextIndex,
  }));

  const read = books.filter((b) => b.state === "read").length;
  const ratings = books.map((b) => b.rating).filter((r): r is number => r !== null);
  const averageRating =
    ratings.length > 0 ? Math.round((ratings.reduce((sum, r) => sum + r, 0) / ratings.length) * 10) / 10 : null;

  const anyTouched = books.some((b) => isTouched(b.state));
  const allDone = books.every((b) => (b.state === "read" || b.state === "dnf") && !b.readingNow);
  const stage: SeriesStage = !anyTouched ? "not_started" : allDone ? "finished" : "in_progress";

  return {
    key: seriesKey(name),
    slug: seriesSlug(name),
    name,
    books,
    total: books.length,
    read,
    current: books.filter((b) => b.readingNow),
    next: nextIndex === -1 ? null : books[nextIndex],
    skipped: books.filter((b) => b.skipped),
    averageRating,
    ratedCount: ratings.length,
    stage,
    unnumbered: books.every((b) => b.seriesPosition === null),
  };
}

// Groups catalog books into series by name, ignoring case and spaces at the
// ends (like /stats), and works out each one. Books with no series name are
// left out. The shown name is the spelling most of the series' books use,
// ties going to the first alphabetically.
export function groupSeries(inputs: SeriesBookInput[]): SeriesProgress[] {
  const groups = new Map<string, SeriesBookInput[]>();
  for (const input of inputs) {
    const name = input.seriesName?.trim();
    if (!name) continue;
    const key = seriesKey(name);
    const group = groups.get(key);
    if (group) group.push(input);
    else groups.set(key, [input]);
  }

  const series: SeriesProgress[] = [];
  for (const group of groups.values()) {
    const spellings = new Map<string, number>();
    for (const input of group) {
      const name = input.seriesName!.trim();
      spellings.set(name, (spellings.get(name) ?? 0) + 1);
    }
    const [name] = [...spellings.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0];
    series.push(buildSeriesProgress(name, group));
  }
  return series.sort((a, b) => a.name.localeCompare(b.name) || a.key.localeCompare(b.key));
}
