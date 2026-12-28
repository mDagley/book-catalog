import { updateCopyCover, type CoverSelectionInput } from "@/lib/copyCovers";

// Replaces or removes this audiobook copy's cover (see updateCopyCover).
export async function updateAudiobookCopyCoverData(
  copyId: string,
  input: CoverSelectionInput,
): Promise<{ ok: true; removed: boolean } | { error: string }> {
  return updateCopyCover("audiobook", copyId, input);
}
