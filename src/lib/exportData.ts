// Loads every row for the CSV downloads (issue #101). No limit: the point of
// the export is a complete copy, unlike the Books list, which pages.
import { ensureBookCategories } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { bookReadDate } from "@/lib/readDate";
import {
  catalogCsv,
  readingCsv,
  tbrCsv,
  type CatalogExportBook,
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

export async function loadCatalogExport(): Promise<CatalogExportBook[]> {
  // The category column needs every book's category worked out.
  await ensureBookCategories();
  const books = await prisma.book.findMany({
    orderBy: [{ title: "asc" }, { id: "asc" }],
    select: {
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
      isbnReview: true,
      copies: { select: { format: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      ebookCopies: { select: { absFinishedAt: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
      audiobookCopies: { select: { absFinishedAt: true, isbn: true }, orderBy: [{ createdAt: "asc" }, { id: "asc" }] },
    },
  });
  const isbnsOf = (copies: { isbn: string | null }[]) => copies.flatMap((c) => (c.isbn ? [c.isbn] : []));
  return books.map((b) => ({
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
  }));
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

export async function buildExportCsv(list: ExportList): Promise<string> {
  switch (list) {
    case "catalog":
      return catalogCsv(await loadCatalogExport());
    case "tbr":
      return tbrCsv(await loadTbrExport());
    case "reading":
      return readingCsv(await loadReadingExport());
  }
}
