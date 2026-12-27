"use server";

import { revalidatePath } from "next/cache";
import { stringField } from "@/lib/formData";
import {
  findCovers,
  parseBackfillList,
  parseDecisions,
  saveFoundCovers,
  type BackfillList,
  type FindReport,
  type SaveReport,
} from "@/lib/coverBackfill";
import { parseIsbnImportText, runIsbnImport, type IsbnImportReport } from "@/lib/isbnImport";

export interface CoverBackfillState {
  error?: string;
  list?: BackfillList;
  found?: FindReport;
  saved?: SaveReport;
}

// The bulk cover fill's one action (issue #125). "find" looks up the next
// batch and saves no cover; "save" downloads the ticked finds.
export async function coverBackfillAction(
  _prev: CoverBackfillState,
  formData: FormData,
): Promise<CoverBackfillState> {
  const list = parseBackfillList(stringField(formData, "list"));
  if (!list) return { error: "Choose the catalog or the to-buy list." };
  if (stringField(formData, "mode") === "save") {
    const decisions = parseDecisions(stringField(formData, "decisions"));
    if ("error" in decisions) return { error: decisions.error, list };
    const saved = await saveFoundCovers(list, decisions);
    if (saved.saved.length > 0) revalidatePath("/", "layout");
    return { list, saved };
  }
  const found = await findCovers(list, { searchAgain: stringField(formData, "searchAgain") === "1" });
  return { list, found };
}

export interface IsbnImportState {
  error?: string;
  mode?: "preview" | "apply";
  list?: BackfillList;
  report?: IsbnImportReport;
}

// The bulk ISBN fill (issue #125). Preview runs every check and saves
// nothing; Apply saves the rows that change something.
export async function importIsbns(_prev: IsbnImportState, formData: FormData): Promise<IsbnImportState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const list = parseBackfillList(stringField(formData, "list"));
  if (!list) return { error: "Choose which list the rows are from." };
  const parsed = parseIsbnImportText(stringField(formData, "text"));
  if ("error" in parsed) return { error: parsed.error };
  const report = await runIsbnImport(list, parsed, {
    commit: mode === "apply",
    onlyEmpty: stringField(formData, "onlyEmpty") === "1",
  });
  if (mode === "apply" && report.changed.length > 0) revalidatePath("/", "layout");
  return { mode, list, report };
}
