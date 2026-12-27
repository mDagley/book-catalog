import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { SAVED_MESSAGES } from "@/components/SavedNotice";
import {
  SHORT_LIST_ID,
  SHORT_LIST_LIMIT,
  addToShelf,
  createSeasonalShelf,
  currentSeason,
  deleteSeasonalShelf,
  getShelf,
  listSeasonalShelves,
  moveShelfItem,
  parseShelfInput,
  removeShelfItem,
  searchShelfCandidates,
  shelfReturnUrl,
  updateSeasonalShelf,
} from "@/lib/curatedShelves";
import { mergeBooksData } from "@/lib/duplicates";

const PREFIX = "Test Curated Shelf";

afterEach(async () => {
  await prisma.curatedShelfItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.curatedShelf.deleteMany({ where: { name: { startsWith: PREFIX }, kind: "SEASONAL" } });
  await prisma.physicalCopy.deleteMany({ where: { book: { title: { startsWith: PREFIX } } } });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
});

async function makeShelf(name = `${PREFIX} Spooky`, season: "AUTUMN" | "WINTER" | null = "AUTUMN") {
  return createSeasonalShelf({ name, description: null, season });
}

async function makeBook(title: string, readStatus: "TO_READ" | "READ" | null = "TO_READ") {
  return prisma.book.create({
    data: { title, author: "Shirley Jackson", readStatus, copies: { create: { format: "PAPERBACK" } } },
  });
}

describe("parseShelfInput", () => {
  it("trims the fields and keeps a known season", () => {
    expect(parseShelfInput({ name: "  Cozy winter ", description: "  ", season: "WINTER" })).toEqual({
      name: "Cozy winter",
      description: null,
      season: "WINTER",
    });
  });

  it("treats an empty season as any time", () => {
    expect(parseShelfInput({ name: "Rainy day", description: "Soft reads", season: "" })).toEqual({
      name: "Rainy day",
      description: "Soft reads",
      season: null,
    });
  });

  it("refuses a missing name, an overlong name and an unknown season", () => {
    expect(parseShelfInput({ name: " ", description: "", season: "" })).toEqual({ error: "A shelf needs a name" });
    expect(parseShelfInput({ name: "x".repeat(81), description: "", season: "" })).toHaveProperty("error");
    expect(parseShelfInput({ name: "Ok", description: "x".repeat(501), season: "" })).toHaveProperty("error");
    expect(parseShelfInput({ name: "Ok", description: "", season: "MONSOON" })).toEqual({
      error: "Choose a season from the list",
    });
  });
});

describe("currentSeason", () => {
  it("follows the date in Chicago, not UTC", () => {
    // 2 AM UTC on March 1 is still February 28 in Chicago.
    expect(currentSeason(new Date("2027-03-01T02:00:00Z"))).toBe("WINTER");
    expect(currentSeason(new Date("2027-03-01T18:00:00Z"))).toBe("SPRING");
    expect(currentSeason(new Date("2027-07-04T18:00:00Z"))).toBe("SUMMER");
    expect(currentSeason(new Date("2027-10-31T18:00:00Z"))).toBe("AUTUMN");
    expect(currentSeason(new Date("2026-12-27T18:00:00Z"))).toBe("WINTER");
  });
});

describe("shelfReturnUrl", () => {
  it("goes to the shelf's page and keeps the search", () => {
    expect(shelfReturnUrl("abc", { q: " dune ", saved: "shelf-book-added" })).toBe(
      "/seasonal/abc?q=dune&saved=shelf-book-added",
    );
    expect(shelfReturnUrl(SHORT_LIST_ID, { saved: "short-list-full" })).toBe("/up-next?saved=short-list-full");
  });
});

describe("saved messages", () => {
  it("names the short list's real limit", () => {
    expect(SAVED_MESSAGES["short-list-full"]).toContain(`${SHORT_LIST_LIMIT} books`);
  });
});

describe("seasonal shelves", () => {
  it("adds books from the catalog, the TBR and the reading tracker, in order, without changing them", async () => {
    const shelfId = await makeShelf();
    const book = await makeBook(`${PREFIX} The Haunting of Hill House`);
    const tbr = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Mexican Gothic`, source: "MANUAL" } });
    const entry = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Rebecca`, author: "Daphne du Maurier", status: "READ" },
    });

    expect(await addToShelf(shelfId, "book", book.id)).toEqual({ ok: true });
    expect(await addToShelf(shelfId, "tbr", tbr.id)).toEqual({ ok: true });
    expect(await addToShelf(shelfId, "reading", entry.id)).toEqual({ ok: true });

    const shelf = await getShelf(shelfId);
    expect(shelf?.items.map((i) => [i.title, i.source, i.href])).toEqual([
      [`${PREFIX} The Haunting of Hill House`, "book", `/books/${book.id}`],
      [`${PREFIX} Mexican Gothic`, "tbr", `/tbr?q=${encodeURIComponent(`${PREFIX} Mexican Gothic`)}`],
      [`${PREFIX} Rebecca`, "reading", `/reading/${entry.id}`],
    ]);
    expect(shelf?.items[0].status).toBe("TO_READ");
    expect(shelf?.items[1].owned).toBe(false);
    expect(shelf?.items[2].finished).toBe(true);

    // The books themselves are untouched.
    expect((await prisma.book.findUniqueOrThrow({ where: { id: book.id } })).readStatus).toBe("TO_READ");
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: entry.id } })).status).toBe("READ");
  });

  it("refuses the same book twice and a book that doesn't exist", async () => {
    const shelfId = await makeShelf();
    const book = await makeBook(`${PREFIX} We Have Always Lived in the Castle`);
    expect(await addToShelf(shelfId, "book", book.id)).toEqual({ ok: true });
    expect(await addToShelf(shelfId, "book", book.id)).toEqual({ error: "duplicate" });
    expect(await addToShelf(shelfId, "tbr", "no-such-row")).toEqual({ error: "book-not-found" });
    expect(await addToShelf("no-such-shelf", "book", book.id)).toEqual({ error: "shelf-not-found" });
  });

  it("lets the same book sit on two different shelves", async () => {
    const spooky = await makeShelf(`${PREFIX} Spooky`);
    const winter = await makeShelf(`${PREFIX} Winter`, "WINTER");
    const book = await makeBook(`${PREFIX} The Shining`);
    expect(await addToShelf(spooky, "book", book.id)).toEqual({ ok: true });
    expect(await addToShelf(winter, "book", book.id)).toEqual({ ok: true });
  });

  it("moves books up and down and takes them off", async () => {
    const shelfId = await makeShelf();
    const a = await makeBook(`${PREFIX} A`);
    const b = await makeBook(`${PREFIX} B`);
    const c = await makeBook(`${PREFIX} C`);
    for (const book of [a, b, c]) await addToShelf(shelfId, "book", book.id);
    const titles = async () => (await getShelf(shelfId))!.items.map((i) => i.title.replace(`${PREFIX} `, ""));

    const items = (await getShelf(shelfId))!.items;
    expect(await moveShelfItem(items[2].id, "up")).toBe(shelfId);
    expect(await titles()).toEqual(["A", "C", "B"]);
    expect(await moveShelfItem(items[0].id, "down")).toBe(shelfId);
    expect(await titles()).toEqual(["C", "A", "B"]);
    // Already first: nothing moves.
    await moveShelfItem(items[2].id, "up");
    expect(await titles()).toEqual(["C", "A", "B"]);

    expect(await removeShelfItem(items[1].id)).toBe(shelfId);
    expect(await titles()).toEqual(["C", "A"]);
    expect(await removeShelfItem(items[1].id)).toBeNull();
    expect(await moveShelfItem(items[1].id, "up")).toBeNull();
  });

  it("keeps a book's title on the shelf when the book itself is deleted", async () => {
    const shelfId = await makeShelf();
    const tbr = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Gone Girl`, author: "Gillian Flynn" } });
    await addToShelf(shelfId, "tbr", tbr.id);
    await prisma.goodreadsTbrItem.delete({ where: { id: tbr.id } });
    const shelf = await getShelf(shelfId);
    expect(shelf?.items).toHaveLength(1);
    expect(shelf?.items[0]).toMatchObject({ title: `${PREFIX} Gone Girl`, author: "Gillian Flynn", source: null, href: null });
  });

  it("renames and deletes a seasonal shelf, leaving its books in place", async () => {
    const shelfId = await makeShelf();
    const book = await makeBook(`${PREFIX} Coraline`);
    await addToShelf(shelfId, "book", book.id);

    expect(await updateSeasonalShelf(shelfId, { name: `${PREFIX} Renamed`, description: "Cozy", season: null })).toBe(true);
    expect(await getShelf(shelfId)).toMatchObject({ name: `${PREFIX} Renamed`, description: "Cozy", season: null });

    expect(await deleteSeasonalShelf(shelfId)).toBe(true);
    expect(await getShelf(shelfId)).toBeNull();
    expect(await prisma.curatedShelfItem.count({ where: { shelfId } })).toBe(0);
    expect(await prisma.book.findUnique({ where: { id: book.id } })).not.toBeNull();
    expect(await deleteSeasonalShelf(shelfId)).toBe(false);
  });

  it("lists this season's shelves first, then the rest by name", async () => {
    await makeShelf(`${PREFIX} Zzz summer`, null);
    await makeShelf(`${PREFIX} Aaa any time`, null);
    const winterId = await makeShelf(`${PREFIX} Snowed in`, "WINTER");
    const book = await makeBook(`${PREFIX} The Bear and the Nightingale`);
    await addToShelf(winterId, "book", book.id);

    const shelves = (await listSeasonalShelves(new Date("2026-12-27T18:00:00Z"))).filter((s) =>
      s.name.startsWith(PREFIX),
    );
    expect(shelves.map((s) => [s.name.replace(`${PREFIX} `, ""), s.inSeason, s.itemCount])).toEqual([
      ["Snowed in", true, 1],
      ["Aaa any time", false, 0],
      ["Zzz summer", false, 0],
    ]);
  });
});

describe("the short list", () => {
  it("can't be renamed or deleted", async () => {
    await getShelf(SHORT_LIST_ID);
    expect(await updateSeasonalShelf(SHORT_LIST_ID, { name: "Nope", description: null, season: null })).toBe(false);
    expect(await deleteSeasonalShelf(SHORT_LIST_ID)).toBe(false);
    expect((await getShelf(SHORT_LIST_ID))?.kind).toBe("SHORT_LIST");
  });

  it(`holds at most ${SHORT_LIST_LIMIT} books`, async () => {
    // Start from an empty short list, as tests share it.
    await prisma.curatedShelfItem.deleteMany({ where: { shelfId: SHORT_LIST_ID } });
    const rows = await Promise.all(
      Array.from({ length: SHORT_LIST_LIMIT + 1 }, (_, i) =>
        prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Next ${i}` } }),
      ),
    );
    for (const row of rows.slice(0, SHORT_LIST_LIMIT)) {
      expect(await addToShelf(SHORT_LIST_ID, "tbr", row.id)).toEqual({ ok: true });
    }
    expect(await addToShelf(SHORT_LIST_ID, "tbr", rows[SHORT_LIST_LIMIT].id)).toEqual({ error: "short-list-full" });

    // Taking one off makes room again.
    const shelf = await getShelf(SHORT_LIST_ID);
    await removeShelfItem(shelf!.items[0].id);
    expect(await addToShelf(SHORT_LIST_ID, "tbr", rows[SHORT_LIST_LIMIT].id)).toEqual({ ok: true });
  });

  it("marks a finished book so it can come off", async () => {
    await prisma.curatedShelfItem.deleteMany({ where: { shelfId: SHORT_LIST_ID } });
    const book = await makeBook(`${PREFIX} Finished One`, "READ");
    await addToShelf(SHORT_LIST_ID, "book", book.id);
    const shelf = await getShelf(SHORT_LIST_ID);
    expect(shelf?.items[0].finished).toBe(true);
  });
});

describe("one catalog book, one place", () => {
  it("counts a reading tracker entry linked to a catalog book as that book", async () => {
    const shelfId = await makeShelf();
    const book = await makeBook(`${PREFIX} Piranesi`);
    const entry = await prisma.readingEntry.create({ data: { title: `${PREFIX} Piranesi`, bookId: book.id } });

    expect(await addToShelf(shelfId, "book", book.id)).toEqual({ ok: true });
    expect(await addToShelf(shelfId, "reading", entry.id)).toEqual({ error: "duplicate" });

    const other = await makeShelf(`${PREFIX} Other way round`);
    expect(await addToShelf(other, "reading", entry.id)).toEqual({ ok: true });
    expect(await addToShelf(other, "book", book.id)).toEqual({ error: "duplicate" });

    const results = await searchShelfCandidates(shelfId, `${PREFIX} Piranesi`);
    expect(results.books.map((r) => r.alreadyOnShelf)).toEqual([true]);
    expect(results.reading.map((r) => r.alreadyOnShelf)).toEqual([true]);
  });

  it("links an owned TBR book to a catalog search, since the TBR page lists only unowned ones", async () => {
    const shelfId = await makeShelf();
    const owned = await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Owned One`, owned: true } });
    await addToShelf(shelfId, "tbr", owned.id);
    expect((await getShelf(shelfId))!.items[0].href).toBe(`/?q=${encodeURIComponent(`${PREFIX} Owned One`)}`);
  });
});

describe("searchShelfCandidates", () => {
  it("finds matches in all three places and marks the ones already on the shelf", async () => {
    const shelfId = await makeShelf();
    const book = await makeBook(`${PREFIX} Wintersong Catalog`);
    await prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Wintersong TBR`, owned: true } });
    await prisma.readingEntry.create({ data: { title: `${PREFIX} Other`, author: "Wintersong Author" } });
    await addToShelf(shelfId, "book", book.id);

    const results = await searchShelfCandidates(shelfId, "wintersong");
    expect(results.books.map((r) => [r.title, r.alreadyOnShelf])).toEqual([[`${PREFIX} Wintersong Catalog`, true]]);
    expect(results.tbr.map((r) => [r.title, r.owned, r.alreadyOnShelf])).toEqual([
      [`${PREFIX} Wintersong TBR`, true, false],
    ]);
    expect(results.reading.map((r) => r.title)).toEqual([`${PREFIX} Other`]);
  });

  it("returns nothing for an empty search", async () => {
    const shelfId = await makeShelf();
    expect(await searchShelfCandidates(shelfId, "  ")).toEqual({ books: [], tbr: [], reading: [] });
  });
});

describe("shelves and concurrent changes", () => {
  it("lets only one of two Adds at once fill the short list's last place", async () => {
    await prisma.curatedShelfItem.deleteMany({ where: { shelfId: SHORT_LIST_ID } });
    const rows = await Promise.all(
      Array.from({ length: SHORT_LIST_LIMIT + 1 }, (_, i) =>
        prisma.goodreadsTbrItem.create({ data: { title: `${PREFIX} Race ${i}` } }),
      ),
    );
    for (const row of rows.slice(0, SHORT_LIST_LIMIT - 1)) await addToShelf(SHORT_LIST_ID, "tbr", row.id);
    const results = await Promise.all([
      addToShelf(SHORT_LIST_ID, "tbr", rows[SHORT_LIST_LIMIT - 1].id),
      addToShelf(SHORT_LIST_ID, "tbr", rows[SHORT_LIST_LIMIT].id),
    ]);
    expect(results.filter((r) => "ok" in r)).toHaveLength(1);
    expect(results.filter((r) => "error" in r && r.error === "short-list-full")).toHaveLength(1);
    const positions = (
      await prisma.curatedShelfItem.findMany({ where: { shelfId: SHORT_LIST_ID }, select: { position: true } })
    ).map((i) => i.position);
    expect(positions).toHaveLength(SHORT_LIST_LIMIT);
    expect(new Set(positions).size).toBe(SHORT_LIST_LIMIT);
  });

  it("keeps every position distinct when two Moves overlap", async () => {
    const shelfId = await makeShelf();
    const books = await Promise.all(["A", "B", "C"].map((t) => makeBook(`${PREFIX} ${t}`)));
    for (const book of books) await addToShelf(shelfId, "book", book.id);
    const items = (await getShelf(shelfId))!.items;
    await Promise.all([moveShelfItem(items[0].id, "down"), moveShelfItem(items[2].id, "up")]);
    const positions = (
      await prisma.curatedShelfItem.findMany({ where: { shelfId }, select: { position: true } })
    ).map((i) => i.position);
    expect(new Set(positions).size).toBe(3);
  });
});

describe("merging duplicate catalog books", () => {
  it("keeps the place nearest the top when only merged-away books were on a shelf", async () => {
    const shelfId = await makeShelf(`${PREFIX} Merge both`);
    const keep = await makeBook(`${PREFIX} Frankenstein`);
    const first = await makeBook(`${PREFIX} Frankenstein (1818)`);
    const other = await makeBook(`${PREFIX} Carmilla`);
    const second = await makeBook(`${PREFIX} Frankenstein (Norton)`);
    for (const book of [first, other, second]) await addToShelf(shelfId, "book", book.id);

    expect(await mergeBooksData(keep.id, [first.id, second.id])).toEqual({ ok: true });

    const items = (await getShelf(shelfId))!.items;
    expect(items.map((i) => i.href)).toEqual([`/books/${keep.id}`, `/books/${other.id}`]);
  });

  it("moves shelf places to the kept book and keeps one per shelf", async () => {
    const spooky = await makeShelf(`${PREFIX} Merge spooky`);
    const winter = await makeShelf(`${PREFIX} Merge winter`, "WINTER");
    const keep = await makeBook(`${PREFIX} Dracula`);
    const merge = await makeBook(`${PREFIX} Dracula (Penguin)`);
    await addToShelf(spooky, "book", keep.id);
    await addToShelf(spooky, "book", merge.id);
    await addToShelf(winter, "book", merge.id);

    await mergeBooksData(keep.id, [merge.id]);

    const spookyItems = (await getShelf(spooky))!.items;
    expect(spookyItems.map((i) => [i.source, i.href])).toEqual([["book", `/books/${keep.id}`]]);
    const winterItems = (await getShelf(winter))!.items;
    expect(winterItems.map((i) => [i.source, i.href])).toEqual([["book", `/books/${keep.id}`]]);
  });
});
