"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { NAV_GROUPS, activeNavGroupId, activeNavHref, type NavGroup } from "@/lib/siteNav";

// The site-wide menu in the aqua masthead band (see Masthead.tsx and
// src/lib/siteNav.ts for the groups).
//
// - Phones and tablets (below lg): one "Menu" button that opens a panel with
//   every group, two short columns of links per group, sized for thumbs.
// - Computers (lg and up): the five group names sit in the bar, each opening
//   its own small dropdown.
//
// Both are plain disclosure buttons (aria-expanded + aria-controls) over
// lists of ordinary links, not an ARIA "menu" widget: links stay links for
// people, screen readers and agents alike. Open panels close on navigation,
// on Escape (focus goes back to the button that opened them) and on a tap or
// click outside the menu.
export function SiteNav() {
  const pathname = usePathname() ?? "";
  // Which panel is open: "phone" for the phone panel, a group id for one of
  // the desktop dropdowns, or null.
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
  const phonePanelId = `${baseId}-menu`;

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
      </ul>

      {/* Phones and tablets: one Menu button and a panel with every group. */}
      <button
        ref={(el) => {
          buttonRefs.current.phone = el;
        }}
        type="button"
        aria-expanded={open === "phone"}
        aria-controls={phonePanelId}
        onClick={() => toggle("phone")}
        className="sticker sticker-paper sticker-button min-h-9 gap-1.5 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link lg:hidden"
      >
        <MenuIcon open={open === "phone"} />
        Menu
      </button>
      {open === "phone" && (
        <div
          id={phonePanelId}
          className="paper-card absolute inset-x-0 top-full z-50 mt-3 max-h-[calc(100dvh-6rem)] overflow-y-auto p-3 lg:hidden"
        >
          <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {NAV_GROUPS.map((group) => (
              <section key={group.id} aria-labelledby={`${phonePanelId}-${group.id}`}>
                <h2
                  id={`${phonePanelId}-${group.id}`}
                  className="mb-1 px-2 font-hand text-lg leading-tight text-foreground-strong"
                >
                  {group.label}
                </h2>
                <GroupLinks group={group} currentHref={currentHref} onPick={() => setOpen(null)} columns />
              </section>
            ))}
          </div>
          <div className="mt-2 border-t border-dashed border-perforation pt-2">
            <LogOut />
          </div>
        </div>
      )}
    </nav>
  );
}

// onPick closes the panel as soon as a link is chosen. The pathname check
// above isn't enough on its own: picking the page you're already on, or going
// from /books?sort=createdAt to /books, leaves the pathname unchanged.
function GroupLinks({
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
              className={`flex min-h-10 items-center rounded-xl px-2 text-sm leading-tight focus:outline-none focus:ring-2 focus:ring-link ${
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

// Three rounded lines, turning into an X while the panel is open.
function MenuIcon({ open }: { open: boolean }) {
  return (
    <svg aria-hidden="true" viewBox="0 0 16 16" className="h-4 w-4 text-accent-strong">
      {open ? (
        <path d="M4 4l8 8M12 4l-8 8" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      ) : (
        <path d="M2.5 4h11M2.5 8h11M2.5 12h11" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      )}
    </svg>
  );
}
