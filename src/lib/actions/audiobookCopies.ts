"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { updateAudiobookCopyCoverData } from "@/lib/audiobookCopies";
import type { CopyFormState } from "@/lib/copies";
import { stringField, optionalStringField } from "@/lib/formData";
import { removeCoverField } from "@/lib/copyCovers";

export async function updateAudiobookCopyCover(
  copyId: string,
  bookId: string,
  _prevState: CopyFormState,
  formData: FormData,
): Promise<CopyFormState> {
  const result = await updateAudiobookCopyCoverData(copyId, {
    selectedCoverDataUrl: stringField(formData, "selectedCoverDataUrl"),
    selectedCoverSource: optionalStringField(formData, "selectedCoverSource"),
    removeCover: removeCoverField(formData),
  });

  if ("error" in result) {
    return result;
  }

  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  redirect(`/books/${bookId}/edit?saved=${result.removed ? "cover-removed" : "cover"}`);
}
