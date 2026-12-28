import { describe, it, expect, beforeEach, afterEach } from "vitest";
import fs from "fs";
import path from "path";
import { prisma } from "@/lib/prisma";
import {
  isbnReviewReasons,
  placeBookIsbn,
  printCopyLookupIsbn,
  printIsbnClash,
  refreshIsbnReview,
  type BookWithCopyIsbns,
} from "@/lib/isbnReview";
import { addCopyData, updateCopyData } from "@/lib/copies";
import { createBookWithCopyData } from "@/lib/books";
import { isbnForms, isbnKey } from "@/lib/isbn";
import { copyIsbnRows, moveBookIsbnToCopy } from "@/lib/copyIsbns";
import { parseIsbnImportText, runIsbnImport } from "@/lib/isbnImport";

const PREFIX = "Test Isbn Review";
// Backman's Beartown: the audiobook's ISBN, and the hardcover's.
const AUDIO = "9781508211457";
const HARDCOVER = "9781501160769";

function book(partial: Partial<BookWithCopyIsbns>): BookWithCopyIsbns {
  return { isbn: null, copies: [], ebookCopies: [], audiobookCopies: [], ...partial };
}

describe("placeBookIsbn", () => {
  it("moves the book-level ISBN onto the one blank print copy when every ebook and audiobook copy has its own", () => {
    const b = book({
      isbn: HARDCOVER,
      copies: [{ id: "p1", isbn: null }],
      audiobookCopies: [{ id: "a1", isbn: AUDIO }],
    });
    expect(placeBookIsbn(b)).toEqual({ id: "p1", isbn: null });
  });

  it("leaves it when it's already on a copy, or it isn't clear which copy it describes", () => {
    // Already the audiobook's.
    expect(
      placeBookIsbn(book({ isbn: AUDIO, copies: [{ id: "p1", isbn: null }], audiobookCopies: [{ id: "a1", isbn: AUDIO }] })),
    ).toBeNull();
    // Two blank print copies.
    expect(
      placeBookIsbn(book({ isbn: HARDCOVER, copies: [{ id: "p1", isbn: null }, { id: "p2", isbn: null }] })),
    ).toBeNull();
    // The audiobook has no ISBN yet, so the book-level one may be its.
    expect(
      placeBookIsbn(book({ isbn: AUDIO, copies: [{ id: "p1", isbn: null }], audiobookCopies: [{ id: "a1", isbn: null }] })),
    ).toBeNull();
    // Only an audiobook copy is blank: never given a book-level ISBN.
    expect(placeBookIsbn(book({ isbn: AUDIO, audiobookCopies: [{ id: "a1", isbn: null }] }))).toBeNull();
    expect(placeBookIsbn(book({ isbn: null, copies: [{ id: "p1", isbn: null }] }))).toBeNull();
  });
});

describe("isbnReviewReasons", () => {
  it("flags a book-level ISBN on no copy, and print copies carrying an audiobook's or ebook's ISBN", () => {
    expect(isbnReviewReasons(book({ isbn: HARDCOVER, copies: [{ id: "p1", isbn: null }] }))).toEqual(["unplaced"]);
    expect(
      isbnReviewReasons(
        book({
          isbn: AUDIO,
          copies: [{ id: "p1", isbn: AUDIO }],
          ebookCopies: [{ id: "e1", isbn: AUDIO }],
          audiobookCopies: [{ id: "a1", isbn: AUDIO }],
        }),
      ),
    ).toEqual(["print_has_audiobook_isbn", "print_has_ebook_isbn"]);
  });

  it("finds nothing to look at when each copy has its own format's ISBN", () => {
    expect(
      isbnReviewReasons(
        book({ isbn: AUDIO, copies: [{ id: "p1", isbn: HARDCOVER }], audiobookCopies: [{ id: "a1", isbn: AUDIO }] }),
      ),
    ).toEqual([]);
    // A book with no copies has nowhere to put its ISBN, so it isn't flagged.
    expect(isbnReviewReasons(book({ isbn: HARDCOVER }))).toEqual([]);
  });
});

describe("ISBN-10 and ISBN-13 forms", () => {
  it("treats an ISBN-10 as the ISBN-13 it stands for", () => {
    expect(isbnKey("1508211450")).toBe(AUDIO);
    expect(isbnKey("0-00-000022-1")).toBe("9780000000224");
    expect(isbnKey(AUDIO)).toBe(AUDIO);
    expect(isbnForms(AUDIO)).toEqual([AUDIO, "1508211450"]);
    expect(isbnForms("1508211450")).toEqual(["1508211450", AUDIO]);
    expect(isbnForms("9790000000001")).toEqual(["9790000000001"]);
    expect(isbnForms("9780306406157")).toEqual(["9780306406157", "0306406152"]);
    expect(isbnForms("080442957x")).toEqual(["080442957X", "9780804429573"]);
    expect(isbnForms("9780804429573")).toEqual(["9780804429573", "080442957X"]);
  });

  it("flags and refuses an audiobook ISBN-10 on a print copy as its ISBN-13", () => {
    expect(
      isbnReviewReasons(book({ copies: [{ id: "p1", isbn: AUDIO }], audiobookCopies: [{ id: "a1", isbn: "1508211450" }] })),
    ).toEqual(["print_has_audiobook_isbn"]);
    expect(printIsbnClash(AUDIO, { ebookIsbns: [], audiobookIsbns: ["1508211450"] })).toMatch(/audiobook ISBN/);
    expect(
      placeBookIsbn(book({ isbn: "1508211450", copies: [{ id: "p1", isbn: null }], audiobookCopies: [{ id: "a1", isbn: AUDIO }] })),
    ).toBeNull();
  });
});

describe("printIsbnClash and printCopyLookupIsbn", () => {
  it("refuses a print ISBN that is the book's audiobook or ebook ISBN", () => {
    expect(printIsbnClash(AUDIO, { ebookIsbns: [], audiobookIsbns: [AUDIO] })).toMatch(/audiobook ISBN/);
    expect(printIsbnClash(AUDIO, { ebookIsbns: [AUDIO], audiobookIsbns: [null] })).toMatch(/ebook ISBN/);
    expect(printIsbnClash(HARDCOVER, { ebookIsbns: [], audiobookIsbns: [AUDIO] })).toBeNull();
  });

  it("starts a print copy's cover search from its own ISBN, never an audiobook's", () => {
    const b = { isbn: AUDIO, ebookCopies: [], audiobookCopies: [{ isbn: AUDIO }] };
    expect(printCopyLookupIsbn(HARDCOVER, b)).toBe(HARDCOVER);
    expect(printCopyLookupIsbn(null, b)).toBeNull();
    expect(printCopyLookupIsbn(AUDIO, { ...b, isbn: HARDCOVER })).toBe(HARDCOVER);
  });
});

describe("copyIsbnRows", () => {
  it("writes one row per print copy with the book's other ISBNs and the review reasons", () => {
    const rows = copyIsbnRows([
      {
        id: "b1",
        title: "Beartown",
        author: "Fredrik Backman",
        isbn: AUDIO,
        isbnReview: ["print_has_audiobook_isbn", "not-a-reason"],
        copies: [{ id: "p1", isbn: AUDIO, format: "HARDCOVER", publisher: "Atria", publishYear: 2017 }],
        ebookCopies: [],
        audiobookCopies: [{ isbn: AUDIO }, { isbn: AUDIO }],
      },
    ]);
    expect(rows).toEqual([
      ["p1", "Beartown", "Fredrik Backman", "Hardcover", "Atria", 2017, AUDIO, AUDIO, "", AUDIO, "print_has_audiobook_isbn"],
    ]);
  });
});

describe("with the database", () => {
  async function cleanUp() {
    const where = { book: { title: { startsWith: PREFIX } } };
    await prisma.physicalCopy.deleteMany({ where });
    await prisma.ebookCopy.deleteMany({ where });
    await prisma.audiobookCopy.deleteMany({ where });
    await prisma.book.deleteMany({ where: { title: { startsWith: PREFIX } } });
  }
  beforeEach(cleanUp);
  afterEach(cleanUp);

  // The shelf case from issue #137: a hardcover whose print copy was given
  // the audiobook's ISBN.
  async function beartown(suffix = "Beartown", printIsbn: string | null = AUDIO, audio = AUDIO) {
    return prisma.book.create({
      data: {
        title: `${PREFIX} ${suffix}`,
        isbn: audio,
        copies: { create: { format: "HARDCOVER", isbn: printIsbn } },
        audiobookCopies: { create: { absItemId: `test-isbn-review-${suffix}`, isbn: audio } },
      },
      include: { copies: true },
    });
  }

  it("refreshIsbnReview saves each book's reasons and clears them once fixed", async () => {
    const b = await beartown();
    await refreshIsbnReview();
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).isbnReview).toEqual([
      "print_has_audiobook_isbn",
    ]);

    await prisma.physicalCopy.update({ where: { id: b.copies[0].id }, data: { isbn: HARDCOVER } });
    await refreshIsbnReview();
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).isbnReview).toEqual([]);
  });

  it("refuses the audiobook's ISBN on a print copy, added or edited, but saves other fields", async () => {
    const b = await beartown("Edit", null);
    expect(
      await addCopyData(b.id, { format: "PAPERBACK", publisher: "", publishYear: "", specialNotes: "", isbn: AUDIO }),
    ).toEqual({ error: expect.stringMatching(/audiobook ISBN/) });

    const copy = b.copies[0];
    const fields = {
      format: "HARDCOVER",
      publisher: "Atria",
      publishYear: "",
      specialNotes: "",
      selectedCoverDataUrl: "",
      selectedCoverSource: undefined,
    };
    expect(await updateCopyData(copy.id, { ...fields, isbn: AUDIO })).toEqual({
      error: expect.stringMatching(/audiobook ISBN/),
    });
    expect(await updateCopyData(copy.id, { ...fields, isbn: HARDCOVER })).toEqual({ ok: true });

    // Nor through the add-book form or a scan that finds the book by it.
    expect(
      await createBookWithCopyData({
        title: "",
        author: "",
        isbn: AUDIO,
        format: "PAPERBACK",
        publisher: "",
        publishYear: "",
        specialNotes: "",
      }),
    ).toEqual({ error: expect.stringMatching(/audiobook ISBN/) });
    expect(await prisma.physicalCopy.count({ where: { bookId: b.id } })).toBe(1);

    // A copy already carrying it can still have its other fields saved.
    const stuck = await beartown("Stuck");
    expect(await updateCopyData(stuck.copies[0].id, { ...fields, isbn: AUDIO })).toEqual({ ok: true });
  });

  it("the ISBN upload replaces a wrong print ISBN and refuses the audiobook's", async () => {
    const b = await beartown("Upload");
    const otherAudio = "9780000000217";
    const other = await beartown("Upload Other", null, otherAudio);
    const parsed = parseIsbnImportText(
      `id,title,isbn\n${b.copies[0].id},Beartown,${HARDCOVER}\n${other.copies[0].id},Us Against You,${otherAudio}\n`,
    );
    if ("error" in parsed) throw new Error(parsed.error);

    const report = await runIsbnImport("catalog", parsed, { commit: true, onlyEmpty: false });

    expect(report.changed).toEqual([
      expect.objectContaining({ id: b.copies[0].id, before: AUDIO, isbn: HARDCOVER }),
    ]);
    expect(report.errors).toEqual([{ line: 3, id: other.copies[0].id, error: expect.stringMatching(/audiobook ISBN/) }]);
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).isbnReview).toEqual([]);
    expect((await prisma.book.findUniqueOrThrow({ where: { id: b.id } })).isbn).toBe(AUDIO);
  });

  it("moveBookIsbnToCopy copies the book-level ISBN onto a blank print copy, never an audiobook's", async () => {
    const b = await prisma.book.create({
      data: {
        title: `${PREFIX} Move`,
        isbn: HARDCOVER,
        copies: { create: [{ format: "HARDCOVER" }, { format: "PAPERBACK" }] },
      },
      include: { copies: true },
    });
    expect(await moveBookIsbnToCopy(b.id, b.copies[1].id)).toEqual({ ok: true });
    const after = await prisma.book.findUniqueOrThrow({ where: { id: b.id }, include: { copies: true } });
    expect(after.isbn).toBe(HARDCOVER);
    expect(after.copies.find((c) => c.id === b.copies[1].id)?.isbn).toBe(HARDCOVER);
    expect(after.isbnReview).toEqual([]);
    expect(await moveBookIsbnToCopy(b.id, b.copies[1].id)).toEqual({ error: expect.any(String) });

    const audio = await beartown("Move Audio", null);
    expect(await moveBookIsbnToCopy(audio.id, audio.copies[0].id)).toEqual({
      error: expect.stringMatching(/audiobook ISBN/),
    });
  });

  it("the migration's SQL moves and flags exactly as placeBookIsbn and isbnReviewReasons do", async () => {
    const placeable = await prisma.book.create({
      data: {
        title: `${PREFIX} Sql Placeable`,
        isbn: HARDCOVER,
        copies: { create: { format: "HARDCOVER" } },
        audiobookCopies: { create: { absItemId: "test-isbn-review-sql-1", isbn: AUDIO } },
      },
    });
    const unclear = await prisma.book.create({
      data: {
        title: `${PREFIX} Sql Unclear`,
        isbn: "9780000000200",
        copies: { create: [{ format: "HARDCOVER" }, { format: "PAPERBACK" }] },
      },
    });
    const shared = await beartown("Sql Shared");
    // The audiobook stored as an ISBN-10, the print copy as its ISBN-13.
    const sharedTen = await prisma.book.create({
      data: {
        title: `${PREFIX} Sql Shared Ten`,
        copies: { create: { format: "HARDCOVER", isbn: "9780000000224" } },
        audiobookCopies: { create: { absItemId: "test-isbn-review-sql-ten", isbn: "0000000221" } },
      },
    });
    const sql = fs.readFileSync(
      path.resolve(__dirname, "../../prisma/migrations/20261227170000_copy_isbns/migration.sql"),
      "utf8",
    );
    const statements = sql
      .split("\n")
      .filter((line) => !line.trim().startsWith("--"))
      .join("\n")
      .split(/;\s*\n/)
      .map((s) => s.trim())
      .filter((s) => s && !s.startsWith("ALTER TABLE"));
    expect(statements).toHaveLength(4);
    await prisma.$executeRawUnsafe('DROP FUNCTION IF EXISTS "isbn137_key"(TEXT)');
    for (const statement of statements) await prisma.$executeRawUnsafe(statement);

    const load = (id: string) =>
      prisma.book.findUniqueOrThrow({
        where: { id },
        select: {
          isbn: true,
          isbnReview: true,
          copies: { select: { id: true, isbn: true } },
          ebookCopies: { select: { id: true, isbn: true } },
          audiobookCopies: { select: { id: true, isbn: true } },
        },
      });
    const placed = await load(placeable.id);
    expect(placed.copies.map((c) => c.isbn)).toEqual([HARDCOVER]);
    expect(placed.isbn).toBe(HARDCOVER);
    const left = await load(unclear.id);
    expect(left.copies.map((c) => c.isbn)).toEqual([null, null]);
    for (const id of [placeable.id, unclear.id, shared.id, sharedTen.id]) {
      const b = await load(id);
      expect(b.isbnReview).toEqual(isbnReviewReasons(b));
    }
    expect(left.isbnReview).toEqual(["unplaced"]);
    expect((await load(shared.id)).isbnReview).toEqual(["print_has_audiobook_isbn"]);
    expect((await load(sharedTen.id)).isbnReview).toEqual(["print_has_audiobook_isbn"]);
  });
});
