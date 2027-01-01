"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createReadingEntry,
  deleteReadingEntry,
  linkReadingEntry,
  markReadingEntryFinished,
  unlinkReadingEntry,
  updateReadingEntry,
  type ReadingEntryInput,
} from "@/lib/readingTracker";
import { stringField } from "@/lib/formData";
import { sureCatalogBook } from "@/lib/readingAutoLink";
import { parseImportText, runReadingImport, type ImportReport } from "@/lib/readingImport";
import { runCatalogCopy, type CatalogCopyReport } from "@/lib/readingCatalogCopy";
import { clearFormatProgress, saveFormatProgress } from "@/lib/formatProgress";
import type { ProgressInput } from "@/lib/formatProgressFields";

export interface ReadingEntryFormState {
  error?: string;
  values?: ReadingEntryInput;
}

function readingEntryInput(formData: FormData): ReadingEntryInput {
  return {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    status: stringField(formData, "status"),
    rating: stringField(formData, "rating"),
    source: stringField(formData, "source"),
    finishedOn: stringField(formData, "finishedOn"),
    notes: stringField(formData, "notes"),
    genre: stringField(formData, "genre"),
    themes: stringField(formData, "themes"),
  };
}

// A linked catalog book's page shows its reading tracker entries, so every
// book page is refreshed too (an entry's link can point at any of them).
function revalidateReadingPages(id?: string) {
  revalidatePath("/reading");
  if (id) revalidatePath(`/reading/${id}`);
  revalidatePath("/books/[id]", "page");
}

export async function addReadingEntry(
  _prevState: ReadingEntryFormState,
  formData: FormData,
): Promise<ReadingEntryFormState> {
  const values = readingEntryInput(formData);
  // An entry that is surely a catalog book is linked to it (issue #96).
  const result = await createReadingEntry(values, sureCatalogBook);
  if ("error" in result) return { error: result.error, values };
  revalidateReadingPages(result.id);
  redirect(`/reading/${result.id}?saved=${result.linked ? "reading-added-linked" : "reading-added"}`);
}

export async function saveReadingEntry(
  id: string,
  _prevState: ReadingEntryFormState,
  formData: FormData,
): Promise<ReadingEntryFormState> {
  const values = readingEntryInput(formData);
  const result = await updateReadingEntry(id, values, sureCatalogBook);
  if ("error" in result) return { error: result.error, values };
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${result.linked ? "reading-saved-linked" : "reading"}`);
}

// The Finished button (issue #178) on the entry's page, the home page's
// Reading now strip and Currently Reading cards. Lands on the entry's page,
// where an unrated book asks for its rating.
export async function markReadingEntryFinishedAction(id: string, formData: FormData): Promise<void> {
  const result = await markReadingEntryFinished(id, stringField(formData, "timeZone"));
  if (result === "not-found") {
    revalidateReadingPages();
    redirect("/reading?saved=reading-not-found-finish");
  }
  revalidateReadingPages(id);
  revalidatePath("/");
  redirect(`/reading/${id}?saved=${result === "finished" ? "reading-finished" : "reading-already-read"}`);
}

export async function removeReadingEntry(id: string, _formData: FormData): Promise<void> {
  const removed = await deleteReadingEntry(id);
  revalidateReadingPages();
  redirect(`/reading?saved=${removed ? "reading-deleted" : "reading-not-found"}`);
}

export async function linkReadingEntryToBook(
  id: string,
  bookId: string,
  _formData: FormData,
): Promise<void> {
  const linked = await linkReadingEntry(id, bookId);
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${linked ? "reading-linked" : "reading-not-linked"}`);
}

export async function unlinkReadingEntryFromBook(id: string, _formData: FormData): Promise<void> {
  const unlinked = await unlinkReadingEntry(id);
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${unlinked ? "reading-unlinked" : "reading-not-linked"}`);
}

export interface ReadingImportState {
  error?: string;
  // What the last press did: a preview writes nothing, an import adds rows.
  mode?: "preview" | "import";
  report?: ImportReport;
}

// The bulk import form's action. The Preview button runs the whole check and
// writes nothing; the Import button runs the same check and adds the rows
// that passed. Either way the report says what happened to every row.
export async function importReadingEntries(
  _prev: ReadingImportState,
  formData: FormData,
): Promise<ReadingImportState> {
  const mode = stringField(formData, "mode") === "import" ? "import" : "preview";
  const parsed = parseImportText(stringField(formData, "text"));
  if ("error" in parsed) return { error: parsed.error };
  const report = await runReadingImport(parsed, { commit: mode === "import" });
  if (mode === "import" && report.added.length > 0) revalidateReadingPages();
  return { mode, report };
}

export interface CatalogCopyState {
  error?: string;
  mode?: "preview" | "copy";
  report?: CatalogCopyReport;
}

// The catalog copy form's action. Preview works out what would be added and
// writes nothing; Copy adds those entries. See src/lib/readingCatalogCopy.ts.
export async function copyCatalogToTracker(
  _prev: CatalogCopyState,
  formData: FormData,
): Promise<CatalogCopyState> {
  const mode = stringField(formData, "mode") === "copy" ? "copy" : "preview";
  const report = await runCatalogCopy({ commit: mode === "copy" });
  if (mode === "copy" && report.added.length > 0) revalidateReadingPages();
  return { mode, report };
}

export interface FormatProgressFormState {
  error?: string;
  values?: ProgressInput;
}

// The entry page's progress form (issue #111): sets one format's progress.
export async function saveReadingProgress(
  id: string,
  _prev: FormatProgressFormState,
  formData: FormData,
): Promise<FormatProgressFormState> {
  const values: ProgressInput = {
    format: stringField(formData, "format"),
    unit: stringField(formData, "unit"),
    position: stringField(formData, "position"),
    total: stringField(formData, "total"),
  };
  const result = await saveFormatProgress(id, values);
  if ("error" in result) return { error: result.error, values };
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=reading-progress`);
}

export async function clearReadingProgress(
  id: string,
  format: string,
  _formData: FormData,
): Promise<void> {
  const cleared = await clearFormatProgress(id, format);
  revalidateReadingPages(id);
  redirect(`/reading/${id}?saved=${cleared ? "reading-progress-cleared" : "reading-progress-none"}`);
}
