import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let mockPath = "/";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));

const { BottomTabBar } = await import("@/components/BottomTabBar");

describe("BottomTabBar (issue #178)", () => {
  beforeEach(() => {
    mockPath = "/";
  });

  it("shows the five tabs on owner pages, phones only", () => {
    const html = renderToStaticMarkup(<BottomTabBar />);
    expect(html).toContain('aria-label="Tab bar"');
    expect(html).toMatch(/class="[^"]*lg:hidden[^"]*"[^>]*aria-label="Tab bar"|aria-label="Tab bar"[^>]*class="[^"]*lg:hidden/);
    for (const label of ["Home", "Reading", "Add", "To read", "More"]) {
      expect(html).toContain(`${label}</`);
    }
    expect(html).toContain('href="/"');
    expect(html).toContain('href="/reading"');
    expect(html).toContain('href="/tbr"');
    // Add and More start closed.
    expect(html).not.toContain('aria-expanded="true"');
    // A spacer keeps the bar from covering the end of the page.
    expect(html).toContain("tab-bar-spacer");
  });

  it("marks the tab for the section you're in", () => {
    mockPath = "/reading/abc";
    let html = renderToStaticMarkup(<BottomTabBar />);
    expect(html).toMatch(/aria-current="true"[^>]*href="\/reading"|href="\/reading"[^>]*aria-current="true"/);
    mockPath = "/";
    html = renderToStaticMarkup(<BottomTabBar />);
    expect(html).toMatch(/aria-current="page"[^>]*href="\/"|href="\/"[^>]*aria-current="page"/);
  });

  it("is left off the public shelf and the login page", () => {
    mockPath = "/shelf";
    expect(renderToStaticMarkup(<BottomTabBar />)).toBe("");
    mockPath = "/login";
    expect(renderToStaticMarkup(<BottomTabBar />)).toBe("");
  });
});
