"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { mergeBooksData } from "@/lib/duplicates";

export async function mergeBooks(keepId: string, mergeIds: string[]): Promise<void> {
  const result = await mergeBooksData(keepId, mergeIds);
  // Shown on the page (not thrown) since a merge can now be refused for a
  // reason worth reading: it would lose a book-level ISBN (issue #137).
  // A thrown error's message is hidden in production.
  if ("error" in result) {
    redirect(`/books/duplicates?mergeError=${encodeURIComponent(result.error)}`);
  }
  revalidatePath("/books/duplicates");
  revalidatePath("/books");
  revalidatePath("/");
}
