import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { CoverGridCard } from "@/components/CoverGridCard";
import type { SearchResult } from "@/lib/search";

function makeResult(overrides: Partial<SearchResult> = {}): SearchResult {
  return {
    title: "Test Book",
    author: "Test Author",
    bookId: "book-1",
    physicalCopies: [],
    hasEbook: false,
    hasAudiobook: false,
    readStatus: null,
    rating: null,
    coverImagePath: null,
    genre: null,
    themes: [],
    shelfTags: [],
    ...overrides,
  };
}

describe("CoverGridCard", () => {
  it("shows hand-set tags under the author, only when there are some (issue #116)", () => {
    expect(renderToStaticMarkup(<CoverGridCard result={makeResult({ shelfTags: ["Mine", "Shared"] })} />)).toContain(
      "Tags: Mine, Shared",
    );
    expect(renderToStaticMarkup(<CoverGridCard result={makeResult()} />)).not.toContain("Tags:");
  });

  it("renders the placeholder tile when there is no cover", () => {
    const html = renderToStaticMarkup(<CoverGridCard result={makeResult()} />);
    expect(html).toContain("data-cover-placeholder");
    expect(html).not.toContain("<img");
  });

  it("renders the cover image when a cover path is set", () => {
    const html = renderToStaticMarkup(
      <CoverGridCard result={makeResult({ coverImagePath: "abc.jpg" })} />,
    );
    expect(html).toContain("/api/covers/abc.jpg");
  });

  it("renders the Read badge only when readStatus is READ", () => {
    const read = renderToStaticMarkup(
      <CoverGridCard result={makeResult({ readStatus: "READ" })} />,
    );
    const unread = renderToStaticMarkup(
      <CoverGridCard result={makeResult({ readStatus: "TO_READ" })} />,
    );
    expect(read).toContain("Read");
    expect(unread).not.toContain(">Read<");
  });

  it("renders one format badge per owned format", () => {
    const html = renderToStaticMarkup(
      <CoverGridCard
        result={makeResult({
          physicalCopies: [{ id: "c1", format: "HARDCOVER", publisher: null, publishYear: null }],
          hasEbook: true,
          hasAudiobook: true,
        })}
      />,
    );
    expect(html).toContain("Physical copy");
    expect(html).toContain("Ebook");
    expect(html).toContain("Audiobook");
  });

  it("wraps the card in a link to the book when bookId is present", () => {
    const html = renderToStaticMarkup(<CoverGridCard result={makeResult()} />);
    expect(html).toContain('href="/books/book-1"');
  });

  it("shows title and author as text below the cover", () => {
    const html = renderToStaticMarkup(
      <CoverGridCard result={makeResult({ title: "Dune", author: "Frank Herbert" })} />,
    );
    expect(html).toContain("Dune");
    expect(html).toContain("Frank Herbert");
  });

  it("renders a minimal (non-SearchResult) item with no badges and no link", () => {
    // TBR items have no bookId (nowhere to link to) and own nothing (no
    // readStatus/format fields at all) -- CoverGridCard must accept that
    // narrower shape structurally, not just a full SearchResult.
    const html = renderToStaticMarkup(
      <CoverGridCard
        result={{ title: "Piranesi", author: "Susanna Clarke", coverImagePath: null }}
      />,
    );
    expect(html).toContain("Piranesi");
    expect(html).not.toContain("<a");
    expect(html).not.toContain(">Read<");
  });
});
