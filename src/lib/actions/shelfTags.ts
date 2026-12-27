"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import {
  bulkChangeShelfTag,
  listViewQuery,
  parseSingleShelfTag,
  setBookShelfTags,
  setTbrShelfTagsById,
  type ShelfTagList,
} from "@/lib/shelfTags";
import { tbrReturnUrl, tbrViewFromForm } from "@/lib/tbrReturnUrl";

// Hand-set tags such as whose book it is (issue #116).

// The Tags box on a catalog book's edit page.
export async function updateBookShelfTags(bookId: string, formData: FormData): Promise<void> {
  const result = await setBookShelfTags(bookId, stringField(formData, "shelfTags"));
  if ("error" in result) {
    redirect(`/books/${bookId}/edit?saved=shelf-tags-invalid`);
  }
  revalidatePath(`/books/${bookId}`);
  revalidatePath(`/books/${bookId}/edit`);
  revalidatePath("/books");
  redirect(`/books/${bookId}/edit?saved=shelf-tags`);
}

// The Tags box on a TBR row. Returns to the same TBR view.
export async function setTbrShelfTags(id: string, formData: FormData): Promise<void> {
  const result = await setTbrShelfTagsById(id, stringField(formData, "shelfTags"));
  revalidatePath("/tbr");
  redirect(
    tbrReturnUrl({
      ...tbrViewFromForm(formData),
      saved: "error" in result ? "tbr-shelf-tags-not-saved" : "tbr-shelf-tags",
    }),
  );
}

const LIST_PATHS: Record<ShelfTagList, string> = { catalog: "/books", tbr: "/tbr" };
const BULK_PATHS: Record<ShelfTagList, string> = { catalog: "/books/tag", tbr: "/tbr/tag" };

// The bulk tag form on /books/tag and /tbr/tag: adds one tag to, or removes
// it from, every ticked book, then returns to the list view it came from.
export async function bulkShelfTags(list: ShelfTagList, formData: FormData): Promise<void> {
  // The view the form came from, rebuilt from its own params only, so the
  // redirect can't be steered anywhere else.
  const viewQuery = listViewQuery(
    list,
    Object.fromEntries(new URLSearchParams(stringField(formData, "view")).entries()),
  );
  const withSaved = (path: string, saved: string) =>
    `${path}?${viewQuery ? `${viewQuery}&` : ""}saved=${saved}`;

  const mode = stringField(formData, "mode") === "remove" ? "remove" : "add";
  const parsed = parseSingleShelfTag(stringField(formData, "tag"));
  const ids = formData.getAll("ids").filter((value): value is string => typeof value === "string");
  if ("error" in parsed || ids.length === 0) {
    redirect(withSaved(BULK_PATHS[list], "bulk-tags-invalid"));
  }
  const result = await bulkChangeShelfTag(list, ids, parsed.tag, mode);
  if ("error" in result) {
    redirect(withSaved(BULK_PATHS[list], "bulk-tags-invalid"));
  }
  revalidatePath(LIST_PATHS[list]);
  if (list === "catalog") revalidatePath("/");
  const saved =
    result.atLimit > 0
      ? result.changed === 0
        ? "bulk-tags-at-limit"
        : "bulk-tags-some-at-limit"
      : result.changed === 0
        ? "bulk-tags-unchanged"
        : mode === "add"
          ? "bulk-tags-added"
          : "bulk-tags-removed";
  redirect(withSaved(LIST_PATHS[list], saved));
}
