import { categoryLabel, categoryOrder, NO_CATEGORY_LABEL, parseCategory } from "@/lib/categoryRules";
import type { Format, ReadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { stringField } from "@/lib/formData";
import { seriesKey } from "@/lib/seriesProgress";
import { authorPeople } from "@/lib/readingTracker";
import { lastNameFirst } from "@/lib/tbrGap";
import { tagKey } from "@/lib/tagFields";

// The decoratable bookshelf view (/bookshelf, issue #107 and its follow-up):
// every catalog book on a cozy shelf, in sections with label plaques, some
// lying flat in little stacks, with decor scattered between them. Purely
// cosmetic: nothing here changes a book. The look (finish, backdrop, how
// much decor, which built-in pieces, the arrangement's seed) lives in one
// BookshelfDecor row and the owner's own decor pictures in DecorAsset rows
// (see prisma/schema.prisma), so the shelf looks the same on every device.

// ---------- Decor pieces ----------

export type DecorKind = "plant" | "candle" | "treasure";

export interface DecorPiece {
  id: string;
  label: string;
  kind: DecorKind;
  // Theme, genre or vibe words, lower case. The shuffle puts a piece in the
  // shelf sections whose books' genres or themes match one of them (see
  // decorTagMatches), so the crystal lands among the fantasy books.
  tags: readonly string[];
}

// The built-in set. Each id has a drawing in
// src/components/BookshelfDecorArt.tsx. The owner's own pieces (uploaded
// pictures) are DecorAsset rows; see src/lib/decorAssets.ts.
export const DECOR_PIECES: readonly DecorPiece[] = [
  { id: "fern", label: "Potted fern", kind: "plant", tags: ["botanical", "cozy", "nature"] },
  { id: "succulent", label: "Little succulent", kind: "plant", tags: ["botanical", "cute", "desert"] },
  { id: "cactus", label: "Cactus with a flower", kind: "plant", tags: ["botanical", "desert", "western"] },
  { id: "sakura-vase", label: "Sakura branch in a vase", kind: "plant", tags: ["botanical", "romance", "spring", "japan"] },
  { id: "pillar-candle", label: "Pillar candle", kind: "candle", tags: ["cozy", "witchy", "gothic"] },
  { id: "tea-lights", label: "Three tea lights", kind: "candle", tags: ["cozy", "romance"] },
  { id: "lantern", label: "Paper lantern", kind: "candle", tags: ["fantasy", "japan", "cozy"] },
  { id: "panda", label: "Panda figurine", kind: "treasure", tags: ["cute", "japan", "manga"] },
  { id: "cat", label: "Sleeping cat figurine", kind: "treasure", tags: ["cozy", "cute", "mystery"] },
  { id: "crystal", label: "Crystal cluster", kind: "treasure", tags: ["fantasy", "magic", "witchy"] },
  { id: "teacup", label: "Cup of tea", kind: "treasure", tags: ["cozy", "mystery", "historical"] },
  { id: "snow-globe", label: "Snow globe", kind: "treasure", tags: ["winter", "holiday", "cozy"] },
];

const PIECE_BY_ID = new Map(DECOR_PIECES.map((piece) => [piece.id, piece]));

export function decorPiece(id: string): DecorPiece | null {
  return PIECE_BY_ID.get(id) ?? null;
}

// One piece the shelf can show: a built-in drawing or one of the owner's own
// pictures.
export interface ShelfDecor {
  // The built-in piece's id ("fern"), or "custom:<DecorAsset id>".
  id: string;
  label: string;
  tags: readonly string[];
  // The stored picture's file name (served from /api/decor/<file>), or null
  // for a built-in drawing.
  image: string | null;
  // How big the owner's own picture stands (issue #148 follow-up); built-in
  // drawings have one size.
  size?: "small" | "medium" | "large";
}

export function builtInDecor(piece: DecorPiece): ShelfDecor {
  return { id: piece.id, label: piece.label, tags: piece.tags, image: null };
}

// ---------- Shelf finishes, backdrop and how much decor ----------

export interface ShelfFinish {
  id: string;
  label: string;
}

// The colors of the shelf itself. The colors are in globals.css
// (.bookshelf-<id>). Walnut, birch and pastel floral are the BookZen-style
// finishes from issue #107's design notes.
export const SHELF_FINISHES: readonly ShelfFinish[] = [
  { id: "honey", label: "Honey wood" },
  { id: "walnut", label: "Dark walnut wood" },
  { id: "birch", label: "Light birch wood" },
  { id: "floral", label: "Pastel floral boards" },
  { id: "white", label: "White painted" },
  { id: "aqua", label: "Aqua painted" },
  { id: "pink", label: "Sakura pink painted" },
];

export const DEFAULT_FINISH = "honey";

export function isShelfFinish(id: string): boolean {
  return SHELF_FINISHES.some((finish) => finish.id === id);
}

export type ShelfBackdrop = "light" | "dark";

export const BACKDROP_OPTIONS: { value: ShelfBackdrop; label: string }[] = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark (covers and decor stand out)" },
];

export type DecorDensity = "none" | "few" | "some" | "lots";

// About how many books stand between decor pieces. "some" (one piece every
// handful of books) matches the BookZen shelf in issue #107.
export const DENSITY_OPTIONS: { value: DecorDensity; label: string; booksPerPiece: number }[] = [
  { value: "none", label: "No decor", booksPerPiece: 0 },
  { value: "few", label: "A little (about one piece per 12 books)", booksPerPiece: 12 },
  { value: "some", label: "Some (about one piece per 7 books)", booksPerPiece: 7 },
  { value: "lots", label: "Lots (about one piece per 4 books)", booksPerPiece: 4 },
];

function booksPerPiece(density: DecorDensity): number {
  return DENSITY_OPTIONS.find((o) => o.value === density)?.booksPerPiece ?? 0;
}

export interface BookshelfDecorSettings {
  finish: string;
  backdrop: ShelfBackdrop;
  density: DecorDensity;
  // A label plaque at the start of each shelf section.
  labels: boolean;
  // A few books lying flat in a small stack in each longer section.
  stacks: boolean;
  // Built-in piece ids the owner took off the shelf. The owner's own pieces
  // carry their own onShelf flag instead.
  hiddenPieces: string[];
  // Picks the random arrangement, so the shelf looks the same on every visit
  // until Shuffle saves a new one.
  seed: number;
}

export const DEFAULT_DECOR: BookshelfDecorSettings = {
  finish: DEFAULT_FINISH,
  backdrop: "light",
  density: "some",
  labels: true,
  stacks: true,
  hiddenPieces: [],
  seed: 1,
};

const MAX_SEED = 2_147_483_647;

function isSeed(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1 && value <= MAX_SEED;
}

export function normalizeDecor(raw: {
  finish?: unknown;
  backdrop?: unknown;
  density?: unknown;
  labels?: unknown;
  stacks?: unknown;
  hiddenPieces?: readonly unknown[];
  seed?: unknown;
}): BookshelfDecorSettings {
  const finish = typeof raw.finish === "string" && isShelfFinish(raw.finish) ? raw.finish : DEFAULT_FINISH;
  const backdrop = BACKDROP_OPTIONS.some((o) => o.value === raw.backdrop)
    ? (raw.backdrop as ShelfBackdrop)
    : DEFAULT_DECOR.backdrop;
  const density = DENSITY_OPTIONS.some((o) => o.value === raw.density)
    ? (raw.density as DecorDensity)
    : DEFAULT_DECOR.density;
  const hiddenPieces = [
    ...new Set(
      (raw.hiddenPieces ?? []).filter((id): id is string => typeof id === "string" && PIECE_BY_ID.has(id)),
    ),
  ];
  return {
    finish,
    backdrop,
    density,
    labels: typeof raw.labels === "boolean" ? raw.labels : DEFAULT_DECOR.labels,
    stacks: typeof raw.stacks === "boolean" ? raw.stacks : DEFAULT_DECOR.stacks,
    hiddenPieces,
    seed: isSeed(raw.seed) ? raw.seed : DEFAULT_DECOR.seed,
  };
}

// Reads the Decorate form: finish, backdrop and density radio groups and the
// labels and stacks checkboxes. Which pieces are on the shelf and the
// arrangement's seed aren't on that form, so they are kept from `current`.
export function parseDecorForm(formData: FormData, current: BookshelfDecorSettings): BookshelfDecorSettings {
  return normalizeDecor({
    ...current,
    finish: stringField(formData, "finish"),
    backdrop: stringField(formData, "backdrop"),
    density: stringField(formData, "density"),
    labels: stringField(formData, "labels") === "on",
    stacks: stringField(formData, "stacks") === "on",
  });
}

// A new arrangement for the Shuffle button, different from the current one.
// `random` is injectable for tests.
export function newSeed(current: number, random: () => number = Math.random): number {
  const seed = 1 + Math.floor(random() * (MAX_SEED - 1));
  return seed === current ? (seed % (MAX_SEED - 1)) + 1 : seed;
}

export async function getBookshelfDecor(): Promise<BookshelfDecorSettings> {
  const row = await prisma.bookshelfDecor.findUnique({ where: { id: "main" } });
  return row ? normalizeDecor(row) : { ...DEFAULT_DECOR, hiddenPieces: [] };
}

type DecorPatch = Partial<Omit<BookshelfDecorSettings, "hiddenPieces">>;

// Saves only the given settings, cleaned, leaving the rest of the row as it
// is. Each Decorate button changes just its own settings this way, so two
// saves at once (say, Shuffle while a piece is being taken off in the
// collection) can't put back each other's old values.
// Makes the one settings row if it isn't there yet. ON CONFLICT DO NOTHING,
// so saves arriving together never trip over each other making it.
async function ensureDecorRow(): Promise<void> {
  await prisma.$executeRaw`
    INSERT INTO "BookshelfDecor" (id, "updatedAt") VALUES ('main', now())
    ON CONFLICT (id) DO NOTHING`;
}

export async function updateBookshelfDecor(patch: DecorPatch): Promise<void> {
  const clean = normalizeDecor({ ...DEFAULT_DECOR, ...patch });
  const data: DecorPatch = {};
  for (const key of Object.keys(patch) as (keyof DecorPatch)[]) {
    (data as Record<string, unknown>)[key] = clean[key];
  }
  await ensureDecorRow();
  await prisma.bookshelfDecor.update({ where: { id: "main" }, data });
}

// Takes one built-in piece off the shelf or puts it back, in one statement
// on the stored list, so pieces changed at the same moment are all kept.
export async function setPieceHidden(pieceId: string, hidden: boolean): Promise<void> {
  if (!PIECE_BY_ID.has(pieceId)) return;
  await ensureDecorRow();
  await prisma.$executeRaw`
    UPDATE "BookshelfDecor"
    SET "hiddenPieces" = CASE
          WHEN ${hidden} THEN array_append(array_remove(coalesce("hiddenPieces", '{}'), ${pieceId}), ${pieceId})
          ELSE array_remove(coalesce("hiddenPieces", '{}'), ${pieceId})
        END,
        "updatedAt" = now()
    WHERE id = 'main'`;
}

// Saves a new arrangement seed. An empty shelf (no decor) comes back at the
// usual amount; any other amount stays as stored, worked out in the same
// statement so a look saved at the same moment isn't undone.
export async function shuffleBookshelfDecor(seed: number): Promise<void> {
  if (!isSeed(seed)) return;
  await ensureDecorRow();
  await prisma.$executeRaw`
    UPDATE "BookshelfDecor"
    SET "seed" = ${seed},
        "density" = CASE WHEN "density" = 'none' THEN 'some' ELSE "density" END,
        "updatedAt" = now()
    WHERE id = 'main'`;
}

// Replaces the list of built-in pieces taken off the shelf.
export async function setHiddenPieces(pieceIds: readonly string[]): Promise<void> {
  const { hiddenPieces } = normalizeDecor({ hiddenPieces: pieceIds });
  await ensureDecorRow();
  await prisma.bookshelfDecor.update({ where: { id: "main" }, data: { hiddenPieces } });
}

export async function saveBookshelfDecor(input: BookshelfDecorSettings): Promise<BookshelfDecorSettings> {
  const decor = normalizeDecor(input);
  const data = {
    finish: decor.finish,
    backdrop: decor.backdrop,
    density: decor.density,
    labels: decor.labels,
    stacks: decor.stacks,
    hiddenPieces: decor.hiddenPieces,
    seed: decor.seed,
  };
  await prisma.bookshelfDecor.upsert({ where: { id: "main" }, create: { id: "main", ...data }, update: data });
  return decor;
}

// ---------- Which books, in what order ----------

// Books on one shelf page.
export const BOOKS_PER_PAGE = 120;


export type ShelfShow = "all" | "reading" | "read" | "unread" | "favorites";
export type ShelfSort = "author" | "category" | "genre" | "title" | "added";

export const SHELF_SHOW_OPTIONS: { value: ShelfShow; label: string }[] = [
  { value: "all", label: "All books" },
  { value: "reading", label: "Reading now" },
  { value: "read", label: "Read" },
  { value: "unread", label: "Not read yet" },
  { value: "favorites", label: "Favorites (4½ stars and up)" },
];

export const SHELF_SORT_OPTIONS: { value: ShelfSort; label: string }[] = [
  { value: "author", label: "Author (a plaque for each series)" },
  { value: "category", label: "Category (a plaque for each of your categories)" },
  { value: "genre", label: "Genre (a plaque for each genre)" },
  { value: "title", label: "Title" },
  { value: "added", label: "Newest added first" },
];

export function parseShelfShow(value: string | string[] | undefined): ShelfShow {
  const v = Array.isArray(value) ? value[0] : value;
  return SHELF_SHOW_OPTIONS.some((o) => o.value === v) ? (v as ShelfShow) : "all";
}

// Which kind of copy a book must have to stand on the shelf. A book with
// several copies shows when any of them matches, so a book owned in
// hardcover and as an audiobook is on both the Hardcover and the Audiobook
// shelf. Print covers every print copy (hardcover, paperback, mass market
// and other print).
export type ShelfFormat = "any" | "print" | "hardcover" | "paperback" | "mass_market" | "ebook" | "audiobook";

export const SHELF_FORMAT_OPTIONS: { value: ShelfFormat; label: string; phrase: string }[] = [
  { value: "any", label: "Any format", phrase: "" },
  { value: "print", label: "Print (any kind)", phrase: "with a print copy" },
  { value: "hardcover", label: "Hardcover", phrase: "with a hardcover copy" },
  { value: "paperback", label: "Paperback", phrase: "with a paperback copy" },
  { value: "mass_market", label: "Mass market paperback", phrase: "with a mass market copy" },
  { value: "ebook", label: "Ebook", phrase: "with an ebook copy" },
  { value: "audiobook", label: "Audiobook", phrase: "with an audiobook copy" },
];

export function parseShelfFormat(value: string | string[] | undefined): ShelfFormat {
  const v = Array.isArray(value) ? value[0] : value;
  return SHELF_FORMAT_OPTIONS.some((o) => o.value === v) ? (v as ShelfFormat) : "any";
}

const PRINT_FORMATS: Partial<Record<ShelfFormat, Format>> = {
  hardcover: "HARDCOVER",
  paperback: "PAPERBACK",
  mass_market: "MASS_MARKET",
};

// The book filter for a Format choice: the book has at least one copy of
// that kind.
export function formatWhere(format: ShelfFormat) {
  const printFormat = PRINT_FORMATS[format];
  if (printFormat) return { copies: { some: { format: printFormat } } };
  switch (format) {
    case "print":
      return { copies: { some: {} } };
    case "ebook":
      return { ebookCopies: { some: {} } };
    case "audiobook":
      return { audiobookCopies: { some: {} } };
    default:
      return {};
  }
}

// What the shelf is showing, in words: "All books", or "Read, with an
// audiobook copy".
export function shelfViewLabel(show: ShelfShow, format: ShelfFormat): string {
  const showLabel = SHELF_SHOW_OPTIONS.find((o) => o.value === show)?.label ?? "All books";
  const phrase = SHELF_FORMAT_OPTIONS.find((o) => o.value === format)?.phrase;
  if (!phrase) return showLabel;
  return show === "all" ? `All books ${phrase}` : `${showLabel}, ${phrase}`;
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
  genre: string | null;
  themes: string[];
  // One of the owner's categories (see src/lib/categoryRules.ts), or null.
  category?: string | null;
  // For a Young Adult book, the category inside Young Adult, or null.
  subcategory?: string | null;
  createdAt: Date;
  // The stored cover picture that stands for the book (see
  // resolveListingCover), and the book's spine photo with its shape.
  coverImagePath?: string | null;
  spineImagePath?: string | null;
  spineAspect?: number | null;
  // Set when this spine is one print copy of a book (issue #166): the book
  // it opens (id is then the copy's own place on the shelf, see
  // shelfSlots), the copy's edition label, which splits a series into one
  // run per edition, and, for a book with more than one print copy, words
  // that tell its copies apart ("Leatherbound, hardcover").
  bookId?: string;
  edition?: string | null;
  copyLabel?: string | null;
}

// The page a spine opens: its book's.
export function shelfBookHref(book: Pick<ShelfBook, "id" | "bookId">): string {
  return `/books/${book.bookId ?? book.id}`;
}

// An edition label as a key, so "Leatherbound" and "leatherbound " are one
// edition. Empty for a copy with no label.
export function editionKey(edition: string | null | undefined): string {
  return (edition ?? "").replace(/\s+/g, " ").trim().toLowerCase();
}

// ---------- One spine per print copy ----------

// A print copy as the shelf needs it (issue #166).
export interface ShelfCopy {
  id: string;
  format: Format;
  edition: string | null;
  spineImagePath: string | null;
  spineAspect: number | null;
  coverImagePath: string | null;
  createdAt: Date;
}

// A spine on the shelf before its cover is known: whether it may show the
// book's own cover (the one listings show), worked out only for the page
// being drawn (see withShelfCovers).
export type ShelfSlot<T extends ShelfBook> = T & Pick<ShelfBook, "bookId" | "edition" | "copyLabel"> & { bookCover: boolean };

const FORMAT_WORDS: Record<Format, string | null> = {
  HARDCOVER: "hardcover",
  PAPERBACK: "paperback",
  MASS_MARKET: "mass market paperback",
  OTHER: null,
};

// Words that tell a book's print copies apart on the shelf: its edition
// label and its format ("Leatherbound, hardcover"), or "copy 2" for a copy
// with neither.
export function copyLabel(copy: Pick<ShelfCopy, "edition" | "format">, index: number): string {
  const parts = [copy.edition?.replace(/\s+/g, " ").trim(), FORMAT_WORDS[copy.format]].filter(
    (part): part is string => !!part,
  );
  return parts.length > 0 ? parts.join(", ") : `copy ${index + 1}`;
}

// The spine places a book takes on the shelf (issue #166). Showing any
// format or print, every print copy stands as its own spine; showing one
// print format, each copy of that format does. A book shown for its ebook
// or audiobook, or with no print copy at all, takes one place as before.
//
// The book's oldest print copy keeps the book's id as its place, so it
// keeps the look it had. Each other copy is placed by its own id. A copy
// with its own spine photo shows it. One without shows the book's spine
// photo (and cover) when it's the oldest copy or the same edition and
// format as it, an identical second copy; a copy of another edition shows
// a spine drawn with its title until it gets its own photo, rather than
// the other edition's.
export function shelfSlots<B extends ShelfBook & { printCopies: readonly ShelfCopy[] }>(
  books: readonly B[],
  format: ShelfFormat,
): ShelfSlot<Omit<B, "printCopies">>[] {
  type T = Omit<B, "printCopies">;
  const printFormat = PRINT_FORMATS[format];
  const perCopy = format === "any" || format === "print" || printFormat !== undefined;
  const slots: ShelfSlot<T>[] = [];
  for (const { printCopies, ...rest } of books) {
    const book = rest as unknown as T;
    const copies = [...printCopies].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
    );
    if (!perCopy || copies.length === 0) {
      slots.push({ ...book, bookCover: true });
      continue;
    }
    const oldest = copies[0];
    copies.forEach((copy, index) => {
      if (printFormat && copy.format !== printFormat) return;
      const likeOldest =
        index === 0 || (copy.format === oldest.format && editionKey(copy.edition) === editionKey(oldest.edition));
      const spine = copy.spineImagePath
        ? { spineImagePath: copy.spineImagePath, spineAspect: copy.spineAspect }
        : likeOldest
          ? { spineImagePath: book.spineImagePath ?? null, spineAspect: book.spineAspect ?? null }
          : { spineImagePath: null, spineAspect: null };
      slots.push({
        ...book,
        id: index === 0 ? book.id : `${book.id}~${copy.id}`,
        bookId: book.id,
        edition: copy.edition?.trim() || null,
        copyLabel: copies.length > 1 ? copyLabel(copy, index) : null,
        createdAt: copy.createdAt,
        ...spine,
        coverImagePath: copy.coverImagePath,
        bookCover: !copy.coverImagePath && likeOldest,
      });
    });
  }
  return slots;
}

// The page's spines with their covers: a copy's own cover, or the book's
// cover (covers, by book id) where shelfSlots allows it.
export function withShelfCovers<T extends ShelfBook>(
  slots: readonly ShelfSlot<T>[],
  covers: ReadonlyMap<string, string | null>,
): T[] {
  return slots.map(({ bookCover, ...slot }) => ({
    ...(slot as unknown as T),
    coverImagePath: slot.coverImagePath ?? (bookCover ? (covers.get(slot.bookId ?? slot.id) ?? null) : null),
  }));
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

export function sortShelfBooks<T extends ShelfBook>(books: readonly T[], sort: ShelfSort): T[] {
  // Each key is worked out once per book, not on every comparison: the
  // whole catalog is sorted before a shelf page is cut from it.
  const keyed = books.map((book) => ({
    book,
    title: titleSortKey(book.title),
    author: sort === "author" || sort === "genre" || sort === "category" ? authorSortKey(book.author) : "",
    // The same grouping key as /series, so "Wings of Fire" and "wings of
    // fire " stand together, in order.
    series:
      (sort === "author" || sort === "genre" || sort === "category") && book.seriesName
        ? seriesKey(book.seriesName)
        : "",
    // Volumes whose series field is blank group by the title before the
    // volume number, so each edition's volumes can stand together (issue
    // #166); any other book by its own title.
    titleGroup: volumeGroupKey(book.title),
    // Each edition of a series stands as its own run, unlabeled copies
    // first (issue #166).
    edition: editionKey(book.edition),
    // The owner's categories stand in the order she listed them; books with
    // no category go last.
    category: sort === "category" ? categoryOrder(book.category ?? null) : 0,
    // Inside Young Adult, its categories in the same order, the books with
    // none first.
    subcategory: sort === "category" && book.subcategory ? categoryOrder(book.subcategory) : -1,
    // Books with no genre go last. Only the top level of a genre path
    // ("Action & Adventure" in "Action & Adventure / Epic / Dragons")
    // counts, so every path under one top level stands together, and within
    // it the books go by author and series like everywhere else (Melissa,
    // Dec 28).
    genreTop: sort === "genre" ? (book.genre?.trim() ? tagKey(genreShelfName(book.genre)) : "\uffff") : "",
  }));
  type Keyed = (typeof keyed)[number];
  const byTitle = (a: Keyed, b: Keyed) => collator.compare(a.title, b.title) || a.book.id.localeCompare(b.book.id);
  keyed.sort((a, b) => {
    if (sort === "added") return b.book.createdAt.getTime() - a.book.createdAt.getTime() || byTitle(a, b);
    if (sort === "title") return byTitle(a, b);
    // Category first when arranged by category, then as by author.
    if (sort === "category" && a.category !== b.category) return a.category - b.category;
    if (sort === "category" && a.subcategory !== b.subcategory) return a.subcategory - b.subcategory;
    // Genre first when arranged by genre, then as by author.
    if (sort === "genre") {
      const byTop =
        collator.compare(a.genreTop, b.genreTop) || (a.genreTop < b.genreTop ? -1 : a.genreTop > b.genreTop ? 1 : 0);
      if (byTop) return byTop;
    }
    // Author, then each series in order, then title: a series stands
    // together on the shelf like it would at home.
    const byAuthor = collator.compare(a.author, b.author);
    if (byAuthor) return byAuthor;
    const bySeries =
      collator.compare(a.series, b.series) || (a.series < b.series ? -1 : a.series > b.series ? 1 : 0);
    if (bySeries) return bySeries;
    if (!a.series) {
      // Outside a series, a volume's edition only counts among the volumes
      // of one title (the title-based series), so a standalone book's
      // copies stay next to each other.
      const byGroup = collator.compare(a.titleGroup.key, b.titleGroup.key);
      if (byGroup) return byGroup;
      if (a.titleGroup.volume && b.titleGroup.volume && a.edition !== b.edition) return a.edition < b.edition ? -1 : 1;
      return byTitle(a, b);
    }
    if (a.edition !== b.edition) return a.edition < b.edition ? -1 : 1;
    if (a.series) {
      const posA = a.book.seriesPosition ?? Number.POSITIVE_INFINITY;
      const posB = b.book.seriesPosition ?? Number.POSITIVE_INFINITY;
      if (posA !== posB) return posA < posB ? -1 : 1;
    }
    return byTitle(a, b);
  });
  return keyed.map((entry) => entry.book);
}

// ---------- Shelf sections ----------

// A run of books that belong together on the shelf, like a series or a
// genre, with the name its label plaque shows. A section with no name is a
// run of small groups (say, single books by different authors) that share
// the shelf without a plaque.
export interface ShelfSection<T> {
  key: string;
  name: string | null;
  books: T[];
}

// When the shelf is arranged by author, a series or an author gets its own
// plaque only with at least this many books on the page.
export const MIN_NAMED_SECTION = 3;

function firstAuthorName(author: string | null): string {
  const first = authorPeople((author ?? "").replace(SUFFIX_AFTER_COMMA, " "))[0];
  return first ?? "No author";
}

function titleLetter(title: string): string {
  const first = titleSortKey(title)
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .charAt(0)
    .toUpperCase();
  return /[A-Z]/.test(first) ? first : "#";
}

const MONTH_FORMAT = new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric", timeZone: "UTC" });

// The top level of a genre path, which names the genre's section and its
// plaque: "Action & Adventure / Epic / Dragons" -> "Action & Adventure"
// (issue #130). Audiobookshelf's genres often come as such paths, and a
// plaque for every path repeated the same words every few books.
export function genreShelfName(genre: string): string {
  const trimmed = genre.trim();
  const top = trimmed.split(/\s*\/\s*/).find((part) => part.length > 0);
  return top ?? trimmed;
}

// Groups a page of already sorted books into sections. Each book stays in
// its place: sections only mark where one group ends and the next begins.
//   author: each series, or each author's books outside a series, with
//           small groups gathered into unnamed runs
//   category: each of the owner's categories ("No category yet" last)
//   genre:  each top-level genre ("No genre yet" for books without one)
//   title:  each first letter
//   added:  each month the books were added
export function sectionsFor<T extends ShelfBook>(books: readonly T[], sort: ShelfSort): ShelfSection<T>[] {
  const groups: ShelfSection<T>[] = [];
  for (const book of books) {
    let key: string;
    let name: string;
    if (sort === "author") {
      const series = book.seriesName?.trim();
      const edition = series ? editionKey(book.edition) : "";
      key = series
        ? `series:${seriesKey(series)}${edition ? `:edition:${edition}` : ""}`
        : `author:${authorSortKey(book.author)}`;
      // Each edition of a series gets its own plaque, named with the
      // edition (issue #166).
      name = series ? (edition ? `${series} (${book.edition?.trim()})` : series) : firstAuthorName(book.author);
    } else if (sort === "category") {
      const category = parseCategory(book.category);
      const inner = category ? parseCategory(book.subcategory) : null;
      key = `category:${category ?? ""}:${inner ?? ""}`;
      name = categoryLabel(category, inner) ?? NO_CATEGORY_LABEL;
    } else if (sort === "genre") {
      const genre = book.genre?.trim() ? genreShelfName(book.genre) : "";
      key = `genre:${genre ? tagKey(genre) : ""}`;
      name = genre || "No genre yet";
    } else if (sort === "title") {
      name = titleLetter(book.title);
      key = `title:${name}`;
    } else {
      name = MONTH_FORMAT.format(book.createdAt);
      key = `added:${name}`;
    }
    const last = groups[groups.length - 1];
    if (last && last.key === key) last.books.push(book);
    else groups.push({ key, name, books: [book] });
  }
  if (sort !== "author") return groups;

  // Arranged by author, a plaque for every single-book author would crowd
  // the shelf, so small groups share one unnamed run.
  const sections: ShelfSection<T>[] = [];
  for (const group of groups) {
    if (group.books.length >= MIN_NAMED_SECTION) {
      sections.push(group);
      continue;
    }
    const last = sections[sections.length - 1];
    if (last && last.name === null) last.books.push(...group.books);
    else sections.push({ key: `mixed:${group.key}`, name: null, books: [...group.books] });
  }
  return sections;
}

// The lower-case genre and theme words of a section's books, plus the
// section's own name when it is a genre. Decor tags are matched against
// these.
export function sectionTags(section: ShelfSection<ShelfBook>, sort: ShelfSort): Set<string> {
  const tags = new Set<string>();
  for (const book of section.books) {
    if (book.genre?.trim()) tags.add(tagKey(book.genre));
    for (const theme of book.themes) if (theme.trim()) tags.add(tagKey(theme));
    // The book's category too, in every layout, so a piece tagged Manga
    // finds manga books when the shelf is arranged by author as well.
    for (const category of [parseCategory(book.category), parseCategory(book.subcategory)]) {
      if (category) tags.add(tagKey(category));
    }
  }
  if (sort === "genre" && section.name && section.books.some((b) => b.genre?.trim())) {
    tags.add(tagKey(section.name));
  }
  return tags;
}

// ---------- Matching decor to sections ----------

// Words a decor tag also stands for, so a piece tagged "spooky" finds the
// horror shelf and one tagged "space" finds the science fiction shelf.
// Decor tags are vibe words; books carry genre and theme words.
export const DECOR_TAG_ALIASES: Readonly<Record<string, readonly string[]>> = {
  spooky: ["horror", "gothic", "paranormal", "halloween", "thriller", "ghosts"],
  gothic: ["horror", "dark academia", "vampires"],
  space: ["science fiction", "sci-fi", "scifi", "space opera", "aliens"],
  magic: ["fantasy", "romantasy", "witches", "magic", "paranormal"],
  witchy: ["witches", "magic", "paranormal", "fantasy", "romantasy"],
  fantasy: ["romantasy", "fae", "dragons"],
  romance: ["romantasy", "love story", "rom-com", "romantic comedy", "love"],
  ocean: ["sea", "mermaids", "pirates", "beach"],
  botanical: ["gardening", "plants", "nature", "cottagecore"],
  nature: ["outdoors", "cottagecore"],
  cozy: ["cozy mystery", "cozy fantasy", "comfort read", "cottagecore"],
  mystery: ["crime", "detective", "thriller", "whodunit", "suspense"],
  japan: ["manga", "anime", "japanese"],
  manga: ["graphic novel", "comics", "anime"],
  anime: ["manga", "light novels"],
  // The owner's categories written in the singular find their shelves.
  "light novel": ["light novels"],
  "graphic novel": ["graphic novels"],
  comic: ["comics"],
  classic: ["classics"],
  "coloring book": ["coloring books"],
  coloring: ["coloring books"],
  cookbook: ["cooking"],
  "sci fi": ["sci-fi", "science fiction"],
  scifi: ["sci-fi", "science fiction"],
  historical: ["historical fiction", "history", "regency"],
  winter: ["christmas", "holiday", "snow"],
  holiday: ["christmas"],
  western: ["cowboys"],
};

// Pieces with no tags, or with one of these, suit any section: they are
// the shuffle's next choice when nothing matches a section.
export const GENERAL_DECOR_TAGS: ReadonlySet<string> = new Set(["cozy", "cute", "any", "everyday"]);

function containsPhrase(tag: string, phrase: string): boolean {
  return ` ${tag} `.includes(` ${phrase} `);
}

// Whether a decor tag fits a section with these book tags: the same word,
// one of its aliases, or either as a whole word inside a longer tag
// ("fantasy" fits "epic fantasy").
export function decorTagMatches(decorTag: string, bookTags: ReadonlySet<string>): boolean {
  const key = tagKey(decorTag);
  if (!key) return false;
  // Own keys only: a tag like "constructor" must not find Object's.
  const aliases = Object.hasOwn(DECOR_TAG_ALIASES, key) ? DECOR_TAG_ALIASES[key] : [];
  const words = [key, ...aliases];
  for (const bookTag of bookTags) {
    if (words.some((word) => bookTag === word || containsPhrase(bookTag, word))) return true;
  }
  return false;
}

function fitsSection(decor: ShelfDecor, bookTags: ReadonlySet<string>): boolean {
  return decor.tags.some((tag) => decorTagMatches(tag, bookTags));
}

function suitsAnySection(decor: ShelfDecor): boolean {
  return decor.tags.length === 0 || decor.tags.some((tag) => GENERAL_DECOR_TAGS.has(tagKey(tag)));
}

// Picks a piece for one spot in a section. A piece whose tags fit the
// section comes first, then a general piece, each time preferring one not
// used yet on this page, so a piece repeats before a piece themed for
// other books lands here. Pieces themed for other books are used only when
// no piece fits and no general piece is on the shelf, or the section's
// books have no genres or themes at all. Returns null for an empty pool.
//
// A piece in `blocked` (one that stood too close before) is never picked,
// so when every piece the spot could take is blocked the spot stays empty
// instead of showing the same piece twice near each other.
export function pickDecor(
  pool: readonly ShelfDecor[],
  bookTags: ReadonlySet<string>,
  used: ReadonlySet<string>,
  random: () => number,
  blocked: ReadonlySet<string> = new Set(),
): ShelfDecor | null {
  const choose = (list: readonly ShelfDecor[]) => list[Math.floor(random() * list.length)];
  const fitting = pool.filter((d) => fitsSection(d, bookTags));
  const general = pool.filter((d) => !fitsSection(d, bookTags) && suitsAnySection(d));
  // A section with no genres or themes has no theme to clash with, so any
  // piece suits it. Blocked pieces are taken out only after the tiers are
  // chosen, so a blocked fitting piece doesn't let a piece themed for other
  // books in.
  const tiers = (
    bookTags.size > 0 && (fitting.length > 0 || general.length > 0) ? [fitting, general] : [pool]
  ).map((tier) => tier.filter((d) => !blocked.has(d.id)));
  for (const tier of tiers) {
    const unused = tier.filter((d) => !used.has(d.id));
    if (unused.length > 0) return choose(unused);
  }
  for (const tier of tiers) {
    if (tier.length > 0) return choose(tier);
  }
  return null;
}

// ---------- Decor tied to books ----------

// A piece can belong with particular books, like a ship model from
// Brandon Sanderson's Skyward books. Its "Goes with" ties are kept as tags
// with a kind in front, so Muse can set them by tagging too:
//   series: Skyward          beside books of that series
//   author: Brandon Sanderson beside that author's books
//   category: Fantasy        beside books in that category
//   book: Skyward            beside that one book (by title)
// A tied piece stands only beside a book it is tied to (any of its ties),
// never as filler elsewhere: when none of its books are on the page, it
// isn't either. A piece with no ties is general filler as before.
export type DecorTieKind = "series" | "author" | "category" | "book";

export const DECOR_TIE_KINDS: readonly DecorTieKind[] = ["category", "author", "series", "book"];

export interface DecorTies {
  series: string[];
  authors: string[];
  categories: string[];
  books: string[];
}

const TIE_TAG = /^(series|author|category|book)\s*[:=]\s*(.+)$/i;

// A tag that ties a piece to books, split into its kind and value, or null
// for a plain theme tag.
export function parseTieTag(tag: string): { kind: DecorTieKind; value: string } | null {
  const match = TIE_TAG.exec(tag.trim());
  if (!match) return null;
  const value = match[2].replace(/\s+/g, " ").trim();
  return value ? { kind: match[1].toLowerCase() as DecorTieKind, value } : null;
}

export function tieTag(kind: DecorTieKind, value: string): string {
  return `${kind}: ${value.replace(/\s+/g, " ").trim()}`;
}

function plainWords(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// Without a leading "the" or a trailing "series": "The Skyward Series" and
// "skyward" are the same series.
function seriesWords(name: string): string {
  return plainWords(name)
    .replace(/^the /, "")
    .replace(/ (series|saga|books|trilogy|cycle)$/, "")
    .trim();
}

// Titles match without "The", "A" or "An" in front, case or punctuation.
function titleWords(title: string): string {
  return plainWords(titleSortKey(title));
}

// The series, authors, categories and books a piece's tags tie it to, or
// null for a piece tied to no books.
export function decorTies(tags: readonly string[]): DecorTies | null {
  const ties: DecorTies = { series: [], authors: [], categories: [], books: [] };
  for (const tag of tags) {
    const tie = parseTieTag(tag);
    if (!tie) continue;
    if (tie.kind === "series") {
      const words = seriesWords(tie.value);
      if (words) ties.series.push(words);
    } else if (tie.kind === "author") {
      const key = authorSortKey(tie.value);
      if (key !== "\uffff") ties.authors.push(key);
    } else if (tie.kind === "category") {
      ties.categories.push(tagKey(tie.value));
    } else {
      const words = titleWords(tie.value);
      if (words) ties.books.push(words);
    }
  }
  const count = ties.series.length + ties.authors.length + ties.categories.length + ties.books.length;
  return count > 0 ? ties : null;
}

// Whether a book is one the piece is tied to: its series is the tied series
// or has it as whole words ("Skyward Flight" for Skyward), any of its
// authors is the tied author, its category is the tied category, or its
// title is the tied title.
export type TieBook = Pick<ShelfBook, "title" | "author" | "seriesName" | "category" | "subcategory">;

export function tiedToBook(ties: DecorTies, book: TieBook): boolean {
  if (ties.series.length > 0 && book.seriesName?.trim()) {
    const series = seriesWords(book.seriesName);
    if (ties.series.some((tied) => series === tied || containsPhrase(series, tied))) return true;
  }
  if (ties.authors.length > 0 && book.author?.trim()) {
    const people = authorPeople(book.author.replace(SUFFIX_AFTER_COMMA, " "));
    if (people.some((person) => ties.authors.includes(lastNameFirst(person).toLowerCase()))) return true;
  }
  if (ties.categories.length > 0) {
    // A YA fantasy counts for a piece tied to Fantasy as well as to Young
    // Adult.
    for (const category of [parseCategory(book.category), parseCategory(book.subcategory)]) {
      if (category && ties.categories.includes(tagKey(category))) return true;
    }
  }
  if (ties.books.length > 0 && ties.books.includes(titleWords(book.title))) return true;
  return false;
}

// The ties among these tags that match none of these books, as written
// ("series: Skyward"), so the collection can say a misspelt tie keeps a
// piece off the shelf.
export function unmatchedTies(tags: readonly string[], books: readonly TieBook[]): string[] {
  return tags.filter((tag) => {
    if (!parseTieTag(tag)) return false;
    const ties = decorTies([tag]);
    return !ties || !books.some((book) => tiedToBook(ties, book));
  });
}

// ---------- Bookends (issue #128) ----------

// A bookend holds up the end of a run of books, so it doesn't go into a
// gap like other decor: it stands at the start or end of a shelf section.
// A piece is a bookend when it is tagged bookend (or bookends, book end,
// bookend-left, left bookend and the like) or its name says bookend.
// Bookends are stored as two separate pictures, a left one and a right one
// ("Hand bookend left" and "Hand bookend right"), and the word left or
// right in the name or in a tag like bookend-left says which end each one
// holds. A left piece is drawn facing right, into the books after it, so
// placing it on the left keeps it facing the books, and a right piece the
// other way.

export type BookendSide = "left" | "right";

// Lower case, with dashes, underscores, brackets and commas as spaces:
// "Hand_bookend-Left" -> "hand bookend left".
function bookendWords(text: string): string {
  return text
    .toLowerCase()
    .replace(/[_\-()[\],.:;\/]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const BOOKEND_WORD = /\bbook ?ends?\b/;
const BOOKEND_TAG = /^(?:(?:left|right) )?book ?ends?(?: (?:left|right))?$/;

function sideIn(words: string): BookendSide | null {
  const left = /\bleft\b/.test(words);
  const right = /\bright\b/.test(words);
  if (left === right) return null;
  return left ? "left" : "right";
}

function isBookendTag(tag: string): boolean {
  return BOOKEND_TAG.test(bookendWords(tag));
}

// Whether a piece is a bookend, and which end it holds: "left", "right",
// or "either" for a bookend whose name and tags say neither (or both).
// null for any other piece. A side in a tag wins over one in the name.
export function bookendSide(decor: Pick<ShelfDecor, "label" | "tags">): BookendSide | "either" | null {
  const tags = decor.tags.filter(isBookendTag).map(bookendWords);
  const label = bookendWords(decor.label);
  if (tags.length === 0 && !BOOKEND_WORD.test(label)) return null;
  for (const tag of tags) {
    const side = sideIn(tag);
    if (side) return side;
  }
  return sideIn(label) ?? "either";
}

// The name a left and right piece share once the words bookend, left and
// right are taken out: "Hand bookend left" and "Hand bookend right" are
// both "hand", so they pair up.
export function bookendPairKey(label: string): string {
  return bookendWords(label)
    .replace(/\bbook ?ends?\b|\bleft\b|\bright\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

// One set of bookends that holds up one section: a matching left and
// right pair, a left or right piece on its own, or a single piece that can
// stand at either end.
export interface BookendSet {
  // Stable, for a fixed order whatever order the pool came in.
  id: string;
  left: ShelfDecor | null;
  right: ShelfDecor | null;
  either: ShelfDecor | null;
  // The pieces' theme tags (not the bookend or side tags), matched against
  // a section's books like other decor.
  tags: string[];
}

function themeTags(pieces: readonly (ShelfDecor | null)[]): string[] {
  const tags = new Set<string>();
  for (const piece of pieces) {
    for (const tag of piece?.tags ?? []) {
      if (isBookendTag(tag) || /^(left|right)$/.test(bookendWords(tag))) continue;
      tags.add(tag);
    }
  }
  return [...tags];
}

function byId(a: ShelfDecor, b: ShelfDecor): number {
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

// The pool's bookends gathered into sets. Left and right pieces with the
// same pair key pair up, in id order; one left over stands alone at its
// own end. A bookend with no side stands alone too: two unrelated pieces
// (a skull and an ampersand) make an odd pair.
export function bookendSets(pool: readonly ShelfDecor[]): BookendSet[] {
  const lefts = new Map<string, ShelfDecor[]>();
  const rights = new Map<string, ShelfDecor[]>();
  const sets: BookendSet[] = [];
  for (const decor of [...pool].sort(byId)) {
    const side = bookendSide(decor);
    if (side === null) continue;
    if (side === "either") {
      sets.push({ id: decor.id, left: null, right: null, either: decor, tags: themeTags([decor]) });
      continue;
    }
    const sideMap = side === "left" ? lefts : rights;
    const key = bookendPairKey(decor.label);
    sideMap.set(key, [...(sideMap.get(key) ?? []), decor]);
  }
  const keys = [...new Set([...lefts.keys(), ...rights.keys()])].sort();
  for (const key of keys) {
    const l = lefts.get(key) ?? [];
    const r = rights.get(key) ?? [];
    for (let i = 0; i < Math.max(l.length, r.length); i++) {
      const left = l[i] ?? null;
      const right = r[i] ?? null;
      sets.push({
        id: left?.id ?? right?.id ?? key,
        left,
        right,
        either: null,
        tags: themeTags([left, right]),
      });
    }
  }
  return sets.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
}

// A section needs this many books before bookends hold it up.
export const MIN_BOOKEND_SECTION = 3;

// The pieces standing at each end of a section.
export interface SectionBookends {
  left: ShelfDecor | null;
  right: ShelfDecor | null;
}

// Gives each set of bookends one section of the page to hold up, by
// section index. A set stands at most once on a page, like a real pair of
// bookends, so sections beyond the number of sets have none. A set whose
// theme tags fit a section's books goes there first (the T-rex skull to
// the dinosaur books); otherwise it holds up any section of at least
// MIN_BOOKEND_SECTION books, picked by the seed. Themed sets are matched to
// fitting sections as a whole, not first come first served. A single piece
// with no side stands at the start or the end, also by the seed.
export function assignBookends(
  sections: readonly ShelfSection<ShelfBook>[],
  sets: readonly BookendSet[],
  sort: ShelfSort,
  random: () => number,
): Map<number, SectionBookends> {
  const assigned = new Map<number, SectionBookends>();
  const runs = sections.map((_, index) => sectionBookendRun(sections, index));
  const eligible = sections.flatMap((section, index) =>
    section.books.length >= MIN_BOOKEND_SECTION && runs[index] > 0 ? [index] : [],
  );
  if (eligible.length === 0 || sets.length === 0) return assigned;
  const tagsOf = new Map(eligible.map((index) => [index, sectionTags(sections[index], sort)]));
  // A set tied to a series or an author holds up only a run with those
  // books in it, and never stands anywhere else.
  const tiesOf = new Map(sets.map((set) => [set, decorTies(set.tags)]));
  const fits = (set: BookendSet, index: number) => {
    const ties = tiesOf.get(set);
    if (ties) {
      const books = sections[index].books;
      return books.slice(0, runs[index]).some((book) => tiedToBook(ties, book));
    }
    return set.tags.some((tag) => decorTagMatches(tag, tagsOf.get(index) ?? new Set<string>()));
  };
  const order = shuffleInPlace([...sets], random);
  // Matching themed sets to the sections they fit, as many as can be
  // (augmenting paths), so one set never takes the only section another
  // set fits while a section it also fits stays free. The seed shuffles
  // each set's choices, so ties change with Shuffle.
  const fitting = new Map(
    order.map((set) => [set, shuffleInPlace(eligible.filter((index) => fits(set, index)), random)]),
  );
  const holder = new Map<number, BookendSet>();
  const tryPlace = (set: BookendSet, seen: Set<number>): boolean => {
    for (const index of fitting.get(set) ?? []) {
      if (seen.has(index)) continue;
      seen.add(index);
      const current = holder.get(index);
      if (!current || tryPlace(current, seen)) {
        holder.set(index, set);
        return true;
      }
    }
    return false;
  };
  for (const set of order) tryPlace(set, new Set());
  const placed = new Set(holder.values());
  // Then every other set holds up a free section, picked by the seed.
  const free = shuffleInPlace(
    eligible.filter((index) => !holder.has(index)),
    random,
  );
  for (const set of order) {
    if (placed.has(set) || tiesOf.get(set)) continue;
    const index = free.shift();
    if (index === undefined) break;
    holder.set(index, set);
  }
  for (const index of [...holder.keys()].sort((x, y) => x - y)) {
    const set = holder.get(index);
    if (!set) continue;
    if (set.either) {
      const atStart = random() < 0.5;
      assigned.set(index, { left: atStart ? set.either : null, right: atStart ? null : set.either });
    } else {
      assigned.set(index, { left: set.left, right: set.right });
    }
  }
  return assigned;
}

// ---------- Laying out the shelf ----------

// mulberry32: a small seeded random number generator, so one seed always
// gives the same shelf.
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type ShelfItem<T> =
  | { kind: "label"; key: string; name: string }
  // run is set for a book in a run held up by bookends: the bookends and
  // their books share it, so the page keeps them together, and such a book
  // always stands spine out.
  | { kind: "book"; book: T; run?: string }
  | { kind: "stack"; key: string; books: T[] }
  // bookend is set for a piece holding up the start ("left") or end
  // ("right") of a run of books, and run names that run.
  | { kind: "decor"; key: string; decor: ShelfDecor; bookend?: BookendSide; run?: string };

export interface ShelfLayoutOptions {
  sort: ShelfSort;
  seed: number;
  page: number;
  density: DecorDensity;
  labels: boolean;
  stacks: boolean;
  // How many books of each series the whole shelf has, from
  // shelfSeriesSizes over every page's books, so a series split across
  // pages never lies flat in part. Counted from this page's books when left
  // out.
  seriesSizes?: ReadonlyMap<string, number>;
}

// A section needs this many books before some of them lie flat, and gets
// one more stack for about every STACK_EVERY books.
export const STACK_MIN_SECTION = 5;
export const STACK_EVERY = 15;

function shuffleInPlace<T>(items: T[], random: () => number): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

// Where a flat stack could go: two or three books standing next to each
// other that are each on their own (in no series), or the whole of a short
// series of two or three, so a series lies flat together or stands
// together, never half and half (issue #164). A series counts as whole only
// when every one of its books (sizes, from the whole shelf) is in the run.
// Start and size are indexes into the section's books; the section's first
// book is never in a stack, so the plaque stands next to a spine.
export function stackSpots<T extends ShelfBook>(
  books: readonly T[],
  sizes: ReadonlyMap<string, number> = shelfSeriesSizes(books),
): { start: number; size: number }[] {
  const keys = books.map((book) => shelfSeriesKey(book));
  const spots: { start: number; size: number }[] = [];
  let i = 0;
  while (i < books.length) {
    const key = keys[i];
    let end = i + 1;
    while (end < books.length && key !== null && keys[end] === key) end++;
    if (key === null) {
      // A stretch of books on their own: any two or three in a row.
      while (end < books.length && keys[end] === null) end++;
      for (let start = Math.max(i, 1); start < end; start++) {
        for (const size of [2, 3]) if (start + size <= end) spots.push({ start, size });
      }
    } else if (i >= 1 && end - i >= 2 && end - i <= 3 && sizes.get(key) === end - i) {
      spots.push({ start: i, size: end - i });
    }
    i = end;
  }
  return spots;
}

// Splits a section's books into standing books and flat stacks of two or
// three, at the spots stackSpots allows. Each stack is inside its own
// stretch of the section; a stretch with no spot gets no stack.
function stackUp<T extends ShelfBook>(
  books: readonly T[],
  random: () => number,
  sizes: ReadonlyMap<string, number>,
): (T | T[])[] {
  const count = Math.max(1, Math.round(books.length / STACK_EVERY));
  const stretch = Math.ceil(books.length / count);
  const spots = stackSpots(books, sizes);
  const chosen: { start: number; size: number }[] = [];
  for (let from = 0; from < books.length; from += stretch) {
    const to = Math.min(books.length, from + stretch);
    if (to - from < STACK_MIN_SECTION) continue;
    const inside = spots.filter((spot) => spot.start >= from && spot.start + spot.size <= to);
    if (inside.length > 0) chosen.push(inside[Math.floor(random() * inside.length)]);
  }
  const units: (T | T[])[] = [];
  let at = 0;
  for (const spot of chosen) {
    units.push(...books.slice(at, spot.start), books.slice(spot.start, spot.start + spot.size));
    at = spot.start + spot.size;
  }
  units.push(...books.slice(at));
  return units;
}

// A piece comes back on the same page only after at least this many books
// (half a page), so the same piece never stands on two nearby rows. With
// enough pieces every piece shows once a page; a spot whose pieces all
// stood too close stays empty.
export const MIN_DECOR_REPEAT_BOOKS = 60;

// What a piece looks like on the shelf, by its name: two copies of one
// picture uploaded twice ("Ship" and "ship") are one look.
function decorLook(decor: ShelfDecor): string {
  return decor.label.replace(/\s+/g, " ").trim().toLowerCase() || decor.id;
}

// Bookends hold up a short run of books, at most this many, like a pair of
// bookends at home (issue #130): a run that fits on one row, so the pair
// stands on either side of it instead of rows apart.
export const MAX_BOOKEND_RUN = 5;

// A series that runs past MAX_BOOKEND_RUN books near a section's start is
// held up whole, up to this many books, rather than parted by a bookend
// (issue #171).
export const MAX_BOOKEND_SERIES_RUN = 10;

// How many of a section's first books its bookends hold up: the whole
// section when it is short, otherwise MIN_BOOKEND_SECTION to MAX_BOOKEND_RUN
// books, ending where one author or series gives way to the next when it
// can. A bookend never stands between two books of one series (issue
// #171): when no end in that reach keeps every series whole, the run
// takes in the whole series it would part, up to MAX_BOOKEND_SERIES_RUN
// books, or else stops at two books or more before it (a short section
// too, when its last books carry on into the next section). 0 when neither
// works: the section gets no bookends. after is the book right after the
// section, if any: a series running on into the next section counts as
// parted at the section's end too.
export function bookendRunLength(books: readonly ShelfBook[], after?: ShelfBook): number {
  const next = (length: number) => (length < books.length ? books[length] : after);
  // Whether the run can end after this many books without parting a series.
  const clean = (length: number) => {
    const following = next(length);
    return following === undefined || !sameSeries(books[length - 1], following);
  };
  if (books.length <= MAX_BOOKEND_RUN) {
    // A short section: all of it, or else the books before a series that
    // runs on into the next section.
    for (let length = books.length; length >= 2; length--) {
      if (clean(length)) return length;
    }
    return 0;
  }
  const group = (b: ShelfBook) =>
    `${authorSortKey(b.author)}|${b.seriesName?.trim() ? seriesKey(b.seriesName) : ""}|${editionKey(b.edition)}`;
  for (let length = MAX_BOOKEND_RUN; length >= MIN_BOOKEND_SECTION; length--) {
    if (group(books[length - 1]) !== group(books[length]) && clean(length)) return length;
  }
  for (let length = MAX_BOOKEND_RUN; length >= MIN_BOOKEND_SECTION; length--) {
    if (clean(length)) return length;
  }
  const longest = Math.min(books.length, MAX_BOOKEND_SERIES_RUN);
  for (let length = MAX_BOOKEND_RUN + 1; length <= longest; length++) {
    if (clean(length)) return length;
  }
  for (let length = MIN_BOOKEND_SECTION - 1; length >= 2; length--) {
    if (clean(length)) return length;
  }
  return 0;
}

// Bookends for one section of the page: how many of its first books they
// hold up (see bookendRunLength), with the sections around it, or 0 when
// a bookend would part a series. A left bookend stands before the
// section's first book, so a series running on from the section before
// takes it out too.
export function sectionBookendRun(sections: readonly ShelfSection<ShelfBook>[], index: number): number {
  const books = sections[index].books;
  const before = sections[index - 1]?.books.at(-1);
  if (before !== undefined && books.length > 0 && sameSeries(before, books[0])) return 0;
  return bookendRunLength(books, sections[index + 1]?.books[0]);
}

// The book at each end of a standing book or a flat stack.
function firstBook<T extends ShelfBook>(unit: T | T[]): T {
  return Array.isArray(unit) ? unit[0] : unit;
}
function lastBook<T extends ShelfBook>(unit: T | T[]): T {
  return Array.isArray(unit) ? unit[unit.length - 1] : unit;
}

// Whether two books are in the same series by the same author, so nothing
// is put between them.
export function sameSeries(a: ShelfBook, b: ShelfBook): boolean {
  const key = shelfSeriesKey(a);
  return key !== null && key === shelfSeriesKey(b);
}

// The page's books in sections, each starting with its label plaque, with
// some books lying flat and decor scattered into the gaps between books.
// Everything random comes from the seed, the page and the section, so the
// shelf only changes when the books, the settings or the seed do.
export function layOutShelf<T extends ShelfBook>(
  books: readonly T[],
  pool: readonly ShelfDecor[],
  options: ShelfLayoutOptions,
): ShelfItem<T>[] {
  const items: ShelfItem<T>[] = [];
  const used = new Set<string>();
  // How many books stood on the page before each piece was last placed,
  // so a piece doesn't come back within MIN_DECOR_REPEAT_BOOKS books. Kept
  // by name, so two uploaded copies of one piece count as one.
  const lastPlaced = new Map<string, number>();
  const usedLooks = new Set<string>();
  let booksSoFar = 0;
  const every = booksPerPiece(options.density);
  // A fixed order, so the same seed picks the same pieces however the pool
  // was listed. Bookends hold up the ends of sections instead of going
  // into gaps (issue #128). Pieces tied to books (Goes with) go only
  // beside those books, so they are kept out of the general pool.
  const gapPieces = [...pool]
    .filter((decor) => bookendSide(decor) === null)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const tied = gapPieces.flatMap((decor) => {
    const ties = decorTies(decor.tags);
    return ties ? [{ decor, ties }] : [];
  });
  const sortedPool = gapPieces.filter((decor) => decorTies(decor.tags) === null);
  const sections = sectionsFor(books, options.sort);
  const seriesSizes = options.seriesSizes ?? shelfSeriesSizes(books);
  const bookends =
    every > 0
      ? assignBookends(
          sections,
          bookendSets(pool),
          options.sort,
          seededRandom(hashString(`${options.seed}:${options.page}:bookends`)),
        )
      : new Map<number, SectionBookends>();

  sections.forEach((section, index) => {
    const random = seededRandom(hashString(`${options.seed}:${options.page}:${index}:${section.key}`));
    if (options.labels && section.name) items.push({ kind: "label", key: `label-${index}`, name: section.name });
    const ends = bookends.get(index);
    // A section with bookends starts with a short run of standing books
    // between them, with no stacks or decor inside; the rest of the section
    // follows as usual.
    let rest: readonly T[] = section.books;
    if (ends) {
      const run = `run-${index}`;
      const length = sectionBookendRun(sections, index);
      if (ends.left) {
        items.push({ kind: "decor", key: `bookend-${index}-left`, decor: ends.left, bookend: "left", run });
      }
      for (const book of section.books.slice(0, length)) items.push({ kind: "book", book, run });
      booksSoFar += length;
      if (ends.right) {
        items.push({ kind: "decor", key: `bookend-${index}-right`, decor: ends.right, bookend: "right", run });
      }
      rest = section.books.slice(length);
    }

    const units = options.stacks && rest.length >= STACK_MIN_SECTION ? stackUp(rest, random, seriesSizes) : [...rest];

    let pieces = 0;
    if (every > 0 && (sortedPool.length > 0 || tied.length > 0)) {
      const expected = rest.length / every;
      pieces = Math.floor(expected) + (random() < expected - Math.floor(expected) ? 1 : 0);
    }
    // Gaps between books first, so decor sits among the books; the ends
    // only when a short section has more pieces than gaps. Never inside a
    // series, so a series stands together like on a real shelf, and not
    // right after a run held up by bookends, so the right bookend has books
    // after it or the next section.
    const inner = Array.from({ length: Math.max(0, units.length - 1) }, (_, i) => i + 1).filter(
      (gap) => !sameSeries(lastBook(units[gap - 1]), firstBook(units[gap])),
    );
    // The section's ends count too: with some sorts a series runs on into
    // the next section, and nothing goes between its books there either.
    const before = sections[index - 1]?.books.at(-1);
    const after = sections[index + 1]?.books[0];
    const splitsSeries = (gap: number) =>
      units.length > 0 &&
      ((gap === 0 && before !== undefined && sameSeries(before, firstBook(units[0]))) ||
        (gap === units.length && after !== undefined && sameSeries(lastBook(units[units.length - 1]), after)));
    const gaps = [...shuffleInPlace(inner, random), ...shuffleInPlace([0, units.length], random)].filter(
      (gap) => !(gap === 0 && ends) && !splitsSeries(gap),
    );
    // A piece tied to books (Goes with) first takes a gap right beside
    // its books, once a page, and counts toward the section's pieces.
    const tiedAt = new Map<number, ShelfDecor>();
    if (every > 0) {
      const unitBooks = (unit: T | T[]) => (Array.isArray(unit) ? unit : [unit]);
      for (const { decor, ties } of tied) {
        if (used.has(decor.id) || usedLooks.has(decorLook(decor))) continue;
        const beside = gaps.filter(
          (gap) =>
            !tiedAt.has(gap) &&
            [units[gap - 1], units[gap]].some((unit) => unit !== undefined && unitBooks(unit).some((b) => tiedToBook(ties, b))),
        );
        if (beside.length === 0) continue;
        tiedAt.set(beside[Math.floor(random() * beside.length)], decor);
        used.add(decor.id);
        usedLooks.add(decorLook(decor));
      }
    }
    const decorAt = new Set(
      gaps.filter((gap) => !tiedAt.has(gap)).slice(0, Math.max(0, Math.min(pieces, gaps.length) - tiedAt.size)),
    );
    const bookTags = sectionTags(section, options.sort);

    for (let i = 0; i <= units.length; i++) {
      const place = (decor: ShelfDecor) => {
        used.add(decor.id);
        usedLooks.add(decorLook(decor));
        lastPlaced.set(decorLook(decor), booksSoFar);
        items.push({ kind: "decor", key: `decor-${index}-${i}`, decor });
      };
      const tiedDecor = tiedAt.get(i);
      if (tiedDecor) place(tiedDecor);
      else if (decorAt.has(i)) {
        // Pieces placed within the last MIN_DECOR_REPEAT_BOOKS books are
        // blocked, so one piece never shows on nearby rows.
        const near = (d: ShelfDecor) => booksSoFar - (lastPlaced.get(decorLook(d)) ?? -Infinity) < MIN_DECOR_REPEAT_BOOKS;
        const blocked = new Set(sortedPool.filter(near).map((d) => d.id));
        const shown = new Set(sortedPool.filter((d) => usedLooks.has(decorLook(d))).map((d) => d.id));
        const decor = pickDecor(sortedPool, bookTags, shown, random, blocked);
        if (decor) place(decor);
      }
      const unit = units[i];
      if (unit === undefined) continue;
      booksSoFar += Array.isArray(unit) ? unit.length : 1;
      if (Array.isArray(unit)) items.push({ kind: "stack", key: `stack-${index}-${i}`, books: unit });
      else items.push({ kind: "book", book: unit });
    }
  });
  return items;
}

// ---------- Gap fillers ----------

// Wrapping can leave a row ending well short of the shelf's side (Melissa,
// Dec 28). The browser fills such a gap with a spare piece of decor that
// fits it (see ShelfPlaqueFit). These are the pieces it may use, at most
// MAX_FILLERS of them, each once: regular pieces (no bookends), each with
// the sections its theme suits, whether it suits any section and,
// for a piece tied to books (Goes with), the books on this page it may
// stand beside. Pieces not yet on the page come first. With decor off
// there are none.
export const MAX_FILLERS = 8;

export interface FillerDecor {
  decor: ShelfDecor;
  // The piece's look, so the browser keeps it off rows near another copy.
  look: string;
  // The sections its theme suits.
  sections: number[];
  // Whether it suits any section too (no tags, or cozy or cute).
  general: boolean;
  books: string[] | null;
}

export function fillerDecor<T extends ShelfBook>(
  books: readonly T[],
  pool: readonly ShelfDecor[],
  items: readonly ShelfItem<T>[],
  options: Pick<ShelfLayoutOptions, "sort" | "density">,
): FillerDecor[] {
  if (booksPerPiece(options.density) === 0) return [];
  const sections = sectionsFor(books, options.sort);
  const tagsOf = sections.map((section) => sectionTags(section, options.sort));
  const shown = new Set(items.flatMap((item) => (item.kind === "decor" ? [decorLook(item.decor)] : [])));
  const looks = new Set<string>();
  const fillers: FillerDecor[] = [];
  const pieces = [...pool]
    .filter((decor) => bookendSide(decor) === null)
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  for (const decor of pieces) {
    const look = decorLook(decor);
    if (looks.has(look)) continue;
    const ties = decorTies(decor.tags);
    let filler: FillerDecor | null = null;
    if (ties) {
      const tiedBooks = books.filter((book) => tiedToBook(ties, book)).map((book) => book.id);
      if (tiedBooks.length > 0) filler = { decor, look, sections: [], general: false, books: tiedBooks };
    } else {
      // A piece can fit some sections by its theme and still suit any
      // (a fantasy lantern tagged cozy): its own sections come first.
      const fits = tagsOf.flatMap((tags, index) => (fitsSection(decor, tags) ? [index] : []));
      const general = suitsAnySection(decor);
      if (fits.length > 0 || general) filler = { decor, look, sections: fits, general, books: null };
    }
    if (!filler) continue;
    looks.add(look);
    fillers.push(filler);
  }
  // Pieces not on the page yet first, then the rest, each in a fixed order.
  // A piece tied to books shows once a page, so one already shown isn't
  // offered again.
  const fresh = fillers.filter((filler) => !shown.has(filler.look));
  const again = fillers.filter((filler) => shown.has(filler.look) && filler.books === null);
  return [...fresh, ...again].slice(0, MAX_FILLERS);
}

// Which section each book on the page is in, by book id, so the browser
// knows which pieces suit a row.
export function sectionOfBooks<T extends ShelfBook>(books: readonly T[], sort: ShelfSort): Map<string, number> {
  const map = new Map<string, number>();
  sectionsFor(books, sort).forEach((section, index) => {
    for (const book of section.books) map.set(book.id, index);
  });
  return map;
}

// Which series a book is in, by author, as the page marks it for the
// browser so a filler never goes between two books of one series (see
// sameSeries); undefined for a book in no series.
export function seriesMark(book: ShelfBook): string | undefined {
  return shelfSeriesKey(book) ?? undefined;
}

// The look of a piece, as the page marks it for the browser.
export function decorLookOf(decor: ShelfDecor): string {
  return decorLook(decor);
}

// The shelf as the page draws it: a run held up by bookends kept together
// as one group, so a row break can never part a bookend from its books (the
// shelf rows wrap). Everything else stands on its own. A label plaque isn't
// a thing on the shelf: it hangs on the board's front edge under the first
// thing of its section (issue #130), so it rides on that unit as `label`.
export type ShelfUnit<T> =
  | { kind: "item"; item: ShelfItem<T>; label?: ShelfPlaque }
  | { kind: "bookend-group"; key: string; items: ShelfItem<T>[]; label?: ShelfPlaque };

export interface ShelfPlaque {
  name: string;
  // Pixels: about as wide as the section's first row of things, so a short
  // section's plaque doesn't run under the next section's.
  maxWidth: number;
}

function holdsBooks<T>(item: ShelfItem<T> | undefined): boolean {
  return item?.kind === "book" || item?.kind === "stack";
}

function runOf<T>(item: ShelfItem<T> | undefined): string | undefined {
  return item && (item.kind === "book" || item.kind === "decor") ? item.run : undefined;
}

export function groupBookends<T>(items: readonly ShelfItem<T>[]): ShelfUnit<T>[] {
  const units: ShelfUnit<T>[] = [];
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    // A run held up by bookends: the bookends and every book between them.
    const run = runOf(item);
    if (run !== undefined) {
      const group = [item];
      while (runOf(items[i + 1]) === run) group.push(items[++i]);
      if (group.some((member) => member.kind === "decor" && member.bookend)) {
        units.push({ kind: "bookend-group", key: `group-${run}`, items: group });
      } else {
        units.push(...group.map((member) => ({ kind: "item" as const, item: member })));
      }
      continue;
    }
    // A bookend with no run (built by hand): joined with the book beside it.
    if (item.kind === "decor" && item.bookend === "left" && holdsBooks(items[i + 1])) {
      const group = [item, items[i + 1]];
      i++;
      // A one-book run held from both sides stays in one group.
      const next = items[i + 1];
      if (next?.kind === "decor" && next.bookend === "right") {
        group.push(next);
        i++;
      }
      units.push({ kind: "bookend-group", key: `group-${shelfItemKey(item)}`, items: group });
      continue;
    }
    const last = units[units.length - 1];
    if (item.kind === "decor" && item.bookend === "right" && last?.kind === "item" && holdsBooks(last.item)) {
      units[units.length - 1] = {
        kind: "bookend-group",
        key: `group-${shelfItemKey(item)}`,
        items: [last.item, item],
      };
      continue;
    }
    units.push({ kind: "item", item });
  }
  return units;
}

// A bookend group as the page draws it, in parts. A hold is a bookend and
// the book beside it, drawn as one piece that never wraps apart, so a left
// bookend always has a book after it on its row and is never the last thing
// on a row, and a right bookend always has a book before it and is never the
// first thing on a row. The books between the holds are loose: on a shelf
// too narrow for the whole run (a phone), the group gives way to the row and
// those books may wrap, but the bookends stay with their books.
export interface BookendGroupPart<T> {
  hold: "start" | "end" | "both" | null;
  items: ShelfItem<T>[];
}

export function bookendGroupParts<T>(items: readonly ShelfItem<T>[]): BookendGroupPart<T>[] {
  const isEnd = (item: ShelfItem<T> | undefined, side: BookendSide) =>
    item?.kind === "decor" && item.bookend === side;
  const last = items.length - 1;
  // Where the start hold ends (exclusive): just after the left bookend's
  // first book. Where the end hold starts: at the right bookend's last book.
  let headEnd = 0;
  if (isEnd(items[0], "left")) {
    const first = items.findIndex((item, i) => i > 0 && holdsBooks(item));
    if (first < 0) return [{ hold: "both", items: [...items] }];
    headEnd = first + 1;
  }
  let tailStart = items.length;
  if (last > 0 && isEnd(items[last], "right")) {
    let book = -1;
    for (let i = last - 1; i >= 0; i--) {
      if (holdsBooks(items[i])) {
        book = i;
        break;
      }
    }
    if (book < 0) return [{ hold: "both", items: [...items] }];
    tailStart = book;
  }
  // One book held from both sides (or holds that would share a book): the
  // bookends and that book are one piece.
  if (tailStart < headEnd) return [{ hold: "both", items: [...items] }];
  const parts: BookendGroupPart<T>[] = [];
  if (headEnd > 0) parts.push({ hold: "start", items: items.slice(0, headEnd) });
  if (tailStart > headEnd) parts.push({ hold: null, items: items.slice(headEnd, tailStart) });
  if (tailStart < items.length) parts.push({ hold: "end", items: items.slice(tailStart) });
  return parts;
}

// About how wide each thing stands on the shelf, in pixels, matching the
// sizes in globals.css: a standing book's cover, a flat stack's longest
// book, a decor piece's slot. Only used to size plaques.
export const DECOR_SLOT_WIDTH = 91;
const DECOR_SIZE_SLOT_WIDTH: Record<string, number> = { small: 70, medium: DECOR_SLOT_WIDTH, large: 124 };
const ITEM_GAP = 2;

export function itemWidth<T extends { id: string; title: string }>(item: ShelfItem<T>): number {
  switch (item.kind) {
    case "book":
      return standingWidth(item.book, item.run !== undefined);
    case "stack":
      return Math.max(0, ...item.books.map((b) => flatLength(b))) + 7;
    case "decor":
      return item.bookend ? 50 : (DECOR_SIZE_SLOT_WIDTH[item.decor.size ?? "medium"] ?? DECOR_SLOT_WIDTH);
    case "label":
      return 0;
  }
}

// A plaque is never wider than its section (less a little space before the
// next plaque), so plaques of neighboring one-book sections never overlap
// (#134 review): such a plaque shows only the start of its name.
export const MIN_PLAQUE_WIDTH = 16;
const PLAQUE_SPACE = 4;
export const MAX_PLAQUE_WIDTH = 176;

// The units as the page draws them, each section's plaque riding on its
// first unit. A plaque is at most as wide as its section's things (within
// MAX_PLAQUE_WIDTH), and longer names end in "...".
export function shelfUnits<T extends { id: string; title: string }>(items: readonly ShelfItem<T>[]): ShelfUnit<T>[] {
  const grouped = groupBookends(items.filter((item) => item.kind !== "label"));
  // Which unit each plaque goes on: the unit holding the first item after it.
  const unitOf = new Map<ShelfItem<T>, number>();
  grouped.forEach((unit, u) => {
    for (const item of unit.kind === "item" ? [unit.item] : unit.items) unitOf.set(item, u);
  });
  const labels = new Map<number, ShelfPlaque>();
  items.forEach((item, i) => {
    if (item.kind !== "label") return;
    let width = 0;
    let first: number | undefined;
    for (let j = i + 1; j < items.length && items[j].kind !== "label"; j++) {
      first ??= unitOf.get(items[j]);
      width += itemWidth(items[j]) + ITEM_GAP;
    }
    if (first === undefined) return;
    const maxWidth = Math.round(Math.min(MAX_PLAQUE_WIDTH, Math.max(MIN_PLAQUE_WIDTH, width - PLAQUE_SPACE)));
    labels.set(first, { name: item.name, maxWidth });
  });
  return grouped.map((unit, u) => {
    const label = labels.get(u);
    return label ? { ...unit, label } : unit;
  });
}

// A plaque's widest, as CSS. Widths are worked out for a desktop row, and
// books shrink with the row on a phone, so the cap shrinks with them
// (decor pieces don't shrink, which only leaves a little more room).
export function plaqueMaxWidthCss(maxWidth: number): string {
  return `calc(var(--shelf-cover) * ${Number((maxWidth / SHELF_COVER_ROOM).toFixed(4))})`;
}

// A React key for one shelf item.
export function shelfItemKey<T extends { id: string }>(item: ShelfItem<T>): string {
  return item.kind === "book" ? item.book.id : item.key;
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
  // The colors of a spine or plain cover with no cover picture to take a
  // color from.
  tone: SpineTone;
  pattern: SpinePattern;
  // How tall the book stands, as a percent of the room on a shelf row.
  heightPercent: number;
}

// The room a standing book has on a desktop shelf row, in pixels: the 11rem
// row less its 0.9rem top padding and the 14px plank (see .bookshelf in
// globals.css).
export const SHELF_COVER_ROOM = 148;
// A book standing face out is as wide as a usual paperback, two thirds of
// its height.
export const COVER_ASPECT = 2 / 3;
// A book lying flat shows its spine, nearly as long as the book is tall.
export const FLAT_LENGTH = 0.92;
// A spine photo is drawn at its own shape (width over height): the book
// stands at its usual height (one height for a whole series, issue #164)
// and is as wide as the photo's own proportions make it, so the whole photo
// shows and none of its lettering is cut off (issue #173). These bounds only
// guard against a broken saved shape: no real spine is thinner than the
// floor, and a photo is always turned upright, so it's never wider than tall.
export const MIN_SPINE_ASPECT = 0.02;
export const MAX_SPINE_ASPECT = 1;
// A flat book is as thick as its spine is wide, but never thicker than this
// share of its height, so a stack of three always fits on its shelf.
const MAX_FLAT_THICKNESS = 0.3;
// About one standing book in this many with a cover picture (and no spine
// photo) faces out, as a display copy (issue #140).
const FACE_OUT_EVERY = 12;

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

// A volume number in a title ("Steel Ball Run, Vol. 3", "Vol. #3", "Book 2",
// "#4"). The last one counts, with everything before it as the series'
// name, so "Part 7: Steel Ball Run, Vol. 3" keeps "Part 7" in the name.
const TITLE_VOLUME = /(?:\b(?:vol(?:ume)?|book|bk)\.?\s*#?\s*|#\s*)\d+(?:\.\d+)?\b/gi;

function titleBeforeVolume(title: string): string | null {
  const last = [...title.matchAll(TITLE_VOLUME)].at(-1);
  return last && last.index > 0 ? title.slice(0, last.index) : null;
}

// A series name as words only: "Steel Ball Run" and "steel ball run," match.
function seriesNameWords(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

// The series a book belongs to on the shelf, as a key: its series field
// when it has one, or else the title before a volume number, for volumes
// whose series field is still blank (issue #164). Both give the same key
// for the same name, so a volume whose series field is filled in still
// matches its blank-series siblings. Always with the author, so two
// authors' series of one name stay apart. Null for a book on its own.
// Each edition is its own series on the shelf (issue #166), so a series
// owned in two editions stands as two runs, each at its own height.
export function shelfSeriesKey(book: {
  title: string;
  author?: string | null;
  seriesName?: string | null;
  edition?: string | null;
}): string | null {
  const author = authorSortKey(book.author ?? null);
  const series = book.seriesName?.trim();
  const before = series ? null : titleBeforeVolume(book.title.trim());
  const name = series ? seriesNameWords(series) : before ? seriesNameWords(before) : "";
  const edition = editionKey(book.edition);
  return name ? `${name}|${author}${edition ? `|${edition}` : ""}` : null;
}

// How a book sorts among an author's books outside a series: a volume by
// the title before its volume number, so the volumes of one title stand
// together, edition by edition; any other book by its title.
function volumeGroupKey(title: string): { key: string; volume: boolean } {
  const before = titleBeforeVolume(title.trim());
  return before ? { key: titleSortKey(before), volume: true } : { key: titleSortKey(title), volume: false };
}

// How many books of each series (by shelfSeriesKey) there are.
export function shelfSeriesSizes(books: readonly ShapeBook[]): Map<string, number> {
  const sizes = new Map<string, number>();
  for (const book of books) {
    const key = shelfSeriesKey(book);
    if (key) sizes.set(key, (sizes.get(key) ?? 0) + 1);
  }
  return sizes;
}

export function spineLook(book: {
  id: string;
  title?: string;
  author?: string | null;
  seriesName?: string | null;
  edition?: string | null;
}): SpineLook {
  const hash = hashString(book.id);
  const tone = SPINE_TONES[hash % SPINE_TONES.length];
  const pattern = SPINE_PATTERNS[(hash >>> 4) % SPINE_PATTERNS.length];
  // Books differ a little in height, as on a real shelf, but stay close so
  // no book towers over its neighbors (issue #140). Every book in a series
  // stands at the same height, so a series row looks level (issue #164).
  const series = book.title === undefined ? null : shelfSeriesKey({ ...book, title: book.title });
  const heightHash = series ? hashString(series) : hash;
  const heightPercent = 90 + ((heightHash >>> 8) % 11); // 90 to 100
  return { tone, pattern, heightPercent };
}

// What a book's shape on the shelf needs to know about it.
export interface ShapeBook {
  id: string;
  title: string;
  author?: string | null;
  seriesName?: string | null;
  edition?: string | null;
  coverImagePath?: string | null;
  spineImagePath?: string | null;
  spineAspect?: number | null;
}

export interface BookShape {
  // spine: standing spine out, as on a real shelf (the default); face: a
  // display copy standing face out, showing its cover picture.
  stance: "spine" | "face";
  // Width over height when standing.
  widthRatio: number;
  // Thickness over height when lying flat.
  flatThickness: number;
  // The title written along a spine: its size (m, or s for a long title)
  // and how many columns it takes. A spine photo needs neither.
  titleSize: "m" | "s";
  titleColumns: number;
}

// How a title fits along a spine: m type (7.5% of the book's height) takes
// about 18 characters to a column, s type (6%) about 22. A spine grows a
// column at a time so the whole title fits, up to about 88 characters.
function spineTitleFit(title: string): { size: "m" | "s"; columns: number } {
  const length = title.trim().length;
  if (length <= 52) return { size: "m", columns: length <= 16 ? 1 : length <= 34 ? 2 : 3 };
  return { size: "s", columns: Math.min(4, Math.ceil(length / 22)) };
}

// spineOut: the book stands in a run held up by bookends, so it always
// stands spine out: a bookend holds spines, and one beside a face-out cover
// makes no sense (Melissa, Dec 28).
export function bookShape(book: ShapeBook, spineOut = false): BookShape {
  const fit = spineTitleFit(book.title);
  const hash = hashString(book.id);
  const photo = book.spineImagePath && book.spineAspect ? book.spineAspect : null;
  const faceOut = !spineOut && !photo && !!book.coverImagePath && (hash >>> 20) % FACE_OUT_EVERY === 0;
  const spineWidth = photo
    ? Math.min(MAX_SPINE_ASPECT, Math.max(MIN_SPINE_ASPECT, photo))
    : fit.size === "m"
      ? 0.11 + 0.083 * fit.columns
      : 0.11 + 0.067 * fit.columns;
  // Lying flat, a spine photo runs FLAT_LENGTH of the book's height, so the
  // book is that share as thick as the photo is wide, keeping the photo's
  // shape (issue #173).
  const flatWidth = photo ? spineWidth * FLAT_LENGTH : spineWidth;
  return {
    stance: faceOut ? "face" : "spine",
    widthRatio: faceOut ? COVER_ASPECT : spineWidth,
    flatThickness: Math.min(MAX_FLAT_THICKNESS, flatWidth),
    titleSize: fit.size,
    titleColumns: fit.columns,
  };
}

// How wide a book stands on a desktop shelf, in pixels.
export function standingWidth(book: ShapeBook, spineOut = false): number {
  return Math.round((SHELF_COVER_ROOM * spineLook(book).heightPercent * bookShape(book, spineOut).widthRatio) / 100);
}

// How long a book lying flat in a stack is, in pixels on a desktop shelf
// (the page sizes it from the row height, so it shrinks with the row on a
// phone).
export function flatLength(book: ShapeBook): number {
  return Math.round((SHELF_COVER_ROOM * spineLook(book).heightPercent * FLAT_LENGTH) / 100);
}

// How many lines a flat book's title takes on its label: as many as its
// thickness has room for.
export function flatTitleLines(book: ShapeBook): 2 | 3 {
  return bookShape(book).flatThickness >= 0.25 ? 3 : 2;
}

// How big a plain cover's title is, so a short title fills the cover and a
// long one still fits whole: s, m, l, xl or xxl, from biggest to smallest
// (xxl, for titles over 100 characters, fits about 240 characters; a
// longer one ends in "..." and shows whole when pointed at). A
// long word gets a smaller size too, so it fits across the cover instead of
// breaking in the middle.
export type CoverTitleSize = "s" | "m" | "l" | "xl" | "xxl";
const COVER_TITLE_SIZES: readonly CoverTitleSize[] = ["s", "m", "l", "xl", "xxl"];

export function coverTitleSize(title: string): CoverTitleSize {
  const text = title.trim();
  const length = text.length;
  const byLength = length <= 14 ? 0 : length <= 32 ? 1 : length <= 60 ? 2 : length <= 100 ? 3 : 4;
  const longestWord = Math.max(0, ...text.split(/\s+/).map((word) => word.length));
  const byWord = longestWord <= 7 ? 0 : longestWord <= 9 ? 1 : longestWord <= 12 ? 2 : 3;
  return COVER_TITLE_SIZES[Math.max(byLength, byWord)];
}

// How a spine reads to a screen reader or an agent: the title and author,
// plus "reading now" for a book being read.
export function spineLabel(book: Pick<ShelfBook, "title" | "author" | "readStatus" | "copyLabel">): string {
  const by = book.author ? ` by ${book.author}` : "";
  const copy = book.copyLabel ? ` (${book.copyLabel})` : "";
  const reading = book.readStatus === "READING" ? ", reading now" : "";
  return `${book.title}${by}${copy}${reading}`;
}

// The href for a shelf view, keeping show/format/sort/page and dropping
// any that match the view the bookshelf opens on: `base`, the owner's saved
// default view, or the built-in one (All books, Any format, by author). A
// value that differs from the saved default is always kept, even the
// built-in one, so the link shows the same books.
export function shelfHref(params: {
  show?: ShelfShow;
  format?: ShelfFormat;
  sort?: ShelfSort;
  page?: number;
  saved?: string;
  base?: { show: ShelfShow; format: ShelfFormat; sort: ShelfSort };
}): string {
  const base = params.base ?? { show: "all", format: "any", sort: "author" };
  const search = new URLSearchParams();
  if (params.show && params.show !== base.show) search.set("show", params.show);
  if (params.format && params.format !== base.format) search.set("format", params.format);
  if (params.sort && params.sort !== base.sort) search.set("sort", params.sort);
  if (params.page && params.page > 1) search.set("page", String(params.page));
  if (params.saved) search.set("saved", params.saved);
  const query = search.toString();
  return query ? `/bookshelf?${query}` : "/bookshelf";
}
