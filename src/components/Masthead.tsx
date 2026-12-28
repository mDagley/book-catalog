"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PandaReading, SakuraSprig } from "@/components/Kawaii";
import { SiteNav } from "@/components/SiteNav";
import { showsOwnerMenu } from "@/lib/siteNav";

// Slim shared app-identity bar rendered once, above every page's own heading
// (see layout.tsx).
//
// The stamp + wordmark link home. This bar was originally inert -- the theme
// phase deliberately added no nav, to avoid an IA redesign it hadn't scoped
// -- but that left the whole /books subtree with no way back: /books linked
// only to /books/scan and /books/duplicates, /books/duplicates linked only
// back to /books, and /books/[id], /books/new and /books/scan had no
// outbound links at all. The browser back button was the only exit. Linking
// the wordmark fixes every one of those at once, including any page added
// later, and matches the near-universal convention that an app's name in its
// header returns you to the start.
//
// Pages with their own explicit "Back to search" link (/tbr, /stats, /books)
// keep it -- this is a safety net, not a replacement for visible in-page
// navigation.
//
// On the read-only public shelf (/shelf), the wordmark links back to the
// shelf and the Help link is hidden: a visitor without the password would
// otherwise be sent to the login page by both.
//
// Since 2026-12-28 the bar also carries the site menu (SiteNav, groups in
// src/lib/siteNav.ts): a Menu button on phones and tablets, five group
// dropdowns on computers. It is left off the public shelf (same reason as
// Help) and the login page (every link would bounce back to it). The Help
// sticker stays beside it (from sm up; on narrower phones Help sits in the
// menu's Tools group), so the how-to page is always one step away.
export function Masthead() {
  const pathname = usePathname() ?? "";
  const onPublicShelf = pathname === "/shelf" || pathname.startsWith("/shelf/");
  const withMenu = showsOwnerMenu(pathname);
  return (
    // An aqua memo-pad band with a scalloped bottom edge, a sakura sprig in
    // the far corner and the panda mascot reading under a blossom branch.
    // Every link keeps its name ("Book Catalog", "Help") for people and
    // agents; the artwork is aria-hidden.
    <div className="scallop-bottom mb-3 bg-accent-soft px-4 py-2">
      <SakuraSprig flip className="pointer-events-none absolute right-0 top-0 hidden h-12 w-24 opacity-90 sm:block" />
      {/* Wider than the pages' own 2xl column once the five menu groups sit
          in the bar (lg and up); the same 2xl column below that. */}
      <div className="relative mx-auto flex max-w-2xl items-center justify-between gap-2 lg:max-w-5xl">
        <Link
          href={onPublicShelf ? "/shelf" : "/"}
          // inline-flex so the focus ring wraps just the mascot and
          // wordmark, rather than stretching across the full row.
          className="inline-flex items-center gap-2 rounded-full pr-2 focus:outline-none focus:ring-2 focus:ring-link"
        >
          <PandaReading branch className="h-10 w-11 shrink-0 sm:h-11 sm:w-12" />
          <span className="font-hand text-xl leading-none text-foreground-strong sm:text-2xl">Book Catalog</span>
        </Link>
        {/* How-to page for people and for AI agents using the site (see
            src/app/help/page.tsx). On every page so an agent can always find
            it; the link is harmless on /login, where middleware sends it
            back to the login form. */}
        <div className="flex items-center gap-2">
          {withMenu && <SiteNav />}
          {!onPublicShelf && (
            <Link
              href="/help"
              // On the narrowest phones (below sm) the wordmark, Menu and Help
              // don't fit on one line, so Help moves into the menu's Tools
              // group there. The link stays in the page's markup either way,
              // so an agent reading the page still finds it at once.
              className={`sticker sticker-paper sticker-button min-h-9 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link ${
                withMenu ? "hidden sm:inline-flex" : ""
              }`}
            >
              Help
            </Link>
          )}
        </div>
      </div>
    </div>
  );
}
