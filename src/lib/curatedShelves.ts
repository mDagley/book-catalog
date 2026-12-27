import { Prisma, type ReadStatus, type ShelfSeason } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { resolveListingCover } from "@/lib/listingCover";

// Seasonal shelves and the short list (issue #113): lists the owner fills by
// hand with books from the catalog, the TBR and the reading tracker. See the
// CuratedShelf and CuratedShelfItem models in prisma/schema.prisma. Nothing
// here creates, changes or deletes a catalog Book, a TBR row or a reading
// tracker entry; the only writes are to the shelves and their items.

// The one short list ("up next"). Its row is made by the migration that
// added these tables, and getShortList() makes it again if it ever goes
// missing.
export const SHORT_LIST_ID = "short-list";
export const SHORT_LIST_NAME = "Up next";

// The short list stays small by design: once it holds this many books,
// Add is refused until one comes off. Seasonal shelves have no cap.
export const SHORT_LIST_LIMIT = 10;

export const SHELF_NAME_MAX = 80;
export const SHELF_DESCRIPTION_MAX = 500;

// How many matches the "Add a book" search shows from each place.
export const PICK_SEARCH_LIMIT = 8;

export const SEASON_OPTIONS = [
  { value: "SPRING", label: "Spring" },
  { value: "SUMMER", label: "Summer" },
  { value: "AUTUMN", label: "Autumn" },
  { value: "WINTER", label: "Winter" },
] as const satisfies readonly { value: ShelfSeason; label: string }[];

export const SEASON_LABELS: Record<ShelfSeason, string> = {
  SPRING: "Spring",
  SUMMER: "Summer",
  AUTUMN: "Autumn",
  WINTER: "Winter",
};

// The app's owner lives in Chicago, so the season follows the date there,
// not on the server's clock (which runs in UTC).
const OWNER_TIME_ZONE = "America/Chicago";

// Meteorological seasons for the northern hemisphere: March to May is
// spring, June to August summer, September to November autumn, December to
// February winter.
export function currentSeason(now: Date = new Date()): ShelfSeason {
  const month = Number(
    new Intl.DateTimeFormat("en-US", { timeZone: OWNER_TIME_ZONE, month: "numeric" }).format(now),
  );
  if (month >= 3 && month <= 5) return "SPRING";
  if (month >= 6 && month <= 8) return "SUMMER";
  if (month >= 9 && month <= 11) return "AUTUMN";
  return "WINTER";
}

export interface ShelfInput {
  name: string;
  description: string;
  season: string;
}

export interface ParsedShelfInput {
  name: string;
  description: string | null;
  season: ShelfSeason | null;
}

export function parseShelfInput(input: ShelfInput): ParsedShelfInput | { error: string } {
  const name = input.name.trim();
  if (!name) return { error: "A shelf needs a name" };
  if (name.length > SHELF_NAME_MAX) {
    return { error: `A shelf name must be ${SHELF_NAME_MAX} characters or fewer` };
  }
  const description = input.description.trim();
  if (description.length > SHELF_DESCRIPTION_MAX) {
    return { error: `A description must be ${SHELF_DESCRIPTION_MAX} characters or fewer` };
  }
  const season = input.season.trim();
  if (season && !SEASON_OPTIONS.some((opt) => opt.value === season)) {
    return { error: "Choose a season from the list" };
  }
  return {
    name,
    description: description || null,
    season: (season || null) as ShelfSeason | null,
  };
}

// The page a shelf lives on.
export function shelfPath(shelfId: string): string {
  return shelfId === SHORT_LIST_ID ? "/up-next" : `/seasonal/${encodeURIComponent(shelfId)}`;
}

export async function getShortList() {
  return prisma.curatedShelf.upsert({
    where: { id: SHORT_LIST_ID },
    create: { id: SHORT_LIST_ID, kind: "SHORT_LIST", name: SHORT_LIST_NAME },
    update: {},
  });
}

export async function createSeasonalShelf(input: ParsedShelfInput): Promise<string> {
  const shelf = await prisma.curatedShelf.create({
    data: { kind: "SEASONAL", ...input },
    select: { id: true },
  });
  return shelf.id;
}

// Only seasonal shelves can be renamed or deleted; the short list is fixed.
export async function updateSeasonalShelf(id: string, input: ParsedShelfInput): Promise<boolean> {
  const result = await prisma.curatedShelf.updateMany({
    where: { id, kind: "SEASONAL" },
    data: input,
  });
  return result.count > 0;
}

// Deletes the shelf and its list of books (the books themselves stay where
// they are).
export async function deleteSeasonalShelf(id: string): Promise<boolean> {
  const result = await prisma.curatedShelf.deleteMany({ where: { id, kind: "SEASONAL" } });
  return result.count > 0;
}

// Where a book on a shelf comes from.
export type ShelfItemSource = "book" | "tbr" | "reading";

export const SHELF_ITEM_SOURCES: readonly ShelfItemSource[] = ["book", "tbr", "reading"];

export function isShelfItemSource(value: string): value is ShelfItemSource {
  return (SHELF_ITEM_SOURCES as readonly string[]).includes(value);
}

export type AddToShelfResult =
  | { ok: true }
  | { error: "shelf-not-found" | "book-not-found" | "duplicate" | "short-list-full" };

function sourceLink(
  source: ShelfItemSource,
  sourceId: string,
): { bookId: string } | { tbrItemId: string } | { readingEntryId: string } {
  if (source === "book") return { bookId: sourceId };
  if (source === "tbr") return { tbrItemId: sourceId };
  return { readingEntryId: sourceId };
}

async function findSourceBook(
  tx: Prisma.TransactionClient,
  source: ShelfItemSource,
  sourceId: string,
): Promise<{ title: string; author: string | null; catalogBookId: string | null } | null> {
  const select = { title: true, author: true } as const;
  if (source === "book") {
    const book = await tx.book.findUnique({ where: { id: sourceId }, select });
    return book && { ...book, catalogBookId: sourceId };
  }
  if (source === "tbr") {
    const row = await tx.goodreadsTbrItem.findUnique({ where: { id: sourceId }, select });
    return row && { ...row, catalogBookId: null };
  }
  const entry = await tx.readingEntry.findUnique({ where: { id: sourceId }, select: { ...select, bookId: true } });
  return entry && { title: entry.title, author: entry.author, catalogBookId: entry.bookId };
}

// Locks a shelf's row until the transaction ends, so two Adds or Moves on
// the same shelf run one after the other. Without it, two Adds at once
// could both see nine books on the short list (or the same last position)
// and both go through, and two Moves could swap from stale positions.
async function lockShelf(tx: Prisma.TransactionClient, shelfId: string): Promise<boolean> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "CuratedShelf" WHERE "id" = ${shelfId} FOR UPDATE`;
  return rows.length > 0;
}

// Puts a book at the end of a shelf. Refuses a book already on that shelf
// and, on the short list, a book past SHORT_LIST_LIMIT.
export async function addToShelf(
  shelfId: string,
  source: ShelfItemSource,
  sourceId: string,
): Promise<AddToShelfResult> {
  if (shelfId === SHORT_LIST_ID) await getShortList();
  try {
    return await prisma.$transaction(async (tx) => {
      if (!(await lockShelf(tx, shelfId))) return { error: "shelf-not-found" } as const;
      const shelf = await tx.curatedShelf.findUnique({
        where: { id: shelfId },
        select: { kind: true, _count: { select: { items: true } } },
      });
      if (!shelf) return { error: "shelf-not-found" } as const;

      const book = await findSourceBook(tx, source, sourceId);
      if (!book) return { error: "book-not-found" } as const;

      const link = sourceLink(source, sourceId);
      // The same catalog book counts once, whether it was added as the
      // catalog book or as a reading tracker entry linked to it.
      const sameCatalogBook = book.catalogBookId
        ? [{ bookId: book.catalogBookId }, { readingEntry: { bookId: book.catalogBookId } }]
        : [];
      const existing = await tx.curatedShelfItem.findFirst({
        where: { shelfId, OR: [link, ...sameCatalogBook] },
        select: { id: true },
      });
      if (existing) return { error: "duplicate" } as const;

      if (shelf.kind === "SHORT_LIST" && shelf._count.items >= SHORT_LIST_LIMIT) {
        return { error: "short-list-full" } as const;
      }

      const last = await tx.curatedShelfItem.aggregate({
        where: { shelfId },
        _max: { position: true },
      });
      await tx.curatedShelfItem.create({
        data: {
          shelfId,
          title: book.title,
          author: book.author,
          position: (last._max.position ?? 0) + 1,
          ...link,
        },
      });
      return { ok: true } as const;
    });
  } catch (error) {
    // Two Adds of the same book at once: the unique index catches the second.
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
      return { error: "duplicate" };
    }
    throw error;
  }
}

// Takes a book off a shelf. Returns the shelf it was on, or null when it
// was already gone.
// Holds the shelf's lock, so it can't take away a book that a Move on the
// same shelf is swapping.
export async function removeShelfItem(itemId: string): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    const item = await tx.curatedShelfItem.findUnique({ where: { id: itemId }, select: { shelfId: true } });
    if (!item) return null;
    await lockShelf(tx, item.shelfId);
    const result = await tx.curatedShelfItem.deleteMany({ where: { id: itemId } });
    return result.count > 0 ? item.shelfId : null;
  });
}

// Swaps a book with the one above or below it on its shelf. Returns the
// shelf id, or null when the item is gone. Moving the first book up or the
// last one down leaves the order as it was.
export async function moveShelfItem(itemId: string, direction: "up" | "down"): Promise<string | null> {
  return prisma.$transaction(async (tx) => {
    const found = await tx.curatedShelfItem.findUnique({ where: { id: itemId }, select: { shelfId: true } });
    if (!found) return null;
    await lockShelf(tx, found.shelfId);
    // Read the position again now that no other Move or Add on this shelf
    // can change it.
    const item = await tx.curatedShelfItem.findUnique({
      where: { id: itemId },
      select: { id: true, shelfId: true, position: true },
    });
    if (!item) return null;
    const neighbor = await tx.curatedShelfItem.findFirst({
      where:
        direction === "up"
          ? { shelfId: item.shelfId, position: { lt: item.position } }
          : { shelfId: item.shelfId, position: { gt: item.position } },
      orderBy: { position: direction === "up" ? "desc" : "asc" },
      select: { id: true, position: true },
    });
    if (neighbor) {
      await tx.curatedShelfItem.update({ where: { id: item.id }, data: { position: neighbor.position } });
      await tx.curatedShelfItem.update({ where: { id: neighbor.id }, data: { position: item.position } });
    }
    return item.shelfId;
  });
}

// One book as a shelf page shows it.
export interface ShelfItemView {
  id: string;
  title: string;
  author: string | null;
  coverImagePath: string | null;
  source: ShelfItemSource | null;
  // Where to open the book, or null when the book it came from was deleted.
  href: string | null;
  // The catalog book's read status, the reading tracker entry's status, or
  // null for a TBR row (see owned).
  status: ReadStatus | null;
  // For a TBR row: whether a copy is in the catalog.
  owned: boolean | null;
  // Read or Did Not Finish, so the short list can suggest taking it off.
  finished: boolean;
}

const coverSelect = { select: { coverImagePath: true } } as const;
const bookCoverSelect = {
  copies: coverSelect,
  ebookCopies: coverSelect,
  audiobookCopies: coverSelect,
} as const;

const itemInclude = {
  book: { select: { id: true, readStatus: true, ...bookCoverSelect } },
  tbrItem: { select: { id: true, title: true, owned: true, coverImagePath: true } },
  readingEntry: {
    select: { id: true, status: true, book: { select: bookCoverSelect } },
  },
} satisfies Prisma.CuratedShelfItemInclude;

type ItemWithLinks = Prisma.CuratedShelfItemGetPayload<{ include: typeof itemInclude }>;

function isFinished(status: ReadStatus | null): boolean {
  return status === "READ" || status === "DID_NOT_FINISH";
}

export function toShelfItemView(item: ItemWithLinks): ShelfItemView {
  const base = { id: item.id, title: item.title, author: item.author };
  if (item.book) {
    return {
      ...base,
      coverImagePath: resolveListingCover(item.book),
      source: "book",
      href: `/books/${item.book.id}`,
      status: item.book.readStatus,
      owned: null,
      finished: isFinished(item.book.readStatus),
    };
  }
  if (item.tbrItem) {
    return {
      ...base,
      coverImagePath: item.tbrItem.coverImagePath,
      source: "tbr",
      // The TBR page lists only books not owned yet, so an owned one opens
      // a catalog search instead.
      href: item.tbrItem.owned
        ? `/?q=${encodeURIComponent(item.tbrItem.title)}`
        : `/tbr?q=${encodeURIComponent(item.tbrItem.title)}`,
      status: null,
      owned: item.tbrItem.owned,
      finished: false,
    };
  }
  if (item.readingEntry) {
    return {
      ...base,
      coverImagePath: item.readingEntry.book ? resolveListingCover(item.readingEntry.book) : null,
      source: "reading",
      href: `/reading/${item.readingEntry.id}`,
      status: item.readingEntry.status,
      owned: null,
      finished: isFinished(item.readingEntry.status),
    };
  }
  return { ...base, coverImagePath: null, source: null, href: null, status: null, owned: null, finished: false };
}

export interface ShelfView {
  id: string;
  kind: "SEASONAL" | "SHORT_LIST";
  name: string;
  description: string | null;
  season: ShelfSeason | null;
  items: ShelfItemView[];
}

export async function getShelf(id: string): Promise<ShelfView | null> {
  if (id === SHORT_LIST_ID) await getShortList();
  const shelf = await prisma.curatedShelf.findUnique({
    where: { id },
    include: { items: { include: itemInclude, orderBy: [{ position: "asc" }, { createdAt: "asc" }] } },
  });
  if (!shelf) return null;
  return {
    id: shelf.id,
    kind: shelf.kind,
    name: shelf.name,
    description: shelf.description,
    season: shelf.season,
    items: shelf.items.map(toShelfItemView),
  };
}

export interface SeasonalShelfSummary {
  id: string;
  name: string;
  description: string | null;
  season: ShelfSeason | null;
  inSeason: boolean;
  itemCount: number;
  // The first few covers on the shelf, for a small preview.
  previewCovers: string[];
}

const PREVIEW_COVER_COUNT = 4;

// Every seasonal shelf: this season's first, then the rest by name.
export async function listSeasonalShelves(now: Date = new Date()): Promise<SeasonalShelfSummary[]> {
  const season = currentSeason(now);
  const shelves = await prisma.curatedShelf.findMany({
    where: { kind: "SEASONAL" },
    include: {
      _count: { select: { items: true } },
      items: { include: itemInclude, orderBy: { position: "asc" }, take: 12 },
    },
  });
  return shelves
    .map((shelf) => ({
      id: shelf.id,
      name: shelf.name,
      description: shelf.description,
      season: shelf.season,
      inSeason: shelf.season === season,
      itemCount: shelf._count.items,
      previewCovers: shelf.items
        .map((item) => toShelfItemView(item).coverImagePath)
        .filter((path): path is string => path !== null)
        .slice(0, PREVIEW_COVER_COUNT),
    }))
    .sort(
      (a, b) =>
        Number(b.inSeason) - Number(a.inSeason) ||
        a.name.localeCompare(b.name, "en", { sensitivity: "base" }),
    );
}

// One match in the "Add a book" search on a shelf page.
export interface PickCandidate {
  source: ShelfItemSource;
  id: string;
  title: string;
  author: string | null;
  // A short note on where it is: "In your catalog: Read", "TBR: to buy"...
  status: ReadStatus | null;
  owned: boolean | null;
  alreadyOnShelf: boolean;
}

export interface PickSearchResults {
  books: PickCandidate[];
  tbr: PickCandidate[];
  reading: PickCandidate[];
}

// Searches the catalog, the TBR and the reading tracker by title or author,
// up to PICK_SEARCH_LIMIT matches from each, marking the ones already on
// this shelf.
export async function searchShelfCandidates(shelfId: string, query: string): Promise<PickSearchResults> {
  const q = query.trim();
  if (!q) return { books: [], tbr: [], reading: [] };
  const match = {
    OR: [
      { title: { contains: q, mode: "insensitive" as const } },
      { author: { contains: q, mode: "insensitive" as const } },
    ],
  };
  const orderBy = { title: "asc" as const };
  const [books, tbr, reading, onShelf] = await Promise.all([
    prisma.book.findMany({
      where: match,
      orderBy,
      take: PICK_SEARCH_LIMIT,
      select: { id: true, title: true, author: true, readStatus: true },
    }),
    prisma.goodreadsTbrItem.findMany({
      where: match,
      orderBy,
      take: PICK_SEARCH_LIMIT,
      select: { id: true, title: true, author: true, owned: true },
    }),
    prisma.readingEntry.findMany({
      where: match,
      orderBy,
      take: PICK_SEARCH_LIMIT,
      select: { id: true, title: true, author: true, status: true, bookId: true },
    }),
    prisma.curatedShelfItem.findMany({
      where: { shelfId },
      select: { bookId: true, tbrItemId: true, readingEntryId: true, readingEntry: { select: { bookId: true } } },
    }),
  ]);
  // Catalog books on the shelf, added directly or through a linked reading
  // tracker entry (see addToShelf).
  const onBook = new Set(
    onShelf.flatMap((i) => [i.bookId, i.readingEntry?.bookId]).filter((id): id is string => Boolean(id)),
  );
  const onTbr = new Set(onShelf.map((i) => i.tbrItemId).filter(Boolean));
  const onReading = new Set(onShelf.map((i) => i.readingEntryId).filter(Boolean));
  return {
    books: books.map((b) => ({
      source: "book",
      id: b.id,
      title: b.title,
      author: b.author,
      status: b.readStatus,
      owned: null,
      alreadyOnShelf: onBook.has(b.id),
    })),
    tbr: tbr.map((t) => ({
      source: "tbr",
      id: t.id,
      title: t.title,
      author: t.author,
      status: null,
      owned: t.owned,
      alreadyOnShelf: onTbr.has(t.id),
    })),
    reading: reading.map((r) => ({
      source: "reading",
      id: r.id,
      title: r.title,
      author: r.author,
      status: r.status,
      owned: null,
      alreadyOnShelf: onReading.has(r.id) || (r.bookId !== null && onBook.has(r.bookId)),
    })),
  };
}

// The URL to land on after a shelf action: the shelf's page, keeping the
// "Add a book" search the person was on, with a ?saved= confirmation code
// (see SavedNotice).
export function shelfReturnUrl(shelfId: string, input: { q?: string; saved: string }): string {
  const params = new URLSearchParams();
  const q = input.q?.trim();
  if (q) params.set("q", q);
  params.set("saved", input.saved);
  return `${shelfPath(shelfId)}?${params.toString()}`;
}
