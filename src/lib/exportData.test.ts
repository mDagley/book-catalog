import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { buildExportCsv, loadCatalogExport, loadReadingExport, loadTbrExport } from "@/lib/exportData";

// Titles unique to this file; every check looks only at rows with this
// prefix, since the loaders read whole tables.
const PREFIX = "CSV Export Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.ebookCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.audiobookCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
});

describe("export loaders", () => {
  it("count each kind of copy and list print formats", async () => {
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Copies`,
        author: "Someone",
        readStatus: "TO_READ",
        copies: { create: [{ format: "HARDCOVER" }, { format: "PAPERBACK" }] },
        ebookCopies: { create: { absItemId: `${PREFIX}-ebook-1` } },
        audiobookCopies: {
          create: [{ absItemId: `${PREFIX}-audio-1` }, { absItemId: `${PREFIX}-audio-2` }],
        },
      },
    });
    const row = (await loadCatalogExport()).find((b) => b.id === book.id);
    expect(row).toMatchObject({
      readStatus: "TO_READ",
      ebookCopies: 1,
      audiobookCopies: 2,
    });
    expect([...row!.physicalFormats].sort()).toEqual(["HARDCOVER", "PAPERBACK"]);

    const csv = await buildExportCsv("catalog");
    expect(csv).toContain(`${book.id},${PREFIX} Copies,Someone,To Read,,,Hardcover; Paperback; Ebook; Audiobook,2,1,2,5,`);
  });

  it("fall back to the Audiobookshelf finish date when no date was typed", async () => {
    const finished = new Date(2026, 4, 10, 15, 30); // server-local afternoon
    const manual = await prisma.book.create({
      data: {
        title: `${PREFIX} Manual date`,
        finishedOn: new Date("2026-02-01T00:00:00Z"),
        audiobookCopies: { create: { absItemId: `${PREFIX}-audio-m`, absFinishedAt: finished } },
      },
    });
    const abs = await prisma.book.create({
      data: {
        title: `${PREFIX} ABS date`,
        ebookCopies: { create: { absItemId: `${PREFIX}-ebook-a`, absFinishedAt: new Date(2026, 0, 3, 9) } },
        audiobookCopies: { create: { absItemId: `${PREFIX}-audio-a`, absFinishedAt: finished } },
      },
    });
    const rows = await loadCatalogExport();
    expect(rows.find((b) => b.id === manual.id)?.finishedOn?.toISOString().slice(0, 10)).toBe("2026-02-01");
    expect(rows.find((b) => b.id === abs.id)?.finishedOn?.toISOString().slice(0, 10)).toBe("2026-05-10");
  });

  it("leave owned books off the TBR export", async () => {
    await prisma.goodreadsTbrItem.createMany({
      data: [
        { title: `${PREFIX} Wanted`, owned: false },
        { title: `${PREFIX} Owned`, owned: true },
      ],
    });
    const titles = (await loadTbrExport()).map((t) => t.title).filter((t) => t.startsWith(PREFIX));
    expect(titles).toEqual([`${PREFIX} Wanted`]);
  });

  it("include every row, with no cap near 500", async () => {
    const n = 650;
    await prisma.readingEntry.createMany({
      data: Array.from({ length: n }, (_, i) => ({
        title: `${PREFIX} ${String(i).padStart(4, "0")}`,
        status: "TO_READ" as const,
      })),
    });
    const rows = (await loadReadingExport()).filter((e) => e.title.startsWith(PREFIX));
    expect(rows).toHaveLength(n);

    const csv = await buildExportCsv("reading");
    const fixtureLines = csv.split("\r\n").filter((line) => line.includes(PREFIX));
    expect(fixtureLines).toHaveLength(n);
  });
});
