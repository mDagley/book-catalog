import { describe, it, expect, afterEach } from "vitest";
import { utimes } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";
import { HAND_PICK_GAP_MS, looksPickedByHand, markHandPickedCovers } from "@/lib/coverHand";

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const PREFIX = "Test Cover Hand 176";
const ONE_PX_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const savedFiles: string[] = [];

// A saved cover file whose date is set as if written at `writtenAt`.
async function coverWrittenAt(writtenAt: Date): Promise<string> {
  const name = await saveCoverImage(ONE_PX_PNG);
  savedFiles.push(name);
  await utimes(path.join(uploadsDir, name), writtenAt, writtenAt);
  return name;
}

afterEach(async () => {
  for (const name of savedFiles) await deleteCoverImage(name);
  savedFiles.length = 0;
  const where = { book: { title: { startsWith: PREFIX } } };
  await prisma.ebookCopy.deleteMany({ where });
  await prisma.audiobookCopy.deleteMany({ where });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

describe("looksPickedByHand", () => {
  const checked = new Date("2026-12-01T10:00:00Z");
  it("counts a file written well after the Audiobookshelf check as a hand pick", () => {
    expect(looksPickedByHand(checked, new Date(checked.getTime() + HAND_PICK_GAP_MS + 1000))).toBe(true);
  });
  it("doesn't count Audiobookshelf's own file, written just before the check", () => {
    expect(looksPickedByHand(checked, new Date(checked.getTime() - 500))).toBe(false);
    expect(looksPickedByHand(checked, new Date(checked.getTime() + 1000))).toBe(false);
  });
  it("counts a cover with no check at all, and not one whose file can't be read", () => {
    expect(looksPickedByHand(null, null)).toBe(true);
    expect(looksPickedByHand(checked, null)).toBe(false);
  });
});

describe("markHandPickedCovers (issue #176)", () => {
  it("marks covers picked by hand before the mark existed, and leaves Audiobookshelf art alone", async () => {
    const checkedAt = new Date("2026-12-01T10:00:00Z");
    const art = await coverWrittenAt(new Date(checkedAt.getTime() - 1000));
    const replaced = await coverWrittenAt(new Date("2026-12-29T18:00:00Z"));
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Book`,
        audiobookCopies: {
          create: [
            { absItemId: `${PREFIX}-1`, coverImagePath: art, coverCheckedAt: checkedAt },
            { absItemId: `${PREFIX}-2`, coverImagePath: replaced, coverCheckedAt: checkedAt },
            // The file is gone: no evidence either way.
            { absItemId: `${PREFIX}-3`, coverImagePath: "aaaaaaaa-0000-4000-8000-00000000f176.jpg", coverCheckedAt: checkedAt },
          ],
        },
        ebookCopies: { create: { absItemId: `${PREFIX}-4`, coverImagePath: "ebook-never-checked.jpg" } },
      },
    });

    await markHandPickedCovers();

    const audio = await prisma.audiobookCopy.findMany({ where: { bookId: book.id }, orderBy: { absItemId: "asc" } });
    expect(audio.map((c) => c.coverSetByHand)).toEqual([false, true, false]);
    const ebook = await prisma.ebookCopy.findFirstOrThrow({ where: { bookId: book.id } });
    expect(ebook.coverSetByHand).toBe(true);
  });
});
