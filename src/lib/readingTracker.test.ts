import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  authorsAgree,
  countReadingEntries,
  createReadingEntry,
  deleteReadingEntry,
  findCatalogMatches,
  linkReadingEntry,
  listCurrentlyReading,
  listReadingEntries,
  markReadingEntryFinished,
  parseReadingEntryInput,
  unlinkReadingEntry,
  updateReadingEntry,
  type ReadingEntryInput,
} from "@/lib/readingTracker";
import {
  parseReadingListParam,
  parseReadingViewParam,
  readingStatusTakesRating,
  READING_RATING_VALUES,
  readingRatingLabel,
  readingRatingStars,
} from "@/lib/readingTrackerFields";
import { mergeBooksData } from "@/lib/duplicates";
import { sureCatalogBook } from "@/lib/readingAutoLink";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures.
const PREFIX = "Reading Tracker Fixture";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  const books = await prisma.book.findMany({
    where: { title: { startsWith: PREFIX } },
    select: { id: true },
  });
  const bookIds = books.map((b) => b.id);
  await prisma.physicalCopy.deleteMany({ where: { bookId: { in: bookIds } } });
  await prisma.book.deleteMany({ where: { id: { in: bookIds } } });
  await prisma.duplicateGroup.deleteMany({ where: { books: { none: {} } } });
});

function input(overrides: Partial<ReadingEntryInput> = {}): ReadingEntryInput {
  return {
    title: `${PREFIX} Book`,
    author: "",
    status: "READ",
    rating: "",
    source: "",
    finishedOn: "",
    notes: "",
    ...overrides,
  };
}

// A catalog book with one owned copy, made directly so no add-book matching
// can fold two same-titled fixtures into one book.
async function catalogBook(title: string, author: string | null) {
  const book = await prisma.book.create({
    data: { title, author, copies: { create: { format: "PAPERBACK" } } },
    select: { id: true },
  });
  return book.id;
}

describe("parseReadingEntryInput", () => {
  it("accepts a library book with every field", () => {
    const parsed = parseReadingEntryInput(
      input({
        title: "  Part of Your World ",
        author: " Abby Jimenez ",
        status: "READ",
        rating: "4",
        source: "LIBRARY",
        finishedOn: "2026-03-14",
        notes: " Libby ",
      }),
    );
    expect(parsed).toEqual({
      title: "Part of Your World",
      author: "Abby Jimenez",
      status: "READ",
      rating: 4,
      source: "LIBRARY",
      finishedOn: new Date(Date.UTC(2026, 2, 14)),
      notes: "Libby",
    });
  });

  it("leaves optional fields empty", () => {
    expect(parseReadingEntryInput(input({ status: "TO_READ" }))).toMatchObject({
      author: null,
      rating: null,
      source: null,
      finishedOn: null,
      notes: null,
    });
  });

  it("accepts half-star ratings from 0.5 to 5", () => {
    expect(parseReadingEntryInput(input({ rating: "4.5" }))).toMatchObject({ rating: 4.5 });
    expect(parseReadingEntryInput(input({ rating: "0.5" }))).toMatchObject({ rating: 0.5 });
    expect(parseReadingEntryInput(input({ rating: "5" }))).toMatchObject({ rating: 5 });
  });

  it("rejects a missing title, unknown status, bad rating, source or date", () => {
    expect(parseReadingEntryInput(input({ title: " " }))).toEqual({ error: "Title is required" });
    expect(parseReadingEntryInput(input({ status: "ON_HOLD" }))).toEqual({ error: "Choose a status" });
    expect(parseReadingEntryInput(input({ rating: "6" }))).toHaveProperty("error");
    expect(parseReadingEntryInput(input({ rating: "2.25" }))).toHaveProperty("error");
    expect(parseReadingEntryInput(input({ rating: "0" }))).toHaveProperty("error");
    expect(parseReadingEntryInput(input({ rating: "five" }))).toHaveProperty("error");
    expect(parseReadingEntryInput(input({ source: "STOLEN" }))).toEqual({
      error: "Choose a source from the list",
    });
    expect(parseReadingEntryInput(input({ finishedOn: "2026-02-30" }))).toHaveProperty("error");
  });

  it("drops the rating of a To Read book, even one that wouldn't be valid", () => {
    expect(parseReadingEntryInput(input({ status: "TO_READ", rating: "4.5" }))).toMatchObject({
      status: "TO_READ",
      rating: null,
    });
    expect(parseReadingEntryInput(input({ status: "TO_READ", rating: "six" }))).toMatchObject({
      rating: null,
    });
    // Every other status keeps its rating.
    for (const status of ["READ", "READING", "DID_NOT_FINISH"]) {
      expect(parseReadingEntryInput(input({ status, rating: "3" }))).toMatchObject({ rating: 3 });
    }
  });
});

describe("readingStatusTakesRating", () => {
  it("is false only for To Read", () => {
    expect(readingStatusTakesRating("TO_READ")).toBe(false);
    expect(readingStatusTakesRating("READ")).toBe(true);
    expect(readingStatusTakesRating("READING")).toBe(true);
    expect(readingStatusTakesRating("DID_NOT_FINISH")).toBe(true);
  });
});

describe("parseReadingListParam", () => {
  it("adds the Needs rating view to the status views", () => {
    expect(parseReadingListParam("needs_rating")).toBe("NEEDS_RATING");
    expect(parseReadingListParam(["needs_rating", "read"])).toBe("NEEDS_RATING");
    expect(parseReadingListParam("read")).toBe("READ");
    expect(parseReadingListParam("on_hold")).toBeNull();
    expect(parseReadingListParam(undefined)).toBeNull();
    // The add form's start status never takes it: it isn't a status.
    expect(parseReadingViewParam("needs_rating")).toBeNull();
  });
});

describe("parseReadingViewParam", () => {
  it("maps each view param to its status and ignores anything else", () => {
    expect(parseReadingViewParam("reading")).toBe("READING");
    expect(parseReadingViewParam("did_not_finish")).toBe("DID_NOT_FINISH");
    expect(parseReadingViewParam(["read", "to_read"])).toBe("READ");
    expect(parseReadingViewParam("on_hold")).toBeNull();
    expect(parseReadingViewParam("toString")).toBeNull();
    expect(parseReadingViewParam(undefined)).toBeNull();
  });
});

describe("authorsAgree", () => {
  it("matches the same author written either way, and allows a missing author", () => {
    expect(authorsAgree("Abby Jimenez", "Jimenez, Abby")).toBe(true);
    expect(authorsAgree("Abby Jimenez", "Abby Jiménez")).toBe(true);
    expect(authorsAgree("Abby Jimenez", null)).toBe(true);
    expect(authorsAgree("Abby Jimenez", "Emily Henry")).toBe(false);
  });

  it("needs a whole name in common, not just a first name", () => {
    expect(authorsAgree("John Cheever", "John Updike")).toBe(false);
    expect(authorsAgree("Abby Jimenez", "Abby L. Jimenez")).toBe(true);
    expect(authorsAgree("Abby Jimenez", "Christina Lauren, Abby Jimenez")).toBe(true);
    expect(authorsAgree("Abby Jimenez", "Christina Lauren & Emily Henry")).toBe(false);
    expect(authorsAgree("Jimenez", "Abby Jimenez")).toBe(false);
  });
});

describe("reading entries", () => {
  it("creates, updates, lists, counts and deletes entries without touching the catalog", async () => {
    const booksBefore = await prisma.book.count();
    const created = await createReadingEntry(
      input({ title: `${PREFIX} Library Read`, source: "LIBRARY", rating: "5" }),
    );
    if ("error" in created) throw new Error(created.error);
    expect(await prisma.book.count()).toBe(booksBefore);

    const updated = await updateReadingEntry(
      created.id,
      input({ title: `${PREFIX} Library Read`, status: "DID_NOT_FINISH" }),
    );
    expect(updated).toEqual({ id: created.id, linked: false });

    const dnf = await listReadingEntries("DID_NOT_FINISH");
    expect(dnf.map((e) => e.id)).toContain(created.id);
    expect((await listReadingEntries("READ")).map((e) => e.id)).not.toContain(created.id);
    expect((await countReadingEntries()).DID_NOT_FINISH).toBeGreaterThanOrEqual(1);

    expect(await deleteReadingEntry(created.id)).toBe(true);
    expect(await deleteReadingEntry(created.id)).toBe(false);
    expect(await updateReadingEntry(created.id, input())).toHaveProperty("error");
  });

  it("lists read books newest finished first", async () => {
    const older = await createReadingEntry(input({ title: `${PREFIX} Older`, finishedOn: "2025-01-01" }));
    const newer = await createReadingEntry(input({ title: `${PREFIX} Newer`, finishedOn: "2026-01-01" }));
    if ("error" in older || "error" in newer) throw new Error("create failed");
    const ids = (await listReadingEntries("READ")).map((e) => e.id);
    expect(ids.indexOf(newer.id)).toBeLessThan(ids.indexOf(older.id));
  });

  it("lists and counts only unrated Read books as needing a rating", async () => {
    const make = async (title: string, status: string, rating: string, finishedOn = "") => {
      const made = await createReadingEntry(input({ title: `${PREFIX} ${title}`, status, rating, finishedOn }));
      if ("error" in made) throw new Error(made.error);
      return made.id;
    };
    const countBefore = (await countReadingEntries()).NEEDS_RATING;
    const unratedOld = await make("Unrated Old", "READ", "", "2024-01-01");
    const unratedNew = await make("Unrated New", "READ", "", "2026-01-01");
    const rated = await make("Rated", "READ", "4");
    const toRead = await make("To Read", "TO_READ", "");
    const reading = await make("Reading", "READING", "");
    const dnf = await make("Gave Up", "DID_NOT_FINISH", "");

    const ids = (await listReadingEntries("NEEDS_RATING")).map((e) => e.id);
    expect(ids).toContain(unratedOld);
    expect(ids).toContain(unratedNew);
    expect(ids.indexOf(unratedNew)).toBeLessThan(ids.indexOf(unratedOld));
    for (const id of [rated, toRead, reading, dnf]) expect(ids).not.toContain(id);
    expect((await countReadingEntries()).NEEDS_RATING).toBe(countBefore + 2);

    // Rating a book takes it off the list.
    await updateReadingEntry(unratedOld, input({ title: `${PREFIX} Unrated Old`, rating: "3.5" }));
    expect((await listReadingEntries("NEEDS_RATING")).map((e) => e.id)).not.toContain(unratedOld);
    expect((await countReadingEntries()).NEEDS_RATING).toBe(countBefore + 1);
  });

  it("clears the rating when a book is moved back to To Read", async () => {
    const made = await createReadingEntry(input({ title: `${PREFIX} Reread Later`, rating: "4" }));
    if ("error" in made) throw new Error(made.error);
    await updateReadingEntry(
      made.id,
      input({ title: `${PREFIX} Reread Later`, status: "TO_READ", rating: "4" }),
    );
    const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: made.id } });
    expect(entry).toMatchObject({ status: "TO_READ", rating: null });
  });

  it("finds matching catalog books, links and unlinks, and survives the book's deletion", async () => {
    const bookId = await catalogBook(`${PREFIX} Part of Your World`, "Abby Jimenez");
    await catalogBook(`${PREFIX} Part of Your World`, "Someone Else");
    const created = await createReadingEntry(
      input({ title: `${PREFIX} Part of Your World`, author: "Jimenez, Abby" }),
    );
    if ("error" in created) throw new Error(created.error);

    const matches = await findCatalogMatches({
      title: `${PREFIX} Part of Your World`,
      author: "Jimenez, Abby",
      bookId: null,
    });
    expect(matches.map((m) => m.id)).toEqual([bookId]);

    expect(await linkReadingEntry(created.id, bookId)).toBe(true);
    expect(await linkReadingEntry(created.id, "no-such-book")).toBe(false);
    const linked = await prisma.readingEntry.findUnique({ where: { id: created.id } });
    expect(linked?.bookId).toBe(bookId);

    // Linking never changes the catalog book's own read status or rating.
    const book = await prisma.book.findUnique({ where: { id: bookId } });
    expect(book?.readStatus).toBeNull();
    expect(book?.rating).toBeNull();

    expect(await unlinkReadingEntry(created.id)).toBe(true);
    expect(await unlinkReadingEntry(created.id)).toBe(false);

    await linkReadingEntry(created.id, bookId);
    await prisma.physicalCopy.deleteMany({ where: { bookId } });
    await prisma.book.delete({ where: { id: bookId } });
    const afterDelete = await prisma.readingEntry.findUnique({ where: { id: created.id } });
    expect(afterDelete).not.toBeNull();
    expect(afterDelete?.bookId).toBeNull();
  });

  it("keeps an entry linked when its book is merged into a duplicate", async () => {
    const keepId = await catalogBook(`${PREFIX} Merge Keep`, "Abby Jimenez");
    const mergeId = await catalogBook(`${PREFIX} Merge Keep (dup)`, "Abby Jimenez");
    const created = await createReadingEntry(input({ title: `${PREFIX} Merge Keep` }));
    if ("error" in created) throw new Error(created.error);
    await linkReadingEntry(created.id, mergeId);

    expect(await mergeBooksData(keepId, [mergeId])).toEqual({ ok: true });
    const entry = await prisma.readingEntry.findUnique({ where: { id: created.id } });
    expect(entry?.bookId).toBe(keepId);
  });
});

describe("half-star ratings", () => {
  it("offers every half step from 0.5 to 5", () => {
    expect(READING_RATING_VALUES).toEqual([0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4, 4.5, 5]);
  });

  it("draws a half star where the rating has one", () => {
    expect(readingRatingStars(4.5)).toBe("★★★★½");
    expect(readingRatingStars(4)).toBe("★★★★☆");
    expect(readingRatingStars(0.5)).toBe("½☆☆☆☆");
    expect(readingRatingStars(5)).toBe("★★★★★");
  });

  it("labels ratings in words", () => {
    expect(readingRatingLabel(1)).toBe("1 star");
    expect(readingRatingLabel(4.5)).toBe("4.5 stars");
  });

  it("stores and reads back a half-star rating", async () => {
    const created = await createReadingEntry(input({ title: `${PREFIX} Half Star`, rating: "4.5" }));
    if ("error" in created) throw new Error(created.error);
    const entry = await prisma.readingEntry.findUnique({ where: { id: created.id } });
    expect(entry?.rating).toBe(4.5);
  });
});

describe("linking a hand-added entry to its catalog book (#96)", () => {
  it("links a new entry when the catalog surely has the book", async () => {
    const bookId = await catalogBook(`${PREFIX} Bury Our Bones`, "Schwab, V. E.");
    const created = await createReadingEntry(
      input({ title: `${PREFIX} Bury Our Bones`, author: "V. E. Schwab", rating: "4.5" }),
      sureCatalogBook,
    );
    if ("error" in created) throw new Error(created.error);
    expect(created.linked).toBe(true);
    const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } });
    expect(entry.bookId).toBe(bookId);
    // The catalog book itself is untouched.
    const book = await prisma.book.findUniqueOrThrow({ where: { id: bookId } });
    expect(book.rating).toBeNull();
    expect(book.readStatus).toBeNull();
  });

  it("leaves it unlinked when only a similar title or a missing author matches", async () => {
    await catalogBook(`${PREFIX} Night Garden`, null);
    await catalogBook(`${PREFIX} Summer Nights: A Novel`, "Jane Doe");
    for (const values of [
      { title: `${PREFIX} Night Garden`, author: "Jane Doe" },
      { title: `${PREFIX} Summer Nights: A Story`, author: "Jane Doe" },
      { title: `${PREFIX} Summer Nights`, author: "John Roe" },
    ]) {
      const created = await createReadingEntry(input(values), sureCatalogBook);
      if ("error" in created) throw new Error(created.error);
      expect(created.linked).toBe(false);
      const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } });
      expect(entry.bookId).toBeNull();
    }
  });

  it("links an unlinked entry when its title is changed to a catalog book's, and never relinks one saved unchanged", async () => {
    const bookId = await catalogBook(`${PREFIX} Happy Place`, "Emily Henry");
    const created = await createReadingEntry(
      input({ title: `${PREFIX} Happy Plaec`, author: "Emily Henry" }),
      sureCatalogBook,
    );
    if ("error" in created) throw new Error(created.error);
    expect(created.linked).toBe(false);

    const fixed = await updateReadingEntry(
      created.id,
      input({ title: `${PREFIX} Happy Place`, author: "Emily Henry" }),
      sureCatalogBook,
    );
    expect(fixed).toEqual({ id: created.id, linked: true });
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } })).bookId).toBe(bookId);

    // Unlinked by hand, then saved again with the same title: stays unlinked.
    await unlinkReadingEntry(created.id);
    const saved = await updateReadingEntry(
      created.id,
      input({ title: `${PREFIX} Happy Place`, author: "Emily Henry", rating: "4" }),
      sureCatalogBook,
    );
    expect(saved).toEqual({ id: created.id, linked: false });
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } })).bookId).toBeNull();
  });

  it("keeps an existing link when the entry is renamed", async () => {
    const first = await catalogBook(`${PREFIX} Book Lovers`, "Emily Henry");
    await catalogBook(`${PREFIX} Funny Story`, "Emily Henry");
    const created = await createReadingEntry(
      input({ title: `${PREFIX} Book Lovers`, author: "Emily Henry" }),
      sureCatalogBook,
    );
    if ("error" in created) throw new Error(created.error);
    const renamed = await updateReadingEntry(
      created.id,
      input({ title: `${PREFIX} Funny Story`, author: "Emily Henry" }),
      sureCatalogBook,
    );
    expect(renamed).toEqual({ id: created.id, linked: false });
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } })).bookId).toBe(first);
  });

  it("links to the oldest record when the catalog holds the book twice", async () => {
    await catalogBook(`${PREFIX} Twin Title`, "Ann Author");
    const older = await catalogBook(`${PREFIX} Twin Title`, "Ann Author");
    await prisma.book.update({ where: { id: older }, data: { createdAt: new Date("2020-01-01") } });
    const match = await sureCatalogBook(`${PREFIX} Twin Title`, "Ann Author");
    expect(match?.id).toBe(older);
  });

  it("links to the oldest record even when a newer one matches by its subtitle", async () => {
    const older = await catalogBook(`${PREFIX} Beach Days`, "Ann Author");
    await prisma.book.update({ where: { id: older }, data: { createdAt: new Date("2020-01-01") } });
    await catalogBook(`${PREFIX} Beach Days: A Novel`, "Ann Author");
    const match = await sureCatalogBook(`${PREFIX} Beach Days: A Novel`, "Ann Author");
    expect(match?.id).toBe(older);
  });
});

describe("one-tap Finished (issue #178)", () => {
  it("marks a book Read, finished today in the given time zone, keeping its rating", async () => {
    const created = await createReadingEntry(input({ status: "READING", rating: "4" }));
    if ("error" in created) throw new Error(created.error);
    // 03:00 UTC on Jan 2 is still Jan 1 in Chicago.
    const at = new Date("2027-01-02T03:00:00Z");
    expect(await markReadingEntryFinished(created.id, "America/Chicago", at)).toBe("finished");
    const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } });
    expect(entry.status).toBe("READ");
    expect(entry.finishedOn?.toISOString().slice(0, 10)).toBe("2027-01-01");
    expect(entry.rating).toBe(4);
  });

  it("replaces an older finished date from an earlier read", async () => {
    const created = await createReadingEntry(input({ status: "READING", finishedOn: "2020-05-05" }));
    if ("error" in created) throw new Error(created.error);
    await markReadingEntryFinished(created.id, "UTC", new Date("2027-01-01T12:00:00Z"));
    const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } });
    expect(entry.finishedOn?.toISOString().slice(0, 10)).toBe("2027-01-01");
  });

  it("leaves a book that is already Read alone", async () => {
    const created = await createReadingEntry(input({ status: "READ", finishedOn: "2026-12-01" }));
    if ("error" in created) throw new Error(created.error);
    expect(await markReadingEntryFinished(created.id, "UTC")).toBe("already-read");
    const entry = await prisma.readingEntry.findUniqueOrThrow({ where: { id: created.id } });
    expect(entry.finishedOn?.toISOString().slice(0, 10)).toBe("2026-12-01");
  });

  it("falls back to the default zone for a bad time zone, and reports a missing entry", async () => {
    const created = await createReadingEntry(input({ status: "TO_READ" }));
    if ("error" in created) throw new Error(created.error);
    expect(await markReadingEntryFinished(created.id, "Not/AZone")).toBe("finished");
    expect(await markReadingEntryFinished("no-such-entry", "UTC")).toBe("not-found");
  });

  it("lists only Currently Reading books, with their latest progress", async () => {
    const reading = await createReadingEntry(input({ title: `${PREFIX} Reading Now`, status: "READING" }));
    const done = await createReadingEntry(input({ title: `${PREFIX} Done`, status: "READ" }));
    if ("error" in reading || "error" in done) throw new Error("fixture");
    const titles = (await listCurrentlyReading()).map((entry) => entry.title);
    expect(titles).toContain(`${PREFIX} Reading Now`);
    expect(titles).not.toContain(`${PREFIX} Done`);
  });
});
