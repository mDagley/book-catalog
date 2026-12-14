import { describe, it, expect } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PetalsToggle } from "@/components/PetalsToggle";
import { StationeryFooter } from "@/components/Kawaii";

describe("PetalsToggle", () => {
  it("renders a real, named toggle button that starts with petals playing", () => {
    const html = renderToStaticMarkup(<PetalsToggle />);
    expect(html).toContain('type="button"');
    expect(html).toContain('aria-pressed="false"');
    expect(html).toContain("Pause petals");
  });

  it("keeps the footer's pause button reachable by assistive technology", () => {
    const html = renderToStaticMarkup(<StationeryFooter />);
    expect(html).toContain("Pause petals");
    expect(html).not.toMatch(/<footer[^>]*aria-hidden/);
  });
});
