import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { DecorPicture } from "@/components/BookshelfDecorArt";

describe("DecorPicture (issue #148)", () => {
  it("marks an owner's picture with its size and sets no width or height of its own", () => {
    const html = renderToStaticMarkup(
      <DecorPicture decor={{ id: "custom:a", image: "a.png", size: "large" }} />,
    );
    expect(html).toContain('class="decor-picture decor-size-large "');
    // The stylesheet sets only the height and lets the width follow the
    // picture's own shape, so nothing on the element can stretch it.
    expect(html).not.toMatch(/\swidth=|\sheight=|style=/);
  });

  it("draws a picture with no size at the usual size", () => {
    const html = renderToStaticMarkup(<DecorPicture decor={{ id: "custom:b", image: "b.png" }} />);
    expect(html).toContain('class="decor-picture "');
  });
});
