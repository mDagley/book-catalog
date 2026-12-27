"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import { addQuote, deleteQuote, updateQuote, type QuoteInput } from "@/lib/quotes";

// Form actions for saved quotes (issue #109). Each ends in a redirect with a
// ?saved= code (see SavedNotice); a mistake keeps the form's text so nothing
// typed or read from a photo is lost.

export interface QuoteFormState {
  error?: string;
  values?: QuoteInput;
}

function quoteValues(formData: FormData): QuoteInput {
  return {
    text: stringField(formData, "text"),
    location: stringField(formData, "location"),
    note: stringField(formData, "note"),
  };
}

function revalidateQuotePages(entryId: string, quoteId?: string) {
  revalidatePath("/reading/quotes");
  revalidatePath(`/reading/${entryId}`);
  if (quoteId) revalidatePath(`/reading/quotes/${quoteId}`);
}

export async function addQuoteAction(
  entryId: string,
  _prev: QuoteFormState,
  formData: FormData,
): Promise<QuoteFormState> {
  const values = quoteValues(formData);
  const result = await addQuote(entryId, values);
  if ("error" in result) return { error: result.error, values };
  revalidateQuotePages(entryId, result.id);
  redirect(`/reading/${entryId}?saved=quote-added#quotes`);
}

export async function updateQuoteAction(
  quoteId: string,
  _prev: QuoteFormState,
  formData: FormData,
): Promise<QuoteFormState> {
  const values = quoteValues(formData);
  const result = await updateQuote(quoteId, values);
  if ("error" in result) return { error: result.error, values };
  revalidateQuotePages(result.entryId, quoteId);
  redirect(`/reading/quotes/${quoteId}?saved=quote-saved`);
}

export async function deleteQuoteAction(quoteId: string): Promise<void> {
  const removed = await deleteQuote(quoteId);
  if (!removed) redirect("/reading/quotes?saved=quote-not-found");
  revalidateQuotePages(removed.entryId, quoteId);
  redirect(`/reading/${removed.entryId}?saved=quote-deleted#quotes`);
}
