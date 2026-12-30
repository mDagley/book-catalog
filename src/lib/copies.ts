import { prisma } from "@/lib/prisma";
import { parseCopyFields } from "@/lib/books";
import {
  catalogLookupIsbnBefore,
  isCoverRemoval,
  COVER_CHANGED,
  keepRemovedCoverOff,
  resolveCoverUpdate,
  type CoverSelectionInput,
} from "@/lib/copyCovers";
import { deleteCoverImage } from "@/lib/coverStorage";
import { recheckOwnedTbrItems } from "@/lib/tbrGap";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { printIsbnProblem } from "@/lib/isbnReview";
import { deleteSpineFile } from "@/lib/spineImages";

export interface CopyFormState {
  error?: string;
}

interface CopyFieldsInput {
  format: string;
  publisher: string;
  publishYear: string;
  specialNotes: string;
  // This edition's ISBN. Optional so callers that don't offer the field
  // leave a copy's existing ISBN untouched.
  isbn?: string;
  // Which edition the copy is (issue #166). Optional the same way.
  edition?: string;
}

// The longest edition label kept: a word or two is plenty.
export const MAX_EDITION_LENGTH = 60;

// undefined = field not submitted (leave as is), null = cleared.
export function parseEdition(raw: string | undefined): string | null | undefined {
  if (raw === undefined) return undefined;
  const label = raw.replace(/\s+/g, " ").trim().slice(0, MAX_EDITION_LENGTH).trim();
  return label || null;
}

// undefined = field not submitted (leave as is), null = cleared.
function parseCopyIsbn(raw: string | undefined): string | null | undefined | { error: string } {
  if (raw === undefined) return undefined;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (!isValidIsbn(trimmed)) {
    return { error: "ISBN must be 10 or 13 digits (an ISBN-10 can end in X)" };
  }
  return normalizeIsbn(trimmed);
}

export async function addCopyData(
  bookId: string,
  input: CopyFieldsInput,
): Promise<{ copyId: string } | { error: string }> {
  const parsed = parseCopyFields(input);
  if ("error" in parsed) {
    return parsed;
  }
  const isbn = parseCopyIsbn(input.isbn);
  if (isbn && typeof isbn === "object") {
    return isbn;
  }
  // A print copy can't take one of this book's ebook or audiobook ISBNs
  // (issue #137).
  const clash = isbn ? await printIsbnProblem(bookId, isbn) : null;
  if (clash) return { error: clash };

  const edition = parseEdition(input.edition);
  const copy = await prisma.physicalCopy.create({
    data: { bookId, ...parsed, isbn: isbn ?? null, edition: edition ?? null },
  });

  // A new edition's ISBN can settle whether this book and a look-alike are
  // really the same book (see isbnCompatible in duplicates.ts).
  if (isbn) {
    await refreshDuplicateGroupsCache();
  }

  return { copyId: copy.id };
}

export async function updateCopyData(
  copyId: string,
  input: CopyFieldsInput & CoverSelectionInput,
): Promise<{ ok: true; removedCover?: true } | { error: string }> {
  const parsed = parseCopyFields(input);
  if ("error" in parsed) {
    return parsed;
  }
  const isbn = parseCopyIsbn(input.isbn);
  if (isbn && typeof isbn === "object") {
    return isbn;
  }

  const edition = parseEdition(input.edition);

  const existing = await prisma.physicalCopy.findUniqueOrThrow({
    where: { id: copyId },
    select: { bookId: true, coverImagePath: true, isbn: true },
  });
  // Only a new ISBN is checked, so a copy already carrying an audiobook's
  // ISBN can still be saved for its other fields while it waits for the
  // right one (it's listed on the Copy ISBNs page).
  const clash = isbn && isbn !== existing.isbn ? await printIsbnProblem(existing.bookId, isbn) : null;
  if (clash) return { error: clash };

  // "Remove cover" (issue #142) leaves the copy with no cover. The old file
  // is deleted only after the copy stops pointing at it.
  const removing = isCoverRemoval(input) && existing.coverImagePath !== null;
  const isbnBefore = removing ? await catalogLookupIsbnBefore(existing.bookId) : null;
  const coverResult = removing
    ? { coverImagePath: null }
    : await resolveCoverUpdate(input, existing.coverImagePath);
  if ("error" in coverResult) {
    return coverResult;
  }

  // The cover is written only when a new one was picked or it was removed.
  // Writing back the value read above would undo a cover the background
  // cover lookup (catalogCovers.ts) saved between that read and this update.
  const data = {
    ...parsed,
    ...(input.selectedCoverDataUrl || removing
      ? { coverImagePath: coverResult.coverImagePath, coverSetByHand: coverResult.coverImagePath !== null }
      : {}),
    ...(isbn !== undefined ? { isbn } : {}),
    ...(edition !== undefined ? { edition } : {}),
  };
  if (removing) {
    // Removed only if the cover is still the one read above, so a cover
    // saved meanwhile (in another tab, or by the background lookup) stays.
    const { count } = await prisma.physicalCopy.updateMany({
      where: { id: copyId, coverImagePath: existing.coverImagePath },
      data,
    });
    if (count === 0) return { error: COVER_CHANGED };
  } else {
    await prisma.physicalCopy.update({ where: { id: copyId }, data });
  }

  if (removing && existing.coverImagePath) {
    await deleteCoverImage(existing.coverImagePath);
    await keepRemovedCoverOff(existing.bookId, isbnBefore);
  }

  if (isbn !== undefined && isbn !== existing.isbn) {
    await refreshDuplicateGroupsCache();
  }

  return removing ? { ok: true, removedCover: true } : { ok: true };
}

export async function deleteCopyData(
  copyId: string,
): Promise<{ bookId: string; bookDeleted: boolean }> {
  const copy = await prisma.physicalCopy.findUniqueOrThrow({
    where: { id: copyId },
    select: { bookId: true, coverImagePath: true, isbn: true, spineImagePath: true },
  });

  await prisma.physicalCopy.delete({ where: { id: copyId } });

  if (copy.coverImagePath) {
    await deleteCoverImage(copy.coverImagePath);
  }
  // The copy's own spine photo (issue #166) goes with it.
  await deleteSpineFile(copy.spineImagePath);

  const remaining = await prisma.physicalCopy.count({ where: { bookId: copy.bookId } });

  if (remaining === 0) {
    const book = await prisma.book.findUniqueOrThrow({
      where: { id: copy.bookId },
      select: { hasEbook: true, hasAudiobook: true },
    });
    // A Book with an ebook or audiobook link is still owned even with its
    // last physical copy gone -- only delete when nothing (physical, ebook,
    // or audiobook) backs this row anymore.
    if (!book.hasEbook && !book.hasAudiobook) {
      const deleted = await prisma.book.delete({ where: { id: copy.bookId }, select: { spineImagePath: true } });
      await deleteSpineFile(deleted.spineImagePath);
      // This title no longer exists -- it may have been the only thing
      // keeping a TBR item marked owned. Runs after the delete commits, and
      // only in this branch: a Book that survives hasn't changed which
      // titles exist, so no recheck is warranted then.
      await recheckOwnedTbrItems();
      // The deleted book may have been a member of a persisted duplicate
      // group (Copilot review finding on PR #44: without this, the group's
      // row would still exist referencing one fewer book than it was
      // computed with, potentially left with only 1 book).
      await refreshDuplicateGroupsCache();
      return { bookId: copy.bookId, bookDeleted: true };
    }
  }

  // The book survives, but losing this edition's ISBN can change whether it
  // and a look-alike count as the same book (see isbnCompatible).
  if (copy.isbn) {
    await refreshDuplicateGroupsCache();
  }

  return { bookId: copy.bookId, bookDeleted: false };
}
