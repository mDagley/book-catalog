import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ShelfCoverPicture } from "@/components/ShelfCoverPicture";

describe("ShelfCoverPicture", () => {
  it("draws the cover whole over a wash of itself, loading lazily", () => {
    const html = renderToStaticMarkup(<ShelfCoverPicture src="/api/covers/abc.jpg" />);
    expect(html.match(/src="\/api\/covers\/abc.jpg"/g)).toHaveLength(2);
    expect(html).toContain('class="shelf-book-wash"');
    expect(html).toContain('class="shelf-book-art"');
    expect(html.match(/loading="lazy"/g)).toHaveLength(2);
    // Decorative: the link around it carries the book's name.
    expect(html.match(/alt=""/g)).toHaveLength(2);
  });
});
