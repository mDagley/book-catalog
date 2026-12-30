import { describe, it, expect, afterEach, vi } from "vitest";
import { access } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { updateCopyCover } from "@/lib/copyCovers";
import { updateCopyData } from "@/lib/copies";
import { updateEbookCopyCoverData } from "@/lib/ebookCopies";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";

// Issue #142: a cover from a wrong lookup match could be neither removed
// nor replaced once the book's edition was corrected.

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const PREFIX = "Test Cover Remove 142";
const ONE_PX_PNG =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const savedFiles: string[] = [];

async function fileExists(name: string): Promise<boolean> {
  try {
    await access(path.join(uploadsDir, name));
    return true;
  } catch {
    return false;
  }
}

async function newCover(): Promise<string> {
  const name = await saveCoverImage(ONE_PX_PNG);
  savedFiles.push(name);
  return name;
}

afterEach(async () => {
  for (const name of savedFiles) await deleteCoverImage(name);
  savedFiles.length = 0;
  const where = { book: { title: { startsWith: PREFIX } } };
  await prisma.physicalCopy.deleteMany({ where });
  await prisma.ebookCopy.deleteMany({ where });
  await prisma.audiobookCopy.deleteMany({ where });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

const VALID_ISBN = "9781451638066";

describe("removing a cover (issue #142)", () => {
  it("removes a print copy's cover, deletes its file and keeps the lookup from bringing it back", async () => {
    const cover = await newCover();
    const spine = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} print`,
        isbn: VALID_ISBN,
        spineImagePath: spine,
        spineAspect: 0.1,
        copies: { create: { format: "HARDCOVER", coverImagePath: cover } },
      },
      include: { copies: true },
    });
    const copy = book.copies[0];

    const result = await updateCopyCover(
      "physical",
      copy.id,
      { selectedCoverDataUrl: "", selectedCoverSource: undefined, removeCover: true },
      book.id,
    );

    expect(result).toEqual({ ok: true, removed: true });
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toBeNull();
    expect(await fileExists(cover)).toBe(false);
    // Recorded as looked up for this ISBN, so the background lookup leaves it.
    expect(after.coverCheckedIsbn).toBe(VALID_ISBN);
    expect(after.coverCheckedAt).not.toBeNull();
    expect(after.coverFetchFailureReason).toBeNull();
    // The spine photo is a separate picture and stays.
    const bookAfter = await prisma.book.findUniqueOrThrow({ where: { id: book.id } });
    expect(bookAfter.spineImagePath).toBe(spine);
    expect(await fileExists(spine)).toBe(true);
  });

  it("removes the cover on the copy edit form, even after the ISBN was cleared in the same save", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} cleared`,
        copies: { create: { format: "HARDCOVER", isbn: VALID_ISBN, publisher: "Baen", coverImagePath: cover } },
      },
      include: { copies: true },
    });
    const copy = book.copies[0];

    const result = await updateCopyData(copy.id, {
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      isbn: "",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
      removeCover: true,
    });

    expect(result).toEqual({ ok: true, removedCover: true });
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toBeNull();
    expect(after.isbn).toBeNull();
    expect(after.publisher).toBeNull();
    expect(await fileExists(cover)).toBe(false);
  });

  it("records no lookup when the ISBN changed in the same save, so the corrected ISBN is still looked up", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} changed`,
        copies: { create: { format: "HARDCOVER", isbn: VALID_ISBN, coverImagePath: cover } },
      },
      include: { copies: true },
    });
    const copy = book.copies[0];

    await updateCopyData(copy.id, {
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      isbn: "9780735222243",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
      removeCover: true,
    });

    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toBeNull();
    expect(after.coverCheckedIsbn).toBeNull();
  });

  it("marks a removed ebook cover as checked, so the Audiobookshelf sync doesn't fetch it again", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} ebook`,
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-142-ebook", coverImagePath: cover } },
      },
      include: { ebookCopies: true },
    });
    const copy = book.ebookCopies[0];

    const result = await updateEbookCopyCoverData(copy.id, {
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
      removeCover: true,
    });

    expect(result).toEqual({ ok: true, removed: true });
    const after = await prisma.ebookCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toBeNull();
    expect(after.coverCheckedAt).not.toBeNull();
    expect(await fileExists(cover)).toBe(false);
  });

  it("leaves the print lookup free to run when an audiobook cover is removed", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} audio`,
        hasAudiobook: true,
        copies: { create: { format: "PAPERBACK", isbn: VALID_ISBN } },
        audiobookCopies: { create: { absItemId: "test-142-audio", coverImagePath: cover } },
      },
      include: { copies: true, audiobookCopies: true },
    });

    const result = await updateCopyCover(
      "audiobook",
      book.audiobookCopies[0].id,
      { selectedCoverDataUrl: "", selectedCoverSource: undefined, removeCover: true },
      book.id,
    );

    expect(result).toEqual({ ok: true, removed: true });
    const print = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } });
    expect(print.coverCheckedIsbn).toBeNull();
  });

  it("doesn't remove a cover that was replaced after the form read it", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: { title: `${PREFIX} race`, copies: { create: { format: "PAPERBACK", coverImagePath: cover } } },
      include: { copies: true },
    });
    const copy = book.copies[0];
    const newer = await newCover();
    const update = prisma.physicalCopy.updateMany.bind(prisma.physicalCopy);
    const spy = vi.spyOn(prisma.physicalCopy, "updateMany").mockImplementationOnce((async (
      args: Parameters<typeof update>[0],
    ) => {
      await prisma.physicalCopy.update({ where: { id: copy.id }, data: { coverImagePath: newer } });
      return update(args);
    }) as unknown as typeof prisma.physicalCopy.updateMany);

    try {
      const result = await updateCopyData(copy.id, {
        format: "PAPERBACK",
        publisher: "",
        publishYear: "",
        specialNotes: "",
        selectedCoverDataUrl: "",
        selectedCoverSource: undefined,
        removeCover: true,
      });
      expect("error" in result).toBe(true);
    } finally {
      spy.mockRestore();
    }
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toBe(newer);
    expect(await fileExists(newer)).toBe(true);
  });

  it("replaces a cover with a new one and deletes the old file", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: { title: `${PREFIX} replace`, copies: { create: { format: "PAPERBACK", coverImagePath: cover } } },
      include: { copies: true },
    });
    const copy = book.copies[0];

    const result = await updateCopyCover(
      "physical",
      copy.id,
      { selectedCoverDataUrl: ONE_PX_PNG, selectedCoverSource: "dataUrl" },
      book.id,
    );

    expect(result).toEqual({ ok: true, removed: false });
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(after.coverImagePath).toMatch(/^[a-f0-9-]+\.png$/);
    expect(after.coverImagePath).not.toBe(cover);
    expect(after.coverSetByHand).toBe(true);
    savedFiles.push(after.coverImagePath as string);
    expect(await fileExists(cover)).toBe(false);
  });

  it("marks an audiobook cover saved by hand, and clears the mark when it's removed (issue #176)", async () => {
    const art = await newCover();
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} audio by hand`,
        // Not checked by Audiobookshelf yet: a download could be under way.
        audiobookCopies: { create: { absItemId: "test-176-audio", coverImagePath: art } },
      },
      include: { audiobookCopies: true },
    });
    const copy = book.audiobookCopies[0];

    await updateCopyCover("audiobook", copy.id, { selectedCoverDataUrl: ONE_PX_PNG, selectedCoverSource: "dataUrl" }, book.id);
    const picked = await prisma.audiobookCopy.findUniqueOrThrow({ where: { id: copy.id } });
    savedFiles.push(picked.coverImagePath as string);
    expect(picked.coverSetByHand).toBe(true);
    // Marked as checked, so that download can't overwrite the pick.
    expect(picked.coverCheckedAt).not.toBeNull();

    await updateCopyCover(
      "audiobook",
      copy.id,
      { selectedCoverDataUrl: "", selectedCoverSource: undefined, removeCover: true },
      book.id,
    );
    const removed = await prisma.audiobookCopy.findUniqueOrThrow({ where: { id: copy.id } });
    expect(removed.coverImagePath).toBeNull();
    expect(removed.coverSetByHand).toBe(false);
  });

  it("uses a new pick over a removal sent with it", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: { title: `${PREFIX} both`, copies: { create: { format: "PAPERBACK", coverImagePath: cover } } },
      include: { copies: true },
    });

    const result = await updateCopyCover(
      "physical",
      book.copies[0].id,
      { selectedCoverDataUrl: ONE_PX_PNG, selectedCoverSource: "dataUrl", removeCover: true },
      book.id,
    );

    expect(result).toEqual({ ok: true, removed: false });
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } });
    expect(after.coverImagePath).not.toBeNull();
    savedFiles.push(after.coverImagePath as string);
  });

  it("refuses a copy that belongs to another book and changes nothing", async () => {
    const cover = await newCover();
    const other = await prisma.book.create({
      data: { title: `${PREFIX} other`, copies: { create: { format: "PAPERBACK", coverImagePath: cover } } },
      include: { copies: true },
    });
    const mine = await prisma.book.create({ data: { title: `${PREFIX} mine`, copies: { create: { format: "PAPERBACK" } } } });

    const result = await updateCopyCover(
      "physical",
      other.copies[0].id,
      { selectedCoverDataUrl: "", selectedCoverSource: undefined, removeCover: true },
      mine.id,
    );

    expect("error" in result).toBe(true);
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: other.copies[0].id } });
    expect(after.coverImagePath).toBe(cover);
    expect(await fileExists(cover)).toBe(true);
  });

  it("does nothing when nothing was picked or removed", async () => {
    const cover = await newCover();
    const book = await prisma.book.create({
      data: { title: `${PREFIX} none`, copies: { create: { format: "PAPERBACK", coverImagePath: cover } } },
      include: { copies: true },
    });

    const result = await updateCopyCover(
      "physical",
      book.copies[0].id,
      { selectedCoverDataUrl: "", selectedCoverSource: undefined },
      book.id,
    );

    expect(result).toEqual({ ok: true, removed: false });
    const after = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } });
    expect(after.coverImagePath).toBe(cover);
  });
});
