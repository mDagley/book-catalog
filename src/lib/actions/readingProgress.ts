"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  updateReadStatusData,
  updateRatingData,
  clearReadStatusManualData,
  clearRatingManualData,
} from "@/lib/readingProgress";
import { stringField } from "@/lib/formData";

export async function updateReadStatus(bookId: string, formData: FormData): Promise<void> {
  const result = await updateReadStatusData(bookId, stringField(formData, "readStatus"));
  // No client-visible error state for this control -- the <select> only ever
  // submits one of its own valid option values, so an error here can only
  // come from a tampered request, not a normal user interaction.
  if ("error" in result) return;
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/");
  // These controls live on the edit page; reload it with a confirmation
  // (see SavedNotice), which also replaces any earlier ?saved= message.
  redirect(`/books/${bookId}/edit?saved=read-status`);
}

export async function updateRating(bookId: string, formData: FormData): Promise<void> {
  const result = await updateRatingData(bookId, stringField(formData, "rating"));
  if ("error" in result) return;
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/");
  redirect(`/books/${bookId}/edit?saved=rating`);
}

export async function clearReadStatusManual(bookId: string): Promise<void> {
  await clearReadStatusManualData(bookId);
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  redirect(`/books/${bookId}/edit?saved=read-status-synced`);
}

export async function clearRatingManual(bookId: string): Promise<void> {
  await clearRatingManualData(bookId);
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  redirect(`/books/${bookId}/edit?saved=rating-synced`);
}
