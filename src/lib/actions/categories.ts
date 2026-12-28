"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import { parseCategoryChoice, setBookCategory, setLabelCategory, setYoungAdultSplit } from "@/lib/categories";
import { parseCategoryImportText, runCategoryImport, type CategoryImportReport } from "@/lib/categoryImport";

// The Category box on a catalog book's edit page: a category by hand, or
// "auto" to go back to the one its genre and themes point to.
export async function updateBookCategory(bookId: string, formData: FormData): Promise<void> {
  const choice = parseCategoryChoice(stringField(formData, "category"));
  const result = choice ? await setBookCategory(bookId, choice) : { error: "invalid" };
  if ("error" in result) redirect(`/books/${bookId}/edit?saved=category-invalid`);
  revalidatePath("/", "layout");
  redirect(`/books/${bookId}/edit?saved=category`);
}

// One row of the Categories page: what a genre or theme word stands for.
export async function updateLabelCategory(formData: FormData): Promise<void> {
  const label = stringField(formData, "label");
  const choice = parseCategoryChoice(stringField(formData, "category"));
  const result = choice ? await setLabelCategory(label, choice) : { error: "invalid" };
  revalidatePath("/", "layout");
  const anchor = stringField(formData, "anchor").replace(/[^a-z0-9-]/gi, "");
  redirect(`/categories?saved=${"error" in result ? "category-invalid" : "category-rule"}${anchor ? `#${anchor}` : ""}`);
}

// The Young Adult switch on the Categories page.
export async function updateYoungAdultSplit(formData: FormData): Promise<void> {
  await setYoungAdultSplit(stringField(formData, "youngAdult") === "on");
  revalidatePath("/", "layout");
  redirect("/categories?saved=young-adult");
}

export interface CategoryImportState {
  error?: string;
  mode?: "preview" | "apply";
  report?: CategoryImportReport;
}

// The category upload on the Categories page. Preview runs every check and
// saves nothing; Apply saves the rows that change something.
export async function importCategories(
  _prev: CategoryImportState,
  formData: FormData,
): Promise<CategoryImportState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const parsed = parseCategoryImportText(stringField(formData, "text"));
  if ("error" in parsed) return { error: parsed.error };
  const report = await runCategoryImport(parsed, { commit: mode === "apply" });
  if (mode === "apply" && report.changed.length > 0) revalidatePath("/", "layout");
  return { mode, report };
}
