import { describe, it, expect } from "vitest";
import { describeLabelledIsbn, labelledBookIsbns } from "@/lib/editions";

describe("labelledBookIsbns", () => {
  it("labels each ISBN with the formats of the copies that carry it", () => {
    const result = labelledBookIsbns({
      isbn: "9780000000001",
      copies: [
        { isbn: "9780000000001", format: "HARDCOVER" },
        { isbn: "9780000000002", format: "PAPERBACK" },
      ],
      ebookCopies: [{ isbn: "9780000000001" }],
      audiobookCopies: [{ isbn: "9780000000003" }, { isbn: null }],
    });
    expect(result).toEqual([
      { isbn: "9780000000001", formats: ["Hardcover", "Ebook"] },
      { isbn: "9780000000002", formats: ["Paperback"] },
      { isbn: "9780000000003", formats: ["Audiobook"] },
    ]);
  });

  it("marks a book-level ISBN that no copy carries", () => {
    const [only] = labelledBookIsbns({ isbn: "9780000000009", copies: [{ isbn: null, format: "OTHER" }] });
    expect(describeLabelledIsbn(only)).toBe("9780000000009 (book-level, on no copy)");
  });

  it("does not repeat a format for two copies of the same edition", () => {
    const [only] = labelledBookIsbns({
      isbn: null,
      copies: [
        { isbn: "9780000000004", format: "PAPERBACK" },
        { isbn: "9780000000004", format: "PAPERBACK" },
      ],
    });
    expect(describeLabelledIsbn(only)).toBe("9780000000004 (Paperback)");
  });

  it("labels a book-level ISBN-10 with the formats of the copy carrying its ISBN-13 (issue #137)", () => {
    const [main] = labelledBookIsbns({
      isbn: "1508211450",
      copies: [{ isbn: null, format: "HARDCOVER" }],
      audiobookCopies: [{ isbn: "9781508211457" }],
    });
    expect(describeLabelledIsbn(main)).toBe("1508211450 (Audiobook)");
  });
});
