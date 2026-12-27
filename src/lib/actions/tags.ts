"use server";

import { revalidatePath } from "next/cache";
import { stringField } from "@/lib/formData";
import {
  parseTagImportList,
  parseTagImportText,
  runTagImport,
  type TagImportReport,
} from "@/lib/tagImport";
import type { TagList } from "@/lib/tags";

export interface TagImportState {
  error?: string;
  mode?: "preview" | "apply";
  list?: TagList;
  report?: TagImportReport;
}

// The tag import form's action (issue #112). Preview runs every check and
// saves nothing; Apply saves the rows that change something.
export async function importTags(_prev: TagImportState, formData: FormData): Promise<TagImportState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const list = parseTagImportList(stringField(formData, "list"));
  if (!list) return { error: "Choose which list the rows are from." };
  const parsed = parseTagImportText(stringField(formData, "text"));
  if ("error" in parsed) return { error: parsed.error };
  const report = await runTagImport(list, parsed, {
    commit: mode === "apply",
    onlyEmpty: stringField(formData, "onlyEmpty") === "1",
  });
  if (mode === "apply" && report.changed.length > 0) {
    revalidatePath("/", "layout");
  }
  return { mode, list, report };
}
