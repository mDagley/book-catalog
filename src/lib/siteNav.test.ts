import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import { NAV_GROUPS, activeNavGroupId, activeNavHref, showsOwnerMenu } from "@/lib/siteNav";

const allHrefs = NAV_GROUPS.flatMap((group) => group.links.map((link) => link.href));

describe("site menu groups", () => {
  it("has the five groups in order", () => {
    expect(NAV_GROUPS.map((group) => group.label)).toEqual(["Catalog", "To read", "Reading", "Bookshelf", "Tools"]);
  });

  it("lists each page once", () => {
    expect(new Set(allHrefs).size).toBe(allHrefs.length);
  });

  it("only links to pages that exist", () => {
    const appDir = path.resolve(__dirname, "../app");
    for (const href of allHrefs) {
      const pageFile = path.join(appDir, href === "/" ? "" : href, "page.tsx");
      expect(fs.existsSync(pageFile), `${href} has no page`).toBe(true);
    }
  });

  it("never links to the public shelf or login", () => {
    expect(allHrefs.some((href) => href.startsWith("/shelf") || href === "/login")).toBe(false);
  });
});

describe("activeNavHref", () => {
  it("marks Search only on the home page", () => {
    expect(activeNavHref("/")).toBe("/");
    expect(activeNavHref("/books")).toBe("/books");
  });

  it("prefers the most specific link", () => {
    expect(activeNavHref("/books/new")).toBe("/books/new");
    expect(activeNavHref("/tbr/coming-soon")).toBe("/tbr/coming-soon");
    expect(activeNavHref("/reading/stats")).toBe("/reading/stats");
  });

  it("maps off-menu pages to their parent", () => {
    expect(activeNavHref("/books/abc123/edit")).toBe("/books");
    expect(activeNavHref("/books/copy-cleanup")).toBe("/books");
    expect(activeNavHref("/covers/backfill")).toBe("/covers");
    expect(activeNavHref("/preorders/history")).toBe("/preorders");
    expect(activeNavHref("/reading/authors/edit")).toBe("/reading/authors");
    expect(activeNavHref("/seasonal/xyz")).toBe("/seasonal");
  });

  it("matches whole path segments only", () => {
    expect(activeNavHref("/bookshelf")).toBe("/bookshelf");
    expect(activeNavHref("/bookshelf/spines")).toBe("/bookshelf/spines");
    expect(activeNavHref("/booksy")).toBeNull();
  });

  it("finds nothing for pages outside the menu", () => {
    expect(activeNavHref("/login")).toBeNull();
  });
});

describe("activeNavGroupId", () => {
  it("names the group of the page you're on", () => {
    expect(activeNavGroupId("/")).toBe("catalog");
    expect(activeNavGroupId("/preorders/candidates")).toBe("to-read");
    expect(activeNavGroupId("/reading/abc")).toBe("reading");
    expect(activeNavGroupId("/covers/isbns")).toBe("bookshelf");
    expect(activeNavGroupId("/help")).toBe("tools");
    expect(activeNavGroupId("/login")).toBeNull();
  });
});

describe("showsOwnerMenu", () => {
  it("hides the menu on the public shelf and the login page", () => {
    expect(showsOwnerMenu("/shelf")).toBe(false);
    expect(showsOwnerMenu("/shelf/tbr")).toBe(false);
    expect(showsOwnerMenu("/login")).toBe(false);
  });

  it("shows it everywhere else", () => {
    expect(showsOwnerMenu("/")).toBe(true);
    expect(showsOwnerMenu("/shelfish")).toBe(true);
    expect(showsOwnerMenu("/bookshelf")).toBe(true);
  });
});
