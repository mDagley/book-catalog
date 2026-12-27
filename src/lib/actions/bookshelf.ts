"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  getBookshelfDecor,
  parseDecorForm,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  saveBookshelfDecor,
  shelfHref,
  shuffledDecor,
  SPOT_COUNT,
} from "@/lib/bookshelf";
import { stringField } from "@/lib/formData";

// The bookshelf's Decorate form (/bookshelf, issue #107). Every action
// saves the one BookshelfDecor row and returns to the same shelf view
// (show, sort and page come along as hidden fields) with a saved notice.

function backTo(formData: FormData, saved: string): string {
  return shelfHref({
    show: parseShelfShow(stringField(formData, "show")),
    sort: parseShelfSort(stringField(formData, "sort")),
    page: parseShelfPage(stringField(formData, "page")),
    saved,
  });
}

export async function saveDecor(formData: FormData): Promise<void> {
  await saveBookshelfDecor(parseDecorForm(formData));
  revalidatePath("/bookshelf");
  redirect(backTo(formData, "bookshelf-decor"));
}

// A new random arrangement, keeping the shelf's color.
export async function shuffleDecor(formData: FormData): Promise<void> {
  const { finish } = await getBookshelfDecor();
  await saveBookshelfDecor(shuffledDecor(finish));
  revalidatePath("/bookshelf");
  redirect(backTo(formData, "bookshelf-shuffled"));
}

// Takes every piece off the shelf, keeping its color.
export async function clearDecor(formData: FormData): Promise<void> {
  const { finish } = await getBookshelfDecor();
  await saveBookshelfDecor({ finish, spots: Array.from({ length: SPOT_COUNT }, () => "") });
  revalidatePath("/bookshelf");
  redirect(backTo(formData, "bookshelf-cleared"));
}
