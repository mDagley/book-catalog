import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("@/lib/coverSearch", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/coverSearch")>()),
  findCoverByTitle: vi.fn(),
}));

import { GET } from "./route";
import { findCoverByTitle } from "@/lib/coverSearch";

function get(query: string) {
  return GET(new Request(`http://localhost/api/cover-search?${query}`));
}

beforeEach(() => {
  vi.mocked(findCoverByTitle).mockReset();
});

describe("GET /api/cover-search", () => {
  it("needs a title", async () => {
    const response = await get("author=Neal%20Shusterman");
    expect(response.status).toBe(400);
    expect(findCoverByTitle).not.toHaveBeenCalled();
  });

  it("gives the find for the book's title and author", async () => {
    vi.mocked(findCoverByTitle).mockResolvedValue({
      status: "found",
      cover: {
        coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg",
        workId: "OL1W",
        matchedTitle: "Rising Thunder",
        matchedAuthor: "Neal Shusterman",
        firstPublishYear: 2024,
        edition: { title: null, formatLabel: "Hardcover", publisher: "Quill Tree", publishYear: 2024, isbn: null },
        confidence: "high",
      },
    });

    const response = await get("title=Rising%20Thunder&author=Neal%20Shusterman");
    expect(findCoverByTitle).toHaveBeenCalledWith({ title: "Rising Thunder", author: "Neal Shusterman" });
    expect(await response.json()).toEqual({
      found: true,
      coverUrl: "https://covers.openlibrary.org/b/id/123-M.jpg",
      matchedTitle: "Rising Thunder",
      matchedAuthor: "Neal Shusterman",
      firstPublishYear: 2024,
      edition: "Hardcover, Quill Tree, 2024",
      confidence: "high",
    });
  });

  it("says when nothing matched or Open Library couldn't be asked", async () => {
    vi.mocked(findCoverByTitle).mockResolvedValueOnce({ status: "no_match" });
    expect(await (await get("title=Nothing")).json()).toEqual({ found: false, failed: false });
    vi.mocked(findCoverByTitle).mockResolvedValueOnce({ status: "failed" });
    expect(await (await get("title=Nothing")).json()).toEqual({ found: false, failed: true });
  });
});
