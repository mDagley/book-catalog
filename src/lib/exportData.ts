// Loads every row for the CSV downloads (issue #101). No limit: the point of
// the export is a complete copy, unlike the Books list, which pages.
import type { Prisma } from "@prisma/client";
import { ensureBookCategories } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { bookReadDate } from "@/lib/readDate";
import { splitDecorTags } from "@/lib/decorAssets";
import {
  catalogCsv,
  copiesCsv,
  decorCsv,
  readingCsv,
  tbrCsv,
  type CatalogExportBook,
  type CopyExportRow,
  type DecorExportPiece,
  type ExportList,
} from "@/lib/csvExport";

// The book's finished day by the same rule as its own page (bookReadDate):
// the date typed on its edit page, else the latest day Audiobookshelf says
// one of its ebook or audiobook copies was finished. That one is a moment in
// time, so it becomes the server's local calendar day, as the reading
// tracker's copy-from-catalog does.
function finishedDay(book: Parameters<typeof bookReadDate>[0]): Date | null {
  const readDate = bookReadDate(book);
  if (!readDate) return null;
  if (readDate.source === "manual") return readDate.date;
  const d = readDate.date;
  return new Date(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()));
}

// What the catalog download reads of each book. The bulk edit
// (src/lib/bulkEdit.ts) reads the same, so it compares an uploaded row with
// exactly what the download showed.
export const CATALOG_EXPORT_SELECT = {
  id: true,
  title: true,
  author: true,
  isbn: true,
  readStatus: true,
  rating: true,
  finishedOn: true,
  genre: true,
  themes: true,
  shelfTags: true,
  category: true,
  subcategory: true,
  seriesName: true,
  seriesPosition: true,
  language: true,
  isbnReview: true,
  copies: { select: { format: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  ebookCopies: { select: { absFinishedAt: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
  audiobookCopies: { select: { absFinishedAt: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
} as const satisfies Prisma.BookSelect;

export type CatalogExportSource = Prisma.BookGetPayload<{ select: typeof CATALOG_EXPORT_SELECT }>;

export function toCatalogExportBook(b: CatalogExportSource): CatalogExportBook {
  const isbnsOf = (copies: { isbn: string | null }[]) => copies.flatMap((c) => (c.isbn ? [c.isbn] : []));
  return {
    id: b.id,
    title: b.title,
    author: b.author,
    isbn: b.isbn,
    printIsbns: isbnsOf(b.copies),
    ebookIsbns: isbnsOf(b.ebookCopies),
    audiobookIsbns: isbnsOf(b.audiobookCopies),
    isbnReview: b.isbnReview,
    readStatus: b.readStatus,
    rating: b.rating,
    finishedOn: finishedDay(b),
    physicalFormats: b.copies.map((c) => c.format),
    ebookCopies: b.ebookCopies.length,
    audiobookCopies: b.audiobookCopies.length,
    genre: b.genre,
    themes: b.themes,
    shelfTags: b.shelfTags,
    category: b.category,
    subcategory: b.subcategory,
    seriesName: b.seriesName,
    seriesPosition: b.seriesPosition,
    language: b.language,
  };
}

export async function loadCatalogExport(): Promise<CatalogExportBook[]> {
  // The category column needs every book's category worked out.
  await ensureBookCategories();
  const books = await prisma.book.findMany({
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: CATALOG_EXPORT_SELECT,
  });
  return books.map(toCatalogExportBook);
}

// What the copies download reads of each print copy. The copies bulk edit
// (src/lib/copyBulkEdit.ts) reads the same, so it compares an uploaded row
// with exactly what the download showed.
export const COPY_EXPORT_SELECT = {
  id: true,
  bookId: true,
  format: true,
  edition: true,
  publisher: true,
  publishYear: true,
  isbn: true,
  createdAt: true,
  book: { select: { title: true, author: true, seriesName: true, seriesPosition: true } },
} as const satisfies Prisma.PhysicalCopySelect;

export type CopyExportSource = Prisma.PhysicalCopyGetPayload<{ select: typeof COPY_EXPORT_SELECT }>;

// Each copy's place among its book's print copies, oldest first (the order
// the book's page lists them in).
export async function copyNumbers(bookIds: readonly string[]): Promise<Map<string, { number: number; count: number }>> {
  const copies = await prisma.physicalCopy.findMany({
    where: { bookId: { in: [...bookIds] } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, bookId: true },
  });
  const byBook = new Map<string, string[]>();
  for (const c of copies) byBook.set(c.bookId, [...(byBook.get(c.bookId) ?? []), c.id]);
  const out = new Map<string, { number: number; count: number }>();
  for (const ids of byBook.values()) ids.forEach((id, i) => out.set(id, { number: i + 1, count: ids.length }));
  return out;
}

export function toCopyExportRow(c: CopyExportSource, place: { number: number; count: number } | undefined): CopyExportRow {
  return {
    id: c.id,
    bookId: c.bookId,
    title: c.book.title,
    author: c.book.author,
    seriesName: c.book.seriesName,
    seriesPosition: c.book.seriesPosition,
    copyNumber: place?.number ?? 1,
    copyCount: place?.count ?? 1,
    format: c.format,
    edition: c.edition,
    publisher: c.publisher,
    publishYear: c.publishYear,
    isbn: c.isbn,
  };
}

// Every print copy, by book title and then oldest copy first, so a book's
// copies sit together.
export async function loadCopiesExport(): Promise<CopyExportRow[]> {
  const copies = await prisma.physicalCopy.findMany({
    orderBy: [{ book: { title: "asc" } }, { bookId: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: COPY_EXPORT_SELECT,
  });
  const total = new Map<string, number>();
  for (const c of copies) total.set(c.bookId, (total.get(c.bookId) ?? 0) + 1);
  const seen = new Map<string, number>();
  return copies.map((c) => {
    const number = (seen.get(c.bookId) ?? 0) + 1;
    seen.set(c.bookId, number);
    return toCopyExportRow(c, { number, count: total.get(c.bookId) ?? number });
  });
}

// The TBR list as the /tbr page shows it: books not owned yet.
export async function loadTbrExport() {
  return prisma.goodreadsTbrItem.findMany({
    where: { owned: false },
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      author: true,
      isbn: true,
      priority: true,
      releaseDate: true,
      source: true,
      genre: true,
      themes: true,
      shelfTags: true,
    },
  });
}

export async function loadReadingExport() {
  return prisma.readingEntry.findMany({
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: {
      id: true,
      title: true,
      author: true,
      status: true,
      rating: true,
      finishedOn: true,
      source: true,
      bookId: true,
      genre: true,
      themes: true,
    },
  });
}

export const DECOR_EXPORT_SELECT = {
  id: true,
  label: true,
  filename: true,
  tags: true,
  size: true,
  onShelf: true,
} as const satisfies Prisma.DecorAssetSelect;

export function toDecorExportPiece(
  d: Prisma.DecorAssetGetPayload<{ select: typeof DECOR_EXPORT_SELECT }>,
): DecorExportPiece {
  const { plain, ties } = splitDecorTags(d.tags);
  return { id: d.id, label: d.label, filename: d.filename, size: d.size, onShelf: d.onShelf, plainTags: plain, ties };
}

export async function loadDecorExport(): Promise<DecorExportPiece[]> {
  const pieces = await prisma.decorAsset.findMany({
    orderBy: [{ label: "asc" }, { id: "asc" }],
    select: DECOR_EXPORT_SELECT,
  });
  return pieces.map(toDecorExportPiece);
}

export async function buildExportCsv(list: ExportList): Promise<string> {
  switch (list) {
    case "catalog":
      return catalogCsv(await loadCatalogExport());
    case "copies":
      return copiesCsv(await loadCopiesExport());
    case "tbr":
      return tbrCsv(await loadTbrExport());
    case "reading":
      return readingCsv(await loadReadingExport());
    case "decor":
      return decorCsv(await loadDecorExport());
  }
}
