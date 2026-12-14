"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  createPreorder,
  deletePreorder,
  flagBookAsCandidate,
  flagTbrItemAsCandidate,
  receivePreorder,
  unflagCandidate,
  updatePreorder,
  type PreorderInput,
} from "@/lib/preorders";
import { stringField } from "@/lib/formData";
import { tbrReturnUrl } from "@/lib/tbrReturnUrl";

export interface PreorderFormState {
  error?: string;
  values?: PreorderInput;
}

function preorderInput(formData: FormData): PreorderInput {
  return {
    title: stringField(formData, "title"),
    author: stringField(formData, "author"),
    isbn: stringField(formData, "isbn"),
    status: stringField(formData, "status"),
    store: stringField(formData, "store"),
    orderNumber: stringField(formData, "orderNumber"),
    orderDate: stringField(formData, "orderDate"),
    priceCents: stringField(formData, "priceCents"),
    format: stringField(formData, "format"),
    releaseDate: stringField(formData, "releaseDate"),
    notes: stringField(formData, "notes"),
  };
}

function revalidatePreorderPages(id?: string) {
  revalidatePath("/preorders");
  revalidatePath("/preorders/candidates");
  revalidatePath("/preorders/history");
  revalidatePath("/tbr");
  if (id) revalidatePath(`/preorders/${id}`);
}

export async function addPreorder(
  _prevState: PreorderFormState,
  formData: FormData,
): Promise<PreorderFormState> {
  const values = preorderInput(formData);
  const result = await createPreorder(values);
  if ("error" in result) return { error: result.error, values };
  revalidatePreorderPages(result.id);
  redirect(`/preorders/${result.id}?saved=preorder-added`);
}

export async function savePreorder(
  id: string,
  _prevState: PreorderFormState,
  formData: FormData,
): Promise<PreorderFormState> {
  const values = preorderInput(formData);
  const result = await updatePreorder(id, values);
  if ("error" in result) return { error: result.error, values };
  revalidatePreorderPages(id);
  redirect(`/preorders/${id}?saved=preorder`);
}

export async function markPreorderReceived(
  id: string,
  _prevState: PreorderFormState,
  _formData: FormData,
): Promise<PreorderFormState> {
  const result = await receivePreorder(id);
  if ("error" in result) return { error: result.error };
  revalidatePreorderPages(id);
  revalidatePath("/books");
  revalidatePath(`/books/${result.bookId}`);
  redirect(`/preorders/${id}?saved=preorder-received`);
}

export async function removePreorder(id: string, _formData: FormData): Promise<void> {
  const removed = await deletePreorder(id);
  revalidatePreorderPages();
  redirect(`/preorders?saved=${removed ? "preorder-deleted" : "preorder-not-found"}`);
}

// The one-tap flag on a TBR row. Returns to the same TBR view.
export async function toggleTbrCandidate(
  tbrItemId: string,
  candidateId: string | null,
  formData: FormData,
): Promise<void> {
  let saved: string;
  if (candidateId) {
    saved = (await unflagCandidate(candidateId)) ? "candidate-removed" : "candidate-not-removed";
  } else {
    saved = (await flagTbrItemAsCandidate(tbrItemId)) ? "candidate-added" : "candidate-not-added";
  }
  revalidatePreorderPages();
  redirect(
    tbrReturnUrl({
      q: stringField(formData, "q"),
      pending: stringField(formData, "pending"),
      saved,
    }),
  );
}

// The one-tap flag on a book's page.
export async function toggleBookCandidate(
  bookId: string,
  candidateId: string | null,
  _formData: FormData,
): Promise<void> {
  let saved: string;
  if (candidateId) {
    saved = (await unflagCandidate(candidateId)) ? "candidate-removed" : "candidate-not-removed";
  } else {
    saved = (await flagBookAsCandidate(bookId)) ? "candidate-added" : "candidate-not-added";
  }
  revalidatePreorderPages();
  revalidatePath(`/books/${bookId}`);
  redirect(`/books/${bookId}?saved=${saved}`);
}

// Unflags a candidate from the candidates list.
export async function removeCandidate(id: string, _formData: FormData): Promise<void> {
  const removed = await unflagCandidate(id);
  revalidatePreorderPages();
  redirect(`/preorders/candidates?saved=${removed ? "candidate-removed" : "candidate-not-removed"}`);
}
