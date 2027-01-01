"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { NAV_GROUPS, QUICK_ADD_LINKS, activeNavGroupId, activeNavHref, type NavGroup } from "@/lib/siteNav";

// The computer menu in the aqua masthead band (see Masthead.tsx and
// src/lib/siteNav.ts for the groups): from lg up, the five group names sit
// in the bar, each opening its own small dropdown, then an Add dropdown with
// every add page (issue #178). Phones and tablets get the tab bar at the
// bottom of the screen instead (BottomTabBar.tsx), whose More sheet holds
// the same groups.
//
// Both are plain disclosure buttons (aria-expanded + aria-controls) over
// lists of ordinary links, not an ARIA "menu" widget: links stay links for
// people, screen readers and agents alike. Open panels close on navigation,
// on Escape (focus goes back to the button that opened them) and on a tap or
// click outside the menu.
export function SiteNav() {
  const pathname = usePathname() ?? "";
  // Which dropdown is open: a group id, "add", or null.
  const [open, setOpen] = useState<string | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const baseId = useId();

  const currentHref = activeNavHref(pathname);
  const currentGroup = activeNavGroupId(pathname);

  // Close after any navigation, including the browser's back button. Done
  // while rendering (React's "adjust state when a prop changes" pattern)
  // rather than in an effect, so the old panel never paints on the new page.
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(null);
  }

  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const button = buttonRefs.current[open];
      setOpen(null);
      button?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const toggle = (key: string) => setOpen((current) => (current === key ? null : key));
  const addPanelId = `${baseId}-add`;
  const addGroup: NavGroup = { id: "add", label: "Add", links: QUICK_ADD_LINKS };

  return (
    <nav ref={navRef} aria-label="Site menu" className="flex items-center">
      {/* Computers: a row of group buttons, each with its own dropdown. */}
      <ul className="hidden items-center gap-1 lg:flex">
        {NAV_GROUPS.map((group, index) => {
          const panelId = `${baseId}-${group.id}`;
          const isOpen = open === group.id;
          const isCurrent = currentGroup === group.id;
          return (
            <li key={group.id} className="relative">
              <button
                ref={(el) => {
                  buttonRefs.current[group.id] = el;
                }}
                type="button"
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => toggle(group.id)}
                className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-display text-sm font-semibold text-foreground-strong transition-colors hover:bg-surface focus:outline-none focus:ring-2 focus:ring-link ${
                  isCurrent || isOpen ? "bg-surface shadow-sm" : ""
                }`}
              >
                {group.label}
                <Caret open={isOpen} />
              </button>
              {isOpen && (
                <div
                  id={panelId}
                  // The last two groups open toward the left so their
                  // dropdowns stay on screen.
                  className={`paper-card absolute top-full z-50 mt-2 w-56 p-2 ${
                    index >= NAV_GROUPS.length - 2 ? "right-0" : "left-0"
                  }`}
                >
                  <GroupLinks group={group} currentHref={currentHref} onPick={() => setOpen(null)} />
                  {group.id === "tools" && <LogOut />}
                </div>
              )}
            </li>
          );
        })}
        <li className="relative">
          <button
            ref={(el) => {
              buttonRefs.current.add = el;
            }}
            type="button"
            aria-expanded={open === "add"}
            aria-controls={addPanelId}
            onClick={() => toggle("add")}
            className={`ml-1 inline-flex items-center gap-1 rounded-full border-2 border-accent-strong px-3 py-1 font-display text-sm font-semibold text-foreground-strong transition-colors focus:outline-none focus:ring-2 focus:ring-link ${
              open === "add" ? "bg-surface shadow-sm" : "bg-accent hover:bg-surface"
            }`}
          >
            <span aria-hidden="true">+</span>
            Add
          </button>
          {open === "add" && (
            <div id={addPanelId} className="paper-card absolute right-0 top-full z-50 mt-2 w-56 p-2">
              <GroupLinks group={addGroup} currentHref={currentHref} onPick={() => setOpen(null)} />
            </div>
          )}
        </li>
      </ul>

    </nav>
  );
}

// onPick closes the panel as soon as a link is chosen. The pathname check
// above isn't enough on its own: picking the page you're already on, or going
// from /books?sort=createdAt to /books, leaves the pathname unchanged.
export function GroupLinks({
  group,
  currentHref,
  onPick,
  columns = false,
}: {
  group: NavGroup;
  currentHref: string | null;
  onPick: () => void;
  columns?: boolean;
}) {
  return (
    <ul className={columns ? "grid grid-cols-2 gap-x-2" : "space-y-0.5"}>
      {group.links.map((link) => {
        const isCurrent = link.href === currentHref;
        return (
          <li key={link.href}>
            <Link
              href={link.href}
              onClick={onPick}
              aria-current={isCurrent ? "page" : undefined}
              className={`flex min-h-10 items-center rounded-xl px-2 text-sm leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-link ${
                isCurrent
                  ? "bg-accent font-bold text-foreground-strong"
                  : "text-foreground hover:bg-accent-soft"
              }`}
            >
              {link.label}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

// Log out posts to /api/logout. That endpoint answers with JSON, not a
// redirect, so a plain form post would leave the browser showing
// {"success":true}. With JavaScript (always, in practice) the form sends the
// post itself and then goes to the login page; the plain form stays as the
// fallback. The home page's own Log out link uses it too (buttonClassName).
export function LogOut({
  buttonClassName = "flex min-h-10 w-full items-center rounded-xl px-2 text-left text-sm text-foreground-muted hover:bg-accent-soft focus:outline-none focus:ring-2 focus:ring-link",
  className,
}: {
  buttonClassName?: string;
  className?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const onSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      const response = await fetch("/api/logout", { method: "POST" });
      if (response.ok) {
        // Leave busy on: the page is going away.
        window.location.assign("/login");
        return;
      }
    } catch {
      // Network failure: fall through to the message below.
    }
    // Still signed in, so say so and let the button be pressed again.
    setBusy(false);
    setFailed(true);
  };
  return (
    <form action="/api/logout" method="post" onSubmit={onSubmit} className={className}>
      <button type="submit" disabled={busy} className={buttonClassName}>
        {busy ? "Logging out…" : "Log out"}
      </button>
      {failed && (
        <p role="alert" className="px-2 pt-1 text-xs text-danger">
          Couldn&apos;t log out. Try again.
        </p>
      )}
    </form>
  );
}

function Caret({ open }: { open: boolean }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 12 12"
      className={`h-3 w-3 text-accent-strong transition-transform ${open ? "rotate-180" : ""}`}
    >
      <path d="M2.5 4.5 6 8l3.5-3.5" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
