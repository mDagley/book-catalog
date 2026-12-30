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
// first non-null coverImagePath found wins. So a print cover always shows
// in front of Audiobookshelf's audiobook art; a book with a print copy but
// no print cover shows that art only until the print cover lookups
// (catalogCovers.ts, coverBackfill.ts) find one (issue #176). Applies regardless of any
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
  // Set when the picked print copy has no cover yet and the book shows an
  // ebook or audiobook copy's Audiobookshelf art in its place (issue #176):
  // that copy's label, so the edit page can say where the cover shown comes
  // from until a print cover is saved.
  standInLabel?: string;
}

const COPY_LABELS = { physical: "physical copy", ebook: "ebook", audiobook: "audiobook" } as const;

interface FrontCoverSource extends CoverSource {
  id: string;
  // True when the owner saved this cover by hand (issue #176).
  coverSetByHand?: boolean;
}

// The copy a cover saved in the edit page's Front cover section (issue
// #142) goes on, so it changes the cover people actually see.
//
// A print cover always shows first (see resolveListingCover), so a book
// with a print copy that has a cover gets that copy. A book with a print
// copy but no print cover gets its oldest print copy, even while it shows
// Audiobookshelf's audiobook art in the meantime (issue #176): a cover
// picked here is meant to be the print edition's. The one exception is an
// ebook or audiobook cover the owner saved by hand there: that copy is
// picked, so its cover can be replaced or removed where it is. A book with
// no print copy gets the copy whose cover it shows, or its first copy.
// null for a book with no copies.
export function frontCoverCopy(book: {
  copies: FrontCoverSource[];
  ebookCopies: FrontCoverSource[];
  audiobookCopies: FrontCoverSource[];
}): FrontCoverCopy | null {
  const lists = [
    ["physical", book.copies],
    ["ebook", book.ebookCopies],
    ["audiobook", book.audiobookCopies],
  ] as const;
  const pick = (kind: FrontCoverCopy["kind"], list: readonly FrontCoverSource[], index: number): FrontCoverCopy => ({
    kind,
    id: list[index].id,
    coverImagePath: list[index].coverImagePath,
    label: `${COPY_LABELS[kind]} #${index + 1}`,
  });
  let shown: { copy: FrontCoverCopy; byHand: boolean } | null = null;
  for (const [kind, list] of lists) {
    const index = list.findIndex((c) => c.coverImagePath !== null);
    if (index >= 0) {
      shown = { copy: pick(kind, list, index), byHand: list[index].coverSetByHand === true };
      break;
    }
  }
  if (shown && (shown.copy.kind === "physical" || shown.byHand || book.copies.length === 0)) return shown.copy;
  if (book.copies.length > 0) {
    const oldest = pick("physical", book.copies, 0);
    return shown ? { ...oldest, standInLabel: shown.copy.label } : oldest;
  }
  for (const [kind, list] of lists) {
    if (list.length > 0) return pick(kind, list, 0);
  }
  return null;
}
