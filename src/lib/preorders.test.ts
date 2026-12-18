import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { createBookWithCopyData } from "@/lib/books";
import { addManualTbrItem } from "@/lib/tbrManual";
import {
  copyFieldsForPreorder,
  createPreorder,
  flagBookAsCandidate,
  flagTbrItemAsCandidate,
  getActivePreorders,
  getCandidates,
  getPreorderHistory,
  parsePreorderInput,
  receivePreorder,
  summarizeCommitted,
  unflagCandidate,
  updatePreorder,
  type PreorderInput,
} from "@/lib/preorders";
import { isUnreleased, parseDateOnly, parsePriceCents } from "@/lib/preorderFields";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures or the seeded preorders.
const PREFIX = "Preorder Test Fixture";
const createdTbrIds: string[] = [];

afterEach(async () => {
  await prisma.preorder.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { id: { in: createdTbrIds } } });
  createdTbrIds.length = 0;
  await prisma.duplicateGroup.deleteMany({ where: { books: { none: {} } } });
});

function input(overrides: Partial<PreorderInput> = {}): PreorderInput {
  return {
    title: `${PREFIX} Book`,
    author: "",
    isbn: "",
    status: "ORDERED",
    store: "",
    orderNumber: "",
    orderDate: "",
    priceCents: "",
    format: "",
    releaseDate: "",
    notes: "",
    ...overrides,
  };
}

// A future release date by default, since only an unreleased book can be
// flagged as a candidate (issue #79).
async function manualTbr(title: string, releaseDate = "2099-01-01") {
  const result = await addManualTbrItem({ title, author: "Someone", isbn: "", releaseDate });
  if ("error" in result) throw new Error(result.error);
  createdTbrIds.push(result.id);
  return result.id;
}

describe("isUnreleased", () => {
  const now = new Date("2026-12-18T15:00:00Z");

  it("is true only for a release date after today", () => {
    expect(isUnreleased(new Date("2026-12-19T00:00:00Z"), now)).toBe(true);
    expect(isUnreleased(new Date("2026-12-18T00:00:00Z"), now)).toBe(false);
    expect(isUnreleased(new Date("2026-01-01T00:00:00Z"), now)).toBe(false);
  });

  it("treats an unknown release date as not unreleased", () => {
    expect(isUnreleased(null, now)).toBe(false);
  });
});

describe("parsePriceCents", () => {
  it("reads dollars and cents", () => {
    expect(parsePriceCents("8.99")).toBe(899);
    expect(parsePriceCents("$8.99")).toBe(899);
    expect(parsePriceCents("1,208.5")).toBe(120850);
    expect(parsePriceCents("12")).toBe(1200);
    expect(parsePriceCents("  ")).toBeNull();
  });

  it("refuses anything else", () => {
    expect(parsePriceCents("8.999")).toEqual({ error: expect.any(String) });
    expect(parsePriceCents("eight")).toEqual({ error: expect.any(String) });
    expect(parsePriceCents("-3")).toEqual({ error: expect.any(String) });
  });
});

describe("parseDateOnly", () => {
  it("keeps the calendar day", () => {
    const date = parseDateOnly("2026-12-23", "Release date");
    expect(date).toBeInstanceOf(Date);
    expect((date as Date).toISOString()).toBe("2026-12-23T00:00:00.000Z");
  });

  it("refuses an impossible date", () => {
    expect(parseDateOnly("2026-02-30", "Release date")).toEqual({ error: expect.any(String) });
  });
});

describe("parsePreorderInput", () => {
  it("needs a title and a known status and format", () => {
    expect(parsePreorderInput(input({ title: " " }))).toEqual({ error: "Title is required" });
    expect(parsePreorderInput(input({ status: "RECEIVED" }))).toEqual({ error: "Choose a status" });
    expect(parsePreorderInput(input({ format: "EBOOK" }))).toEqual({
      error: "Choose a format from the list",
    });
  });
});

describe("copyFieldsForPreorder", () => {
  it("turns a comic issue into an Other copy marked as a comic", () => {
    expect(copyFieldsForPreorder({ format: "COMIC_ISSUE", notes: "Cover A" })).toEqual({
      format: "OTHER",
      specialNotes: "Comic issue. Cover A",
    });
  });

  it("keeps a print format and the notes", () => {
    expect(copyFieldsForPreorder({ format: "HARDCOVER", notes: "signed copy" })).toEqual({
      format: "HARDCOVER",
      specialNotes: "signed copy",
    });
  });

  it("needs a format", () => {
    expect(copyFieldsForPreorder({ format: null, notes: null })).toBeNull();
  });
});

describe("preorder candidates", () => {
  it("flags a TBR row without adding anything to the catalog", async () => {
    const tbrId = await manualTbr(`${PREFIX} Candidate`);
    const booksBefore = await prisma.book.count();

    const flagged = await flagTbrItemAsCandidate(tbrId);
    expect(flagged).not.toBeNull();
    const preorder = await prisma.preorder.findUniqueOrThrow({ where: { id: flagged!.id } });
    expect(preorder).toMatchObject({ status: "CANDIDATE", tbrItemId: tbrId, title: `${PREFIX} Candidate` });
    expect(await prisma.book.count()).toBe(booksBefore);

    // A second tap doesn't make a second candidate.
    expect(await flagTbrItemAsCandidate(tbrId)).toEqual({ id: flagged!.id });
    expect((await getCandidates()).filter((c) => c.tbrItemId === tbrId)).toHaveLength(1);
  });

  it("copies the TBR row's release date onto the candidate", async () => {
    const tbrId = await manualTbr(`${PREFIX} Dated`, "2099-03-17");
    const flagged = await flagTbrItemAsCandidate(tbrId);
    const preorder = await prisma.preorder.findUniqueOrThrow({ where: { id: flagged!.id } });
    expect(preorder.releaseDate).toEqual(new Date("2099-03-17T00:00:00Z"));
  });

  it("won't flag a book with no release date or one that's already out (issue #79)", async () => {
    const undated = await manualTbr(`${PREFIX} Undated`, "");
    const released = await manualTbr(`${PREFIX} Released`, "2020-01-01");

    expect(await flagTbrItemAsCandidate(undated)).toBeNull();
    expect(await flagTbrItemAsCandidate(released)).toBeNull();
    expect(
      await prisma.preorder.count({ where: { tbrItemId: { in: [undated, released] } } }),
    ).toBe(0);
  });

  it("adopts an open preorder with the same title instead of making another", async () => {
    const existing = await createPreorder(input({ title: `${PREFIX} Same Title`, status: "CANDIDATE" }));
    if ("error" in existing) throw new Error(existing.error);
    const tbrId = await manualTbr(`${PREFIX} Same Title`);

    expect(await flagTbrItemAsCandidate(tbrId)).toEqual({ id: existing.id });
    const linked = await prisma.preorder.findUniqueOrThrow({ where: { id: existing.id } });
    expect(linked.tbrItemId).toBe(tbrId);
  });

  it("unflags only a candidate", async () => {
    const candidate = await createPreorder(input({ status: "CANDIDATE" }));
    const ordered = await createPreorder(input({ title: `${PREFIX} Ordered` }));
    if ("error" in candidate || "error" in ordered) throw new Error("setup failed");

    expect(await unflagCandidate(ordered.id)).toBe(false);
    expect(await unflagCandidate(candidate.id)).toBe(true);
    expect(await prisma.preorder.findUnique({ where: { id: candidate.id } })).toBeNull();
    expect(await prisma.preorder.findUnique({ where: { id: ordered.id } })).not.toBeNull();
  });

  it("survives its Goodreads row leaving the TBR", async () => {
    const tbrId = await manualTbr(`${PREFIX} Leaves Shelf`);
    const flagged = await flagTbrItemAsCandidate(tbrId);
    await prisma.goodreadsTbrItem.delete({ where: { id: tbrId } });

    const preorder = await prisma.preorder.findUniqueOrThrow({ where: { id: flagged!.id } });
    expect(preorder.tbrItemId).toBeNull();
    expect(preorder.status).toBe("CANDIDATE");
  });

  it("flags a catalog book without adding a copy", async () => {
    const created = await createBookWithCopyData({
      title: `${PREFIX} Owned Book`,
      author: "",
      isbn: "",
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    if ("error" in created) throw new Error(created.error);

    const flagged = await flagBookAsCandidate(created.bookId);
    expect(flagged).not.toBeNull();
    expect(await prisma.physicalCopy.count({ where: { bookId: created.bookId } })).toBe(1);
    expect(await flagBookAsCandidate(created.bookId)).toEqual(flagged);
  });
});

describe("outstanding preorders", () => {
  it("never makes an owned copy while ordered or shipped", async () => {
    const booksBefore = await prisma.book.count();
    const created = await createPreorder(
      input({ title: `${PREFIX} Outstanding`, format: "HARDCOVER", priceCents: "30" }),
    );
    if ("error" in created) throw new Error(created.error);
    await updatePreorder(created.id, input({ title: `${PREFIX} Outstanding`, status: "SHIPPED", format: "HARDCOVER" }));
    expect(await prisma.book.count()).toBe(booksBefore);
  });

  it("lists active preorders by release date", async () => {
    const later = await createPreorder(input({ title: `${PREFIX} Later`, releaseDate: "2099-06-01" }));
    const sooner = await createPreorder(input({ title: `${PREFIX} Sooner`, releaseDate: "2099-01-01" }));
    const noDate = await createPreorder(input({ title: `${PREFIX} No Date` }));
    if ("error" in later || "error" in sooner || "error" in noDate) throw new Error("setup failed");

    const ids = (await getActivePreorders()).map((p) => p.id);
    expect(ids.indexOf(sooner.id)).toBeLessThan(ids.indexOf(later.id));
    expect(ids.indexOf(later.id)).toBeLessThan(ids.indexOf(noDate.id));
  });

  it("totals only outstanding preorders, exactly", () => {
    expect(
      summarizeCommitted([
        { status: "ORDERED", priceCents: 899 },
        { status: "SHIPPED", priceCents: 101 },
        { status: "SHIPPED", priceCents: null },
        { status: "CANDIDATE", priceCents: 5000 },
        { status: "RECEIVED", priceCents: 2000 },
        { status: "CANCELLED", priceCents: 2000 },
      ]),
    ).toEqual({ totalCents: 1000, outstanding: 3, withoutPrice: 1 });
  });
});

describe("receivePreorder", () => {
  it("makes the owned copy with the preorder's format, closes it, and marks the TBR row owned", async () => {
    const title = `${PREFIX} Vampire #1`;
    const tbrId = await manualTbr(title);
    const flagged = await flagTbrItemAsCandidate(tbrId);
    await updatePreorder(
      flagged!.id,
      input({ title, status: "ORDERED", format: "COMIC_ISSUE", notes: "Cover A", priceCents: "8.99" }),
    );

    const result = await receivePreorder(flagged!.id);
    if ("error" in result) throw new Error(result.error);

    const copies = await prisma.physicalCopy.findMany({ where: { bookId: result.bookId } });
    expect(copies).toHaveLength(1);
    expect(copies[0]).toMatchObject({ format: "OTHER", specialNotes: "Comic issue. Cover A" });

    const preorder = await prisma.preorder.findUniqueOrThrow({ where: { id: flagged!.id } });
    expect(preorder).toMatchObject({ status: "RECEIVED", bookId: result.bookId, priceCents: 899 });
    expect(preorder.receivedAt).not.toBeNull();
    expect((await getPreorderHistory()).some((p) => p.id === preorder.id)).toBe(true);

    const tbr = await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: tbrId } });
    expect(tbr.owned).toBe(true);
  });

  it("adds the copy to a linked catalog book", async () => {
    const created = await createBookWithCopyData({
      title: `${PREFIX} New Edition`,
      author: "",
      isbn: "",
      format: "PAPERBACK",
      publisher: "",
      publishYear: "",
      specialNotes: "",
    });
    if ("error" in created) throw new Error(created.error);
    const flagged = await flagBookAsCandidate(created.bookId);
    await updatePreorder(flagged!.id, input({ title: `${PREFIX} New Edition`, format: "HARDCOVER" }));

    const result = await receivePreorder(flagged!.id);
    expect(result).toEqual({ bookId: created.bookId });
    const formats = (await prisma.physicalCopy.findMany({ where: { bookId: created.bookId } })).map(
      (c) => c.format,
    );
    expect(formats.sort()).toEqual(["HARDCOVER", "PAPERBACK"]);
  });

  it("refuses a preorder with no format, a candidate, and a second receive", async () => {
    const noFormat = await createPreorder(input({ title: `${PREFIX} No Format` }));
    const candidate = await createPreorder(input({ title: `${PREFIX} Just Wanted`, status: "CANDIDATE", format: "PAPERBACK" }));
    const ready = await createPreorder(input({ title: `${PREFIX} Ready`, format: "PAPERBACK" }));
    if ("error" in noFormat || "error" in candidate || "error" in ready) throw new Error("setup failed");

    expect(await receivePreorder(noFormat.id)).toEqual({ error: expect.stringContaining("format") });
    expect(await receivePreorder(candidate.id)).toEqual({ error: expect.any(String) });
    expect((await prisma.preorder.findUniqueOrThrow({ where: { id: noFormat.id } })).status).toBe("ORDERED");

    const first = await receivePreorder(ready.id);
    expect("bookId" in first).toBe(true);
    expect(await receivePreorder(ready.id)).toEqual({ error: expect.any(String) });
    expect(await prisma.physicalCopy.count({ where: { book: { title: `${PREFIX} Ready` } } })).toBe(1);
  });

  it("keeps a received preorder received when its details are corrected", async () => {
    const ready = await createPreorder(input({ title: `${PREFIX} Corrected`, format: "PAPERBACK" }));
    if ("error" in ready) throw new Error(ready.error);
    await receivePreorder(ready.id);

    await updatePreorder(ready.id, input({ title: `${PREFIX} Corrected`, status: "ORDERED", priceCents: "15" }));
    const after = await prisma.preorder.findUniqueOrThrow({ where: { id: ready.id } });
    expect(after).toMatchObject({ status: "RECEIVED", priceCents: 1500 });
  });
});
