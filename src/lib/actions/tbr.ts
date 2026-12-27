"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  addManualTbrItem,
  removeTbrItemById,
  setTbrPriorityById,
  setTbrReleaseDateById,
  setTbrTagsById,
} from "@/lib/tbrManual";
import { stringField } from "@/lib/formData";
import { tbrReturnUrl, tbrViewFromForm } from "@/lib/tbrReturnUrl";

export interface AddTbrFormState {
  error?: string;
  // Set when the book was saved but matched a book already in the catalog,
  // so it won't appear on the not-yet-owned list. Shown on the form instead
  // of redirecting, so the save isn't silently "lost" from the user's view.
  notice?: string;
  values?: {
    title: string;
    author: string;
    isbn: string;
    priority: string;
    releaseDate: string;
    genre: string;
    themes: string;
  };
}

export async function addTbrItem(
  _prevState: AddTbrFormState,
  formData: FormData,
): Promise<AddTbrFormState> {
  const values = {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    isbn: stringField(formData, "isbn"),
    priority: stringField(formData, "priority"),
    releaseDate: stringField(formData, "releaseDate"),
    genre: stringField(formData, "genre"),
    themes: stringField(formData, "themes"),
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

export async function removeTbrItem(id: string, formData: FormData): Promise<void> {
  const removed = await removeTbrItemById(id);
  revalidatePath("/tbr");
  // Reload with a confirmation (see SavedNotice) so the outcome is visible
  // to screen readers and AI agents, not just as a row disappearing. The
  // form carries the page's search and pending filter so the person lands
  // back on the same view. removeTbrItemById returns false for a row
  // that's already gone, so only claim a removal when it actually happened.
  redirect(
    tbrReturnUrl({
      ...tbrViewFromForm(formData),
      saved: removed ? "tbr-removed" : "tbr-not-removed",
    }),
  );
}

export async function setTbrPriority(id: string, formData: FormData): Promise<void> {
  const saved = await setTbrPriorityById(id, stringField(formData, "priority"));
  revalidatePath("/tbr");
  revalidatePath("/stats");
  redirect(
    tbrReturnUrl({
      ...tbrViewFromForm(formData),
      saved: saved ? "tbr-priority" : "tbr-priority-not-saved",
    }),
  );
}

export async function setTbrReleaseDate(id: string, formData: FormData): Promise<void> {
  const saved = await setTbrReleaseDateById(id, stringField(formData, "releaseDate"));
  revalidatePath("/tbr");
  redirect(
    tbrReturnUrl({
      ...tbrViewFromForm(formData),
      saved: saved ? "tbr-release-date" : "tbr-release-date-not-saved",
    }),
  );
}

// A row's genre and themes (issue #112).
export async function setTbrTags(id: string, formData: FormData): Promise<void> {
  const result = await setTbrTagsById(id, stringField(formData, "genre"), stringField(formData, "themes"));
  revalidatePath("/tbr");
  redirect(
    tbrReturnUrl({
      ...tbrViewFromForm(formData),
      saved: "error" in result ? "tbr-tags-not-saved" : "tbr-tags",
    }),
  );
}

// The Remove button on the Duplicates page's to-buy groups (issue #78):
// same removal as the TBR page, but returns to the Duplicates page.
export async function removeTbrDuplicate(id: string, _formData: FormData): Promise<void> {
  const removed = await removeTbrItemById(id);
  revalidatePath("/tbr");
  revalidatePath("/books/duplicates");
  redirect(`/books/duplicates?saved=${removed ? "tbr-removed" : "tbr-not-removed"}`);
}
