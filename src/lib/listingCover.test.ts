import { describe, it, expect } from "vitest";
import { resolveListingCover } from "@/lib/listingCover";

describe("resolveListingCover", () => {
  it("prefers a physical copy's cover over ebook/audiobook", () => {
    const result = resolveListingCover({
      copies: [{ coverImagePath: "physical.jpg" }],
      ebookCopies: [{ coverImagePath: "ebook.jpg" }],
      audiobookCopies: [{ coverImagePath: "audiobook.jpg" }],
    });
    expect(result).toBe("physical.jpg");
  });

  it("falls back to an ebook cover when no physical copy has one", () => {
    const result = resolveListingCover({
      copies: [{ coverImagePath: null }],
      ebookCopies: [{ coverImagePath: "ebook.jpg" }],
      audiobookCopies: [{ coverImagePath: "audiobook.jpg" }],
    });
    expect(result).toBe("ebook.jpg");
  });

  it("falls back to an audiobook cover when neither physical nor ebook has one", () => {
    const result = resolveListingCover({
      copies: [{ coverImagePath: null }],
      ebookCopies: [],
      audiobookCopies: [{ coverImagePath: "audiobook.jpg" }],
    });
    expect(result).toBe("audiobook.jpg");
  });

  it("uses the first physical copy with a cover, not necessarily the first copy overall", () => {
    const result = resolveListingCover({
      copies: [{ coverImagePath: null }, { coverImagePath: "second.jpg" }],
      ebookCopies: [],
      audiobookCopies: [],
    });
    expect(result).toBe("second.jpg");
  });

  it("returns null when nothing has a cover", () => {
    const result = resolveListingCover({
      copies: [{ coverImagePath: null }],
      ebookCopies: [{ coverImagePath: null }],
      audiobookCopies: [{ coverImagePath: null }],
    });
    expect(result).toBeNull();
  });

  it("returns null for a book with no copies of any type", () => {
    const result = resolveListingCover({ copies: [], ebookCopies: [], audiobookCopies: [] });
    expect(result).toBeNull();
  });
});

describe("frontCoverCopy", () => {
  it("picks the copy whose cover the book shows, with its label", async () => {
    const { frontCoverCopy } = await import("@/lib/listingCover");
    expect(
      frontCoverCopy({
        copies: [],
        ebookCopies: [
          { id: "e1", coverImagePath: null },
          { id: "e2", coverImagePath: "e2.jpg" },
        ],
        audiobookCopies: [{ id: "a1", coverImagePath: "a1.jpg" }],
      }),
    ).toEqual({ kind: "ebook", id: "e2", coverImagePath: "e2.jpg", label: "ebook #2" });
    expect(
      frontCoverCopy({
        copies: [
          { id: "p1", coverImagePath: null },
          { id: "p2", coverImagePath: "p2.jpg" },
        ],
        ebookCopies: [],
        audiobookCopies: [{ id: "a1", coverImagePath: "a1.jpg" }],
      }),
    ).toEqual({ kind: "physical", id: "p2", coverImagePath: "p2.jpg", label: "physical copy #2" });
  });

  it("picks the oldest print copy over Audiobookshelf art, naming the art it shows meanwhile (issue #176)", async () => {
    const { frontCoverCopy } = await import("@/lib/listingCover");
    expect(
      frontCoverCopy({
        copies: [
          { id: "p1", coverImagePath: null },
          { id: "p2", coverImagePath: null },
        ],
        ebookCopies: [],
        audiobookCopies: [{ id: "a1", coverImagePath: "a1.jpg", coverSetByHand: false }],
      }),
    ).toEqual({ kind: "physical", id: "p1", coverImagePath: null, label: "physical copy #1", standInLabel: "audiobook #1" });
  });

  it("keeps an ebook or audiobook cover saved by hand as the front cover", async () => {
    const { frontCoverCopy } = await import("@/lib/listingCover");
    expect(
      frontCoverCopy({
        copies: [{ id: "p1", coverImagePath: null }],
        ebookCopies: [],
        audiobookCopies: [{ id: "a1", coverImagePath: "a1.jpg", coverSetByHand: true }],
      }),
    ).toEqual({ kind: "audiobook", id: "a1", coverImagePath: "a1.jpg", label: "audiobook #1" });
  });

  it("falls back to the first copy, print first, when no copy has a cover", async () => {
    const { frontCoverCopy } = await import("@/lib/listingCover");
    expect(
      frontCoverCopy({
        copies: [],
        ebookCopies: [],
        audiobookCopies: [{ id: "a1", coverImagePath: null }],
      }),
    ).toEqual({ kind: "audiobook", id: "a1", coverImagePath: null, label: "audiobook #1" });
    expect(
      frontCoverCopy({
        copies: [{ id: "p1", coverImagePath: null }],
        ebookCopies: [{ id: "e1", coverImagePath: null }],
        audiobookCopies: [],
      }),
    ).toEqual({ kind: "physical", id: "p1", coverImagePath: null, label: "physical copy #1" });
  });

  it("is null for a book with no copies", async () => {
    const { frontCoverCopy } = await import("@/lib/listingCover");
    expect(frontCoverCopy({ copies: [], ebookCopies: [], audiobookCopies: [] })).toBeNull();
  });
});
