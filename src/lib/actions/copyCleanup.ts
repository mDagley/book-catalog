"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { collapseIdenticalOtherCopies } from "@/lib/copyCleanup";

export async function collapseOtherCopies(_formData: FormData): Promise<void> {
  const { copiesRemoved } = await collapseIdenticalOtherCopies();
  revalidatePath("/books");
  revalidatePath("/stats");
  revalidatePath("/books/copy-cleanup");
  redirect(`/books/copy-cleanup?saved=${copiesRemoved > 0 ? "copies-collapsed" : "copies-not-collapsed"}`);
}
