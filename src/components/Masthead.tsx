"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { PandaReading, SakuraSprig } from "@/components/Kawaii";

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
export function Masthead() {
  const pathname = usePathname() ?? "";
  const onPublicShelf = pathname === "/shelf" || pathname.startsWith("/shelf/");
  return (
    // An aqua memo-pad band with a scalloped bottom edge, a sakura sprig in
    // the far corner and the panda mascot reading under a blossom branch.
    // Every link keeps its name ("Book Catalog", "Help") for people and
    // agents; the artwork is aria-hidden.
    <div className="scallop-bottom mb-3 bg-accent-soft px-4 py-2">
      <SakuraSprig flip className="pointer-events-none absolute right-0 top-0 hidden h-12 w-24 opacity-90 sm:block" />
      <div className="relative mx-auto flex max-w-2xl items-center justify-between gap-2">
        <Link
          href={onPublicShelf ? "/shelf" : "/"}
          // inline-flex so the focus ring wraps just the mascot and
          // wordmark, rather than stretching across the full row.
          className="inline-flex items-center gap-2 rounded-full pr-2 focus:outline-none focus:ring-2 focus:ring-accent-strong"
        >
          <PandaReading branch className="h-11 w-12 shrink-0" />
          <span className="font-hand text-2xl leading-none text-foreground-strong">Book Catalog</span>
        </Link>
        {/* How-to page for people and for AI agents using the site (see
            src/app/help/page.tsx). On every page so an agent can always find
            it; the link is harmless on /login, where middleware sends it
            back to the login form. */}
        {!onPublicShelf && (
          <Link
            href="/help"
            className="sticker sticker-paper sticker-button px-3 text-sm focus:outline-none focus:ring-2 focus:ring-accent-strong"
          >
            Help
          </Link>
        )}
      </div>
    </div>
  );
}
