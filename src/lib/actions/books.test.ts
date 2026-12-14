import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { prisma } from "@/lib/prisma";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({
  redirect: vi.fn((url: string) => {
    throw new Error(`REDIRECT:${url}`);
  }),
}));
vi.mock("@/lib/duplicates", () => ({ refreshDuplicateGroupsCache: vi.fn() }));
vi.mock("@/lib/coverStorage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coverStorage")>()),
  deleteCoverImage: vi.fn(),
}));
vi.mock("@/lib/books", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/books")>();
  return {
    ...actual,
    saveCoverFromUrl: vi.fn(),
    createBookWithCopyData: vi.fn(actual.createBookWithCopyData),
  };
});

import { createBookWithCopy } from "@/lib/actions/books";
import { saveCoverFromUrl, createBookWithCopyData } from "@/lib/books";
import { deleteCoverImage } from "@/lib/coverStorage";

const TITLE_PREFIX = "Test Create Book Action";
const COVER_URL = "https://covers.openlibrary.org/b/id/123-M.jpg";
const SAVED_COVER = "0123456789abcdef0123456789abcdef.jpg";

async function cleanup() {
  const books = await prisma.book.findMany({ where: { title: { startsWith: TITLE_PREFIX } } });
  const ids = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
  await prisma.book.deleteMany({ where: { id: { in: ids } } });
}

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

async function submit(fields: Record<string, string>) {
  try {
    return await createBookWithCopy({}, form(fields));
  } catch (error) {
    const message = (error as Error).message;
    if (message.startsWith("REDIRECT:")) return { redirectedTo: message.slice("REDIRECT:".length) };
    throw error;
  }
}

beforeEach(async () => {
  await cleanup();
  vi.mocked(saveCoverFromUrl).mockReset();
  vi.mocked(deleteCoverImage).mockReset();
});
afterEach(cleanup);

describe("createBookWithCopy with a cover from the lookup", () => {
  it("saves the looked-up cover on the new copy", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });

    const result = await submit({ title: `${TITLE_PREFIX} One`, format: "PAPERBACK", coverUrl: COVER_URL });

    expect(result).toHaveProperty("redirectedTo");
    expect(saveCoverFromUrl).toHaveBeenCalledWith(COVER_URL);
    const book = await prisma.book.findFirstOrThrow({
      where: { title: `${TITLE_PREFIX} One` },
      include: { copies: true },
    });
    expect(book.copies.map((c) => c.coverImagePath)).toEqual([SAVED_COVER]);
  });

  it("still saves the book, without a cover, when the cover download fails", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ error: "Failed to fetch cover image" });

    const result = await submit({ title: `${TITLE_PREFIX} Two`, format: "HARDCOVER", coverUrl: COVER_URL });

    expect(result).toHaveProperty("redirectedTo");
    const book = await prisma.book.findFirstOrThrow({
      where: { title: `${TITLE_PREFIX} Two` },
      include: { copies: true },
    });
    expect(book.copies.map((c) => c.coverImagePath)).toEqual([null]);
  });

  it("removes the downloaded cover when the save itself fails", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });

    const result = await submit({ title: `${TITLE_PREFIX} Three`, format: "", coverUrl: COVER_URL });

    expect(result).toHaveProperty("error");
    expect(deleteCoverImage).toHaveBeenCalledWith(SAVED_COVER);
    expect(await prisma.book.count({ where: { title: `${TITLE_PREFIX} Three` } })).toBe(0);
  });

  it("does not download anything when no cover link is sent", async () => {
    await submit({ title: `${TITLE_PREFIX} Four`, format: "PAPERBACK" });

    expect(saveCoverFromUrl).not.toHaveBeenCalled();
  });

  it("removes the downloaded cover when the database write throws", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ coverImagePath: SAVED_COVER });
    vi.mocked(createBookWithCopyData).mockRejectedValueOnce(new Error("database unavailable"));

    await expect(
      submit({ title: `${TITLE_PREFIX} Five`, format: "PAPERBACK", coverUrl: COVER_URL }),
    ).rejects.toThrow("database unavailable");
    expect(deleteCoverImage).toHaveBeenCalledWith(SAVED_COVER);
  });

  it("passes the lookup flag through so a picked edition can join an existing book", async () => {
    vi.mocked(saveCoverFromUrl).mockResolvedValue({ error: "no cover" });

    await submit({ title: `${TITLE_PREFIX} Six`, format: "PAPERBACK", fromLookup: "1" });

    expect(vi.mocked(createBookWithCopyData).mock.lastCall?.[0].matchExistingTitle).toBe(true);
  });
});
