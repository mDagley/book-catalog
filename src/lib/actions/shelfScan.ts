"use server";

import { revalidatePath } from "next/cache";
import { createBookWithCopyData, saveCoverFromUrl } from "@/lib/books";
import { deleteCoverImage } from "@/lib/coverStorage";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { stringField } from "@/lib/formData";
import { prisma } from "@/lib/prisma";
import { mapLimit, parseShelfItems, type ShelfAddItem, type ShelfAddResult, type ShelfAddState } from "@/lib/shelfScan";

// Covers download a few at a time before the saves, so one slow cover host
// can't hold up a whole batch book by book.
const COVER_CONCURRENCY = 4;

async function downloadCover(item: ShelfAddItem): Promise<string | undefined> {
  if (!item.title || !item.coverUrl) return undefined;
  // A cover that won't download never blocks adding the book.
  const cover = await saveCoverFromUrl(item.coverUrl).catch(() => null);
  return cover && "coverImagePath" in cover ? cover.coverImagePath : undefined;
}

// Removes a downloaded cover only if no saved copy uses it.
async function dropCoverIfUnused(coverImagePath: string | undefined) {
  if (!coverImagePath) return;
  const inUse = await prisma.physicalCopy.count({ where: { coverImagePath } }).catch(() => 1);
  if (inUse === 0) await deleteCoverImage(coverImagePath);
}

async function addOne(item: ShelfAddItem, coverImagePath: string | undefined): Promise<ShelfAddResult> {
  if (!item.title) return { title: "(no title)", error: "Title is required" };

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
      authorMustMatch: true,
    });
    if ("error" in result) {
      await dropCoverIfUnused(coverImagePath);
      return { title: item.title, error: result.error };
    }
    return { title: item.title, bookId: result.bookId };
  } catch {
    // The save can fail after the copy was written (a later bookkeeping
    // step), so keep a cover that's in use and don't promise nothing saved.
    await dropCoverIfUnused(coverImagePath);
    return {
      title: item.title,
      error: "Something went wrong saving this one. Check All Books before adding it again, in case it was saved.",
    };
  }
}

// Adds every ticked book from the shelf scan review, one at a time so a
// failure on one doesn't stop the rest, and reports each one's outcome.
export async function addShelfBooks(_prev: ShelfAddState, formData: FormData): Promise<ShelfAddState> {
  const items = parseShelfItems(stringField(formData, "items"));
  if ("error" in items) return { error: items.error };

  const covers = await mapLimit(items, COVER_CONCURRENCY, downloadCover);
  const results: ShelfAddResult[] = [];
  for (const [index, item] of items.entries()) {
    results.push(await addOne(item, covers[index]));
  }

  if (results.some((result) => result.bookId)) {
    // Same hook the single-book add uses: a new print copy can duplicate an
    // owned ebook or audiobook row. The books are already saved, so a failed
    // refresh must not hide their results (a retry would add them twice).
    try {
      await refreshDuplicateGroupsCache();
    } catch (error) {
      console.error("Shelf scan: duplicate check refresh failed", error);
    }
    revalidatePath("/books");
  }
  return { results };
}
