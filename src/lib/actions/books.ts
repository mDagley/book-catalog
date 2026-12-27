"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createBookWithCopyData,
  saveCoverFromUrl,
  updateBookData,
  updateSeriesData,
  type BookFormState,
} from "@/lib/books";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { prisma } from "@/lib/prisma";
import { stringField, optionalStringField } from "@/lib/formData";

export async function createBookWithCopy(
  _prevState: BookFormState,
  formData: FormData,
): Promise<BookFormState> {
  let coverImagePath = optionalStringField(formData, "coverImagePath");
  // Set by the add-book page's lookup when the picked book has an Open
  // Library cover. saveCoverFromUrl only fetches from Open Library's cover
  // hosts, so a hand-crafted URL can't point the server elsewhere. A cover
  // that fails to download never blocks saving the book itself.
  const coverUrl = optionalStringField(formData, "coverUrl");
  let savedCoverFromUrl = false;
  if (!coverImagePath && coverUrl) {
    const coverResult = await saveCoverFromUrl(coverUrl);
    if ("coverImagePath" in coverResult) {
      coverImagePath = coverResult.coverImagePath;
      savedCoverFromUrl = true;
    }
  }

  let result: Awaited<ReturnType<typeof createBookWithCopyData>>;
  try {
    result = await createBookWithCopyData({
      title: stringField(formData, "title"),
      author: stringField(formData, "author"),
      isbn: stringField(formData, "isbn"),
      format: stringField(formData, "format"),
      publisher: stringField(formData, "publisher"),
      publishYear: stringField(formData, "publishYear"),
      specialNotes: stringField(formData, "specialNotes"),
      genre: stringField(formData, "genre"),
      themes: stringField(formData, "themes"),
      coverImagePath,
      matchExistingTitle: stringField(formData, "fromLookup") === "1",
    });
  } catch (error) {
    // A database failure would otherwise strand the downloaded cover. Keep
    // it only if a copy was already saved with it before a later step threw.
    if (savedCoverFromUrl && coverImagePath) {
      const inUse = await prisma.physicalCopy
        .count({ where: { coverImagePath } })
        .catch(() => 1);
      if (inUse === 0) await deleteCoverImage(coverImagePath);
    }
    throw error;
  }

  if ("error" in result) {
    // Don't leave an orphaned cover file behind when the save itself fails;
    // the form still holds the cover link, so a retry downloads it again.
    if (savedCoverFromUrl && coverImagePath) {
      await deleteCoverImage(coverImagePath);
    }
    return result;
  }

  // A manually-added physical copy can duplicate an already-owned ebook/
  // audiobook row -- recompute the persisted duplicate cache before
  // redirecting, same hook the sync routes use.
  await refreshDuplicateGroupsCache();

  revalidatePath("/books");
  redirect(`/books/${result.bookId}?saved=added`);
}

export interface ScanFormState extends BookFormState {
  // Carries back whatever was submitted so the form can restore these as
  // defaultValues on a failed save — a save can fail after the user has
  // filled in fields (title/format/etc.) that aren't tied to lookup data,
  // and re-populating from the last submission (rather than relying on
  // the browser to preserve uncontrolled input state across the re-render)
  // guarantees nothing has to be re-entered, regardless of exactly why a
  // given failure path is reached.
  values?: {
    title: string;
    author: string;
    format: string;
    publisher: string;
    publishYear: string;
    specialNotes: string;
    genre: string;
    themes: string;
  };
}

export async function createBookFromScan(
  _prevState: ScanFormState,
  formData: FormData,
): Promise<ScanFormState> {
  const values = {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    format: stringField(formData, "format"),
    publisher: stringField(formData, "publisher"),
    publishYear: stringField(formData, "publishYear"),
    specialNotes: stringField(formData, "specialNotes"),
    genre: stringField(formData, "genre"),
    themes: stringField(formData, "themes"),
  };

  const selectedCoverDataUrl = stringField(formData, "selectedCoverDataUrl");
  const selectedCoverSource = optionalStringField(formData, "selectedCoverSource");

  let coverImagePath: string | undefined;
  if (selectedCoverDataUrl) {
    if (selectedCoverSource === "url") {
      const coverResult = await saveCoverFromUrl(selectedCoverDataUrl);
      if ("error" in coverResult) {
        return { error: coverResult.error, values };
      }
      coverImagePath = coverResult.coverImagePath;
    } else if (selectedCoverSource === "dataUrl") {
      try {
        coverImagePath = await saveCoverImage(selectedCoverDataUrl);
      } catch {
        return { error: "Invalid cover image", values };
      }
    } else {
      return { error: "Invalid cover selection", values };
    }
  }

  const result = await createBookWithCopyData({
    title: values.title,
    author: values.author,
    isbn: stringField(formData, "isbn"),
    format: values.format,
    publisher: values.publisher,
    publishYear: values.publishYear,
    specialNotes: values.specialNotes,
    genre: values.genre,
    themes: values.themes,
    coverImagePath,
  });

  if ("error" in result) {
    if (coverImagePath) {
      await deleteCoverImage(coverImagePath);
    }
    return { error: result.error, values };
  }

  // Same duplicate-cache refresh as createBookWithCopy -- this is the
  // scan-add flow, the exact case findDuplicateBookGroups documents itself
  // as existing for (a physical scan duplicating an already-owned title).
  await refreshDuplicateGroupsCache();

  const scanAnother = formData.get("scanAnother") === "true";
  revalidatePath("/books");
  redirect(scanAnother ? "/books/scan?saved=scan-added" : `/books/${result.bookId}?saved=added`);
}

export async function updateBook(
  bookId: string,
  _prevState: BookFormState,
  formData: FormData,
): Promise<BookFormState> {
  const result = await updateBookData(bookId, {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    isbn: stringField(formData, "isbn"),
  });

  if ("error" in result) {
    return result;
  }

  revalidatePath("/books");
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  redirect(`/books/${bookId}/edit?saved=book`);
}

export async function updateSeries(
  bookId: string,
  _prevState: BookFormState,
  formData: FormData,
): Promise<BookFormState> {
  const result = await updateSeriesData(bookId, {
    seriesName: stringField(formData, "seriesName"),
    seriesPosition: stringField(formData, "seriesPosition"),
  });

  if ("error" in result) {
    return result;
  }

  revalidatePath("/books");
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  redirect(`/books/${bookId}/edit?saved=series`);
}
