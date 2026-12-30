"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { Prisma } from "@prisma/client";
import { addCopyData, updateCopyData, deleteCopyData, type CopyFormState } from "@/lib/copies";
import { stringField, optionalStringField } from "@/lib/formData";
import { removeCoverField } from "@/lib/copyCovers";

export async function addCopy(
  bookId: string,
  _prevState: CopyFormState,
  formData: FormData,
): Promise<CopyFormState> {
  const result = await addCopyData(bookId, {
    format: stringField(formData, "format"),
    publisher: stringField(formData, "publisher"),
    publishYear: stringField(formData, "publishYear"),
    specialNotes: stringField(formData, "specialNotes"),
    isbn: optionalStringField(formData, "isbn"),
    edition: optionalStringField(formData, "edition"),
  });

  if ("error" in result) {
    return result;
  }

  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/bookshelf");
  redirect(`/books/${bookId}?saved=copy-added`);
}

export async function updateCopy(
  copyId: string,
  bookId: string,
  _prevState: CopyFormState,
  formData: FormData,
): Promise<CopyFormState> {
  const result = await updateCopyData(copyId, {
    format: stringField(formData, "format"),
    publisher: stringField(formData, "publisher"),
    publishYear: stringField(formData, "publishYear"),
    specialNotes: stringField(formData, "specialNotes"),
    isbn: optionalStringField(formData, "isbn"),
    edition: optionalStringField(formData, "edition"),
    selectedCoverDataUrl: stringField(formData, "selectedCoverDataUrl"),
    selectedCoverSource: optionalStringField(formData, "selectedCoverSource"),
    removeCover: removeCoverField(formData),
  });

  if ("error" in result) {
    return result;
  }

  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/bookshelf");
  redirect(`/books/${bookId}/edit?saved=${result.removedCover ? "copy-cover-removed" : "copy"}`);
}

export async function deleteCopy(copyId: string, _formData: FormData): Promise<void> {
  let bookId: string;
  let bookDeleted: boolean;

  try {
    const result = await deleteCopyData(copyId);
    bookId = result.bookId;
    bookDeleted = result.bookDeleted;
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2025") {
      // The copy was already deleted (e.g. a stale link from another tab, or
      // a double-click) — Prisma's findUniqueOrThrow throws in this case.
      // Treat it as a harmless no-op rather than crashing with a raw 500.
      revalidatePath("/books");
      redirect("/books");
    }
    throw error;
  }

  if (bookDeleted) {
    revalidatePath("/books");
    redirect("/books?saved=book-deleted");
  }

  revalidatePath("/books");
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  // Reload the book page with a confirmation (see SavedNotice) -- without a
  // redirect the page re-rendered in place with no sign the delete worked.
  redirect(`/books/${bookId}?saved=copy-deleted`);
}
