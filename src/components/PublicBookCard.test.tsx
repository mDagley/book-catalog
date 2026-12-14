import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PublicBookCard } from "@/components/PublicBookCard";

describe("PublicBookCard", () => {
  it("loads the cover from the public route and links nowhere", () => {
    const html = renderToStaticMarkup(
      <PublicBookCard
        book={{
          title: "A Book",
          author: "An Author",
          coverFile: "0f8e1c2a-1111-4c3b-9d2e-abcdef012345.jpg",
          formats: ["Hardcover", "Ebook"],
          readStatus: "READ",
          rating: 4,
        }}
      />,
    );
    expect(html).toContain('src="/shelf/covers/0f8e1c2a-1111-4c3b-9d2e-abcdef012345.jpg"');
    expect(html).not.toContain("/api/covers");
    expect(html).not.toContain("<a ");
    expect(html).not.toContain("<form");
    expect(html).toContain("Hardcover · Ebook · Read");
    expect(html).toContain("★★★★☆");
  });

  it("marks a TBR item that is still to buy", () => {
    const html = renderToStaticMarkup(
      <PublicBookCard book={{ title: "Wanted", author: null, coverFile: null, toBuy: true }} />,
    );
    expect(html).toContain("To buy");
    expect(html).not.toContain("<img");
  });
});
