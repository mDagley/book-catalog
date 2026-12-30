"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { CopyFormState } from "@/lib/copies";
import { parseCopyKind, removeCoverField, updateCopyCover } from "@/lib/copyCovers";
import { stringField, optionalStringField } from "@/lib/formData";
import { removeSpineImage } from "@/lib/spineImages";

function revalidateBook(bookId: string) {
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/books");
  revalidatePath("/bookshelf");
}

// The edit page's Front cover section (issue #142): replaces or removes the
// cover the book shows, on the copy it comes from. The spine photo is a
// separate field and is never touched here.
export async function updateFrontCover(
  bookId: string,
  _prevState: CopyFormState,
  formData: FormData,
): Promise<CopyFormState> {
  const kind = parseCopyKind(stringField(formData, "copyKind"));
  const copyId = stringField(formData, "copyId");
  if (!kind || !copyId) return { error: "Reload the page and try again." };

  const result = await updateCopyCover(
    kind,
    copyId,
    {
      selectedCoverDataUrl: stringField(formData, "selectedCoverDataUrl"),
      selectedCoverSource: optionalStringField(formData, "selectedCoverSource"),
      removeCover: removeCoverField(formData),
    },
    bookId,
  );
  if ("error" in result) return result;

  revalidateBook(bookId);
  redirect(`/books/${bookId}/edit?saved=${result.removed ? "cover-removed" : "cover"}#covers`);
}

// Takes the book's spine photo off; its front cover stays.
export async function removeBookSpine(bookId: string): Promise<void> {
  const removed = await removeSpineImage(bookId);
  revalidateBook(bookId);
  revalidatePath("/bookshelf/spines");
  redirect(`/books/${bookId}/edit?saved=${removed ? "spine-removed" : "spine-not-removed"}#covers`);
}

// Takes one print copy's own spine photo off (issue #166); the copy shows a
// spine drawn with its title again, or the book's spine photo if it's the
// same edition as the book's first copy.
export async function removeCopySpine(bookId: string, copyId: string): Promise<void> {
  const removed = await removeSpineImage({ kind: "copy", id: copyId });
  revalidateBook(bookId);
  revalidatePath("/bookshelf/spines");
  redirect(`/books/${bookId}/edit?saved=${removed ? "spine-removed" : "spine-not-removed"}#copy-${copyId}`);
}
