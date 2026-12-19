import { describe, it, expect, afterEach } from "vitest";
import type { ReadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { runCatalogCopy } from "@/lib/readingCatalogCopy";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures. Every check below looks only at rows with this prefix, since the
// copy itself reads the whole catalog.
const PREFIX = "Catalog Copy Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.readingEntry.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.audiobookCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
});

async function catalogBook(
  title: string,
  author: string | null,
  data: { readStatus?: ReadStatus | null; rating?: number | null; finishedOn?: Date | null } = {},
) {
  const book = await prisma.book.create({
    data: { title, author, ...data, copies: { create: { format: "PAPERBACK" } } },
    select: { id: true },
  });
  return book.id;
}

function mine<T extends { book?: { title: string }; title?: string }>(items: T[]): T[] {
  return items.filter((i) => (i.book?.title ?? i.title ?? "").startsWith(PREFIX));
}

describe("runCatalogCopy", () => {
  it("copies Read, Reading and Did Not Finish books with rating and read date", async () => {
    const read = await catalogBook(`${PREFIX} Pillars`, "Ken Follett", {
      readStatus: "READ",
      rating: 4,
      finishedOn: new Date("2026-07-12T00:00:00Z"),
    });
    const reading = await catalogBook(`${PREFIX} Middle Book`, "Ana Writer", {
      readStatus: "READING",
      rating: 3,
    });
    const dnf = await catalogBook(`${PREFIX} Gave Up`, "Ana Writer", {
      readStatus: "DID_NOT_FINISH",
      rating: 2,
    });
    await catalogBook(`${PREFIX} Someday`, "Ana Writer", { readStatus: "TO_READ", rating: 5 });
    await catalogBook(`${PREFIX} Paused`, "Ana Writer", { readStatus: "ON_HOLD" });
    await catalogBook(`${PREFIX} No Status`, "Ana Writer", { readStatus: null });

    const preview = await runCatalogCopy({ commit: false });
    expect(mine(preview.added).map((a) => a.id).sort()).toEqual([read, reading, dnf].sort());
    expect(mine(preview.added).find((a) => a.id === read)).toMatchObject({
      status: "READ",
      rating: 4,
      finishedOn: "2026-07-12",
    });
    // A preview writes nothing.
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(0);

    await runCatalogCopy({ commit: true });
    const entries = await prisma.readingEntry.findMany({
      where: { title: { startsWith: PREFIX } },
      orderBy: { title: "asc" },
    });
    expect(
      entries.map((e) => [e.title, e.status, e.rating, e.finishedOn?.toISOString().slice(0, 10) ?? null, e.source, e.bookId]),
    ).toEqual([
      [`${PREFIX} Gave Up`, "DID_NOT_FINISH", 2, null, "OWNED", dnf],
      [`${PREFIX} Middle Book`, "READING", 3, null, "OWNED", reading],
      [`${PREFIX} Pillars`, "READ", 4, "2026-07-12", "OWNED", read],
    ]);

    // The catalog books are unchanged.
    expect(await prisma.book.findUnique({ where: { id: read } })).toMatchObject({
      readStatus: "READ",
      rating: 4,
    });

    // Running it again adds nothing.
    const again = await runCatalogCopy({ commit: true });
    expect(mine(again.added)).toEqual([]);
    expect(mine(again.inTracker).map((m) => m.book.id).sort()).toEqual([read, reading, dnf].sort());
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(3);
  });

  it("uses the Audiobookshelf finished day when no date was typed", async () => {
    const finishedAt = new Date(2026, 2, 14, 21, 30); // Mar 14, 9:30 PM server time
    const book = await prisma.book.create({
      data: {
        title: `${PREFIX} Audio Only`,
        author: "Ana Writer",
        readStatus: "READ",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: `${PREFIX}-abs-1`, absFinishedAt: finishedAt } },
      },
      select: { id: true },
    });
    const report = await runCatalogCopy({ commit: false });
    expect(mine(report.added).find((a) => a.id === book.id)?.finishedOn).toBe("2026-03-14");
  });

  it("never changes or doubles a book the tracker already has", async () => {
    const linked = await catalogBook(`${PREFIX} Reread`, "Ana Writer", { readStatus: "READ", rating: 5 });
    // A re-read logged under another title, linked to the catalog book.
    const reread = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Reread (second time)`, status: "READING", bookId: linked },
    });
    // Same title and author in the tracker, not linked, saved as To Read.
    const sameTitle = await catalogBook(`${PREFIX} Library Copy`, "Ana Writer", { readStatus: "READ", rating: 4 });
    const unlinked = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Library Copy (Saga #1)`, author: "Writer, Ana", status: "TO_READ" },
    });
    // Only might be in the tracker: a near title by the same author.
    const near = await catalogBook(`${PREFIX} The Long Summer Nights`, "Ana Writer", { readStatus: "READ" });
    const nearEntry = await prisma.readingEntry.create({
      data: { title: `${PREFIX} The Long Summer Night`, author: "Ana Writer", status: "READ" },
    });

    const report = await runCatalogCopy({ commit: true });
    expect(mine(report.added)).toEqual([]);
    expect(mine(report.inTracker).map((m) => [m.book.id, m.entry.id])).toEqual(
      expect.arrayContaining([
        [linked, reread.id],
        [sameTitle, unlinked.id],
      ]),
    );
    expect(mine(report.unclear).map((u) => [u.book.id, u.match.id, u.where])).toEqual([[near, nearEntry.id, "tracker"]]);

    // The existing entries are untouched.
    expect(await prisma.readingEntry.findUnique({ where: { id: unlinked.id } })).toMatchObject({
      status: "TO_READ",
      rating: null,
      bookId: null,
    });
    expect(await prisma.readingEntry.findUnique({ where: { id: reread.id } })).toMatchObject({
      status: "READING",
    });
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(3);
  });

  it("copies one book saved twice in the catalog once, from the record furthest along", async () => {
    const toRead = await catalogBook(`${PREFIX} Twin Novel`, "Ken Follett", { readStatus: "TO_READ" });
    const reading = await catalogBook(`${PREFIX} Twin Novel (Kingsbridge #1)`, "Follett, Ken", {
      readStatus: "READING",
    });
    const read = await catalogBook(`${PREFIX} Twin Novel`, "Ken Follett", { readStatus: "READ", rating: 4 });

    const report = await runCatalogCopy({ commit: true });
    expect(mine(report.added).map((a) => a.id)).toEqual([read]);
    expect(mine(report.twins).map((t) => [t.book.id, t.copied.id])).toEqual([[reading, read]]);
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(1);

    // All three records are listed as the same book with different statuses.
    const pairs = report.conflicts
      .filter((c) => c.a.title.startsWith(PREFIX))
      .map((c) => [c.a.id, c.b.id].sort().join(" "));
    expect(pairs.sort()).toEqual(
      [
        [toRead, reading].sort().join(" "),
        [toRead, read].sort().join(" "),
        [reading, read].sort().join(" "),
      ].sort(),
    );
  });

  it("doesn't list different volumes of a series", async () => {
    await catalogBook(`${PREFIX} Saga Vol. 1`, "Brian K. Vaughan", { readStatus: "READ" });
    await catalogBook(`${PREFIX} Saga Vol. 2`, "Brian K. Vaughan", { readStatus: "TO_READ" });
    const report = await runCatalogCopy({ commit: false });
    expect(report.conflicts.filter((c) => c.a.title.startsWith(PREFIX))).toEqual([]);
  });

  it("checks links on every catalog record of the same book", async () => {
    const read = await catalogBook(`${PREFIX} Linked Twin`, "Ana Writer", { readStatus: "READ" });
    const toRead = await catalogBook(`${PREFIX} Linked Twin`, "Ana Writer", { readStatus: "TO_READ" });
    // A re-read under another title, linked to the To Read record.
    const entry = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Something Else`, status: "READING", bookId: toRead },
    });
    const report = await runCatalogCopy({ commit: true });
    expect(mine(report.added)).toEqual([]);
    expect(mine(report.inTracker).map((m) => [m.book.id, m.entry.id])).toEqual([[read, entry.id]]);
  });

  it("leaves a possible catalog twin for the owner to check", async () => {
    const withAuthor = await catalogBook(`${PREFIX} Half Known`, "Ana Writer", { readStatus: "READ" });
    const noAuthor = await catalogBook(`${PREFIX} Half Known`, null, { readStatus: "READ" });
    const report = await runCatalogCopy({ commit: true });
    expect(mine(report.added).map((a) => a.id)).toEqual([withAuthor]);
    expect(mine(report.unclear).map((u) => [u.book.id, u.match.id, u.where])).toEqual([
      [noAuthor, withAuthor, "catalog"],
    ]);
  });

  it("keeps two books apart that only share a subtitle", async () => {
    await catalogBook(`${PREFIX} Beach Read: A Novel`, "Emily Henry", { readStatus: "READ" });
    await catalogBook(`${PREFIX} Happy Place: A Novel`, "Emily Henry", { readStatus: "TO_READ" });
    await catalogBook(`${PREFIX} Funny Story: A Novel`, "Emily Henry", { readStatus: "READ" });
    const report = await runCatalogCopy({ commit: false });
    expect(mine(report.added)).toHaveLength(2);
    expect(report.conflicts.filter((c) => c.a.title.startsWith(PREFIX))).toEqual([]);
  });

  it("leaves a near title among the books being copied for the owner to check", async () => {
    const first = await catalogBook(`${PREFIX} The Long Summer Nights`, "Ana Writer", { readStatus: "READ" });
    const second = await catalogBook(`${PREFIX} The Long Summer Night`, "Ana Writer", { readStatus: "READ" });
    const report = await runCatalogCopy({ commit: false });
    expect(mine(report.added).map((a) => a.id)).toEqual([first]);
    expect(mine(report.unclear).map((u) => [u.book.id, u.match.id, u.where])).toEqual([
      [second, first, "catalog"],
    ]);
  });

  it("lists near titles with the same subtitle only as possibly the same book", async () => {
    await catalogBook(`${PREFIX} The Long Summer Night: A Novel`, "Ana Writer", { readStatus: "READ" });
    await catalogBook(`${PREFIX} The Long Summer Nights: A Novel`, "Ana Writer", { readStatus: "TO_READ" });
    const report = await runCatalogCopy({ commit: false });
    expect(report.conflicts.filter((c) => c.a.title.startsWith(PREFIX)).map((c) => c.sure)).toEqual([false]);
  });

  it("lists records that might be the same book: an author missing, or a near title", async () => {
    const read = await catalogBook(`${PREFIX} Pillars Saga`, "Ken Follett", { readStatus: "READ" });
    const noAuthor = await catalogBook(`${PREFIX} Pillars Saga`, null, { readStatus: "TO_READ" });
    const otherRead = await catalogBook(`${PREFIX} A Little Story`, "Hanya Writer", { readStatus: "READ" });
    const comma = await catalogBook(`${PREFIX} Little Story, A`, "Hanya Writer", { readStatus: "TO_READ" });
    // A different author rules it out.
    await catalogBook(`${PREFIX} Pillars Saga`, "Someone Else", { readStatus: "TO_READ" });

    const report = await runCatalogCopy({ commit: false });
    const pairs = report.conflicts
      .filter((c) => c.a.title.startsWith(PREFIX))
      .map((c) => [[c.a.id, c.b.id].sort().join(" "), c.sure]);
    expect(pairs).toEqual(
      expect.arrayContaining([
        [[read, noAuthor].sort().join(" "), false],
        [[otherRead, comma].sort().join(" "), false],
      ]),
    );
    expect(pairs).toHaveLength(2);
  });

  it("finds every near-title pair, not just the first candidate", async () => {
    // Added first: a near title by someone else, and one with the same status.
    await catalogBook(`${PREFIX} Little Storie`, "Someone Else", { readStatus: "TO_READ" });
    const same = await catalogBook(`${PREFIX} Little Stori`, "Hanya Writer", { readStatus: "READ" });
    const differs = await catalogBook(`${PREFIX} Litle Story`, "Hanya Writer", { readStatus: "TO_READ" });
    const probe = await catalogBook(`${PREFIX} Little Story`, "Hanya Writer", { readStatus: "READ" });
    const report = await runCatalogCopy({ commit: false });
    const withProbe = report.conflicts
      .filter((c) => c.b.id === probe)
      .map((c) => c.a.id);
    expect(withProbe).toContain(differs);
    expect(withProbe).not.toContain(same);
  });

  it("doesn't list an adaptation with a near title as the same book", async () => {
    await catalogBook(`${PREFIX} Dune`, "Frank Herbert", { readStatus: "READ" });
    await catalogBook(`${PREFIX} Dunes: The Graphic Novel`, "Frank Herbert", { readStatus: "TO_READ" });
    const report = await runCatalogCopy({ commit: false });
    expect(report.conflicts.filter((c) => c.a.title.startsWith(PREFIX))).toEqual([]);
  });

  it("doesn't call two titles the same just because neither has Latin letters", async () => {
    await catalogBook(`三体`, "Liu Cixin", { readStatus: "READ" });
    await catalogBook(`球状闪电`, "Liu Cixin", { readStatus: "TO_READ" });
    try {
      const report = await runCatalogCopy({ commit: false });
      expect(report.conflicts.filter((c) => c.a.title === "三体" || c.b.title === "三体")).toEqual([]);
    } finally {
      const books = await prisma.book.findMany({ where: { title: { in: ["三体", "球状闪电"] } }, select: { id: true } });
      const ids = books.map((b) => b.id);
      await prisma.physicalCopy.deleteMany({ where: { bookId: { in: ids } } });
      await prisma.book.deleteMany({ where: { id: { in: ids } } });
    }
  });

  it("runs overlapping copies one at a time, so nothing is added twice", async () => {
    await catalogBook(`${PREFIX} Double Press`, "Ana Writer", { readStatus: "READ" });
    await Promise.all([runCatalogCopy({ commit: true }), runCatalogCopy({ commit: true })]);
    expect(await prisma.readingEntry.count({ where: { title: { startsWith: PREFIX } } })).toBe(1);
  });
});
