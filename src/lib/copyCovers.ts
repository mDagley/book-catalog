import { saveCoverFromUrl } from "@/lib/books";
import { saveCoverImage, deleteCoverImage } from "@/lib/coverStorage";
import { catalogLookupIsbn, OTHER_FORMAT_ISBNS_SELECT } from "@/lib/catalogCovers";
import { prisma } from "@/lib/prisma";

// The two hidden-field names CoverPicker (and the new CoverEditor) submit:
// selectedCoverDataUrl holds either a base64 data URL (source "dataUrl") or
// a plain https URL (source "url") -- same naming CoverPicker already
// established; kept as-is here for consistency rather than renamed.
export interface CoverSelectionInput {
  selectedCoverDataUrl: string;
  selectedCoverSource: string | undefined;
  // CoverEditor's "Remove cover" (issue #142): take the copy's cover off
  // and leave it with none. Ignored when a new cover was picked too.
  removeCover?: boolean;
}

// True when the input asks for the cover to be taken off, not replaced.
export function isCoverRemoval(input: CoverSelectionInput): boolean {
  return Boolean(input.removeCover) && !input.selectedCoverDataUrl;
}

// The form field CoverEditor sets to "1" for "Remove cover".
export function removeCoverField(formData: FormData): boolean {
  return formData.get("removeCover") === "1";
}

// Given new cover selection input and a copy's current coverImagePath,
// resolves what the copy's coverImagePath should become: unchanged if
// nothing new was selected, or a freshly saved file (with the old one
// cleaned up, if there was one and it's being replaced). Mirrors the
// inline cover-resolution logic createBookFromScan (src/lib/actions/books.ts)
// already has for book creation, generalized to also handle replacing an
// existing cover -- book creation never has an "existing" cover to replace,
// so that logic never needed this.
export async function resolveCoverUpdate(
  input: CoverSelectionInput,
  currentCoverImagePath: string | null,
): Promise<{ coverImagePath: string | null } | { error: string }> {
  if (!input.selectedCoverDataUrl) {
    return { coverImagePath: currentCoverImagePath };
  }

  let coverImagePath: string;
  if (input.selectedCoverSource === "url") {
    const coverResult = await saveCoverFromUrl(input.selectedCoverDataUrl);
    if ("error" in coverResult) {
      return { error: coverResult.error };
    }
    coverImagePath = coverResult.coverImagePath;
  } else if (input.selectedCoverSource === "dataUrl") {
    try {
      coverImagePath = await saveCoverImage(input.selectedCoverDataUrl);
    } catch {
      return { error: "Invalid cover image" };
    }
  } else {
    return { error: "Invalid cover selection" };
  }

  if (currentCoverImagePath && currentCoverImagePath !== coverImagePath) {
    await deleteCoverImage(currentCoverImagePath);
  }

  // This save/delete sequence isn't wrapped in a $transaction with the
  // caller's DB update that persists coverImagePath -- this app is
  // single-user, so a mid-sequence crash leaving a stale DB reference or
  // an orphaned file is an accepted risk, not an oversight.
  return { coverImagePath };
}

const copyOrder = [{ createdAt: "asc" as const }, { id: "asc" as const }];

// The ISBN the background catalog cover lookup (catalogCovers.ts) would use
// for a book right now, and the print copy it would record the lookup on.
async function readCatalogLookup(
  bookId: string,
): Promise<{ isbn: string | null; target: { id: string; coverCheckedIsbn: string | null } | null } | null> {
  const book = await prisma.book.findUnique({
    where: { id: bookId },
    select: {
      isbn: true,
      copies: { select: { id: true, isbn: true, coverCheckedIsbn: true }, orderBy: copyOrder },
      ...OTHER_FORMAT_ISBNS_SELECT,
    },
  });
  if (!book) return null;
  return { isbn: catalogLookupIsbn(book), target: book.copies[0] ?? null };
}

// Read before a cover is removed: the lookup ISBN the book has at that
// moment, so keepRemovedCoverOff can tell whether the save changed it.
export async function catalogLookupIsbnBefore(bookId: string): Promise<string | null> {
  return (await readCatalogLookup(bookId))?.isbn ?? null;
}

// After a cover was removed by hand (issue #142), the background lookup
// would otherwise look the book up again by the same ISBN and put the same
// wrong cover straight back. So the lookup is recorded as done for that
// ISBN (with no failure reason, which the Missing covers page counts as "a
// cover was found but later removed"). A save that also changed the ISBN
// records nothing, so the corrected ISBN still gets its own lookup.
export async function keepRemovedCoverOff(bookId: string, isbnBefore: string | null): Promise<void> {
  if (!isbnBefore) return;
  const now = await readCatalogLookup(bookId);
  if (!now?.target || now.isbn !== isbnBefore || now.target.coverCheckedIsbn === isbnBefore) return;
  await prisma.physicalCopy.update({
    where: { id: now.target.id },
    data: { coverCheckedAt: new Date(), coverCheckedIsbn: isbnBefore, coverFetchFailureReason: null },
  });
}

export type CopyKind = "physical" | "ebook" | "audiobook";

export function parseCopyKind(value: string): CopyKind | null {
  return value === "physical" || value === "ebook" || value === "audiobook" ? value : null;
}

async function readCopyCover(
  kind: CopyKind,
  copyId: string,
): Promise<{ bookId: string; coverImagePath: string | null; coverCheckedAt: Date | null } | null> {
  const select = { bookId: true, coverImagePath: true, coverCheckedAt: true } as const;
  switch (kind) {
    case "physical":
      return prisma.physicalCopy.findUnique({ where: { id: copyId }, select });
    case "ebook":
      return prisma.ebookCopy.findUnique({ where: { id: copyId }, select });
    case "audiobook":
      return prisma.audiobookCopy.findUnique({ where: { id: copyId }, select });
  }
}

// Writes a copy's cover only over the cover read just before, so a cover
// saved in between (by another tab or a background lookup) is never
// overwritten unseen. An ebook or audiobook copy whose cover is removed is
// marked as checked, so the next Audiobookshelf sync doesn't fetch its
// cover again. A cover saved here is marked as set by hand (issue #176),
// so the print cover lookup never puts another cover in front of it, and an
// ebook or audiobook copy is marked as checked too, so an Audiobookshelf
// download already under way can't overwrite the pick (absSync.ts writes
// only while coverCheckedAt is empty).
async function writeCopyCover(
  kind: CopyKind,
  copyId: string,
  expected: string | null,
  coverImagePath: string | null,
  checkedAt: Date | null,
): Promise<boolean> {
  const where = { id: copyId, coverImagePath: expected };
  const coverSetByHand = coverImagePath !== null;
  const digital = { coverImagePath, coverSetByHand, coverCheckedAt: checkedAt ?? new Date() };
  let count: number;
  switch (kind) {
    case "physical":
      ({ count } = await prisma.physicalCopy.updateMany({ where, data: { coverImagePath, coverSetByHand } }));
      break;
    case "ebook":
      ({ count } = await prisma.ebookCopy.updateMany({ where, data: digital }));
      break;
    case "audiobook":
      ({ count } = await prisma.audiobookCopy.updateMany({ where, data: digital }));
      break;
  }
  return count === 1;
}

export const COVER_CHANGED = "The cover changed while saving. Reload the page and try again.";

// Replaces or removes one copy's cover and nothing else (issue #142), for
// any kind of copy. bookId, when given, must be the copy's book, so a form
// can't reach another book's copy.
export async function updateCopyCover(
  kind: CopyKind,
  copyId: string,
  input: CoverSelectionInput,
  bookId?: string,
): Promise<{ ok: true; removed: boolean } | { error: string }> {
  const existing = await readCopyCover(kind, copyId);
  if (!existing || (bookId !== undefined && existing.bookId !== bookId)) {
    return { error: "That copy is no longer part of this book. Reload the page." };
  }

  if (isCoverRemoval(input)) {
    if (existing.coverImagePath === null) return { ok: true, removed: true };
    const isbnBefore = kind === "physical" ? await catalogLookupIsbnBefore(existing.bookId) : null;
    const written = await writeCopyCover(kind, copyId, existing.coverImagePath, null, existing.coverCheckedAt);
    if (!written) return { error: COVER_CHANGED };
    await deleteCoverImage(existing.coverImagePath);
    // Only a print cover can come back from the ISBN lookup; removing an
    // ebook or audiobook cover leaves the print lookup free to run.
    if (kind === "physical") await keepRemovedCoverOff(existing.bookId, isbnBefore);
    return { ok: true, removed: true };
  }

  if (!input.selectedCoverDataUrl) return { ok: true, removed: false };

  // A fresh file is saved first; the old one is deleted only once the copy
  // points at the new one.
  const saved = await resolveCoverUpdate(input, null);
  if ("error" in saved) return saved;
  const written = await writeCopyCover(kind, copyId, existing.coverImagePath, saved.coverImagePath, existing.coverCheckedAt);
  if (!written) {
    if (saved.coverImagePath) await deleteCoverImage(saved.coverImagePath);
    return { error: COVER_CHANGED };
  }
  if (existing.coverImagePath && existing.coverImagePath !== saved.coverImagePath) {
    await deleteCoverImage(existing.coverImagePath);
  }
  return { ok: true, removed: false };
}
