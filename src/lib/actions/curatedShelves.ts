"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import {
  addToShelf,
  createSeasonalShelf,
  deleteSeasonalShelf,
  isShelfItemSource,
  moveShelfItem,
  parseShelfInput,
  removeShelfItem,
  shelfPath,
  shelfReturnUrl,
  updateSeasonalShelf,
} from "@/lib/curatedShelves";

// Form actions for seasonal shelves and the short list (issue #113). Every
// one ends in a redirect with a ?saved= code so the outcome shows on the
// page (see SavedNotice), for people and for agents reading the page.

function shelfInput(formData: FormData) {
  return parseShelfInput({
    name: stringField(formData, "name"),
    description: stringField(formData, "description"),
    season: stringField(formData, "season"),
  });
}

export async function createShelfAction(formData: FormData): Promise<void> {
  const parsed = shelfInput(formData);
  if ("error" in parsed) redirect("/seasonal?saved=shelf-invalid");
  const id = await createSeasonalShelf(parsed);
  revalidatePath("/seasonal");
  redirect(shelfReturnUrl(id, { saved: "shelf-created" }));
}

export async function updateShelfAction(shelfId: string, formData: FormData): Promise<void> {
  const parsed = shelfInput(formData);
  if ("error" in parsed) redirect(shelfReturnUrl(shelfId, { saved: "shelf-invalid" }));
  const saved = await updateSeasonalShelf(shelfId, parsed);
  revalidatePath("/seasonal");
  revalidatePath(shelfPath(shelfId));
  redirect(saved ? shelfReturnUrl(shelfId, { saved: "shelf-updated" }) : "/seasonal?saved=shelf-not-found");
}

export async function deleteShelfAction(shelfId: string, _formData: FormData): Promise<void> {
  const deleted = await deleteSeasonalShelf(shelfId);
  revalidatePath("/seasonal");
  redirect(`/seasonal?saved=${deleted ? "shelf-deleted" : "shelf-not-found"}`);
}

const ADD_RESULT_CODES = {
  "shelf-not-found": "shelf-not-found",
  "book-not-found": "shelf-book-not-found",
  duplicate: "shelf-book-duplicate",
  "short-list-full": "short-list-full",
} as const;

export async function addToShelfAction(shelfId: string, formData: FormData): Promise<void> {
  const source = stringField(formData, "source");
  const sourceId = stringField(formData, "sourceId");
  const q = stringField(formData, "q");
  if (!isShelfItemSource(source) || !sourceId) {
    redirect(shelfReturnUrl(shelfId, { q, saved: "shelf-book-not-found" }));
  }
  const result = await addToShelf(shelfId, source, sourceId);
  if ("error" in result && result.error === "shelf-not-found") {
    redirect("/seasonal?saved=shelf-not-found");
  }
  revalidatePath(shelfPath(shelfId));
  revalidatePath("/seasonal");
  redirect(
    shelfReturnUrl(shelfId, {
      q,
      saved: "ok" in result ? "shelf-book-added" : ADD_RESULT_CODES[result.error],
    }),
  );
}

export async function removeShelfItemAction(
  shelfId: string,
  itemId: string,
  formData: FormData,
): Promise<void> {
  const removedFrom = await removeShelfItem(itemId);
  revalidatePath(shelfPath(shelfId));
  revalidatePath("/seasonal");
  redirect(
    shelfReturnUrl(removedFrom ?? shelfId, {
      q: stringField(formData, "q"),
      saved: removedFrom ? "shelf-book-removed" : "shelf-book-gone",
    }),
  );
}

export async function moveShelfItemAction(
  shelfId: string,
  itemId: string,
  direction: "up" | "down",
  formData: FormData,
): Promise<void> {
  const movedOn = await moveShelfItem(itemId, direction === "up" ? "up" : "down");
  revalidatePath(shelfPath(shelfId));
  redirect(
    shelfReturnUrl(movedOn ?? shelfId, {
      q: stringField(formData, "q"),
      saved: movedOn ? "shelf-book-moved" : "shelf-book-gone",
    }),
  );
}
