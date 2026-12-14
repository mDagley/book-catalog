import { describe, it, expect, afterEach } from "vitest";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { getPublicCatalogPage, getPublicTbr, isPublicCoverFile } from "@/lib/publicShelf";

const PREFIX = "Test Public Shelf";

// Values that must never reach the public shelf. Each is unique enough that
// finding it anywhere in the serialized output means it leaked.
const SECRETS = {
  isbn: "9780000000417",
  notes: "PRIVATE-NOTE-signed-copy-from-mum",
  publisher: "PRIVATE-PUBLISHER-Xq7",
  absItemId: `private-abs-${randomUUID()}`,
  failure: "PRIVATE-FAILURE-reason",
  productUrl: "https://private-retailer.example/item/123",
  matchedTitle: "PRIVATE-MATCHED-TITLE",
  price: 47.13,
};

afterEach(async () => {
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.ebookCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.audiobookCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function createPrivateHeavyBook(cover: string) {
  return prisma.book.create({
    data: {
      title: `${PREFIX} Alpha`,
      author: "Ann Author",
      isbn: SECRETS.isbn,
      readStatus: "READ",
      rating: 4,
      hasEbook: true,
      copies: {
        create: {
          format: "HARDCOVER",
          publisher: SECRETS.publisher,
          publishYear: 1911,
          specialNotes: SECRETS.notes,
          coverImagePath: cover,
        },
      },
      ebookCopies: {
        create: { absItemId: SECRETS.absItemId, coverFetchFailureReason: SECRETS.failure },
      },
    },
  });
}

async function createPricedTbrItem(owned: boolean, title: string, cover: string | null = null) {
  return prisma.goodreadsTbrItem.create({
    data: {
      title,
      author: "Tess Tbr",
      isbn: SECRETS.isbn,
      owned,
      coverImagePath: cover,
      coverFetchFailureReason: SECRETS.failure,
      retailerMatches: {
        create: {
          retailer: "librofm",
          productUrl: SECRETS.productUrl,
          matchedTitle: SECRETS.matchedTitle,
          confirmed: true,
          observations: { create: { price: SECRETS.price } },
        },
      },
    },
  });
}

function expectNoSecrets(value: unknown) {
  const json = JSON.stringify(value);
  for (const secret of Object.values(SECRETS)) {
    expect(json).not.toContain(String(secret));
  }
}

describe("getPublicCatalogPage", () => {
  it("returns only the allow-listed fields", async () => {
    const cover = `${randomUUID()}.jpg`;
    const book = await createPrivateHeavyBook(cover);

    const { books } = await getPublicCatalogPage(PREFIX, 1, 500);

    expect(books).toHaveLength(1);
    expect(Object.keys(books[0]).sort()).toEqual(
      ["author", "coverFile", "formats", "rating", "readStatus", "title"].sort(),
    );
    expect(books[0]).toEqual({
      title: `${PREFIX} Alpha`,
      author: "Ann Author",
      coverFile: cover,
      formats: ["Hardcover", "Ebook"],
      readStatus: "READ",
      rating: 4,
    });
    expectNoSecrets(books);
    expect(JSON.stringify(books)).not.toContain(book.id);
  });

  it("searches title and author and pages through results", async () => {
    for (const letter of ["A", "B", "C"]) {
      await prisma.book.create({ data: { title: `${PREFIX} ${letter}`, author: "Paging Person" } });
    }

    const first = await getPublicCatalogPage(PREFIX, 1, 2);
    const second = await getPublicCatalogPage(PREFIX, 2, 2);
    expect(first.total).toBe(3);
    expect(first.pageCount).toBe(2);
    expect(first.books.map((b) => b.title)).toEqual([`${PREFIX} A`, `${PREFIX} B`]);
    expect(second.books.map((b) => b.title)).toEqual([`${PREFIX} C`]);

    const byAuthor = await getPublicCatalogPage("paging person", 1, 500);
    expect(byAuthor.total).toBe(3);
  });

  it("falls back to a valid page for nonsense page numbers", async () => {
    await prisma.book.create({ data: { title: `${PREFIX} Only` } });
    for (const page of [0, -3, 2.5, Number.NaN, 9999]) {
      const result = await getPublicCatalogPage(`${PREFIX} Only`, page, 10);
      expect(result.books).toHaveLength(1);
    }
  });
});

describe("getPublicTbr", () => {
  it("lists TBR items with a to-buy flag and nothing about prices", async () => {
    await createPricedTbrItem(false, `${PREFIX} Buy Me`);
    await createPricedTbrItem(true, `${PREFIX} Own Me`);

    const items = (await getPublicTbr()).filter((item) => item.title.startsWith(PREFIX));

    expect(items).toEqual([
      { title: `${PREFIX} Buy Me`, author: "Tess Tbr", coverFile: null, toBuy: true },
      { title: `${PREFIX} Own Me`, author: "Tess Tbr", coverFile: null, toBuy: false },
    ]);
    expectNoSecrets(items);
  });
});

describe("isPublicCoverFile", () => {
  it("allows a cover a listed book copy or TBR item uses", async () => {
    const bookCover = `${randomUUID()}.jpg`;
    const tbrCover = `${randomUUID()}.webp`;
    await createPrivateHeavyBook(bookCover);
    await createPricedTbrItem(false, `${PREFIX} Covered`, tbrCover);

    expect(await isPublicCoverFile(bookCover)).toBe(true);
    expect(await isPublicCoverFile(tbrCover)).toBe(true);
  });

  it("refuses a well-formed file nothing uses, and malformed names", async () => {
    expect(await isPublicCoverFile(`${randomUUID()}.jpg`)).toBe(false);
    expect(await isPublicCoverFile("../.env")).toBe(false);
    expect(await isPublicCoverFile("notes.txt")).toBe(false);
  });
});
