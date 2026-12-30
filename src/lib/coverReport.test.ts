import { describe, it, expect, afterEach, beforeAll } from "vitest";
import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { getCoverReport } from "@/lib/coverReport";

const UPLOADS = process.env.UPLOADS_DIR ?? "./uploads";
const PRESENT = "aaaaaaaa-0000-4000-8000-000000000001.jpg";
const GONE = "aaaaaaaa-0000-4000-8000-000000000002.jpg";

beforeAll(async () => {
  await mkdir(UPLOADS, { recursive: true });
});

afterEach(async () => {
  const where = { book: { title: { startsWith: "Test Covers" } } };
  await prisma.physicalCopy.deleteMany({ where });
  await prisma.ebookCopy.deleteMany({ where });
  await prisma.audiobookCopy.deleteMany({ where });
  await prisma.book.deleteMany({ where: { title: { startsWith: "Test Covers" } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: "Test Covers" } } });
  await rm(path.join(UPLOADS, PRESENT), { force: true });
});

function cause(list: { causes: { key: string; count: number; examples: { title: string }[] }[] }, key: string) {
  return list.causes.find((c) => c.key === key)!;
}

describe("getCoverReport catalog", () => {
  it("sorts books with no cover by why", async () => {
    await writeFile(path.join(UPLOADS, PRESENT), "x");
    await prisma.book.create({
      data: { title: "Test Covers Has Cover", copies: { create: { format: "PAPERBACK", coverImagePath: PRESENT } } },
    });
    await prisma.book.create({
      data: { title: "Test Covers File Gone", copies: { create: { format: "PAPERBACK", coverImagePath: GONE } } },
    });
    await prisma.book.create({
      data: { title: "Test Covers Print Isbn", copies: { create: { format: "PAPERBACK", isbn: "9780000000001" } } },
    });
    await prisma.book.create({
      data: { title: "Test Covers Print Bare", copies: { create: { format: "HARDCOVER" } } },
    });
    await prisma.book.create({
      data: { title: "Test Covers Ebook Waiting", ebookCopies: { create: { absItemId: "test-covers-1" } } },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Audio Not Found",
        audiobookCopies: { create: { absItemId: "test-covers-2", coverCheckedAt: new Date() } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Ebook Unsupported",
        ebookCopies: {
          create: {
            absItemId: "test-covers-3",
            coverCheckedAt: new Date(),
            coverFetchFailureReason: "unsupported_format",
          },
        },
      },
    });
    await prisma.book.create({ data: { title: "Test Covers No Copies" } });
    for (const [title, reason] of [
      ["Test Covers Print Not Found", "not_found"],
      ["Test Covers Print Failed", "lookup_failed"],
    ]) {
      await prisma.book.create({
        data: {
          title,
          copies: {
            create: {
              format: "PAPERBACK",
              isbn: "9780000000099",
              coverCheckedAt: new Date(),
              coverCheckedIsbn: "9780000000099",
              coverFetchFailureReason: reason,
            },
          },
        },
      });
    }
    // Looked up by an older ISBN that has since been corrected: waits for a
    // new lookup.
    await prisma.book.create({
      data: {
        title: "Test Covers Print Corrected",
        copies: {
          create: {
            format: "PAPERBACK",
            isbn: "9780000000105",
            coverCheckedAt: new Date(),
            coverCheckedIsbn: "9780000000099",
            coverFetchFailureReason: "not_found",
          },
        },
      },
    });
    // A print copy and a checked ebook: shows the Open Library result.
    await prisma.book.create({
      data: {
        title: "Test Covers Mixed Failed",
        isbn: "9780000000112",
        copies: {
          create: {
            format: "PAPERBACK",
            coverCheckedAt: new Date(),
            coverCheckedIsbn: "9780000000112",
            coverFetchFailureReason: "download_failed",
          },
        },
        ebookCopies: { create: { absItemId: "test-covers-4", coverCheckedAt: new Date() } },
      },
    });
    // Only a malformed ISBN: counts as having none.
    await prisma.book.create({
      data: { title: "Test Covers Print Bad Isbn", isbn: "123", copies: { create: { format: "PAPERBACK" } } },
    });

    const { catalog, uploadsFolder } = await getCoverReport();

    expect(uploadsFolder).toBe("found");
    expect(catalog.total).toBe(13);
    expect(catalog.withCover).toBe(1);
    expect(catalog.fileMissing).toBe(1);
    expect(catalog.missing).toBe(11);
    expect(cause(catalog, "printNotFound").examples[0].title).toBe("Test Covers Print Not Found");
    expect(cause(catalog, "printFailed").examples.map((e) => e.title)).toEqual([
      "Test Covers Mixed Failed",
      "Test Covers Print Failed",
    ]);
    expect(cause(catalog, "fileMissing").examples[0].title).toBe("Test Covers File Gone");
    expect(cause(catalog, "printWithIsbn").examples.map((e) => e.title)).toEqual([
      "Test Covers Print Corrected",
      "Test Covers Print Isbn",
    ]);
    expect(cause(catalog, "printNoIsbn").examples.map((e) => e.title)).toEqual([
      "Test Covers Print Bad Isbn",
      "Test Covers Print Bare",
    ]);
    expect(cause(catalog, "digitalWaiting").examples[0].title).toBe("Test Covers Ebook Waiting");
    expect(cause(catalog, "digitalNotFound").examples[0].title).toBe("Test Covers Audio Not Found");
    expect(cause(catalog, "digitalUnsupported").examples[0].title).toBe("Test Covers Ebook Unsupported");
    expect(cause(catalog, "noCopies").count).toBe(1);
  });

  it("counts print books showing Audiobookshelf art by where the print lookup stands (issue #176)", async () => {
    await writeFile(path.join(UPLOADS, PRESENT), "x");
    const art = { absItemId: "", coverImagePath: PRESENT, coverCheckedAt: new Date() };
    await prisma.book.create({
      data: {
        title: "Test Covers Art Waiting",
        copies: { create: { format: "HARDCOVER", isbn: "9780000000129" } },
        audiobookCopies: { create: { ...art, absItemId: "test-covers-art-1" } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Art Not Found",
        copies: {
          create: {
            format: "HARDCOVER",
            isbn: "9780000000136",
            coverCheckedAt: new Date(),
            coverCheckedIsbn: "9780000000136",
            coverFetchFailureReason: "not_found",
          },
        },
        audiobookCopies: { create: { ...art, absItemId: "test-covers-art-2" } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Art No Isbn",
        copies: { create: { format: "HARDCOVER" } },
        ebookCopies: { create: { ...art, absItemId: "test-covers-art-3" } },
      },
    });
    // Not counted: a cover saved by hand, and a book with a print cover.
    await prisma.book.create({
      data: {
        title: "Test Covers Art By Hand",
        copies: { create: { format: "HARDCOVER" } },
        audiobookCopies: { create: { ...art, absItemId: "test-covers-art-4", coverSetByHand: true } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Art Behind Print",
        copies: { create: { format: "HARDCOVER", coverImagePath: PRESENT } },
        audiobookCopies: { create: { ...art, absItemId: "test-covers-art-5" } },
      },
    });

    const { catalog, printShowingArt } = await getCoverReport();

    expect(catalog.withCover).toBe(5);
    expect(printShowingArt.total).toBe(3);
    expect(cause(printShowingArt, "waiting").examples.map((e) => e.title)).toEqual(["Test Covers Art Waiting"]);
    expect(cause(printShowingArt, "notFound").examples.map((e) => e.title)).toEqual(["Test Covers Art Not Found"]);
    expect(cause(printShowingArt, "noIsbn").examples.map((e) => e.title)).toEqual(["Test Covers Art No Isbn"]);
  });

  it("keeps at most five examples per cause but counts them all", async () => {
    for (let i = 0; i < 7; i++) {
      await prisma.book.create({ data: { title: `Test Covers Many ${i}`, copies: { create: { format: "PAPERBACK" } } } });
    }
    const { catalog } = await getCoverReport();
    const printNoIsbn = cause(catalog, "printNoIsbn");
    expect(printNoIsbn.count).toBe(7);
    expect(printNoIsbn.examples).toHaveLength(5);
  });
});

describe("getCoverReport to-buy list", () => {
  it("counts unowned rows by why and skips owned ones", async () => {
    await writeFile(path.join(UPLOADS, PRESENT), "x");
    const checked = new Date();
    await prisma.goodreadsTbrItem.createMany({
      data: [
        { title: "Test Covers TBR Has", coverImagePath: PRESENT },
        { title: "Test Covers TBR Gone", coverImagePath: GONE },
        { title: "Test Covers TBR No Isbn" },
        { title: "Test Covers TBR Waiting", isbn: "9780000000002" },
        { title: "Test Covers TBR Checked Before", isbn: "9780000000003", coverCheckedAt: checked },
        {
          title: "Test Covers TBR Not Found",
          isbn: "9780000000005",
          coverCheckedAt: checked,
          coverFetchFailureReason: "not_found",
        },
        {
          title: "Test Covers TBR Failed",
          isbn: "9780000000006",
          coverCheckedAt: checked,
          coverFetchFailureReason: "lookup_failed",
        },
        {
          title: "Test Covers TBR Unsupported",
          isbn: "9780000000004",
          coverCheckedAt: checked,
          coverFetchFailureReason: "unsupported_format",
        },
        { title: "Test Covers TBR Owned", owned: true },
      ],
    });

    const { toBuy } = await getCoverReport();

    expect(toBuy.total).toBe(8);
    expect(toBuy.withCover).toBe(1);
    expect(toBuy.fileMissing).toBe(1);
    expect(toBuy.missing).toBe(6);
    expect(cause(toBuy, "noIsbn").examples[0].title).toBe("Test Covers TBR No Isbn");
    expect(cause(toBuy, "waiting").count).toBe(1);
    expect(cause(toBuy, "notFound").examples[0].title).toBe("Test Covers TBR Not Found");
    expect(cause(toBuy, "failed").examples[0].title).toBe("Test Covers TBR Failed");
    expect(cause(toBuy, "checkedBefore").examples[0].title).toBe("Test Covers TBR Checked Before");
    expect(cause(toBuy, "unsupported").count).toBe(1);
    expect(cause(toBuy, "noIsbn").examples[0]).toMatchObject({ href: "/tbr?q=Test%20Covers%20TBR%20No%20Isbn" });
  });
});

describe("getCoverReport Audiobookshelf links (issue #85)", () => {
  it("lists a copy whose Audiobookshelf title is another book's", async () => {
    await prisma.book.create({
      data: {
        title: "Test Covers Where the Crawdads Sing",
        ebookCopies: { create: { absItemId: "test-covers-link-1", absTitle: "Daisy Jones & The Six" } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Exhalation",
        ebookCopies: { create: { absItemId: "test-covers-link-2", absTitle: "Test Covers Exhalation: Stories" } },
        audiobookCopies: { create: { absItemId: "test-covers-link-3" } },
      },
    });

    const report = await getCoverReport();

    expect(report.linkMismatchCount).toBe(1);
    expect(report.linkMismatches).toEqual([
      expect.objectContaining({
        bookTitle: "Test Covers Where the Crawdads Sing",
        absTitle: "Daisy Jones & The Six",
        format: "Ebook",
      }),
    ]);
    expect(report.linksNotCheckedYet).toBe(1);
  });

  it("lists a copy of another volume or another book in the same series", async () => {
    await prisma.book.create({
      data: {
        title: "Test Covers Saga (Saga, #1)",
        ebookCopies: { create: { absItemId: "test-covers-link-4", absTitle: "Test Covers Saga (Saga, #2)" } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Covers Mistborn: The Final Empire",
        audiobookCopies: {
          create: { absItemId: "test-covers-link-5", absTitle: "Test Covers Mistborn: The Well of Ascension" },
        },
      },
    });

    const report = await getCoverReport();

    expect(report.linkMismatches.map((m) => m.absTitle).sort()).toEqual([
      "Test Covers Mistborn: The Well of Ascension",
      "Test Covers Saga (Saga, #2)",
    ]);
  });
});
