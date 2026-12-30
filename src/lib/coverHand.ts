// Which ebook and audiobook covers the owner saved by hand (issue #176).
//
// A book with a print copy looks up its print cover even when Audiobookshelf
// gave it square audiobook art, since the print cover then shows in front.
// A cover the owner picked by hand must never be hidden that way, so those
// covers are marked (coverSetByHand) and the lookups leave their books alone.
//
// Covers saved by hand from now on are marked when saved (copyCovers.ts).
// Covers saved by hand before the mark existed are found once here: an
// Audiobookshelf cover's file is written just before its coverCheckedAt is
// set, while a hand pick writes a new file and leaves coverCheckedAt as it
// was. So a cover file written well after coverCheckedAt was picked by
// hand. (A hand-picked cover with no coverCheckedAt at all was marked by the
// migration.) The answer is saved on the copy, so each cover is looked at
// once (see the data freshness note in CLAUDE.md).

import { stat } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { SAFE_COVER_FILENAME } from "@/lib/coverStorage";

// How much later than coverCheckedAt a cover file must be written to count
// as a hand pick. Audiobookshelf writes the file a moment before it sets
// coverCheckedAt (one download and one database write apart), so anything
// later than a few seconds is another save.
export const HAND_PICK_GAP_MS = 5 * 1000;

function uploadsDir(): string {
  return process.env.UPLOADS_DIR ?? "./uploads";
}

// When the cover file was written, or null when it can't be read (a missing
// file is no evidence either way, so the cover is left unmarked).
async function fileWrittenAt(filename: string): Promise<Date | null> {
  if (!SAFE_COVER_FILENAME.test(filename)) return null;
  try {
    return (await stat(path.join(uploadsDir(), filename))).mtime;
  } catch {
    return null;
  }
}

export function looksPickedByHand(checkedAt: Date | null, writtenAt: Date | null): boolean {
  if (checkedAt === null) return true;
  return writtenAt !== null && writtenAt.getTime() - checkedAt.getTime() > HAND_PICK_GAP_MS;
}

// Marks every ebook and audiobook cover that was picked by hand but not
// marked yet. Returns how many it marked.
export async function markHandPickedCovers(): Promise<number> {
  const where = { coverImagePath: { not: null }, coverSetByHand: false };
  const select = { id: true, coverImagePath: true, coverCheckedAt: true } as const;
  const [ebooks, audiobooks] = await Promise.all([
    prisma.ebookCopy.findMany({ where, select }),
    prisma.audiobookCopy.findMany({ where, select }),
  ]);
  let marked = 0;
  for (const [table, rows] of [
    ["ebook", ebooks],
    ["audiobook", audiobooks],
  ] as const) {
    for (const row of rows) {
      if (!row.coverImagePath) continue;
      if (!looksPickedByHand(row.coverCheckedAt, await fileWrittenAt(row.coverImagePath))) continue;
      // Only while the copy still has that same cover.
      const update = { where: { id: row.id, coverImagePath: row.coverImagePath }, data: { coverSetByHand: true } };
      const { count } =
        table === "ebook" ? await prisma.ebookCopy.updateMany(update) : await prisma.audiobookCopy.updateMany(update);
      marked += count;
    }
  }
  return marked;
}

let pass: Promise<number> | null = null;

// markHandPickedCovers, once per server start, before the first lookup
// that needs it. A failed pass is tried again next time.
export function ensureHandPickedCoversMarked(): Promise<number> {
  if (!pass) {
    pass = markHandPickedCovers().catch((error) => {
      pass = null;
      throw error;
    });
  }
  return pass;
}

// Prisma `where` fragments: a book whose ebook or audiobook copies hold no
// cover saved by hand. Audiobookshelf art doesn't count, since the print
// cover shows in front of it.
const handCover = { coverImagePath: { not: null }, coverSetByHand: true };
export const NO_HAND_PICKED_DIGITAL_COVER = {
  ebookCopies: { none: handCover },
  audiobookCopies: { none: handCover },
} as const;

// Prisma `_count` select for the same: both counts are 0 when the book has
// no ebook or audiobook cover saved by hand.
export const HAND_PICKED_DIGITAL_COVER_COUNT = {
  ebookCopies: { where: handCover },
  audiobookCopies: { where: handCover },
} as const;
