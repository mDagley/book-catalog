import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage, listStoredCoverFiles } from "@/lib/coverStorage";
import { lookupIsbn } from "@/lib/isbnLookup";
import { saveCoverFromUrl } from "@/lib/books";
import { catalogLookupIsbn, fetchMissingCatalogCovers } from "@/lib/catalogCovers";

vi.mock("@/lib/isbnLookup", () => ({ lookupIsbn: vi.fn() }));
// The real download, wrapped so a test can see which file it saved.
vi.mock("@/lib/books", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/lib/books")>();
  return { ...actual, saveCoverFromUrl: vi.fn(actual.saveCoverFromUrl) };
});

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
  await prisma.audiobookCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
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

  it("never touches a book with a print cover, an ebook cover saved by hand, or no ISBN", async () => {
    await prisma.book.create({
      data: {
        title: `${PREFIX} Has Print Cover`,
        isbn: "9780000000028",
        copies: { create: [{ format: "PAPERBACK", coverImagePath: "test-existing.jpg" }, { format: "OTHER" }] },
      },
    });
    await prisma.book.create({
      data: {
        title: `${PREFIX} Has Ebook Cover By Hand`,
        isbn: "9780000000035",
        copies: { create: { format: "PAPERBACK" } },
        ebookCopies: {
          create: {
            absItemId: "test-catalog-covers-1",
            coverImagePath: "test-ebook.jpg",
            coverCheckedAt: new Date(),
            coverSetByHand: true,
          },
        },
      },
    });
    await prisma.book.create({
      data: { title: `${PREFIX} No Isbn`, copies: { create: { format: "PAPERBACK" } } },
    });

    await fetchMissingCatalogCovers();

    expect(lookupIsbn).not.toHaveBeenCalled();
  });

  it("looks up a print cover for a book showing Audiobookshelf's audiobook art (issue #176)", async () => {
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Audiobook Art`,
        copies: { create: { format: "HARDCOVER", isbn: "9780000000073" } },
        audiobookCopies: {
          create: {
            absItemId: "test-catalog-covers-art",
            isbn: "9780000000080",
            coverImagePath: "test-audiobook-art.jpg",
            coverCheckedAt: new Date(),
          },
        },
      },
    });
    vi.mocked(lookupIsbn).mockResolvedValue({ ...empty, coverUrl: COVER_URL });
    serveImage();

    await fetchMissingCatalogCovers();

    // By the print copy's ISBN, never the audiobook's.
    expect(lookupIsbn).toHaveBeenCalledWith("9780000000073");
    expect(lookupIsbn).not.toHaveBeenCalledWith("9780000000080");
    const [print] = await copiesOf(book.id);
    expect(print.coverImagePath).not.toBeNull();
    // The audiobook keeps its own art; the print cover shows in front of it.
    const audio = await prisma.audiobookCopy.findFirstOrThrow({ where: { bookId: book.id } });
    expect(audio.coverImagePath).toBe("test-audiobook-art.jpg");
  });

  it("keeps the result off when an audiobook cover is saved by hand during the lookup", async () => {
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Audio Picked Meanwhile`,
        copies: { create: { format: "HARDCOVER", isbn: "9780000000097" } },
        audiobookCopies: {
          create: { absItemId: "test-catalog-covers-art-2", coverImagePath: "test-art-2.jpg", coverCheckedAt: new Date() },
        },
      },
    });
    vi.mocked(lookupIsbn).mockImplementation(async () => {
      await prisma.audiobookCopy.updateMany({
        where: { bookId: book.id },
        data: { coverImagePath: "test-art-by-hand.jpg", coverSetByHand: true },
      });
      return { ...empty, coverUrl: COVER_URL };
    });
    serveImage();
    vi.mocked(saveCoverFromUrl).mockClear();

    await fetchMissingCatalogCovers();

    const [print] = await copiesOf(book.id);
    expect(print.coverImagePath).toBeNull();
    // The download wasn't kept.
    const saved = await vi.mocked(saveCoverFromUrl).mock.results[0]?.value;
    if (saved && "coverImagePath" in saved) {
      const files = await listStoredCoverFiles();
      expect(files.status === "found" && files.files.has(saved.coverImagePath)).toBe(false);
    }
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

  it("prefers a valid ISBN over a malformed one, and skips books with only malformed ones", async () => {
    await prisma.book.create({
      data: {
        title: `${PREFIX} Bad Main Isbn`,
        isbn: "123",
        copies: { create: [{ format: "PAPERBACK" }, { format: "OTHER", isbn: "9780000000073" }] },
      },
    });
    const onlyBad = await prisma.book.create({
      data: { title: `${PREFIX} Only Bad Isbn`, isbn: "12-34", copies: { create: { format: "PAPERBACK" } } },
    });
    vi.mocked(lookupIsbn).mockResolvedValue(empty);

    await fetchMissingCatalogCovers();

    expect(lookupIsbn).toHaveBeenCalledTimes(1);
    expect(lookupIsbn).toHaveBeenCalledWith("9780000000073");
    expect((await copiesOf(onlyBad.id))[0].coverCheckedAt).toBeNull();
  });

  it("never looks a print cover up by the book's audiobook or ebook ISBN (issue #137)", async () => {
    // The book-level ISBN is the audiobook's: no print ISBN to look up.
    const audioOnly = await prisma.book.create({
      data: {
        title: `${PREFIX} Audio Isbn Only`,
        isbn: "9781508211457",
        copies: { create: { format: "HARDCOVER" } },
        audiobookCopies: { create: { absItemId: "test-catalog-covers-audio-1", isbn: "9781508211457" } },
      },
    });
    // The print copy carries the ebook's ISBN; the book-level one is used.
    await prisma.book.create({
      data: {
        title: `${PREFIX} Print Has Ebook Isbn`,
        isbn: "9780000000103",
        copies: { create: { format: "PAPERBACK", isbn: "9780000000110" } },
        ebookCopies: { create: { absItemId: "test-catalog-covers-ebook-1", isbn: "9780000000110" } },
      },
    });
    vi.mocked(lookupIsbn).mockResolvedValue(empty);

    await fetchMissingCatalogCovers();

    expect(vi.mocked(lookupIsbn).mock.calls.map(([isbn]) => isbn)).toEqual(["9780000000103"]);
    expect((await copiesOf(audioOnly.id))[0].coverCheckedAt).toBeNull();
  });

  it("looks a book up again after its ISBN is corrected", async () => {
    const book = await prisma.book.create({
      data: { title: `${PREFIX} Corrected`, copies: { create: { format: "PAPERBACK", isbn: "9780000000080" } } },
    });
    vi.mocked(lookupIsbn).mockResolvedValue(empty);

    await fetchMissingCatalogCovers();
    const [copy] = await copiesOf(book.id);
    await prisma.physicalCopy.update({ where: { id: copy.id }, data: { isbn: "9780000000097" } });
    await fetchMissingCatalogCovers();

    expect(vi.mocked(lookupIsbn).mock.calls.map(([isbn]) => isbn)).toEqual(["9780000000080", "9780000000097"]);
    expect((await copiesOf(book.id))[0].coverCheckedIsbn).toBe("9780000000097");
  });

  it("drops the result when the ISBN changes during the lookup", async () => {
    const book = await prisma.book.create({
      data: { title: `${PREFIX} Changed Mid Lookup`, copies: { create: { format: "PAPERBACK", isbn: "9780000000103" } } },
    });
    const [copy] = await copiesOf(book.id);
    vi.mocked(lookupIsbn).mockImplementation(async () => {
      await prisma.physicalCopy.update({ where: { id: copy.id }, data: { isbn: "9780000000110" } });
      return { ...empty, coverUrl: COVER_URL };
    });
    serveImage();

    await fetchMissingCatalogCovers();

    const [after] = await copiesOf(book.id);
    expect(after.coverImagePath).toBeNull();
    expect(after.coverCheckedAt).toBeNull();
  });

  it("keeps a cover added to another copy during the lookup, and deletes the unused download", async () => {
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Ebook Cover Mid Lookup`,
        copies: { create: { format: "PAPERBACK", isbn: "9780000000127" } },
        ebookCopies: { create: { absItemId: "test-catalog-covers-2" } },
      },
    });
    vi.mocked(lookupIsbn).mockImplementation(async () => {
      await prisma.ebookCopy.updateMany({ where: { bookId: book.id }, data: { coverImagePath: "test-ebook.jpg" } });
      return { ...empty, coverUrl: COVER_URL };
    });
    serveImage();
    vi.mocked(saveCoverFromUrl).mockClear();

    await fetchMissingCatalogCovers();

    const [after] = await copiesOf(book.id);
    expect(after.coverImagePath).toBeNull();
    expect(after.coverCheckedAt).toBeNull();
    const download = await vi.mocked(saveCoverFromUrl).mock.results[0].value;
    expect(download.coverImagePath).toBeTruthy();
    const stored = await listStoredCoverFiles();
    expect(stored.status === "found" && stored.files.has(download.coverImagePath)).toBe(false);
  });

  it("starts no lookup once the shared job's deadline is near", async () => {
    await prisma.book.create({
      data: { title: `${PREFIX} Past Deadline`, copies: { create: { format: "PAPERBACK", isbn: "9780000000134" } } },
    });
    vi.mocked(lookupIsbn).mockResolvedValue(empty);

    await fetchMissingCatalogCovers(Date.now() + 30_000);

    expect(lookupIsbn).not.toHaveBeenCalled();
  });
});

describe("catalogLookupIsbn", () => {
  const copy = (id: string, isbn: string | null) => ({ id, isbn });

  it("takes the oldest print copy's ISBN, then another print copy's, then the book-level one", () => {
    expect(catalogLookupIsbn({ isbn: "9780000000127", copies: [copy("a", "9780000000134")] })).toBe("9780000000134");
    expect(
      catalogLookupIsbn({ isbn: "9780000000127", copies: [copy("a", null), copy("b", "9780000000141")] }),
    ).toBe("9780000000141");
    expect(catalogLookupIsbn({ isbn: "978-0-00-000012-7", copies: [copy("a", null)] })).toBe("9780000000127");
    expect(catalogLookupIsbn({ isbn: "9780000000127", copies: [] })).toBeNull();
  });

  it("skips any ISBN that is also an ebook's or audiobook's", () => {
    const book = {
      isbn: "9780000000127",
      copies: [copy("a", "9780000000134"), copy("b", null)],
      ebookCopies: [{ isbn: null }],
      audiobookCopies: [{ isbn: "9780000000134" }],
    };
    expect(catalogLookupIsbn(book)).toBe("9780000000127");
    expect(catalogLookupIsbn({ ...book, ebookCopies: [{ isbn: "9780000000127" }] })).toBeNull();
  });
});
