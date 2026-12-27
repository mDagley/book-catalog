import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import Anthropic from "@anthropic-ai/sdk";
import { prisma } from "@/lib/prisma";
import type { BookSuggestion } from "@/lib/bookLookup";
import { sameShelfTitle } from "@/lib/nameMatch";
import {
  isPhotoReadingEnabled,
  matchShelfCandidates,
  authorsMatch,
  countTypedBooks,
  parseShelfItems,
  sameFullTitle,
  parseTypedList,
  parseVisionReply,
  readShelfPhoto,
  ShelfScanError,
  sniffImageType,
  SHELF_SCAN_MAX_BOOKS,
  type VisionClient,
} from "@/lib/shelfScan";

function suggestion(title: string, author: string | null): BookSuggestion {
  return {
    source: "openlibrary",
    workId: "OL1W",
    title,
    author,
    firstPublishYear: 2020,
    coverUrl: null,
    editionCount: 1,
    edition: null,
    genre: null,
  };
}

describe("parseTypedList", () => {
  it("splits title and author and skips blanks and bullets", () => {
    expect(
      parseTypedList("Project Hail Mary by Andy Weir\n\n- Circe - Madeline Miller\n2. The Seep\nBeloved / Toni Morrison"),
    ).toEqual([
      { title: "Project Hail Mary", author: "Andy Weir", confidence: "high" },
      { title: "Circe", author: "Madeline Miller", confidence: "high" },
      { title: "The Seep", author: "", confidence: "high" },
      { title: "Beloved", author: "Toni Morrison", confidence: "high" },
    ]);
  });

  it("splits at the last dash, and keeps a quoted title whole", () => {
    expect(parseTypedList("Death by Black Hole - Neil deGrasse Tyson\n\"One by One\"\n\"One by One\" by Ruth Ware")).toEqual([
      { title: "Death by Black Hole", author: "Neil deGrasse Tyson", confidence: "high" },
      { title: "One by One", author: "", confidence: "high" },
      { title: "One by One", author: "Ruth Ware", confidence: "high" },
    ]);
  });

  it("drops repeats and caps the list, counting what was left out", () => {
    expect(parseTypedList("Dune\ndune\nDune")).toHaveLength(1);
    expect(countTypedBooks("Dune\ndune\nDune")).toBe(1);
    const many = Array.from({ length: 30 }, (_, i) => `Book ${i}`).join("\n");
    expect(parseTypedList(many)).toHaveLength(SHELF_SCAN_MAX_BOOKS);
    expect(countTypedBooks(many)).toBe(30);
  });
});

describe("parseVisionReply", () => {
  it("reads the books list and keeps low confidence", () => {
    const reply = JSON.stringify({
      books: [
        { title: " Circe ", author: "Madeline Miller", confidence: "high" },
        { title: "The Name of the W", author: "", confidence: "low" },
        { title: "", author: "Nobody", confidence: "high" },
      ],
    });
    expect(parseVisionReply(reply)).toEqual([
      { title: "Circe", author: "Madeline Miller", confidence: "high" },
      { title: "The Name of the W", author: "", confidence: "low" },
    ]);
  });

  it("returns nothing for a malformed reply", () => {
    expect(parseVisionReply("not json")).toEqual([]);
    expect(parseVisionReply(JSON.stringify({ books: "x" }))).toEqual([]);
    expect(parseVisionReply("null")).toEqual([]);
  });
});

describe("sniffImageType", () => {
  it("knows photos by their first bytes", () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe("image/png");
    expect(sniffImageType(new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39]))).toBe("image/gif");
    expect(
      sniffImageType(new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50])),
    ).toBe("image/webp");
    expect(sniffImageType(new TextEncoder().encode("<html>"))).toBeNull();
  });
});

describe("isPhotoReadingEnabled", () => {
  const original = process.env.ANTHROPIC_API_KEY;
  afterEach(() => {
    if (original === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = original;
  });

  it("is on only when the key is set", () => {
    delete process.env.ANTHROPIC_API_KEY;
    expect(isPhotoReadingEnabled()).toBe(false);
    process.env.ANTHROPIC_API_KEY = "  ";
    expect(isPhotoReadingEnabled()).toBe(false);
    process.env.ANTHROPIC_API_KEY = "sk-test";
    expect(isPhotoReadingEnabled()).toBe(true);
  });
});

describe("readShelfPhoto", () => {
  function fakeClient(result: unknown): { client: VisionClient; create: ReturnType<typeof vi.fn> } {
    const create = vi.fn(async () => {
      if (result instanceof Error) throw result;
      return result;
    });
    return { client: { beta: { messages: { create } } } as unknown as VisionClient, create };
  }

  it("sends the photo with a JSON schema and returns the books", async () => {
    const { client, create } = fakeClient({
      stop_reason: "end_turn",
      content: [
        { type: "thinking", thinking: "" },
        { type: "text", text: JSON.stringify({ books: [{ title: "Circe", author: "Madeline Miller", confidence: "high" }] }) },
      ],
    });
    const books = await readShelfPhoto("AAAA", "image/jpeg", client);
    expect(books).toEqual([{ title: "Circe", author: "Madeline Miller", confidence: "high" }]);

    const params = create.mock.calls[0][0];
    expect(params.model).toBe("claude-opus-5-6");
    expect(params.fallbacks).toBe("default");
    expect(params.output_config.format.type).toBe("json_schema");
    expect(params.messages[0].content[0]).toEqual({
      type: "image",
      source: { type: "base64", media_type: "image/jpeg", data: "AAAA" },
    });
  });

  it("uses SHELF_SCAN_MODEL when set", async () => {
    process.env.SHELF_SCAN_MODEL = "claude-haiku-5-5";
    try {
      const { client, create } = fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: '{"books":[]}' }] });
      await readShelfPhoto("AAAA", "image/png", client);
      expect(create.mock.calls[0][0].model).toBe("claude-haiku-5-5");
    } finally {
      delete process.env.SHELF_SCAN_MODEL;
    }
  });

  it("turns a refusal or cut-off reply into a plain error", async () => {
    for (const stop_reason of ["refusal", "max_tokens", "schema_enforcement_failed"]) {
      const { client } = fakeClient({ stop_reason, content: [] });
      await expect(readShelfPhoto("AAAA", "image/jpeg", client)).rejects.toBeInstanceOf(ShelfScanError);
    }
  });

  it("turns an API failure into a plain error", async () => {
    const { client } = fakeClient(new Anthropic.APIConnectionError({ message: "down" }));
    await expect(readShelfPhoto("AAAA", "image/jpeg", client)).rejects.toThrow(/couldn't be reached/);
  });
});

describe("authorsMatch", () => {
  it("compares whole names in any script", () => {
    expect(authorsMatch("Madeline Miller", "madeline  miller")).toBe(true);
    expect(authorsMatch("M. Miller", "Madeline Miller")).toBe(true);
    expect(authorsMatch("Gabriel García Márquez", "Gabriel Garcia Marquez")).toBe(true);
    expect(authorsMatch("Ann Lee", "Joann Leech")).toBe(false);
    expect(authorsMatch("John Smith", "Jane Smith")).toBe(false);
    expect(authorsMatch("J. R. Smith", "John A. Smith")).toBe(false);
    expect(authorsMatch("J. Smith", "John Smith")).toBe(true);
    expect(authorsMatch("余华", "莫言")).toBe(false);
    expect(authorsMatch("余华", "余华")).toBe(true);
    expect(authorsMatch("", "Someone")).toBeNull();
  });
});

describe("sameFullTitle", () => {
  it("keeps subtitles and volumes but ignores case, punctuation and a leading article", () => {
    expect(sameFullTitle("The Seep", "seep")).toBe(true);
    expect(sameFullTitle("Mistborn: The Final Empire", "Mistborn - the final empire")).toBe(true);
    expect(sameFullTitle("Mistborn: The Final Empire", "Mistborn: The Well of Ascension")).toBe(false);
    expect(sameFullTitle("Saga, Vol. 1", "Saga, Vol. 2")).toBe(false);
    expect(sameFullTitle("Chronicle: 春", "Chronicle: 秋")).toBe(false);
    expect(sameFullTitle("दिन", "दान")).toBe(false);
    expect(sameFullTitle("Café Society", "cafe society")).toBe(true);
  });
});

describe("sameShelfTitle", () => {
  it("ignores only a numbered series note, and keeps different numbers apart", () => {
    expect(sameShelfTitle("Quiet Harbor (Harbor, #1)", "Quiet Harbor")).toBe(true);
    expect(sameShelfTitle("Saga (Saga, #1)", "Saga (Saga, #2)")).toBe(false);
    expect(sameShelfTitle("Hamlet (Annotated)", "Hamlet")).toBe(false);
    expect(sameShelfTitle("Gambit (Series A, #1)", "Gambit (Series B, #1)")).toBe(false);
  });
});

describe("matchShelfCandidates", () => {
  const TITLE = "Test Shelf Scan Owned Book";

  async function cleanup() {
    await prisma.book.deleteMany({ where: { title: { startsWith: "Test Shelf Scan" } } });
  }
  beforeEach(cleanup);
  afterEach(cleanup);

  it("adds suggestions and flags books already in the catalog", async () => {
    const owned = await prisma.book.create({ data: { title: TITLE, author: "Pat Writer" } });
    const search = vi.fn(async (query: string) =>
      query.startsWith(TITLE)
        ? [suggestion(TITLE, "Pat Writer"), suggestion("Other", null), suggestion("Third", null), suggestion("Fourth", null)]
        : query.startsWith("Fails")
          ? Promise.reject(new Error("offline"))
          : [],
    );

    const matches = await matchShelfCandidates(
      [
        { title: TITLE, author: "Pat Writer", confidence: "high" },
        { title: "Test Shelf Scan Unknown Zebra", author: "", confidence: "low" },
        { title: "Fails", author: "", confidence: "high" },
      ],
      search,
    );

    expect(matches[0].suggestions).toHaveLength(3);
    expect(matches[0].inCatalog?.bookId).toBe(owned.id);
    expect(matches[0].topIsSameBook).toBe(true);
    expect(matches[1].suggestions).toEqual([]);
    expect(matches[1].inCatalog).toBeNull();
    expect(matches[1].confidence).toBe("low");
    expect(matches[2].suggestions).toEqual([]);
  });

  it("doesn't flag a same-titled book by someone else", async () => {
    await prisma.book.create({ data: { title: TITLE, author: "Pat Writer" } });
    const matches = await matchShelfCandidates(
      [{ title: TITLE, author: "Someone Else", confidence: "high" }],
      async () => [suggestion(TITLE, "Someone Else")],
    );
    expect(matches[0].inCatalog).toBeNull();
  });

  it("won't treat another volume or another author as the same book", async () => {
    const volume = await matchShelfCandidates(
      [{ title: "Test Shelf Scan Mistborn: The Final Empire", author: "Brandon Sanderson", confidence: "high" }],
      async () => [suggestion("Test Shelf Scan Mistborn: The Well of Ascension", "Brandon Sanderson")],
    );
    expect(volume[0].topIsSameBook).toBe(false);
    const author = await matchShelfCandidates(
      [{ title: "Test Shelf Scan Home", author: "Toni Morrison", confidence: "high" }],
      async () => [suggestion("Test Shelf Scan Home", null)],
    );
    expect(author[0].topIsSameBook).toBe(false);
  });

  it("doesn't flag another volume of an owned series as already in the catalog", async () => {
    await prisma.book.create({ data: { title: "Test Shelf Scan Mistborn: The Final Empire", author: "Brandon Sanderson" } });
    const matches = await matchShelfCandidates(
      [{ title: "Test Shelf Scan Mistborn: The Well of Ascension", author: "Brandon Sanderson", confidence: "high" }],
      async () => [],
    );
    expect(matches[0].inCatalog).toBeNull();
  });

  it("doesn't flag a different title in another script as owned", async () => {
    await prisma.book.create({ data: { title: "三体", author: "刘慈欣" } });
    try {
      const matches = await matchShelfCandidates([{ title: "球状闪电", author: "刘慈欣", confidence: "high" }], async () => []);
      expect(matches[0].inCatalog).toBeNull();
    } finally {
      await prisma.book.deleteMany({ where: { title: "三体" } });
    }
  });

  it("marks a top result with another title as not the same book", async () => {
    const matches = await matchShelfCandidates(
      [{ title: "Test Shelf Scan Quiet Harbor", author: "", confidence: "high" }],
      async () => [suggestion("A Completely Different Novel", "Someone")],
    );
    expect(matches[0].topIsSameBook).toBe(false);
  });
});

describe("parseShelfItems", () => {
  it("rejects empty, malformed and oversized lists", () => {
    expect(parseShelfItems("")).toEqual({ error: "Nothing to add." });
    expect(parseShelfItems("[]")).toEqual({ error: "Tick at least one book to add." });
    const many = JSON.stringify(Array.from({ length: SHELF_SCAN_MAX_BOOKS + 1 }, () => ({ title: "x" })));
    expect(parseShelfItems(many)).toHaveProperty("error");
  });

  it("keeps only string fields and a true fromLookup", () => {
    expect(
      parseShelfItems(JSON.stringify([{ title: " Circe ", author: 5, format: "PAPERBACK", coverUrl: "", fromLookup: "yes" }])),
    ).toEqual([
      {
        title: "Circe",
        author: "",
        isbn: "",
        format: "PAPERBACK",
        publisher: "",
        publishYear: "",
        coverUrl: null,
        fromLookup: false,
      },
    ]);
  });
});
