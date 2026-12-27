import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  NO_TAG,
  bulkChangeShelfTag,
  listAllShelfTags,
  listShelfTagOptions,
  prepareShelfTags,
  setBookShelfTags,
  setTbrShelfTagsById,
} from "@/lib/shelfTags";
import { countCatalog, searchCatalog } from "@/lib/search";
import { mergeBooksData } from "@/lib/duplicates";
import { getTbrGap } from "@/lib/tbrGap";

// Titles and tags unique to this file, so nothing here collides with other
// test files' fixtures or with tags they save.
const PREFIX = "Shelf Tag Fixture";
const T = "Stfx"; // prefix for every tag saved here

afterEach(async () => {
  const books = await prisma.book.findMany({ where: { title: { startsWith: PREFIX } }, select: { id: true } });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function book(title: string, shelfTags: string[] = []) {
  return prisma.book.create({
    data: { title: `${PREFIX} ${title}`, shelfTags, copies: { create: { format: "PAPERBACK" } } },
  });
}

async function tbr(title: string, shelfTags: string[] = [], owned = false) {
  return prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} ${title}`, shelfTags, owned, source: "MANUAL" } });
}

const titles = (results: { title: string }[]) => results.map((r) => r.title.replace(`${PREFIX} `, "")).sort();

describe("saving tags (issue #116)", () => {
  it("gives a new tag the spelling already stored on either list", async () => {
    await tbr("Stored", [`${T} Jonathan's`]);
    expect(await prepareShelfTags(`${T.toLowerCase()} jonathans, ${T} New, ${T} new`)).toEqual({
      tags: [`${T} Jonathan's`, `${T} New`],
    });
    expect(await listAllShelfTags()).toContain(`${T} Jonathan's`);
  });

  it("sets and clears a book's and a TBR row's tags", async () => {
    const b = await book("Edited");
    expect(await setBookShelfTags(b.id, `${T} Mine, ${T} Shared`)).toEqual({ ok: true });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).shelfTags).toEqual([
      `${T} Mine`,
      `${T} Shared`,
    ]);
    expect(await setBookShelfTags(b.id, "")).toEqual({ ok: true });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).shelfTags).toEqual([]);

    const row = await tbr("Row");
    expect(await setTbrShelfTagsById(row.id, `${T} Mine`)).toEqual({ ok: true });
    expect((await prisma.goodreadsTbrItem.findUniqueOrThrow({ where: { id: row.id } })).shelfTags).toEqual([
      `${T} Mine`,
    ]);
    expect(await setTbrShelfTagsById("missing-id", `${T} Mine`)).toEqual({
      error: "That book is no longer on your TBR",
    });
    expect(await setBookShelfTags(b.id, "x".repeat(51))).toEqual({
      error: "Each tag must be 50 characters or fewer",
    });
  });
});

describe("filtering the catalog by tag", () => {
  it("shows only books with a tag, leaves out books with a tag, and finds untagged books", async () => {
    await book("His", [`${T} Jonathan's`]);
    await book("Ours", [`${T} Shared`]);
    await book("Both", [`${T} Shared`, `${T} Jonathan's`]);
    await book("Untagged");

    const search = (options: { shelfTag?: string; notShelfTag?: string }) =>
      searchCatalog({ query: PREFIX, browseAll: true, ...options });
    expect(titles(await search({ shelfTag: `${T} Shared` }))).toEqual(["Both", "Ours"]);
    expect(titles(await search({ notShelfTag: `${T} Jonathan's` }))).toEqual(["Ours", "Untagged"]);
    expect(titles(await search({ shelfTag: NO_TAG }))).toEqual(["Untagged"]);
    expect(await countCatalog({ query: PREFIX, shelfTag: `${T} Shared`, notShelfTag: `${T} Jonathan's` })).toBe(1);
    const [his] = await search({ shelfTag: `${T} Jonathan's`, notShelfTag: `${T} Shared` });
    expect(his.shelfTags).toEqual([`${T} Jonathan's`]);
  });

  it("counts a tag filter alone as a search", async () => {
    await book("Alone", [`${T} Solo`]);
    expect(titles(await searchCatalog({ shelfTag: `${T} Solo` }))).toEqual(["Alone"]);
  });

  it("lists each list's own tags, the TBR's from unowned rows only", async () => {
    await book("Catalog", [`${T} Catalog only`]);
    await tbr("Unowned", [`${T} Tbr only`]);
    await tbr("Owned", [`${T} Owned row`], true);
    const catalog = await listShelfTagOptions("catalog");
    const tbrTags = await listShelfTagOptions("tbr");
    expect(catalog).toContain(`${T} Catalog only`);
    expect(catalog).not.toContain(`${T} Tbr only`);
    expect(tbrTags).toContain(`${T} Tbr only`);
    expect(tbrTags).not.toContain(`${T} Owned row`);
  });

  it("carries TBR rows' tags on the TBR list", async () => {
    await tbr("Gap row", [`${T} Mine`]);
    const [row] = await getTbrGap(`${PREFIX} Gap row`);
    expect(row.shelfTags).toEqual([`${T} Mine`]);
  });
});

describe("bulkChangeShelfTag", () => {
  it("adds one tag to the chosen books in the stored spelling, leaving books that have it", async () => {
    await book("Spelling", [`${T} Jonathan's`]);
    const a = await book("Wars One");
    const b = await book("Wars Two", [`${T} Jonathan's`]);
    const c = await book("Not chosen");
    const result = await bulkChangeShelfTag("catalog", [a.id, b.id, "gone-id"], `${T.toLowerCase()} JONATHANS`, "add");
    expect(result).toEqual({ changed: 1, unchanged: 2, atLimit: 0, tag: `${T} Jonathan's` });
    const rows = await prisma.book.findMany({ where: { id: { in: [a.id, b.id, c.id] } }, orderBy: { title: "asc" } });
    expect(rows.map((r) => [r.title.replace(`${PREFIX} `, ""), r.shelfTags])).toEqual([
      ["Not chosen", []],
      ["Wars One", [`${T} Jonathan's`]],
      ["Wars Two", [`${T} Jonathan's`]],
    ]);
  });

  it("takes every spelling of a tag off, on the TBR too", async () => {
    const a = await tbr("One", [`${T} Mine`, `${T} Jonathan's`]);
    const b = await tbr("Two", [`${T} jonathans`]);
    const c = await tbr("Three", [`${T} Mine`]);
    expect(await bulkChangeShelfTag("tbr", [a.id, b.id, c.id], `${T} Jonathan's`, "remove")).toEqual({
      changed: 2,
      unchanged: 1,
      atLimit: 0,
      tag: `${T} Jonathan's`,
    });
    const rows = await prisma.goodreadsTbrItem.findMany({ where: { id: { in: [a.id, b.id, c.id] } }, orderBy: { title: "asc" } });
    expect(rows.map((r) => r.shelfTags)).toEqual([[`${T} Mine`], [`${T} Mine`], []]);
  });

  it("counts books already at 20 tags instead of adding, but always lets a tag come off", async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => `${T} L${i}`);
    const full = await book("Full", twenty);
    const over = await book("Over", [...twenty, `${T} Extra`]);
    const roomy = await book("Roomy");
    expect(await bulkChangeShelfTag("catalog", [full.id, roomy.id], `${T} Add`, "add")).toEqual({
      changed: 1,
      unchanged: 0,
      atLimit: 1,
      tag: `${T} Add`,
    });
    expect(await bulkChangeShelfTag("catalog", [over.id], `${T} Extra`, "remove")).toMatchObject({ changed: 1, atLimit: 0 });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: over.id } })).shelfTags).toEqual(twenty);
  });

  it("runs saves one at a time, so a new tag gets one spelling and bulk additions don't overwrite each other", async () => {
    const a = await book("Queue A");
    const b = await book("Queue B");
    await Promise.all([
      setBookShelfTags(a.id, `${T} Queued`),
      setBookShelfTags(b.id, `${T.toLowerCase()} QUEUED`),
      bulkChangeShelfTag("catalog", [a.id, b.id], `${T} First`, "add"),
      bulkChangeShelfTag("catalog", [a.id, b.id], `${T} Second`, "add"),
    ]);
    const rows = await prisma.book.findMany({ where: { id: { in: [a.id, b.id] } }, orderBy: { title: "asc" } });
    expect(rows.map((r) => r.shelfTags)).toEqual([
      [`${T} Queued`, `${T} First`, `${T} Second`],
      [`${T} Queued`, `${T} First`, `${T} Second`],
    ]);
  });

  it("refuses an empty selection or too many books", async () => {
    expect(await bulkChangeShelfTag("catalog", [], `${T} Mine`, "add")).toEqual({ error: "Tick at least one book" });
    const many = Array.from({ length: 501 }, (_, i) => `id-${i}`);
    expect(await bulkChangeShelfTag("catalog", many, `${T} Mine`, "add")).toEqual({
      error: "Change 500 books or fewer at a time",
    });
  });
});

describe("rows over 20 tags after a merge", () => {
  it("can keep or drop tags they have, but not gain new ones", async () => {
    const tags = Array.from({ length: 22 }, (_, i) => `${T} M${i}`);
    const b = await book("Merged big", tags);
    expect(await setBookShelfTags(b.id, tags.slice(1).join(", "))).toEqual({ ok: true });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).shelfTags).toEqual(tags.slice(1));
    expect(await setBookShelfTags(b.id, [...tags.slice(1), `${T} Brand new`].join(", "))).toEqual({
      error: "Use 20 tags or fewer",
    });
    expect(await setBookShelfTags(b.id, Array.from({ length: 21 }, (_, i) => `${T} N${i}`).join(","))).toEqual({
      error: "Use 20 tags or fewer",
    });
  });
});

describe("merging duplicate books", () => {
  it("keeps the tags of every merged book on the kept one", async () => {
    const keep = await book("Keep", [`${T} Shared`]);
    const merge = await book("Merge", [`${T} shared`, `${T} Jonathan's`]);
    expect(await mergeBooksData(keep.id, [merge.id])).toEqual({ ok: true });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: keep.id } })).shelfTags).toEqual([
      `${T} Shared`,
      `${T} Jonathan's`,
    ]);
  });
});
