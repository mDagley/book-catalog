import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ShelfPicture } from "@/components/ShelfPicture";

describe("ShelfPicture", () => {
  it("draws a face-out cover whole over a wash of itself, loading lazily", () => {
    const html = renderToStaticMarkup(<ShelfPicture src="/api/covers/abc.jpg" className="shelf-book-art" wash />);
    expect(html.match(/src="\/api\/covers\/abc.jpg"/g)).toHaveLength(2);
    expect(html).toContain('class="shelf-book-wash"');
    expect(html).toContain('class="shelf-book-art"');
    expect(html.match(/loading="lazy"/g)).toHaveLength(2);
    // Decorative: the link around it carries the book's name.
    expect(html.match(/alt=""/g)).toHaveLength(2);
  });

  it("draws a spine photo on its own", () => {
    const html = renderToStaticMarkup(<ShelfPicture src="/api/covers/spine.webp" className="shelf-spine-photo" />);
    expect(html.match(/<img/g)).toHaveLength(1);
    expect(html).toContain('class="shelf-spine-photo"');
  });
});
