import { prisma } from "@/lib/prisma";
import {
  isProgressFormat,
  parseProgressInput,
  type ProgressInput,
} from "@/lib/formatProgressFields";

// Saving and clearing a reading tracker entry's progress in one format
// (issue #111). See src/lib/formatProgressFields.ts for what each format
// takes. Progress never changes the entry's status or anything in the
// catalog.

// Sets the entry's progress in the chosen format, replacing what that format
// had. Other formats' progress is kept.
export async function saveFormatProgress(
  entryId: string,
  input: ProgressInput,
): Promise<{ ok: true } | { error: string }> {
  const parsed = parseProgressInput(input);
  if ("error" in parsed) return parsed;
  const entry = await prisma.readingEntry.findUnique({ where: { id: entryId }, select: { id: true } });
  if (!entry) return { error: "That book is no longer in your reading tracker" };
  try {
    await prisma.readingProgress.upsert({
      where: { entryId_format: { entryId, format: parsed.format } },
      create: { entryId, ...parsed },
      update: { unit: parsed.unit, position: parsed.position, total: parsed.total },
    });
  } catch (err) {
    // The entry was deleted between the check and the write.
    if ((err as { code?: string }).code === "P2003") {
      return { error: "That book is no longer in your reading tracker" };
    }
    throw err;
  }
  return { ok: true };
}

// Removes the entry's progress in one format. Returns false when there was
// none.
export async function clearFormatProgress(entryId: string, format: string): Promise<boolean> {
  if (!isProgressFormat(format)) return false;
  const { count } = await prisma.readingProgress.deleteMany({ where: { entryId, format } });
  return count > 0;
}

// The entry's progress, most recently updated first.
export async function listFormatProgress(entryId: string) {
  return prisma.readingProgress.findMany({
    where: { entryId },
    orderBy: { updatedAt: "desc" },
  });
}
