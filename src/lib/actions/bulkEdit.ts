"use server";

import { revalidatePath } from "next/cache";
import { stringField } from "@/lib/formData";
import { runBulkEdit, type BulkEditReport } from "@/lib/bulkEdit";
import { parseBulkEditText } from "@/lib/bulkEditFields";
import { parseCopyBulkEditText, runCopyBulkEdit } from "@/lib/copyBulkEdit";
import { parseDecorBulkEditText, runDecorBulkEdit } from "@/lib/decorBulkEdit";

export type BulkEditList = "catalog" | "copies" | "decor";

function parseList(value: string): BulkEditList {
  return value === "decor" || value === "copies" ? value : "catalog";
}

export interface BulkEditState {
  error?: string;
  mode?: "preview" | "apply";
  list?: BulkEditList;
  report?: BulkEditReport;
}

// The bulk edit form's action, for the catalog, the print copies or the decor. Preview runs
// every check and saves nothing; Apply runs them all again on the same file
// and saves what passed.
export async function bulkEdit(_prev: BulkEditState, formData: FormData): Promise<BulkEditState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const list = parseList(stringField(formData, "list"));
  const text = stringField(formData, "text");
  let report: BulkEditReport;
  if (list === "decor") {
    const parsed = parseDecorBulkEditText(text);
    if ("error" in parsed) return { error: parsed.error };
    report = await runDecorBulkEdit(parsed, { commit: mode === "apply" });
  } else if (list === "copies") {
    const parsed = parseCopyBulkEditText(text);
    if ("error" in parsed) return { error: parsed.error };
    report = await runCopyBulkEdit(parsed, { commit: mode === "apply" });
  } else {
    const parsed = parseBulkEditText(text);
    if ("error" in parsed) return { error: parsed.error };
    report = await runBulkEdit(parsed, { commit: mode === "apply" });
  }
  if (mode === "apply" && report.changed.length > 0) revalidatePath("/", "layout");
  return { mode, list, report };
}
