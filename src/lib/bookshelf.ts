import type { ReadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { stringField } from "@/lib/formData";
import { seriesKey } from "@/lib/seriesProgress";
import { authorPeople } from "@/lib/readingTracker";
import { lastNameFirst } from "@/lib/tbrGap";

// The decoratable bookshelf view (/bookshelf, issue #107): every catalog
// book as a spine on a cozy shelf, with decor the owner can swap whenever
// the mood strikes. Purely cosmetic: nothing here changes a book. The decor
// choices live in one BookshelfDecor row (see prisma/schema.prisma), saved
// by hand from the page, so the shelf looks the same on every device.

// ---------- Decor pieces ----------

export type DecorKind = "plant" | "candle" | "treasure";

export interface DecorPiece {
  id: string;
  label: string;
  kind: DecorKind;
}

// The order here is the order of the Decorate form's dropdowns. Each id has
// a drawing in src/components/BookshelfDecorArt.tsx.
export const DECOR_PIECES: readonly DecorPiece[] = [
  { id: "fern", label: "Potted fern", kind: "plant" },
  { id: "succulent", label: "Little succulent", kind: "plant" },
  { id: "cactus", label: "Cactus with a flower", kind: "plant" },
  { id: "sakura-vase", label: "Sakura branch in a vase", kind: "plant" },
  { id: "pillar-candle", label: "Pillar candle", kind: "candle" },
  { id: "tea-lights", label: "Three tea lights", kind: "candle" },
  { id: "lantern", label: "Paper lantern", kind: "candle" },
  { id: "panda", label: "Panda figurine", kind: "treasure" },
  { id: "cat", label: "Sleeping cat figurine", kind: "treasure" },
  { id: "crystal", label: "Crystal cluster", kind: "treasure" },
  { id: "teacup", label: "Cup of tea", kind: "treasure" },
  { id: "snow-globe", label: "Snow globe", kind: "treasure" },
];

export const DECOR_KIND_LABELS: Record<DecorKind, string> = {
  plant: "Plants",
  candle: "Candles",
  treasure: "Treasures",
};

const PIECE_BY_ID = new Map(DECOR_PIECES.map((piece) => [piece.id, piece]));

export function decorPiece(id: string): DecorPiece | null {
  return PIECE_BY_ID.get(id) ?? null;
}

// ---------- Shelf finishes ----------

export interface ShelfFinish {
  id: string;
  label: string;
}

// The colors of the shelf itself. The colors are in globals.css
// (.bookshelf-<id>).
export const SHELF_FINISHES: readonly ShelfFinish[] = [
  { id: "honey", label: "Honey wood" },
  { id: "white", label: "White painted" },
  { id: "aqua", label: "Aqua painted" },
  { id: "pink", label: "Sakura pink painted" },
];

export const DEFAULT_FINISH = "honey";

export function isShelfFinish(id: string): boolean {
  return SHELF_FINISHES.some((finish) => finish.id === id);
}

// ---------- Decor spots ----------

// A decor spot sits before every BOOKS_PER_SPOT-th book on the page: spot 1
// before the first book, spot 2 after book 10, and so on. A page holds
// SPOT_COUNT * BOOKS_PER_SPOT books, so every spot has a place on a full page.
export const SPOT_COUNT = 12;
export const BOOKS_PER_SPOT = 10;
export const BOOKS_PER_PAGE = SPOT_COUNT * BOOKS_PER_SPOT;

// What a shelf looks like before the owner has decorated it.
export const DEFAULT_SPOTS: readonly string[] = [
  "fern",
  "",
  "pillar-candle",
  "panda",
  "",
  "succulent",
  "teacup",
  "",
  "sakura-vase",
  "tea-lights",
  "cat",
  "crystal",
];

export interface BookshelfDecorSettings {
  finish: string;
  // Exactly SPOT_COUNT entries, each a decor piece id or "" for empty.
  spots: string[];
}

export const DEFAULT_DECOR: BookshelfDecorSettings = {
  finish: DEFAULT_FINISH,
  spots: [...DEFAULT_SPOTS],
};

// Exactly SPOT_COUNT spots, with anything that isn't a known piece id left
// empty. Shorter lists are padded with empty spots, longer ones cut.
export function normalizeSpots(raw: readonly unknown[]): string[] {
  return Array.from({ length: SPOT_COUNT }, (_, i) => {
    const value = raw[i];
    return typeof value === "string" && PIECE_BY_ID.has(value) ? value : "";
  });
}

export function normalizeDecor(raw: { finish?: unknown; spots?: readonly unknown[] }): BookshelfDecorSettings {
  const finish = typeof raw.finish === "string" && isShelfFinish(raw.finish) ? raw.finish : DEFAULT_FINISH;
  return { finish, spots: normalizeSpots(raw.spots ?? []) };
}

export function spotFieldName(index: number): string {
  return `spot${index + 1}`;
}

// Reads the Decorate form: a "finish" radio group and one "spotN" dropdown
// per spot. Unknown values are dropped rather than saved.
export function parseDecorForm(formData: FormData): BookshelfDecorSettings {
  return normalizeDecor({
    finish: stringField(formData, "finish"),
    spots: Array.from({ length: SPOT_COUNT }, (_, i) => stringField(formData, spotFieldName(i))),
  });
}

// Where spot `index` (0-based) sits, in the words the Decorate form uses.
export function spotLabel(index: number): string {
  return index === 0
    ? "Spot 1, before the first book"
    : `Spot ${index + 1}, after book ${index * BOOKS_PER_SPOT}`;
}

// A fresh random arrangement for the Shuffle button: every piece at most
// once, about two in three spots filled and spot 1 always filled. `random`
// is injectable for tests.
export function shuffledDecor(finish: string, random: () => number = Math.random): BookshelfDecorSettings {
  const pool = DECOR_PIECES.map((piece) => piece.id);
  for (let i = pool.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let next = 0;
  const spots: string[] = Array.from({ length: SPOT_COUNT }, () =>
    random() < 2 / 3 ? (pool[next++] ?? "") : "",
  );
  // Spot 1 is the only spot a short shelf (fewer than BOOKS_PER_SPOT books)
  // shows, so it always gets a piece: one the shuffle hasn't used yet.
  if (!spots[0]) spots[0] = pool[next] ?? pool[0];
  return normalizeDecor({ finish, spots });
}

export async function getBookshelfDecor(): Promise<BookshelfDecorSettings> {
  const row = await prisma.bookshelfDecor.findUnique({ where: { id: "main" } });
  return row ? normalizeDecor(row) : { ...DEFAULT_DECOR, spots: [...DEFAULT_DECOR.spots] };
}

export async function saveBookshelfDecor(input: BookshelfDecorSettings): Promise<BookshelfDecorSettings> {
  const decor = normalizeDecor(input);
  await prisma.bookshelfDecor.upsert({
    where: { id: "main" },
    create: { id: "main", finish: decor.finish, spots: decor.spots },
    update: { finish: decor.finish, spots: decor.spots },
  });
  return decor;
}

// ---------- Which books, in what order ----------

export type ShelfShow = "all" | "reading" | "read" | "unread" | "favorites";
export type ShelfSort = "author" | "title" | "added";

export const SHELF_SHOW_OPTIONS: { value: ShelfShow; label: string }[] = [
  { value: "all", label: "All books" },
  { value: "reading", label: "Reading now" },
  { value: "read", label: "Read" },
  { value: "unread", label: "Not read yet" },
  { value: "favorites", label: "Favorites (4½ stars and up)" },
];

export const SHELF_SORT_OPTIONS: { value: ShelfSort; label: string }[] = [
  { value: "author", label: "Author" },
  { value: "title", label: "Title" },
  { value: "added", label: "Newest added first" },
];

export function parseShelfShow(value: string | string[] | undefined): ShelfShow {
  const v = Array.isArray(value) ? value[0] : value;
  return SHELF_SHOW_OPTIONS.some((o) => o.value === v) ? (v as ShelfShow) : "all";
}

export function parseShelfSort(value: string | string[] | undefined): ShelfSort {
  const v = Array.isArray(value) ? value[0] : value;
  return SHELF_SORT_OPTIONS.some((o) => o.value === v) ? (v as ShelfSort) : "author";
}

export function parseShelfPage(value: string | string[] | undefined): number {
  const v = Array.isArray(value) ? value[0] : value;
  const n = Number.parseInt(v ?? "", 10);
  return Number.isFinite(n) && n > 0 ? n : 1;
}

// A favorite is rated 4.5 stars or more, like the reading tracker's half
// stars.
export const FAVORITE_RATING = 4.5;

export function showWhere(show: ShelfShow) {
  switch (show) {
    case "reading":
      return { readStatus: "READING" as ReadStatus };
    case "read":
      return { readStatus: "READ" as ReadStatus };
    case "unread":
      return { OR: [{ readStatus: null }, { readStatus: "TO_READ" as ReadStatus }] };
    case "favorites":
      return { rating: { gte: FAVORITE_RATING } };
    default:
      return {};
  }
}

// The first author's name, last name first, lower case: "Mary Shelley" ->
// "shelley mary", so a shelf sorted by author groups each author's books by
// last name, the way a real bookshelf is arranged. Equivalent ways of
// writing a name get the same key: "Le Guin, Ursula K." and "Ursula K. Le
// Guin" (people split as in the reading tracker), "John Smith, Jr." and
// "John Smith Jr." (suffixes and particles as on /tbr), and co-authors
// joined by "&", "and", ";" or a comma. Books with no author go last.
const SUFFIX_AFTER_COMMA =
  /,\s*(?=(?:jr|sr|ii|iii|iv|v|ph\.?\s?d|md|esq)\.?\s*(?:[,;&]|\band\b|$))/gi;

export function authorSortKey(author: string | null): string {
  const first = authorPeople((author ?? "").replace(SUFFIX_AFTER_COMMA, " "))[0];
  if (!first) return "\uffff";
  return lastNameFirst(first).toLowerCase();
}

// Titles sort without a leading "The", "A" or "An", like a library.
export function titleSortKey(title: string): string {
  return title
    .trim()
    .replace(/^(the|a|an)\s+/i, "")
    .toLowerCase();
}

export interface ShelfBook {
  id: string;
  title: string;
  author: string | null;
  readStatus: ReadStatus | null;
  rating: number | null;
  seriesName: string | null;
  seriesPosition: number | null;
  createdAt: Date;
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function sortShelfBooks<T extends ShelfBook>(books: readonly T[], sort: ShelfSort): T[] {
  // Each key is worked out once per book, not on every comparison: the
  // whole catalog is sorted before a shelf page is cut from it.
  const keyed = books.map((book) => ({
    book,
    title: titleSortKey(book.title),
    author: sort === "author" ? authorSortKey(book.author) : "",
    // The same grouping key as /series, so "Wings of Fire" and "wings of
    // fire " stand together, in order.
    series: sort === "author" && book.seriesName ? seriesKey(book.seriesName) : "",
  }));
  type Keyed = (typeof keyed)[number];
  const byTitle = (a: Keyed, b: Keyed) => collator.compare(a.title, b.title) || a.book.id.localeCompare(b.book.id);
  keyed.sort((a, b) => {
    if (sort === "added") return b.book.createdAt.getTime() - a.book.createdAt.getTime() || byTitle(a, b);
    if (sort === "title") return byTitle(a, b);
    // Author, then each series in order, then title: a series stands
    // together on the shelf like it would at home.
    const byAuthor = collator.compare(a.author, b.author);
    if (byAuthor) return byAuthor;
    const bySeries =
      collator.compare(a.series, b.series) || (a.series < b.series ? -1 : a.series > b.series ? 1 : 0);
    if (bySeries) return bySeries;
    if (a.series) {
      const posA = a.book.seriesPosition ?? Number.POSITIVE_INFINITY;
      const posB = b.book.seriesPosition ?? Number.POSITIVE_INFINITY;
      if (posA !== posB) return posA < posB ? -1 : 1;
    }
    return byTitle(a, b);
  });
  return keyed.map((entry) => entry.book);
}

// ---------- Laying out the shelf ----------

export type ShelfItem<T> =
  | { kind: "book"; book: T }
  | { kind: "decor"; spot: number; piece: DecorPiece };

// The page's books with the decor spots slotted in: spot i sits before book
// i * BOOKS_PER_SPOT. A spot whose place is past the last book sits at the
// end only if it's the first such spot, so a short shelf (say, three books
// being read now) gets one piece after its books rather than a pile of them.
export function layOutShelf<T>(books: readonly T[], spots: readonly string[]): ShelfItem<T>[] {
  const items: ShelfItem<T>[] = [];
  const decorAt = (spot: number) => {
    const piece = decorPiece(spots[spot] ?? "");
    if (piece) items.push({ kind: "decor", spot, piece });
  };
  books.forEach((book, i) => {
    if (i % BOOKS_PER_SPOT === 0) decorAt(i / BOOKS_PER_SPOT);
    items.push({ kind: "book", book });
  });
  if (books.length > 0 && books.length % BOOKS_PER_SPOT === 0) {
    const endSpot = books.length / BOOKS_PER_SPOT;
    if (endSpot < SPOT_COUNT) decorAt(endSpot);
  }
  return items;
}

// ---------- How each spine looks ----------

export type SpineTone = "aqua" | "pink" | "lavender" | "butter" | "mint" | "peach" | "sky" | "cream";
export type SpinePattern = "plain" | "band" | "dots" | "stripes";

export const SPINE_TONES: readonly SpineTone[] = [
  "aqua",
  "pink",
  "lavender",
  "butter",
  "mint",
  "peach",
  "sky",
  "cream",
];
const SPINE_PATTERNS: readonly SpinePattern[] = ["plain", "band", "dots", "stripes"];

export interface SpineLook {
  tone: SpineTone;
  pattern: SpinePattern;
  // Percent of the shelf's height.
  heightPercent: number;
  // Pixels.
  width: number;
}

// A small, stable string hash (FNV-1a), so a book keeps its look from visit
// to visit without anything being saved.
export function hashString(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

export function spineLook(book: { id: string; title: string }): SpineLook {
  const hash = hashString(book.id);
  const tone = SPINE_TONES[hash % SPINE_TONES.length];
  const pattern = SPINE_PATTERNS[(hash >>> 4) % SPINE_PATTERNS.length];
  const heightPercent = 74 + ((hash >>> 8) % 27); // 74 to 100
  // Longer titles get a slightly thicker spine so more of the title fits.
  const width = Math.min(46, 28 + Math.floor(book.title.length / 6) + ((hash >>> 16) % 5));
  return { tone, pattern, heightPercent, width };
}

// How a spine reads to a screen reader or an agent: the title and author,
// plus "reading now" for a book being read.
export function spineLabel(book: Pick<ShelfBook, "title" | "author" | "readStatus">): string {
  const by = book.author ? ` by ${book.author}` : "";
  const reading = book.readStatus === "READING" ? ", reading now" : "";
  return `${book.title}${by}${reading}`;
}

// The href for a shelf view, keeping show/sort/page and dropping defaults.
export function shelfHref(params: {
  show?: ShelfShow;
  sort?: ShelfSort;
  page?: number;
  saved?: string;
}): string {
  const search = new URLSearchParams();
  if (params.show && params.show !== "all") search.set("show", params.show);
  if (params.sort && params.sort !== "author") search.set("sort", params.sort);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  if (params.saved) search.set("saved", params.saved);
  const query = search.toString();
  return query ? `/bookshelf?${query}` : "/bookshelf";
}
