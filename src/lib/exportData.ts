// Loads every row for the CSV downloads (issue #101). No limit: the point of
// the export is a complete copy, unlike the Books list, which pages.
import { prisma } from "@/lib/prisma";
import {
  catalogCsv,
  readingCsv,
  tbrCsv,
  type CatalogExportBook,
  type ExportList,
} from "@/lib/csvExport";

export async function loadCatalogExport(): Promise<CatalogExportBook[]> {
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
      copies: { select: { format: true } },
      _count: { select: { ebookCopies: true, audiobookCopies: true } },
    },
  });
  return books.map((b) => ({
    id: b.id,
    title: b.title,
    author: b.author,
    isbn: b.isbn,
    readStatus: b.readStatus,
    rating: b.rating,
    finishedOn: b.finishedOn,
    physicalFormats: b.copies.map((c) => c.format),
    ebookCopies: b._count.ebookCopies,
    audiobookCopies: b._count.audiobookCopies,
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
