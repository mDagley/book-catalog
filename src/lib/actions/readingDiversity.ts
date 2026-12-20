"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import {
  saveAuthorProfile,
  saveEntryDiversity,
  type AuthorProfileInput,
  type EntryDiversityInput,
} from "@/lib/readingDiversity";
import {
  parseDiversityImportText,
  runDiversityImport,
  type DiversityImportReport,
} from "@/lib/diversityImport";

export interface EntryDiversityFormState {
  error?: string;
  values?: EntryDiversityInput;
}

function entryDiversityInput(formData: FormData): EntryDiversityInput {
  return {
    workForm: stringField(formData, "workForm"),
    setting: stringField(formData, "setting"),
    translatedFrom: stringField(formData, "translatedFrom"),
    leadPoc: stringField(formData, "leadPoc") === "on",
    leadLgbtq: stringField(formData, "leadLgbtq") === "on",
    leadDisability: stringField(formData, "leadDisability") === "on",
    diversityNote: stringField(formData, "diversityNote"),
  };
}

export async function saveReadingDiversity(
  id: string,
  _prev: EntryDiversityFormState,
  formData: FormData,
): Promise<EntryDiversityFormState> {
  const values = entryDiversityInput(formData);
  const result = await saveEntryDiversity(id, values);
  if ("error" in result) return { error: result.error, values };
  revalidatePath(`/reading/${id}`);
  revalidatePath("/reading/stats");
  redirect(`/reading/${id}?saved=reading-diversity`);
}

export interface AuthorProfileFormState {
  error?: string;
  values?: AuthorProfileInput;
}

export async function saveAuthorDetails(
  name: string,
  returnTo: string,
  _prev: AuthorProfileFormState,
  formData: FormData,
): Promise<AuthorProfileFormState> {
  const values: AuthorProfileInput = {
    country: stringField(formData, "country"),
    gender: stringField(formData, "gender"),
    poc: stringField(formData, "poc"),
    note: stringField(formData, "note"),
  };
  const result = await saveAuthorProfile(name, values);
  if ("error" in result) return { error: result.error, values };
  revalidatePath("/reading/authors");
  revalidatePath("/reading/stats");
  // Only back to a page of this app's own reading section.
  const back = /^\/reading(\/|\?|$)/.test(returnTo) ? returnTo : "/reading/authors";
  const sep = back.includes("?") ? "&" : "?";
  redirect(`${back}${sep}saved=author-details`);
}

export interface DiversityImportState {
  error?: string;
  mode?: "preview" | "apply";
  report?: DiversityImportReport;
}

// The bulk fill-in form's action. Preview runs every check and saves
// nothing; Apply saves what passed.
export async function importDiversityDetails(
  _prev: DiversityImportState,
  formData: FormData,
): Promise<DiversityImportState> {
  const mode = stringField(formData, "mode") === "apply" ? "apply" : "preview";
  const parsed = parseDiversityImportText(stringField(formData, "text"));
  if ("error" in parsed) return { error: parsed.error };
  const report = await runDiversityImport(parsed, { commit: mode === "apply" });
  if (mode === "apply") {
    revalidatePath("/reading", "layout");
  }
  return { mode, report };
}
