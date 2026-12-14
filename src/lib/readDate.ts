// When a book was read: the date typed on its edit page wins; otherwise the
// latest date Audiobookshelf says one of its ebook or audiobook copies was
// finished. Worked out on read, so nothing is copied into the book itself.

export interface ReadDateSource {
  finishedOn: Date | null;
  ebookCopies?: { absFinishedAt: Date | null }[];
  audiobookCopies?: { absFinishedAt: Date | null }[];
}

export interface ReadDate {
  date: Date;
  // "manual" when typed on the edit page, "abs" when from Audiobookshelf.
  source: "manual" | "abs";
}

export function bookReadDate(book: ReadDateSource): ReadDate | null {
  if (book.finishedOn) return { date: book.finishedOn, source: "manual" };
  let latest: Date | null = null;
  for (const copy of [...(book.ebookCopies ?? []), ...(book.audiobookCopies ?? [])]) {
    if (copy.absFinishedAt && (!latest || copy.absFinishedAt > latest)) latest = copy.absFinishedAt;
  }
  return latest ? { date: latest, source: "abs" } : null;
}
