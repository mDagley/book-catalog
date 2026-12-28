import { updateCopyCover, type CoverSelectionInput } from "@/lib/copyCovers";

// Replaces or removes this ebook copy's cover (see updateCopyCover).
export async function updateEbookCopyCoverData(
  copyId: string,
  input: CoverSelectionInput,
): Promise<{ ok: true; removed: boolean } | { error: string }> {
  return updateCopyCover("ebook", copyId, input);
}
