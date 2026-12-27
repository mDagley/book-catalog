import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/duplicates", () => ({ refreshDuplicateGroupsCache: vi.fn() }));
vi.mock("@/lib/coverStorage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coverStorage")>()),
  deleteCoverImage: vi.fn(),
}));
vi.mock("@/lib/books", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/books")>()),
  saveCoverFromUrl: vi.fn(),
}));

import { addShelfBooks } from "@/lib/actions/shelfScan";
import { saveCoverFromUrl } from "@/lib/books";
import { deleteCoverImage } from "@/lib/coverStorage";
import { refreshDuplicateGroupsCache } from "@/lib/duplicates";

const PREFIX = "Test Shelf Add";
const COVER_URL = "https://covers.openlibrary.org/b/id/123-M.jpg";
const SAVED_COVER = "0123456789abcdef0123456789abcdef.jpg";

async function cleanup() {
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const ids = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.book.deleteMany({ where: { id: { in: ids } } });
}

function submit(items: unknown) {
  const data = new FormData();
  data.set("items", typeof items === "string" ? items : JSON.stringify(items));
  return addShelfBooks({}, data);
}

function item(title: string, overrides: Record<string, unknown> = {}) {
  return { title, author: "Pat Writer", isbn: "", format: "PAPERBACK", publisher: "", publishYear: "", coverUrl: null, fromLookup: true, ...overrides };
}

beforeEach(async () => {
  await cleanup();
  vi.mocked(saveCoverFromUrl).mockReset();
  vi.mocked(deleteCoverImage).mockReset();
  vi.mocked(refreshDuplicateGroupsCache).mockReset();
});
afterEach(cleanup);

describe("addShelfBooks", () => {
  it("adds every ticked book, each with its own result", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });

    const state = await submit([
      item(`${PREFIX} One`, { coverUrl: COVER_URL }),
      item(`${PREFIX} Two`, { format: "HARDCOVER", publishYear: "2019" }),
    ]);

    expect(state.results?.map((r) => r.title)).toEqual([`${PREFIX} One`, `${PREFIX} Two`]);
    expect(state.results?.every((r) => r.bookId)).toBe(true);
    const one = await prisma.book.findFirstOrThrow({ where: { title: `${PREFIX} One` }, include: { copies: true } });
    expect(one.copies.map((c) => [c.format, c.coverImagePath])).toEqual([["PAPERBACK", SAVED_COVER]]);
    const two = await prisma.book.findFirstOrThrow({ where: { title: `${PREFIX} Two` }, include: { copies: true } });
    expect(two.copies.map((c) => [c.format, c.publishYear])).toEqual([["HARDCOVER", 2019]]);
    expect(refreshDuplicateGroupsCache).toHaveBeenCalledTimes(1);
  });

  it("keeps going when one book fails, and cleans up its cover", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });

    const state = await submit([
      item(`${PREFIX} Bad`, { format: "", coverUrl: COVER_URL }),
      item(`${PREFIX} Good`),
    ]);

    expect(state.results?.[0]).toEqual({ title: `${PREFIX} Bad`, error: "A valid format is required" });
    expect(state.results?.[1].bookId).toBeTruthy();
    expect(deleteCoverImage).toHaveBeenCalledWith(SAVED_COVER);
    expect(await prisma.book.count({ where: { title: `${PREFIX} Bad` } })).toBe(0);
  });

  it("adds a copy to a book already in the catalog when the lookup title matches", async () => {
    const existing = await prisma.book.create({ data: { title: `${PREFIX} Owned`, author: "Pat Writer" } });

    const state = await submit([item(`${PREFIX} Owned`)]);

    expect(state.results?.[0].bookId).toBe(existing.id);
    expect(await prisma.book.count({ where: { title: `${PREFIX} Owned` } })).toBe(1);
    expect(await prisma.physicalCopy.count({ where: { bookId: existing.id } })).toBe(1);
  });

  it("doesn't join a same-titled ebook by another author for a typed row", async () => {
    const ebook = await prisma.book.create({ data: { title: `${PREFIX} Home`, author: "Marilynne Robinson", hasEbook: true } });

    const state = await submit([item(`${PREFIX} Home`, { author: "Toni Morrison", fromLookup: false })]);

    expect(state.results?.[0].bookId).toBeTruthy();
    expect(state.results?.[0].bookId).not.toBe(ebook.id);
  });

  it("doesn't join another volume's ebook by the same author", async () => {
    const ebook = await prisma.book.create({
      data: { title: `${PREFIX} Mistborn: The Final Empire`, author: "Brandon Sanderson", hasEbook: true },
    });

    const state = await submit([item(`${PREFIX} Mistborn: The Well of Ascension`, { author: "Brandon Sanderson" })]);

    expect(state.results?.[0].bookId).toBeTruthy();
    expect(state.results?.[0].bookId).not.toBe(ebook.id);
  });

  it("doesn't give the copy to an older same-titled ebook with no author", async () => {
    const authorless = await prisma.book.create({ data: { title: `${PREFIX} Gilead`, hasEbook: true } });
    const right = await prisma.book.create({ data: { title: `${PREFIX} Gilead`, author: "Marilynne Robinson", hasEbook: true } });

    const state = await submit([item(`${PREFIX} Gilead`, { author: "Marilynne Robinson" })]);

    expect(state.results?.[0].bookId).toBe(right.id);
    expect(state.results?.[0].bookId).not.toBe(authorless.id);
  });

  it("doesn't join an ebook with a different subtitle in another script", async () => {
    const ebook = await prisma.book.create({ data: { title: `${PREFIX} Chronicle: 春`, author: "Pat Writer", hasEbook: true } });

    const state = await submit([item(`${PREFIX} Chronicle: 秋`, { fromLookup: false })]);

    expect(state.results?.[0].bookId).not.toBe(ebook.id);
  });

  it("makes a new book when a row with no author could be either of two owned books", async () => {
    const a = await prisma.book.create({ data: { title: `${PREFIX} Home`, author: "Toni Morrison", hasEbook: true } });
    const b = await prisma.book.create({ data: { title: `${PREFIX} Home`, author: "Marilynne Robinson", hasEbook: true } });

    const lookup = await submit([item(`${PREFIX} Home`, { author: "" })]);
    const typed = await submit([item(`${PREFIX} Home`, { author: "", fromLookup: false })]);

    for (const state of [lookup, typed]) {
      expect(state.results?.[0].bookId).toBeTruthy();
      expect([a.id, b.id]).not.toContain(state.results?.[0].bookId);
    }
  });

  it("doesn't fall back to the ebook when an authorless pick matches two books", async () => {
    await prisma.book.create({ data: { title: `${PREFIX} River`, author: "Ann Print" } });
    const ebook = await prisma.book.create({ data: { title: `${PREFIX} River`, author: "Bo Ebook", hasEbook: true } });

    const state = await submit([item(`${PREFIX} River`, { author: "" })]);

    expect(state.results?.[0].bookId).not.toBe(ebook.id);
  });

  it("doesn't pick a volume when a pick matches two owned volumes", async () => {
    const one = await prisma.book.create({ data: { title: `${PREFIX} Saga (Saga, #1)`, author: "Pat Writer", hasEbook: true } });
    const two = await prisma.book.create({ data: { title: `${PREFIX} Saga (Saga, #2)`, author: "Pat Writer", hasEbook: true } });

    const state = await submit([item(`${PREFIX} Saga`, { fromLookup: false })]);

    expect([one.id, two.id]).not.toContain(state.results?.[0].bookId);
  });

  it("still joins the same title's ebook with a series ending", async () => {
    const ebook = await prisma.book.create({
      data: { title: `${PREFIX} Quiet Harbor (Harbor, #1)`, author: "Pat Writer", hasEbook: true },
    });

    const state = await submit([item(`${PREFIX} Quiet Harbor`)]);

    expect(state.results?.[0].bookId).toBe(ebook.id);
  });

  it("saves the book without a cover when the cover won't download", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ error: "Unsupported cover image host" });

    const state = await submit([item(`${PREFIX} No Cover`, { coverUrl: "https://example.com/x.jpg" })]);

    expect(state.results?.[0].bookId).toBeTruthy();
    const book = await prisma.book.findFirstOrThrow({ where: { title: `${PREFIX} No Cover` }, include: { copies: true } });
    expect(book.copies[0].coverImagePath).toBeNull();
  });

  it("still returns the results when the duplicate check refresh fails", async () => {
    vi.mocked(refreshDuplicateGroupsCache).mockImplementation(async () => {
      throw new Error("refresh failed");
    });
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => {});

    const state = await submit([item(`${PREFIX} Refresh`)]);

    expect(state.results?.[0].bookId).toBeTruthy();
    expect(errorLog).toHaveBeenCalled();
    errorLog.mockRestore();
  });

  it("keeps a cover that a saved copy uses when a later step throws", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });
    const existing = await prisma.book.create({ data: { title: `${PREFIX} Uses Cover` } });
    await prisma.physicalCopy.create({ data: { bookId: existing.id, format: "PAPERBACK", coverImagePath: SAVED_COVER } });
    const books = await import("@/lib/books");
    const spy = vi.spyOn(books, "createBookWithCopyData").mockRejectedValueOnce(new Error("after commit"));

    const state = await submit([item(`${PREFIX} Throws`, { coverUrl: COVER_URL })]);

    expect(state.results?.[0].error).toMatch(/Check All Books/);
    expect(deleteCoverImage).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("turns away an empty or malformed request without saving", async () => {
    expect(await submit("not json")).toEqual({ error: "Nothing to add." });
    expect(await submit([])).toEqual({ error: "Tick at least one book to add." });
    expect(refreshDuplicateGroupsCache).not.toHaveBeenCalled();
  });
});
