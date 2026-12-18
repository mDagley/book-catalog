"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createReadingEntry,
  deleteReadingEntry,
  linkReadingEntry,
  unlinkReadingEntry,
  updateReadingEntry,
  type ReadingEntryInput,
} from "@/lib/readingTracker";
import { stringField } from "@/lib/formData";

export interface ReadingEntryFormState {
  error?: string;
  values?: ReadingEntryInput;
}

function readingEntryInput(formData: FormData): ReadingEntryInput {
  return {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    status: stringField(formData, "status"),
    rating: stringField(formData, "rating"),
    source: stringField(formData, "source"),
    finishedOn: stringField(formData, "finishedOn"),
    notes: stringField(formData, "notes"),
  };
}

// A linked catalog book's page shows its reading tracker entries, so every
// book page is refreshed too (an entry's link can point at any of them).
function revalidateReadingPages(id?: string) {
  revalidatePath("/reading");
  if (id) revalidatePath(`/reading/${id}`);
  revalidatePath("/books/[id]", "page");
}

export async function addReadingEntry(
  _prevState: ReadingEntryFormState,
  formData: FormData,
): Promise<ReadingEntryFormState> {
  const values = readingEntryInput(formData);
  const result = await createReadingEntry(values);
  if ("error" in result) return { error: result.error, values };
  revalidateReadingPages(result.id);
  redirect(`/reading/${result.id}?saved=reading-added`);
}

export async function saveReadingEntry(
  id: string,
  _prevState: ReadingEntryFormState,
  formData: FormData,
): Promise<ReadingEntryFormState> {
  const values = readingEntryInput(formData);
  const result = await updateReadingEntry(id, values);
  if ("error" in result) return { error: result.error, values };
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=reading`);
}

export async function removeReadingEntry(id: string, _formData: FormData): Promise<void> {
  const removed = await deleteReadingEntry(id);
  revalidateReadingPages();
  redirect(`/reading?saved=${removed ? "reading-deleted" : "reading-not-found"}`);
}

export async function linkReadingEntryToBook(
  id: string,
  bookId: string,
  _formData: FormData,
): Promise<void> {
  const linked = await linkReadingEntry(id, bookId);
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${linked ? "reading-linked" : "reading-not-linked"}`);
}

export async function unlinkReadingEntryFromBook(id: string, _formData: FormData): Promise<void> {
  const unlinked = await unlinkReadingEntry(id);
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${unlinked ? "reading-unlinked" : "reading-not-linked"}`);
}
