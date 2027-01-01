import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import Loading from "@/app/loading";

describe("loading page (issue #178 follow-up)", () => {
  it("tells people and agents a page is on its way", () => {
    const html = renderToStaticMarkup(<Loading />);
    expect(html).toContain('role="status"');
    expect(html).toContain("Opening the page");
  });
});
