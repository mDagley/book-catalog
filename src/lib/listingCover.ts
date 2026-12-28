interface CoverSource {
  coverImagePath: string | null;
}

export interface CoverableBook {
  copies: CoverSource[];
  ebookCopies: CoverSource[];
  audiobookCopies: CoverSource[];
}

// Picks which cover represents a book row in a listing: physical copies
// first (in array order), then ebook copies, then audiobook copies -- the
// first non-null coverImagePath found wins. Applies regardless of any
// active ownership-type filter on the caller's side; this only answers
// "which cover identifies this book," not "which cover matches the
// currently filtered view."
export function resolveListingCover(book: CoverableBook): string | null {
  for (const list of [book.copies, book.ebookCopies, book.audiobookCopies]) {
    const found = list.find((c) => c.coverImagePath !== null);
    if (found) return found.coverImagePath;
  }
  return null;
}

export interface FrontCoverCopy {
  kind: "physical" | "ebook" | "audiobook";
  id: string;
  coverImagePath: string | null;
  // Names the copy as the edit page does, like "physical copy #1".
  label: string;
}

const COPY_LABELS = { physical: "physical copy", ebook: "ebook", audiobook: "audiobook" } as const;

// The copy whose cover a book shows everywhere (the same one
// resolveListingCover picks), so the edit page's Front cover section
// (issue #142) changes the cover people actually see. A book with no cover
// yet gets its first copy, print first. null for a book with no copies.
export function frontCoverCopy(book: {
  copies: (CoverSource & { id: string })[];
  ebookCopies: (CoverSource & { id: string })[];
  audiobookCopies: (CoverSource & { id: string })[];
}): FrontCoverCopy | null {
  const lists = [
    ["physical", book.copies],
    ["ebook", book.ebookCopies],
    ["audiobook", book.audiobookCopies],
  ] as const;
  const pick = (kind: FrontCoverCopy["kind"], list: readonly (CoverSource & { id: string })[], index: number) => ({
    kind,
    id: list[index].id,
    coverImagePath: list[index].coverImagePath,
    label: `${COPY_LABELS[kind]} #${index + 1}`,
  });
  for (const [kind, list] of lists) {
    const index = list.findIndex((c) => c.coverImagePath !== null);
    if (index >= 0) return pick(kind, list, index);
  }
  for (const [kind, list] of lists) {
    if (list.length > 0) return pick(kind, list, 0);
  }
  return null;
}
