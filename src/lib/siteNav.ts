// The site-wide menu (Masthead -> SiteNav): every owner page that a person
// would go to on purpose, in the five groups Melissa chose on 2026-12-28.
//
// Pages that only make sense from somewhere else -- a book's own page and its
// edit/copy pages, a preorder's page, the cover backfill and ISBN import
// steps under /covers, the tag-many pages, the author edit form, the
// diversity import -- stay off the menu and are reached from their parent
// page. They still light up their parent's group (see activeNavHref), so the
// menu always shows where you are.
//
// Log out is not a link: it posts to /api/logout, so the menu renders it as a
// small form after the Tools group.
//
// This module imports nothing, so it can be unit tested on its own.

export type NavLink = { href: string; label: string };
export type NavGroup = { id: string; label: string; links: readonly NavLink[] };

export const NAV_GROUPS: readonly NavGroup[] = [
  {
    id: "catalog",
    label: "Catalog",
    links: [
      { href: "/", label: "Search" },
      { href: "/books", label: "All books" },
      { href: "/books/new", label: "Add a book" },
      { href: "/books/scan", label: "Scan a barcode" },
      { href: "/books/shelf-scan", label: "Shelf scan" },
      { href: "/series", label: "Series" },
      { href: "/categories", label: "Categories" },
      { href: "/books/duplicates", label: "Duplicates" },
    ],
  },
  {
    id: "to-read",
    label: "To read",
    links: [
      { href: "/tbr", label: "TBR" },
      { href: "/tbr/new", label: "Add to TBR" },
      { href: "/up-next", label: "Up next" },
      { href: "/seasonal", label: "Seasonal shelves" },
      { href: "/preorders", label: "Preorders" },
      { href: "/tbr/coming-soon", label: "Coming soon" },
    ],
  },
  {
    id: "reading",
    label: "Reading",
    links: [
      { href: "/reading", label: "Reading tracker" },
      { href: "/reading/new", label: "Add to tracker" },
      { href: "/reading/import", label: "Import many" },
      { href: "/reading/days", label: "Reading days" },
      { href: "/reading/quotes", label: "Quotes" },
      { href: "/reading/stats", label: "Diversity stats" },
      { href: "/reading/authors", label: "Authors" },
    ],
  },
  {
    id: "bookshelf",
    label: "Bookshelf",
    links: [
      { href: "/bookshelf", label: "Bookshelf" },
      { href: "/bookshelf/spines", label: "Spine photos" },
      { href: "/bookshelf/decor", label: "Decor" },
      { href: "/covers", label: "Missing covers" },
    ],
  },
  {
    id: "tools",
    label: "Tools",
    links: [
      { href: "/stats", label: "Library stats" },
      { href: "/isbns", label: "Copy ISBNs" },
      { href: "/export", label: "Download lists" },
      { href: "/export/bulk-edit", label: "Bulk edit" },
      { href: "/tags/import", label: "Import tags" },
      { href: "/help", label: "Help" },
    ],
  },
];

// True when pathname is href itself or a page below it. Matches on whole
// path segments, so "/books" covers "/books/123" but not "/bookshelf".
function isUnder(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

// The menu link for the page you're on: the longest href that the path sits
// under, so "/books/new" wins over "/books", and an off-menu page like
// "/books/abc/edit" or "/covers/backfill" maps to its parent ("/books",
// "/covers"). Null when no link covers the page (e.g. /login).
export function activeNavHref(pathname: string): string | null {
  let best: string | null = null;
  for (const group of NAV_GROUPS) {
    for (const link of group.links) {
      if (isUnder(pathname, link.href) && (best === null || link.href.length > best.length)) {
        best = link.href;
      }
    }
  }
  return best;
}

// The group holding the active link, so the menu can mark it.
export function activeNavGroupId(pathname: string): string | null {
  const href = activeNavHref(pathname);
  if (href === null) return null;
  return NAV_GROUPS.find((group) => group.links.some((link) => link.href === href))?.id ?? null;
}

// Pages that get no owner menu: the public shelf (a visitor without the
// password would be sent to the login page by every link) and the login page
// itself (every link would bounce back to it).
export function showsOwnerMenu(pathname: string): boolean {
  if (pathname === "/login") return false;
  if (pathname === "/shelf" || pathname.startsWith("/shelf/")) return false;
  return true;
}
