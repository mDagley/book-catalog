import { describe, it, expect, vi, beforeEach } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";

let mockPath = "/";
vi.mock("next/navigation", () => ({ usePathname: () => mockPath }));

const { Masthead } = await import("@/components/Masthead");

describe("Masthead site menu", () => {
  beforeEach(() => {
    mockPath = "/";
  });

  it("shows the five desktop groups and the Add dropdown on owner pages", () => {
    mockPath = "/books/new";
    const html = renderToStaticMarkup(<Masthead />);
    expect(html).toContain('aria-label="Site menu"');
    // Phones get the bottom tab bar instead of a Menu button (issue #178).
    expect(html).not.toContain(">Menu<");
    expect(html).toMatch(/>\+<\/span>Add</);
    for (const label of ["Catalog", "To read", "Reading", "Bookshelf", "Tools"]) {
      expect(html).toContain(`>${label}<`);
    }
    // Panels start closed.
    expect(html).not.toContain('aria-expanded="true"');
    expect(html).toContain('href="/help"');
  });

  it("marks the group of the page you're on", () => {
    mockPath = "/reading/quotes";
    const html = renderToStaticMarkup(<Masthead />);
    // The Reading button is the one drawn as current (filled).
    expect(html).toMatch(/bg-surface shadow-sm[^>]*>Reading</);
    expect(html).not.toMatch(/bg-surface shadow-sm[^>]*>Catalog</);
  });

  it("leaves the menu and Help off the public shelf", () => {
    mockPath = "/shelf/tbr";
    const html = renderToStaticMarkup(<Masthead />);
    expect(html).not.toContain("Site menu");
    expect(html).not.toContain('href="/help"');
    expect(html).toContain('href="/shelf"');
  });

  it("leaves the menu off the login page", () => {
    mockPath = "/login";
    const html = renderToStaticMarkup(<Masthead />);
    expect(html).not.toContain("Site menu");
  });
});
