import { describe, it, expect, afterEach, vi } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { createBookWithCopyData } from "@/lib/books";
import { addCopyData, updateCopyData, deleteCopyData } from "@/lib/copies";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";
import { getDuplicateGroups, refreshDuplicateGroupsCache } from "@/lib/duplicates";

const uploadsDir = process.env.UPLOADS_DIR ?? "./uploads";
const createdBookIds: string[] = [];
const savedCoverPaths: string[] = [];
const createdTbrItemIds: string[] = [];

afterEach(async () => {
  for (const id of createdBookIds) {
    await prisma.physicalCopy.deleteMany({ where: { bookId: id } });
    await prisma.ebookCopy.deleteMany({ where: { bookId: id } });
    await prisma.audiobookCopy.deleteMany({ where: { bookId: id } });
    await prisma.book.deleteMany({ where: { id } });
  }
  createdBookIds.length = 0;
  for (const p of savedCoverPaths) {
    await deleteCoverImage(p);
  }
  savedCoverPaths.length = 0;
  await prisma.goodreadsTbrItem.deleteMany({ where: { id: { in: createdTbrItemIds } } });
  createdTbrItemIds.length = 0;
  // Book.duplicateGroupId is ON DELETE SET NULL, so book deletions above
  // can leave now-empty DuplicateGroup rows behind.
  await prisma.duplicateGroup.deleteMany({ where: { books: { none: {} } } });
});

async function createTestBook() {
  const created = await createBookWithCopyData({
    title: "Test Book For Copies",
    author: "",
    isbn: "",
    format: "PAPERBACK",
    publisher: "",
    publishYear: "",
    specialNotes: "",
  });
  if ("error" in created) throw new Error("test setup failed");
  createdBookIds.push(created.bookId);
  return created.bookId;
}

describe("addCopyData", () => {
  it("adds a second copy to an existing book", async () => {
    const bookId = await createTestBook();

    const result = await addCopyData(bookId, {
      format: "HARDCOVER",
      publisher: "Second Publisher",
      publishYear: "2015",
      specialNotes: "First edition",
    });

    expect("error" in result).toBe(false);
    if ("error" in result) return;

    const copies = await prisma.physicalCopy.findMany({ where: { bookId } });
    expect(copies).toHaveLength(2);
    const newCopy = copies.find((c) => c.id === result.copyId);
    expect(newCopy?.format).toBe("HARDCOVER");
    expect(newCopy?.publisher).toBe("Second Publisher");
    expect(newCopy?.publishYear).toBe(2015);
  });

  it("returns an error when format is invalid", async () => {
    const bookId = await createTestBook();
    const result = await addCopyData(bookId, {
      format: "NOT_A_FORMAT",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    expect(result).toEqual({ error: "A valid format is required" });
  });
});

describe("updateCopyData", () => {
  it("updates a copy's fields", async () => {
    const bookId = await createTestBook();
    const [existingCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });

    const result = await updateCopyData(existingCopy.id, {
      format: "MASS_MARKET",
      publisher: "Updated Publisher",
      publishYear: "1999",
      specialNotes: "Water damaged",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
    });

    expect(result).toEqual({ ok: true });
    const updated = await prisma.physicalCopy.findUnique({ where: { id: existingCopy.id } });
    expect(updated?.format).toBe("MASS_MARKET");
    expect(updated?.publisher).toBe("Updated Publisher");
    expect(updated?.publishYear).toBe(1999);
    expect(updated?.specialNotes).toBe("Water damaged");
  });

  it("returns an error when format is invalid", async () => {
    const bookId = await createTestBook();
    const [existingCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });

    const result = await updateCopyData(existingCopy.id, {
      format: "NOT_A_FORMAT",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
    });
    expect(result).toEqual({ error: "A valid format is required" });
  });

  it("doesn't undo a cover saved between its read and its write when no cover was picked", async () => {
    const bookId = await createTestBook();
    const [existingCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });
    // The background cover lookup (catalogCovers.ts) saves a cover after
    // updateCopyData has read the copy but before it writes.
    const update = prisma.physicalCopy.update.bind(prisma.physicalCopy);
    const spy = vi.spyOn(prisma.physicalCopy, "update").mockImplementationOnce((async (
      args: Parameters<typeof update>[0],
    ) => {
      await prisma.$executeRaw`UPDATE "PhysicalCopy" SET "coverImagePath" = 'test-looked-up.jpg' WHERE id = ${existingCopy.id}`;
      return update(args);
    }) as unknown as typeof prisma.physicalCopy.update);

    try {
      const result = await updateCopyData(existingCopy.id, {
        format: "HARDCOVER",
        publisher: "",
        publishYear: "",
        specialNotes: "",
        selectedCoverDataUrl: "",
        selectedCoverSource: undefined,
      });
      expect(result).toEqual({ ok: true });
    } finally {
      spy.mockRestore();
    }

    const updated = await prisma.physicalCopy.findUnique({ where: { id: existingCopy.id } });
    expect(updated?.format).toBe("HARDCOVER");
    expect(updated?.coverImagePath).toBe("test-looked-up.jpg");
  });

  it("sets a cover on a copy that has none yet", async () => {
    const bookId = await createTestBook();
    const [existingCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });
    const ONE_PX_PNG_DATA_URL =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

    const result = await updateCopyData(existingCopy.id, {
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      selectedCoverDataUrl: ONE_PX_PNG_DATA_URL,
      selectedCoverSource: "dataUrl",
    });

    expect(result).toEqual({ ok: true });
    const updated = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: existingCopy.id } });
    expect(updated.coverImagePath).toMatch(/^[a-f0-9-]+\.png$/);
    await deleteCoverImage(updated.coverImagePath as string);
  });

  it("leaves an existing cover untouched when no new cover is selected", async () => {
    const bookId = await createTestBook();
    const [existingCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });
    const ONE_PX_PNG_DATA_URL =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const existingCoverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    savedCoverPaths.push(existingCoverPath);
    await prisma.physicalCopy.update({
      where: { id: existingCopy.id },
      data: { coverImagePath: existingCoverPath },
    });

    const result = await updateCopyData(existingCopy.id, {
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
    });

    expect(result).toEqual({ ok: true });
    const updated = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: existingCopy.id } });
    expect(updated.coverImagePath).toBe(existingCoverPath);
    expect(updated.format).toBe("PAPERBACK");

    const stillThere = await readFile(path.join(uploadsDir, existingCoverPath));
    expect(stillThere.length).toBeGreaterThan(0);
  });
});

describe("deleteCopyData", () => {
  it("deletes a copy but keeps the book when other copies remain", async () => {
    const bookId = await createTestBook();
    const addResult = await addCopyData(bookId, {
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    if ("error" in addResult) throw new Error("test setup failed");

    const result = await deleteCopyData(addResult.copyId);

    expect(result).toEqual({ bookId, bookDeleted: false });
    const remainingCopies = await prisma.physicalCopy.findMany({ where: { bookId } });
    expect(remainingCopies).toHaveLength(1);
    const book = await prisma.book.findUnique({ where: { id: bookId } });
    expect(book).not.toBeNull();
  });

  it("deletes the book too when its last copy is removed", async () => {
    const bookId = await createTestBook();
    const [onlyCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });

    const result = await deleteCopyData(onlyCopy.id);

    expect(result).toEqual({ bookId, bookDeleted: true });
    const book = await prisma.book.findUnique({ where: { id: bookId } });
    expect(book).toBeNull();
    // Remove from cleanup list since it's already gone
    const idx = createdBookIds.indexOf(bookId);
    if (idx !== -1) createdBookIds.splice(idx, 1);
  });

  it("keeps the book when its last copy is removed but it still has an ebook link", async () => {
    const bookId = await createTestBook();
    await prisma.book.update({
      where: { id: bookId },
      data: { hasEbook: true, ebookCopies: { create: { absItemId: "test-copies-ebook-link" } } },
    });
    const [onlyCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });

    const result = await deleteCopyData(onlyCopy.id);

    expect(result).toEqual({ bookId, bookDeleted: false });
    const book = await prisma.book.findUnique({ where: { id: bookId } });
    expect(book).not.toBeNull();
    expect(book?.hasEbook).toBe(true);
  });

  it("deletes the cover file when the copy being removed has one", async () => {
    const bookId = await createTestBook();
    const addResult = await addCopyData(bookId, {
      format: "HARDCOVER",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    if ("error" in addResult) throw new Error("test setup failed");

    const ONE_PX_PNG_DATA_URL =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const coverPath = await saveCoverImage(ONE_PX_PNG_DATA_URL);
    savedCoverPaths.push(coverPath);
    await prisma.physicalCopy.update({
      where: { id: addResult.copyId },
      data: { coverImagePath: coverPath },
    });

    await deleteCopyData(addResult.copyId);

    await expect(readFile(path.join(uploadsDir, coverPath))).rejects.toThrow();
  });

  it("marks a matching TBR item as no longer owned when the last copy's removal also deletes the book", async () => {
    const bookId = await createTestBook();
    const [onlyCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });
    // "Test Book For Copies" is exactly createTestBook()'s title, so this is
    // a guaranteed (score-100) match -- no fuzzy-similarity risk to verify.
    const tbr = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Book For Copies", owned: true },
    });
    createdTbrItemIds.push(tbr.id);

    const result = await deleteCopyData(onlyCopy.id);

    expect(result).toEqual({ bookId, bookDeleted: true });
    // Remove from cleanup list since it's already gone
    const idx = createdBookIds.indexOf(bookId);
    if (idx !== -1) createdBookIds.splice(idx, 1);

    const after = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbr.id } });
    expect(after.owned).toBe(false);
  });

  it("removes the book from the persisted duplicate-groups cache when its last copy's removal also deletes the book", async () => {
    // Created directly via prisma (not createBookWithCopyData): that
    // function's own fuzzy-match fallback would attach this physical copy
    // straight onto `other` instead of creating a second Book row -- which
    // is the correct real-world behavior, but defeats the point of this
    // test, which needs two distinct Book rows that findDuplicateBookGroups
    // groups together.
    const other = await prisma.book.create({
      data: {
        title: "Test Copies Dup Title",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-copies-dup-ebook" } },
      },
    });
    createdBookIds.push(other.id);

    const created = await prisma.book.create({
      data: {
        title: "Test Copies Dup Title",
        copies: { create: { format: "PAPERBACK" } },
      },
    });
    createdBookIds.push(created.id);

    await refreshDuplicateGroupsCache();
    let read = await getDuplicateGroups();
    expect(read.groups.some((g) => g.books.some((book) => book.id === created.id))).toBe(true);

    const [onlyCopy] = await prisma.physicalCopy.findMany({ where: { bookId: created.id } });
    const result = await deleteCopyData(onlyCopy.id);
    expect(result).toEqual({ bookId: created.id, bookDeleted: true });
    // Remove from cleanup list since it's already gone
    const idx = createdBookIds.indexOf(created.id);
    if (idx !== -1) createdBookIds.splice(idx, 1);

    read = await getDuplicateGroups();
    expect(read.groups.some((g) => g.books.some((book) => book.id === created.id))).toBe(false);
    // The persisted group should be gone entirely too, not left with just
    // `other` in it -- getDuplicateGroups() filters groups below 2 books.
    expect(read.groups.some((g) => g.books.some((book) => book.id === other.id))).toBe(false);
  });

  it("leaves a matching TBR item owned when the book survives its last physical copy being removed", async () => {
    const bookId = await createTestBook();
    await prisma.book.update({
      where: { id: bookId },
      data: { hasEbook: true, ebookCopies: { create: { absItemId: "test-copies-ebook-link-tbr" } } },
    });
    const [onlyCopy] = await prisma.physicalCopy.findMany({ where: { bookId } });
    const tbr = await prisma.goodreadsTbrItem.create({
      data: { title: "Test Book For Copies", owned: true },
    });
    createdTbrItemIds.push(tbr.id);

    const result = await deleteCopyData(onlyCopy.id);

    expect(result).toEqual({ bookId, bookDeleted: false });
    const after = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbr.id } });
    expect(after.owned).toBe(true);
  });
});

describe("a copy's edition (issue #166)", () => {
  const fields = { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "" };
  const noCover = { selectedCoverDataUrl: "", selectedCoverSource: undefined };

  it("saves the label tidied, keeps it when the form leaves it out, and clears it when emptied", async () => {
    const bookId = await createTestBook();
    const added = await addCopyData(bookId, { ...fields, edition: "  Leather   bound " });
    if ("error" in added) throw new Error(added.error);
    const read = () => prisma.physicalCopy.findUniqueOrThrow({ where: { id: added.copyId } });
    expect((await read()).edition).toBe("Leather bound");

    await updateCopyData(added.copyId, { ...fields, ...noCover });
    expect((await read()).edition).toBe("Leather bound");

    await updateCopyData(added.copyId, { ...fields, ...noCover, edition: "FairyLoot" });
    expect((await read()).edition).toBe("FairyLoot");

    await updateCopyData(added.copyId, { ...fields, ...noCover, edition: "   " });
    expect((await read()).edition).toBeNull();
  });
});
