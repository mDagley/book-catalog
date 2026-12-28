"use server";

import { revalidatePath } from "next/cache";
import { stringField } from "@/lib/formData";
import { runBulkEdit, type BulkEditReport } from "@/lib/bulkEdit";
import { parseBulkEditText } from "@/lib/bulkEditFields";
import { parseDecorBulkEditText, runDecorBulkEdit } from "@/lib/decorBulkEdit";

export type BulkEditList = "catalog" | "decor";

export interface BulkEditState {
  error?: string;
  mode?: "preview" | "apply";
  list?: BulkEditList;
  report?: BulkEditReport;
}

// The bulk edit form's action, for the catalog or the decor. Preview runs
// every check and saves nothing; Apply runs them all again on the same file
// and saves what passed.
export async function bulkEdit(_prev: BulkEditState, formData: FormData): Promise<BulkEditState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const list: BulkEditList = stringField(formData, "list") === "decor" ? "decor" : "catalog";
  const text = stringField(formData, "text");
  let report: BulkEditReport;
  if (list === "decor") {
    const parsed = parseDecorBulkEditText(text);
    if ("error" in parsed) return { error: parsed.error };
    report = await runDecorBulkEdit(parsed, { commit: mode === "apply" });
  } else {
    const parsed = parseBulkEditText(text);
    if ("error" in parsed) return { error: parsed.error };
    report = await runBulkEdit(parsed, { commit: mode === "apply" });
  }
  if (mode === "apply" && report.changed.length > 0) revalidatePath("/", "layout");
  return { mode, list, report };
}
