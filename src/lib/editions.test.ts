import { describe, it, expect, vi, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { bookIsbns } from "@/lib/editions";
import { createBookWithCopyData } from "@/lib/books";
import { addCopyData, updateCopyData, deleteCopyData } from "@/lib/copies";
import { searchCatalog } from "@/lib/search";
import { findDuplicateBookGroups, mergeBooksData, getDuplicateGroups, refreshDuplicateGroupsCache } from "@/lib/duplicates";
import { syncAbsCache } from "@/lib/absSync";

// Every fixture title starts with this, so cleanup can find them all.
const PREFIX = "Test Editions";

const originalFetch = global.fetch;

afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  const where = { book: { title: { startsWith: PREFIX } } };
  await prisma.physicalCopy.deleteMany({ where });
  await prisma.ebookCopy.deleteMany({ where });
  await prisma.audiobookCopy.deleteMany({ where });
  await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.duplicateGroup.deleteMany({ where: { books: { none: {} } } });
});

const EMPTY_COPY = { format: "PAPERBACK", publisher: "", publishYear: "", specialNotes: "" };

async function addBook(title: string, author: string, isbn: string) {
  const result = await createBookWithCopyData({ title, author, isbn, ...EMPTY_COPY });
  if ("error" in result) throw new Error(result.error);
  return result.bookId;
}

describe("bookIsbns", () => {
  it("lists the main ISBN first, then each edition's, without repeats or blanks", () => {
    expect(
      bookIsbns({
        isbn: "1111111111111",
        copies: [{ isbn: "2222222222222" }, { isbn: null }, { isbn: "1111111111111" }],
        ebookCopies: [{ isbn: "3333333333333" }],
        audiobookCopies: [],
      }),
    ).toEqual(["1111111111111", "2222222222222", "3333333333333"]);
  });

  it("works for a book with no main ISBN", () => {
    expect(bookIsbns({ isbn: null, copies: [{ isbn: "2222222222222" }] })).toEqual(["2222222222222"]);
  });
});

describe("createBookWithCopyData with editions", () => {
  it("stores the ISBN on the new copy as well as on a new book", async () => {
    const bookId = await addBook(`${PREFIX} Stored On Copy`, "Ann Author", "978-0-7653-2635-5");

    const book = await prisma.book.findUniqueOrThrow({ where: { id: bookId }, include: { copies: true } });
    expect(book.isbn).toBe("9780765326355");
    expect(book.copies.map((c) => c.isbn)).toEqual(["9780765326355"]);
  });

  it("finds a book by a second edition's ISBN, not only its main ISBN", async () => {
    const bookId = await addBook(`${PREFIX} Second Edition Lookup`, "Ann Author", "9780000000011");
    const add = await addCopyData(bookId, { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "", isbn: "9780000000028" });
    expect("error" in add).toBe(false);

    // A rescan of the second edition, with no title, still lands on the book.
    const rescan = await createBookWithCopyData({ title: "", author: "", isbn: "9780000000028", ...EMPTY_COPY });
    expect(rescan).toEqual({ bookId });
    const copies = await prisma.physicalCopy.findMany({ where: { bookId }, orderBy: { createdAt: "asc" } });
    expect(copies.map((c) => c.isbn)).toEqual(["9780000000011", "9780000000028", "9780000000028"]);
  });

  it("saves the picked edition's ISBN on the new copy when a lookup pick joins an existing book", async () => {
    const first = await addBook(`${PREFIX} Same Work`, "Ann Author", "9780000000035");
    const second = await createBookWithCopyData({
      title: `${PREFIX} same work`,
      author: "ann author",
      isbn: "9780000000042",
      ...EMPTY_COPY,
      matchExistingTitle: true,
    });

    expect(second).toEqual({ bookId: first });
    const book = await prisma.book.findUniqueOrThrow({ where: { id: first }, include: { copies: { orderBy: { createdAt: "asc" } } } });
    // The book's main ISBN is untouched; the new edition keeps its own.
    expect(book.isbn).toBe("9780000000035");
    expect(book.copies.map((c) => c.isbn)).toEqual(["9780000000035", "9780000000042"]);
  });

  it("keeps a hand-typed same-title book separate, with its own ISBN", async () => {
    const first = await addBook(`${PREFIX} Hand Typed`, "Ann Author", "9780000000059");
    const second = await addBook(`${PREFIX} Hand Typed`, "Ann Author", "9780000000066");
    expect(second).not.toBe(first);
    const copies = await prisma.physicalCopy.findMany({ where: { bookId: second } });
    expect(copies.map((c) => c.isbn)).toEqual(["9780000000066"]);
  });
});

describe("copy ISBNs", () => {
  it("saves, changes and clears a copy's ISBN, and rejects one that isn't an ISBN", async () => {
    const bookId = await addBook(`${PREFIX} Copy Isbn Edits`, "", "");
    const added = await addCopyData(bookId, { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "", isbn: "0-439-65548-x" });
    if ("error" in added) throw new Error(added.error);
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: added.copyId } })).isbn).toBe("043965548X");

    const bad = await addCopyData(bookId, { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "", isbn: "12345" });
    expect(bad).toEqual({ error: expect.stringContaining("ISBN") });

    const fields = { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "", selectedCoverDataUrl: "", selectedCoverSource: undefined };
    expect(await updateCopyData(added.copyId, { ...fields, isbn: "9780000000073" })).toEqual({ ok: true });
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: added.copyId } })).isbn).toBe("9780000000073");

    // Not submitting the field leaves the ISBN alone.
    expect(await updateCopyData(added.copyId, fields)).toEqual({ ok: true });
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: added.copyId } })).isbn).toBe("9780000000073");

    expect(await updateCopyData(added.copyId, { ...fields, isbn: " " })).toEqual({ ok: true });
    expect((await prisma.physicalCopy.findUniqueOrThrow({ where: { id: added.copyId } })).isbn).toBeNull();
  });
});

describe("searchCatalog with editions", () => {
  it("finds a book by any edition's ISBN", async () => {
    const bookId = await addBook(`${PREFIX} Searchable`, "", "9780000000080");
    await addCopyData(bookId, { format: "HARDCOVER", publisher: "", publishYear: "", specialNotes: "", isbn: "9780000000097" });

    const results = await searchCatalog({ query: "978-0-00-000009-7" });
    expect(results.map((r) => r.bookId)).toContain(bookId);
  });
});

describe("duplicates with editions", () => {
  it("treats physical-only look-alikes as duplicates when they share any edition's ISBN", async () => {
    const a = await prisma.book.create({
      data: {
        title: `${PREFIX} Race Pair`,
        author: "Ann Author",
        isbn: "9780000000103",
        copies: { create: [{ format: "OTHER", isbn: "9780000000103" }, { format: "HARDCOVER", isbn: "9780000000110" }] },
      },
    });
    const b = await prisma.book.create({
      data: { title: `${PREFIX} Race Pair`, author: "Ann Author", isbn: "9780000000110", copies: { create: { format: "OTHER" } } },
    });

    const { groups } = await findDuplicateBookGroups();
    const group = groups.find((g) => g.books.some((book) => book.id === a.id));
    expect(group?.books.map((book) => book.id).sort()).toEqual([a.id, b.id].sort());
  });

  it("keeps physical-only look-alikes apart when their ISBNs share nothing", async () => {
    const a = await prisma.book.create({
      data: { title: `${PREFIX} Different Printings`, author: "Ann Author", isbn: "9780000000127", copies: { create: { format: "OTHER", isbn: "9780000000127" } } },
    });
    await prisma.book.create({
      data: { title: `${PREFIX} Different Printings`, author: "Ann Author", isbn: "9780000000134", copies: { create: { format: "OTHER", isbn: "9780000000134" } } },
    });

    const { groups } = await findDuplicateBookGroups();
    expect(groups.some((g) => g.books.some((book) => book.id === a.id))).toBe(false);
  });

  it("lists every edition's ISBN for each book in a stored group", async () => {
    const a = await prisma.book.create({
      data: { title: `${PREFIX} Listed Group`, isbn: "9780000000141", copies: { create: { format: "HARDCOVER", isbn: "9780000000158" } } },
    });
    await prisma.book.create({
      data: { title: `${PREFIX} Listed Group`, hasEbook: true, ebookCopies: { create: { absItemId: "editions-listed-group" } } },
    });

    await refreshDuplicateGroupsCache();
    const { groups } = await getDuplicateGroups();
    const listed = groups.flatMap((g) => g.books).find((book) => book.id === a.id);
    expect(listed?.isbns).toEqual(["9780000000141", "9780000000158"]);
  });

  it("updates the duplicate groups when deleting a copy removes the ISBN two books shared", async () => {
    const a = await prisma.book.create({
      data: {
        title: `${PREFIX} Delete Shared Isbn`,
        author: "Ann Author",
        isbn: "9780000000233",
        copies: { create: [{ format: "OTHER" }, { format: "HARDCOVER", isbn: "9780000000240" }] },
      },
      include: { copies: true },
    });
    await prisma.book.create({
      data: { title: `${PREFIX} Delete Shared Isbn`, author: "Ann Author", isbn: "9780000000240", copies: { create: { format: "OTHER" } } },
    });
    await refreshDuplicateGroupsCache();
    const grouped = async () =>
      (await getDuplicateGroups()).groups.some((g) => g.books.some((book) => book.id === a.id));
    expect(await grouped()).toBe(true);

    const sharedCopy = a.copies.find((c) => c.isbn === "9780000000240")!;
    expect(await deleteCopyData(sharedCopy.id)).toEqual({ bookId: a.id, bookDeleted: false });

    expect(await grouped()).toBe(false);
  });

  it("moves a merged-away book's main ISBN onto its own copies so it isn't lost", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep`, isbn: "9780000000165", copies: { create: { format: "HARDCOVER", isbn: "9780000000165" } } },
    });
    const gone = await prisma.book.create({
      data: {
        title: `${PREFIX} Merge Gone`,
        isbn: "9780000000172",
        copies: { create: [{ format: "PAPERBACK" }, { format: "OTHER", isbn: "9780000000189" }] },
      },
    });

    expect(await mergeBooksData(keep.id, [gone.id])).toEqual({ ok: true });

    const book = await prisma.book.findUniqueOrThrow({ where: { id: keep.id }, include: { copies: true } });
    expect(book.isbn).toBe("9780000000165");
    expect(book.copies.map((c) => c.isbn).sort()).toEqual(["9780000000165", "9780000000172", "9780000000189"]);
  });

  it("gives the kept book a merged-away book's main ISBN when no copy can take it and the kept book has none", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep No Isbn`, copies: { create: { format: "HARDCOVER" } } },
    });
    const gone = await prisma.book.create({
      data: { title: `${PREFIX} Merge Gone Full`, isbn: "9780000000271", copies: { create: { format: "OTHER", isbn: "9780000000288" } } },
    });

    expect(await mergeBooksData(keep.id, [gone.id])).toEqual({ ok: true });

    const book = await prisma.book.findUniqueOrThrow({ where: { id: keep.id }, include: { copies: true } });
    expect(book.isbn).toBe("9780000000271");
    expect(book.copies.map((c) => c.isbn).sort((a, b) => (a ?? "").localeCompare(b ?? ""))).toEqual([null, "9780000000288"]);
  });

  it("leaves the kept book's own main ISBN alone, and refuses a merge that would lose another (issue #137)", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep Has Isbn`, isbn: "9780000000295", copies: { create: { format: "HARDCOVER" } } },
    });
    const gone = await prisma.book.create({
      data: { title: `${PREFIX} Merge Gone Full Two`, isbn: "9780000000301", copies: { create: { format: "OTHER", isbn: "9780000000318" } } },
    });

    // The merged-away book's ISBN is on none of its copies and the kept book
    // has its own: nowhere to keep it, so nothing changes.
    expect(await mergeBooksData(keep.id, [gone.id])).toEqual({
      error: expect.stringMatching(/Merging would lose the ISBN of "Test Editions Merge Gone Full Two" \(9780000000301\)/),
    });
    expect(await prisma.book.count({ where: { id: gone.id } })).toBe(1);

    // Once its ISBN is on a copy (or cleared), the merge goes through.
    await prisma.book.update({ where: { id: gone.id }, data: { isbn: "9780000000318" } });
    expect(await mergeBooksData(keep.id, [gone.id])).toEqual({ ok: true });
    expect((await prisma.book.findUniqueOrThrow({ where: { id: keep.id } })).isbn).toBe("9780000000295");
  });

  it("doesn't refuse a merge when a later book can keep an ISBN an earlier one couldn't place", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep Order`, isbn: "9780000000363", copies: { create: { format: "HARDCOVER", isbn: "9780000000363" } } },
    });
    // Two blank print copies: not clear which takes it.
    const unclear = await prisma.book.create({
      data: {
        title: `${PREFIX} Merge Gone Order One`,
        isbn: "9780000000370",
        copies: { create: [{ format: "PAPERBACK" }, { format: "OTHER" }] },
      },
    });
    const clear = await prisma.book.create({
      data: { title: `${PREFIX} Merge Gone Order Two`, isbn: "9780000000370", copies: { create: { format: "MASS_MARKET" } } },
    });

    expect(await mergeBooksData(keep.id, [unclear.id, clear.id])).toEqual({ ok: true });
    const copies = await prisma.physicalCopy.findMany({ where: { bookId: keep.id } });
    expect(copies.filter((c) => c.isbn === "9780000000370")).toHaveLength(1);
  });

  it("keeps two merged-away books' shared ISBN on one copy only, and its ISBN-10 counts as the same ISBN", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep Shared`, isbn: "9780000000349", copies: { create: { format: "HARDCOVER", isbn: "9780000000349" } } },
    });
    const first = await prisma.book.create({
      data: {
        title: `${PREFIX} Merge Gone Shared One`,
        isbn: "9780000000354",
        copies: { create: { format: "PAPERBACK" } },
      },
    });
    const second = await prisma.book.create({
      data: {
        title: `${PREFIX} Merge Gone Shared Two`,
        isbn: "0000000353",
        copies: { create: { format: "MASS_MARKET" } },
        audiobookCopies: { create: { absItemId: "test-editions-merge-shared-audio" } },
      },
    });

    expect(await mergeBooksData(keep.id, [first.id, second.id])).toEqual({ ok: true });

    const book = await prisma.book.findUniqueOrThrow({ where: { id: keep.id }, include: { copies: true, audiobookCopies: true } });
    expect(book.copies.filter((c) => c.isbn === "9780000000354")).toHaveLength(1);
    expect(book.copies.filter((c) => c.isbn === "0000000353")).toHaveLength(0);
    expect(book.audiobookCopies.map((c) => c.isbn)).toEqual([null]);
  });

  // Issue #137: the old merge put the ISBN on every blank copy of every
  // format, which is how print copies ended up with audiobook ISBNs.
  it("never puts a merged-away book's ISBN on a print and an audiobook copy at once", async () => {
    const keep = await prisma.book.create({
      data: { title: `${PREFIX} Merge Keep Fmt`, copies: { create: { format: "HARDCOVER", isbn: "9780000000325" } } },
    });
    const gone = await prisma.book.create({
      data: {
        title: `${PREFIX} Merge Gone Fmt`,
        isbn: "9780000000332",
        copies: { create: { format: "PAPERBACK" } },
        audiobookCopies: { create: { absItemId: "test-editions-merge-fmt-audio" } },
      },
    });

    expect(await mergeBooksData(keep.id, [gone.id])).toEqual({ ok: true });

    const book = await prisma.book.findUniqueOrThrow({
      where: { id: keep.id },
      include: { copies: true, audiobookCopies: true },
    });
    // Not clear which copy it describes, so it stays a book-level ISBN,
    // listed for a look.
    expect(book.isbn).toBe("9780000000332");
    expect(book.copies.map((c) => c.isbn).sort((a, b) => (a ?? "").localeCompare(b ?? ""))).toEqual([null, "9780000000325"]);
    expect(book.audiobookCopies.map((c) => c.isbn)).toEqual([null]);
    expect(book.isbnReview).toEqual(["unplaced"]);
  });
});

function mockAbs(
  items: Array<{ id: string; title: string; isbn: string | null; narrator?: string }>,
  library: { id: string; name: string } = { id: "lib-e", name: "Panda Ebooks" },
): void {
  global.fetch = vi.fn(async (input: string | URL | Request) => {
    const url = String(input);
    if (url.endsWith("/api/libraries")) {
      return { ok: true, json: async () => ({ libraries: [library] }) } as Response;
    }
    if (url.includes(`/api/libraries/${library.id}/items`)) {
      const page = new URL(url).searchParams.get("page");
      const results =
        page === "0"
          ? items.map((i) => ({
              id: i.id,
              media: { metadata: { title: i.title, authorName: null, isbn: i.isbn, narratorName: i.narrator } },
            }))
          : [];
      return { ok: true, json: async () => ({ results, total: items.length }) } as Response;
    }
    // Cover fetches during backfill: no cover available.
    return { ok: false, status: 404, json: async () => ({}) } as Response;
  }) as typeof fetch;
}

describe("syncAbsCache with editions", () => {
  it("links an item to the book that already has its ISBN, and stores the ISBN on the new copy", async () => {
    const book = await prisma.book.create({
      data: { title: `${PREFIX} Abs Isbn Book`, copies: { create: { format: "HARDCOVER", isbn: "9780000000219" } } },
    });

    mockAbs([{ id: "editions-abs-1", title: "A Title That Matches Nothing Zzq", isbn: "9780000000219" }]);
    await syncAbsCache("https://abs.example.com", "token");

    const ebook = await prisma.ebookCopy.findUniqueOrThrow({ where: { absItemId: "editions-abs-1" } });
    expect(ebook.bookId).toBe(book.id);
    expect(ebook.isbn).toBe("9780000000219");
  });

  it("links a new item by an ISBN that a later, already-linked item fills in during the same sync", async () => {
    const book = await prisma.book.create({
      data: { title: `${PREFIX} Abs Order Book`, hasEbook: true, ebookCopies: { create: { absItemId: "editions-abs-3" } } },
    });

    mockAbs([
      { id: "editions-abs-4", title: "Another Title That Matches Nothing Zzq", isbn: "9780000000264" },
      { id: "editions-abs-3", title: `${PREFIX} Abs Order Book`, isbn: "9780000000264" },
    ]);
    await syncAbsCache("https://abs.example.com", "token");

    const ebook = await prisma.ebookCopy.findUniqueOrThrow({ where: { absItemId: "editions-abs-4" } });
    expect(ebook.bookId).toBe(book.id);
  });

  it("fills in the ISBN of a copy that was linked before copies had ISBNs", async () => {
    await prisma.book.create({
      data: {
        title: `${PREFIX} Abs Backfill Book`,
        hasEbook: true,
        ebookCopies: { create: { absItemId: "editions-abs-2" } },
      },
    });

    mockAbs([{ id: "editions-abs-2", title: `${PREFIX} Abs Backfill Book`, isbn: "9780000000226" }]);
    await syncAbsCache("https://abs.example.com", "token");

    const ebook = await prisma.ebookCopy.findUniqueOrThrow({ where: { absItemId: "editions-abs-2" } });
    expect(ebook.isbn).toBe("9780000000226");
  });

  it("stores an audiobook's narrators, and fills them in on one linked before narrators were kept", async () => {
    await prisma.book.create({
      data: {
        title: `${PREFIX} Abs Narrated Linked`,
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "editions-abs-5" } },
      },
    });

    mockAbs(
      [
        { id: "editions-abs-5", title: `${PREFIX} Abs Narrated Linked`, isbn: null, narrator: "Ray Porter" },
        { id: "editions-abs-6", title: `${PREFIX} Abs Narrated New`, isbn: null, narrator: " Kate Reading, Michael Kramer " },
      ],
      { id: "lib-a", name: "Panda Audiobooks" },
    );
    await syncAbsCache("https://abs.example.com", "token");

    const linked = await prisma.audiobookCopy.findUniqueOrThrow({ where: { absItemId: "editions-abs-5" } });
    const created = await prisma.audiobookCopy.findUniqueOrThrow({ where: { absItemId: "editions-abs-6" } });
    expect(linked.narrator).toBe("Ray Porter");
    expect(created.narrator).toBe("Kate Reading, Michael Kramer");
  });
});
