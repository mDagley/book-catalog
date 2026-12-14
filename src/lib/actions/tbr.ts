"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { addManualTbrItem, removeManualTbrItem } from "@/lib/tbrManual";
import { stringField } from "@/lib/formData";

export interface AddTbrFormState {
  error?: string;
  // Set when the book was saved but matched a book already in the catalog,
  // so it won't appear on the not-yet-owned list. Shown on the form instead
  // of redirecting, so the save isn't silently "lost" from the user's view.
  notice?: string;
  values?: { title: string; author: string; isbn: string };
}

export async function addTbrItem(
  _prevState: AddTbrFormState,
  formData: FormData,
): Promise<AddTbrFormState> {
  const values = {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    isbn: stringField(formData, "isbn"),
  };

  const result = await addManualTbrItem(values);
  if ("error" in result) {
    return { error: result.error, values };
  }

  revalidatePath("/tbr");
  if (result.alreadyOwnedAs) {
    return {
      notice: `Added, but it matches "${result.alreadyOwnedAs}", which is already in your catalog, so it won't show on the not-yet-owned list.`,
    };
  }
  redirect("/tbr?saved=tbr-added");
}

export async function removeTbrItem(id: string): Promise<void> {
  await removeManualTbrItem(id);
  revalidatePath("/tbr");
  // Reload with a confirmation (see SavedNotice) so the removal is visible
  // to screen readers and AI agents, not just as a row disappearing.
  redirect("/tbr?saved=tbr-removed");
}
