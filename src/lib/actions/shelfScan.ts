"use server";

import { revalidatePath } from "next/cache";
import { createBookWithCopyData, saveCoverFromUrl } from "@/lib/books";
import { deleteCoverImage } from "@/lib/coverStorage";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { stringField } from "@/lib/formData";
import { parseShelfItems, type ShelfAddItem, type ShelfAddResult, type ShelfAddState } from "@/lib/shelfScan";

async function addOne(item: ShelfAddItem): Promise<ShelfAddResult> {
  if (!item.title) return { title: "(no title)", error: "Title is required" };

  let coverImagePath: string | undefined;
  if (item.coverUrl) {
    // A cover that won't download never blocks adding the book.
    const cover = await saveCoverFromUrl(item.coverUrl);
    if ("coverImagePath" in cover) coverImagePath = cover.coverImagePath;
  }

  try {
    const result = await createBookWithCopyData({
      title: item.title,
      author: item.author,
      isbn: item.isbn,
      format: item.format,
      publisher: item.publisher,
      publishYear: item.publishYear,
      specialNotes: "",
      coverImagePath,
      matchExistingTitle: item.fromLookup,
    });
    if ("error" in result) {
      if (coverImagePath) await deleteCoverImage(coverImagePath);
      return { title: item.title, error: result.error };
    }
    return { title: item.title, bookId: result.bookId };
  } catch {
    if (coverImagePath) await deleteCoverImage(coverImagePath);
    return { title: item.title, error: "Couldn't save this one. Try again." };
  }
}

// Adds every ticked book from the shelf scan review, one at a time so a
// failure on one doesn't stop the rest, and reports each one's outcome.
export async function addShelfBooks(_prev: ShelfAddState, formData: FormData): Promise<ShelfAddState> {
  const items = parseShelfItems(stringField(formData, "items"));
  if ("error" in items) return { error: items.error };

  const results: ShelfAddResult[] = [];
  for (const item of items) {
    results.push(await addOne(item));
  }

  if (results.some((result) => result.bookId)) {
    // Same hook the single-book add uses: a new print copy can duplicate an
    // owned ebook or audiobook row.
    await refreshDuplicateGroupsCache();
    revalidatePath("/books");
  }
  return { results };
}
