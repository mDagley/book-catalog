"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { stringField } from "@/lib/formData";
import { moveBookIsbnToCopy } from "@/lib/copyIsbns";

// "Put it on this copy" on the Copy ISBNs page (issue #137).
export async function moveBookIsbnToCopyAction(formData: FormData): Promise<void> {
  const bookId = stringField(formData, "bookId");
  const copyId = stringField(formData, "copyId");
  const result = await moveBookIsbnToCopy(bookId, copyId);
  revalidatePath("/", "layout");
  redirect(
    "error" in result
      ? `/isbns?error=${encodeURIComponent(result.error)}#book-${bookId}`
      : `/isbns?moved=1#book-${bookId}`,
  );
}
