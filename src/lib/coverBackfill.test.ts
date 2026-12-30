import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage } from "@/lib/coverStorage";
import {
  findCovers,
  getBackfillStatus,
  parseDecisions,
  pickDue,
  saveFoundCovers,
} from "@/lib/coverBackfill";
import type { CoverSearchResult } from "@/lib/coverSearch";

const ONE_PX_PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);
const PREFIX = "Test Cover Backfill";
const COVER_URL = "https://covers.openlibrary.org/b/id/22-M.jpg";
const originalFetch = global.fetch;

function serveImage() {
  global.fetch = vi.fn(async () => ({
    ok: true,
    type: "basic",
    status: 200,
    headers: new Headers({ "content-type": "image/png" }),
    arrayBuffer: async () => ONE_PX_PNG,
  }) as unknown as Response) as typeof global.fetch;
}

const found = (title: string): CoverSearchResult => ({
  status: "found",
  cover: {
    coverUrl: COVER_URL,
    workId: "OL2W",
    matchedTitle: title,
    matchedAuthor: "Someone",
    firstPublishYear: 2019,
    edition: null,
    confidence: "high",
  },
});

async function cleanUp() {
  const copies = await prisma.physicalCopy.findMany({
    where: { book: { title: { startsWith: PREFIX } } },
    select: { coverImagePath: true },
  });
  const items = await prisma.goodreadsTbrItem.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { coverImagePath: true },
  });
  for (const row of [...copies, ...items]) {
    if (row.coverImagePath?.match(/^[0-9a-f-]+\.(png|jpg|jpeg|webp)$/)) {
      await deleteCoverImage(row.coverImagePath).catch(() => {});
    }
  }
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.ebookCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
}

async function makeBook(suffix: string, copy: { isbn?: string | null; coverImagePath?: string | null; coverCheckedIsbn?: string | null } = {}) {
  return prisma.book.create({
    data: {
      title: `${PREFIX} ${suffix}`,
      author: "Someone",
      copies: { create: { format: "PAPERBACK", isbn: copy.isbn ?? null, coverImagePath: copy.coverImagePath ?? null, coverCheckedIsbn: copy.coverCheckedIsbn ?? null } },
    },
    include: { copies: true },
  });
}

beforeEach(async () => {
  await cleanUp();
});

afterEach(async () => {
  global.fetch = originalFetch;
  await cleanUp();
});

const onlyOurs = (title: string) => title.startsWith(PREFIX);

describe("findCovers", () => {
  it("looks only at books with no print cover that the ISBN lookup can't help", async () => {
    const noIsbn = await makeBook("No ISBN");
    await makeBook("Waiting For ISBN Lookup", { isbn: "9780765326355" });
    const notFound = await makeBook("ISBN Not Found", { isbn: "9780316229296", coverCheckedIsbn: "9780316229296" });
    await makeBook("Has Cover", { coverImagePath: "x.png" });
    // An ebook waiting for its Audiobookshelf cover doesn't hold up the
    // print cover, nor does Audiobookshelf art already saved (issue #176).
    const waitingDigital = await makeBook("Ebook Waiting");
    await prisma.ebookCopy.create({ data: { bookId: waitingDigital.id, absItemId: `${PREFIX}-abs-1` } });
    const showingArt = await makeBook("Showing Ebook Art");
    await prisma.ebookCopy.create({
      data: { bookId: showingArt.id, absItemId: `${PREFIX}-abs-2`, coverImagePath: "art.png", coverCheckedAt: new Date() },
    });
    // An ebook cover saved by hand is kept as the book's cover.
    const byHand = await makeBook("Ebook Cover By Hand");
    await prisma.ebookCopy.create({
      data: {
        bookId: byHand.id,
        absItemId: `${PREFIX}-abs-3`,
        coverImagePath: "hand.png",
        coverCheckedAt: new Date(),
        coverSetByHand: true,
      },
    });

    const searched: string[] = [];
    const search = vi.fn(async (book: { title: string }) => {
      searched.push(book.title);
      return { status: "no_match" } as CoverSearchResult;
    });
    await findCovers("catalog", { search, limit: 1000 });

    const ours = searched.filter(onlyOurs).sort();
    expect(ours).toEqual([noIsbn.title, notFound.title, waitingDigital.title, showingArt.title].sort());
  });

  it("offers finds without saving, marks no-match books, and moves on next run", async () => {
    const a = await makeBook("Alpha");
    const b = await makeBook("Beta");
    const search = vi.fn(async (book: { title: string }) =>
      book.title === a.title ? found(book.title) : ({ status: "no_match" } as CoverSearchResult),
    );

    const report = await findCovers("catalog", { search, limit: 1000 });
    expect(report.proposals.filter((p) => onlyOurs(p.title)).map((p) => p.targetId)).toEqual([a.copies[0].id]);
    expect(report.noMatch.filter((p) => onlyOurs(p.title)).map((p) => p.targetId)).toEqual([b.copies[0].id]);

    const copyA = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: a.copies[0].id } });
    const copyB = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: b.copies[0].id } });
    expect(copyA.coverImagePath).toBeNull();
    expect(copyA.coverSearchedAt).toBeNull();
    expect(copyB.coverSearchResult).toBe("no_match");
    expect(copyB.coverSearchedAt).not.toBeNull();

    search.mockClear();
    await findCovers("catalog", { search, limit: 1000 });
    const titles = search.mock.calls.map(([book]) => book.title).filter(onlyOurs);
    expect(titles).toEqual([a.title]);

    search.mockClear();
    await findCovers("catalog", { search, limit: 1000, searchAgain: true });
    expect(search.mock.calls.map(([book]) => book.title).filter(onlyOurs).sort()).toEqual([a.title, b.title].sort());
  });

  it("records nothing when Open Library can't be asked", async () => {
    const a = await makeBook("Offline");
    const report = await findCovers("catalog", { search: async () => ({ status: "failed" }), limit: 1000 });
    expect(report.failed.some((f) => f.targetId === a.copies[0].id)).toBe(true);
    const copy = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: a.copies[0].id } });
    expect(copy.coverSearchedAt).toBeNull();
  });
});

describe("pickDue", () => {
  it("takes unsearched books first, then the oldest searched with searchAgain", () => {
    const row = (id: string, searchedAt: Date | null) => ({
      id,
      targetId: id,
      title: id,
      author: null,
      href: "",
      searchedAt,
      searchResult: searchedAt ? "no_match" : null,
    });
    const rows = [row("new", null), row("recent", new Date(2026, 1, 2)), row("old", new Date(2026, 1, 1))];
    expect(pickDue(rows, false, 10).map((r) => r.id)).toEqual(["new"]);
    expect(pickDue(rows, true, 10).map((r) => r.id)).toEqual(["new", "old", "recent"]);
    expect(pickDue(rows, true, 2).map((r) => r.id)).toEqual(["new", "old"]);
  });
});

describe("parseDecisions", () => {
  it("keeps only Open Library cover ids, once per row", () => {
    const parsed = parseDecisions(
      JSON.stringify([
        { targetId: "a", coverUrl: COVER_URL, save: true },
        { targetId: "a", coverUrl: COVER_URL, save: false },
        { targetId: "b", coverUrl: "https://evil.example/x.jpg", save: true },
        { targetId: "c", coverUrl: COVER_URL },
      ]),
    );
    expect(parsed).toEqual([
      { targetId: "a", coverUrl: COVER_URL, save: true },
      { targetId: "c", coverUrl: COVER_URL, save: false },
    ]);
    expect(parseDecisions("nonsense")).toHaveProperty("error");
    expect(parseDecisions("[]")).toHaveProperty("error");
  });
});

describe("saveFoundCovers", () => {
  it("saves ticked covers into uploads, marks unticked ones skipped, and leaves covered books alone", async () => {
    serveImage();
    const ticked = await makeBook("Ticked");
    const unticked = await makeBook("Unticked");
    const coveredMeanwhile = await makeBook("Covered Meanwhile");
    await prisma.physicalCopy.create({ data: { bookId: coveredMeanwhile.id, format: "HARDCOVER", coverImagePath: "hand-picked.png" } });

    const report = await saveFoundCovers("catalog", [
      { targetId: ticked.copies[0].id, coverUrl: COVER_URL, save: true },
      { targetId: unticked.copies[0].id, coverUrl: COVER_URL, save: false },
      { targetId: coveredMeanwhile.copies[0].id, coverUrl: COVER_URL, save: true },
    ]);

    expect(report.saved.map((b) => b.title)).toEqual([ticked.title]);
    expect(report.skipped).toBe(1);
    expect(report.alreadyCovered.map((b) => b.title)).toEqual([coveredMeanwhile.title]);

    const savedCopy = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: ticked.copies[0].id } });
    expect(savedCopy.coverImagePath).toMatch(/^[0-9a-f-]+\.png$/);
    expect(savedCopy.coverSearchResult).toBe("saved");
    const skippedCopy = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: unticked.copies[0].id } });
    expect(skippedCopy.coverImagePath).toBeNull();
    expect(skippedCopy.coverSearchResult).toBe("skipped");

    const status = await getBackfillStatus("catalog");
    expect(status.skippedExamples.map((b) => b.title)).toContain(unticked.title);
  });

  it("saves a print cover in front of ebook art, but never in front of an ebook cover saved by hand (issue #176)", async () => {
    serveImage();
    const art = await makeBook("Art Only");
    await prisma.ebookCopy.create({
      data: { bookId: art.id, absItemId: `${PREFIX}-abs-4`, coverImagePath: "art.png", coverCheckedAt: new Date() },
    });
    const byHand = await makeBook("Picked Meanwhile");
    await prisma.ebookCopy.create({
      data: { bookId: byHand.id, absItemId: `${PREFIX}-abs-5`, coverImagePath: "hand.png", coverSetByHand: true },
    });

    const report = await saveFoundCovers("catalog", [
      { targetId: art.copies[0].id, coverUrl: COVER_URL, save: true },
      { targetId: byHand.copies[0].id, coverUrl: COVER_URL, save: true },
    ]);

    expect(report.saved.map((b) => b.title)).toEqual([art.title]);
    expect(report.alreadyCovered.map((b) => b.title)).toEqual([byHand.title]);
    const byHandCopy = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: byHand.copies[0].id } });
    expect(byHandCopy.coverImagePath).toBeNull();
  });

  it("reports a failed download and changes nothing", async () => {
    global.fetch = vi.fn(async () => ({ ok: false, status: 500, type: "basic", headers: new Headers() }) as unknown as Response) as typeof fetch;
    const book = await makeBook("Download Fails");
    const report = await saveFoundCovers("catalog", [{ targetId: book.copies[0].id, coverUrl: COVER_URL, save: true }]);
    expect(report.failed.map((b) => b.title)).toEqual([book.title]);
    const copy = await prisma.physicalCopy.findUniqueOrThrow({ where: { id: book.copies[0].id } });
    expect(copy.coverImagePath).toBeNull();
    expect(copy.coverSearchedAt).toBeNull();
  });

  it("works for the to-buy list, and skips rows now owned", async () => {
    serveImage();
    const item = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} TBR`, author: "Someone" } });
    const owned = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Owned`, owned: true } });

    const search = vi.fn(async (book: { title: string }) => found(book.title));
    const findReport = await findCovers("tbr", { search, limit: 1000 });
    expect(findReport.proposals.some((p) => p.targetId === item.id)).toBe(true);
    expect(findReport.proposals.some((p) => p.targetId === owned.id)).toBe(false);

    const report = await saveFoundCovers("tbr", [
      { targetId: item.id, coverUrl: COVER_URL, save: true },
      { targetId: owned.id, coverUrl: COVER_URL, save: true },
    ]);
    expect(report.saved.map((b) => b.targetId)).toEqual([item.id]);
    expect(report.gone).toBe(1);
    const row = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: item.id } });
    expect(row.coverImagePath).toMatch(/^[0-9a-f-]+\.png$/);
  });
});
