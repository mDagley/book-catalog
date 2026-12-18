import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { fetchMissingCatalogCovers } from "@/lib/catalogCovers";

vi.mock("@/lib/isbnLookup", () => ({ lookupIsbn: vi.fn() }));

const ONE_PX_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const PREFIX = "Test Catalog Covers";
const COVER_URL = "https://covers.openlibrary.org/b/id/1-M.jpg";
const empty = { title: null, author: null, publisher: null, publishYear: null, coverUrl: null };
const originalFetch = global.fetch;
const order = [{ createdAt: "asc" as const }, { id: "asc" as const }];

function serveImage() {
  global.fetch = vi.fn(async () => ({
    ok: true,
    type: "basic",
    status: 200,
    headers: new Headers({ "content-type": "image/png" }),
    arrayBuffer: async () => ONE_PX_PNG,
  }) as unknown as Response) as typeof global.fetch;
}

async function cleanUp() {
  const copies = await prisma.physicalCopy.findMany({
    where: { book: { title: { startsWith: PREFIX } } },
    select: { coverImagePath: true },
  });
  for (const c of copies) if (c.coverImagePath?.match(/^[0-9a-f-]+\.(png|jpg|jpeg|webp)$/)) {
    await deleteCoverImage(c.coverImagePath).catch(() => {});
  }
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.ebookCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
}

beforeEach(async () => {
  await cleanUp();
  vi.mocked(lookupIsbn).mockReset();
});

afterEach(async () => {
  global.fetch = originalFetch;
  await cleanUp();
});

async function copiesOf(bookId: string) {
  return prisma.physicalCopy.findMany({ where: { bookId }, orderBy: order });
}

describe("fetchMissingCatalogCovers (issue #80)", () => {
  it("puts a found cover on the oldest print copy only, looked up by ISBN", async () => {
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Found`,
        isbn: "978-0-00-000001-1",
        copies: { create: [{ format: "OTHER" }, { format: "OTHER" }] },
      },
    });
    vi.mocked(lookupIsbn).mockResolvedValue({ ...empty, coverUrl: COVER_URL });
    serveImage();

    await fetchMissingCatalogCovers();

    expect(lookupIsbn).toHaveBeenCalledWith("9780000000011");
    const [oldest, newer] = await copiesOf(book.id);
    expect(oldest.coverImagePath).not.toBeNull();
    expect(oldest.coverCheckedAt).not.toBeNull();
    expect(oldest.coverFetchFailureReason).toBeNull();
    expect(newer.coverImagePath).toBeNull();
    expect(newer.coverCheckedAt).toBeNull();
  });

  it("never touches a book that already shows a cover, or one with no ISBN", async () => {
    await prisma.book.create({
      data: {
        title: `${PREFIX} Has Print Cover`,
        isbn: "9780000000028",
        copies: { create: [{ format: "PAPERBACK", coverImagePath: "test-existing.jpg" }, { format: "OTHER" }] },
      },
    });
    await prisma.book.create({
      data: {
        title: `${PREFIX} Has Ebook Cover`,
        isbn: "9780000000035",
        copies: { create: { format: "PAPERBACK" } },
        ebookCopies: { create: { absItemId: "test-catalog-covers-1", coverImagePath: "test-ebook.jpg" } },
      },
    });
    await prisma.book.create({
      data: { title: `${PREFIX} No Isbn`, copies: { create: { format: "PAPERBACK" } } },
    });

    await fetchMissingCatalogCovers();

    expect(lookupIsbn).not.toHaveBeenCalled();
  });

  it("records why no cover was saved, and doesn't look the book up again", async () => {
    const notFound = await prisma.book.create({
      data: { title: `${PREFIX} Not Found`, copies: { create: { format: "PAPERBACK", isbn: "9780000000042" } } },
    });
    const failed = await prisma.book.create({
      data: { title: `${PREFIX} Failed`, copies: { create: { format: "PAPERBACK", isbn: "9780000000059" } } },
    });
    vi.mocked(lookupIsbn).mockImplementation(async (isbn) =>
      isbn === "9780000000059" ? { ...empty, failed: true } : empty,
    );

    await fetchMissingCatalogCovers();
    await fetchMissingCatalogCovers();

    expect((await copiesOf(notFound.id))[0].coverFetchFailureReason).toBe("not_found");
    expect((await copiesOf(failed.id))[0].coverFetchFailureReason).toBe("lookup_failed");
    expect(lookupIsbn).toHaveBeenCalledTimes(2);
  });

  it("leaves a cover picked by hand during the lookup alone", async () => {
    const book = await prisma.book.create({
      data: { title: `${PREFIX} Picked`, copies: { create: { format: "PAPERBACK", isbn: "9780000000066" } } },
    });
    const [copy] = await copiesOf(book.id);
    vi.mocked(lookupIsbn).mockImplementation(async () => {
      await prisma.physicalCopy.update({ where: { id: copy.id }, data: { coverImagePath: "test-by-hand.jpg" } });
      return { ...empty, coverUrl: COVER_URL };
    });
    serveImage();

    await fetchMissingCatalogCovers();

    const [after] = await copiesOf(book.id);
    expect(after.coverImagePath).toBe("test-by-hand.jpg");
    expect(after.coverCheckedAt).toBeNull();
  });
});
