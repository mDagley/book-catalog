"use client";

import Link, { useLinkStatus } from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useId, useRef, useState, type ReactNode, type Ref } from "react";
import { GroupLinks, LogOut } from "@/components/SiteNav";
import {
  NAV_GROUPS,
  QUICK_ADD_LINKS,
  activeNavHref,
  activeTabId,
  showsOwnerMenu,
  type TabId,
} from "@/lib/siteNav";

// The phone and tablet tab bar (issue #178), fixed to the bottom of the
// screen below lg, where a thumb reaches it. Computers keep the group
// dropdowns in the masthead (SiteNav) instead.
//
// Home, Reading and To read are plain links. Add and More open a sheet just
// above the bar: Add lists every add page (QUICK_ADD_LINKS), More lists every
// menu group and Log out, the same menu the masthead's Menu button used to
// open. Sheets are disclosure panels over ordinary links, like SiteNav, and
// close on navigation, on Escape (focus goes back to their button) and on a
// tap outside.
//
// A spacer of the bar's height sits in the page flow under the footer, so the
// bar never covers the last thing on a page. The bar pads itself for the
// phone's home indicator (env(safe-area-inset-bottom); see viewportFit in
// layout.tsx). It is left off the public shelf and the login page, for the
// same reasons as the masthead menu (showsOwnerMenu).
export function BottomTabBar() {
  const pathname = usePathname() ?? "";
  const [open, setOpen] = useState<"add" | "more" | null>(null);
  const navRef = useRef<HTMLElement>(null);
  const addRef = useRef<HTMLButtonElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);
  const sheetRef = useRef<HTMLDivElement>(null);
  const baseId = useId();

  // Close after any navigation (see SiteNav for why this runs while
  // rendering rather than in an effect).
  const [openedOn, setOpenedOn] = useState(pathname);
  if (openedOn !== pathname) {
    setOpenedOn(pathname);
    setOpen(null);
  }

  // The sheets come before the tab buttons in the page, so Tab from the
  // button that opened one would skip its links: move focus to the sheet's
  // first link instead. Escape still sends it back to the button.
  useEffect(() => {
    if (open === null) return;
    sheetRef.current?.querySelector<HTMLElement>("a, button")?.focus();
  }, [open]);

  useEffect(() => {
    if (open === null) return;
    const onPointerDown = (event: PointerEvent) => {
      if (navRef.current && !navRef.current.contains(event.target as Node)) setOpen(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      const button = open === "add" ? addRef.current : moreRef.current;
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

  if (!showsOwnerMenu(pathname)) return null;

  const currentTab: TabId | null = open ?? activeTabId(pathname);
  const currentHref = activeNavHref(pathname);
  const addPanelId = `${baseId}-add`;
  const morePanelId = `${baseId}-more`;
  const close = () => setOpen(null);
  const toggle = (key: "add" | "more") => setOpen((current) => (current === key ? null : key));

  return (
    <>
      <div aria-hidden="true" className="tab-bar-spacer lg:hidden" />
      <nav
        ref={navRef}
        aria-label="Tab bar"
        className="tab-bar fixed inset-x-0 bottom-0 z-40 border-t border-dashed border-perforation bg-accent-soft/95 backdrop-blur-sm lg:hidden"
      >
        {open === "add" && (
          <Sheet ref={sheetRef} id={addPanelId} title="Add">
            <ul className="grid grid-cols-2 gap-x-2">
              {QUICK_ADD_LINKS.map((link) => (
                <li key={link.href}>
                  <Link
                    href={link.href}
                    onClick={close}
                    aria-current={link.href === pathname ? "page" : undefined}
                    className={`flex min-h-11 items-center rounded-xl px-2 text-sm leading-tight focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-link ${
                      link.href === pathname
                        ? "bg-accent font-bold text-foreground-strong"
                        : "text-foreground hover:bg-accent-soft"
                    }`}
                  >
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </Sheet>
        )}
        {open === "more" && (
          <Sheet ref={sheetRef} id={morePanelId} title="Everything">
            <div className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
              {NAV_GROUPS.map((group) => (
                <section key={group.id} aria-labelledby={`${morePanelId}-${group.id}`}>
                  <h3
                    id={`${morePanelId}-${group.id}`}
                    className="mb-1 px-2 font-hand text-lg leading-tight text-foreground-strong"
                  >
                    {group.label}
                  </h3>
                  <GroupLinks group={group} currentHref={currentHref} onPick={close} columns />
                </section>
              ))}
            </div>
            <div className="mt-2 border-t border-dashed border-perforation pt-2">
              <LogOut />
            </div>
          </Sheet>
        )}
        <ul className="mx-auto grid max-w-2xl grid-cols-5">
          <li>
            <TabLink href="/" label="Home" current={currentTab === "home"} icon={<HomeIcon />} onPick={close} />
          </li>
          <li>
            <TabLink
              href="/reading"
              label="Reading"
              current={currentTab === "reading"}
              icon={<BookIcon />}
              onPick={close}
            />
          </li>
          <li className="flex justify-center">
            <button
              ref={addRef}
              type="button"
              aria-expanded={open === "add"}
              aria-controls={addPanelId}
              onClick={() => toggle("add")}
              className="flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl text-xs font-bold text-foreground-strong focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-link"
            >
              <span
                className={`flex h-9 w-9 items-center justify-center rounded-full border-2 border-accent-strong shadow-sm transition-transform ${
                  open === "add" ? "rotate-45 bg-surface" : "bg-accent"
                }`}
              >
                <PlusIcon />
              </span>
              Add
            </button>
          </li>
          <li>
            <TabLink
              href="/tbr"
              label="To read"
              current={currentTab === "to-read"}
              icon={<BookmarkIcon />}
              onPick={close}
            />
          </li>
          <li>
            <button
              ref={moreRef}
              type="button"
              aria-expanded={open === "more"}
              aria-controls={morePanelId}
              onClick={() => toggle("more")}
              className={tabClass(currentTab === "more")}
            >
              <IconPill current={currentTab === "more"}>
                <MoreIcon />
              </IconPill>
              More
            </button>
          </li>
        </ul>
      </nav>
    </>
  );
}

// Focus rings show only for keyboard focus (focus-visible), drawn inside the
// tab: the bar stays on screen across pages, so a tapped tab keeps focus,
// and a plain focus ring stayed around it as a clipped box on phones.
function tabClass(current: boolean): string {
  return `flex min-h-14 w-full flex-col items-center justify-center gap-0.5 rounded-2xl text-xs focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-link ${
    current ? "font-bold text-foreground-strong" : "text-foreground-muted"
  }`;
}

// A tab that goes to a page. aria-current marks the tab for the section
// you're in, which may be a page below the tab's own (a book's page under
// Home), so it says "true" unless you're on the tab's page itself.
function TabLink({
  href,
  label,
  current,
  icon,
  onPick,
}: {
  href: string;
  label: string;
  current: boolean;
  icon: ReactNode;
  onPick: () => void;
}) {
  const pathname = usePathname() ?? "";
  return (
    <Link
      href={href}
      onClick={onPick}
      aria-current={current ? (pathname === href ? "page" : "true") : undefined}
      className={tabClass(current)}
    >
      <PendingPill current={current}>{icon}</PendingPill>
      {label}
    </Link>
  );
}

// The tapped tab's icon pulses until its page starts to show (useLinkStatus
// must sit inside the Link), so a tap always gets an answer at once. With
// reduced motion it is only filled in, without the pulse.
function PendingPill({ current, children }: { current: boolean; children: ReactNode }) {
  const { pending } = useLinkStatus();
  return (
    <span className={pending ? "motion-safe:animate-pulse" : undefined}>
      <IconPill current={current || pending}>{children}</IconPill>
    </span>
  );
}

function IconPill({ current, children }: { current: boolean; children: ReactNode }) {
  return (
    <span className={`flex h-7 w-11 items-center justify-center rounded-full ${current ? "bg-accent" : ""}`}>
      {children}
    </span>
  );
}

function Sheet({
  ref,
  id,
  title,
  children,
}: {
  ref: Ref<HTMLDivElement>;
  id: string;
  title: string;
  children: ReactNode;
}) {
  return (
    <div
      ref={ref}
      id={id}
      className="paper-card absolute inset-x-2 bottom-full mb-2 max-h-[calc(100dvh-9rem)] overflow-y-auto p-3"
    >
      <h2 className="mb-1 px-2 font-display text-sm font-bold uppercase tracking-wide text-foreground-muted">
        {title}
      </h2>
      {children}
    </div>
  );
}

const iconProps = {
  "aria-hidden": true,
  viewBox: "0 0 24 24",
  className: "h-5 w-5 text-accent-strong",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 2,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function HomeIcon() {
  return (
    <svg {...iconProps}>
      <path d="M4 11.5 12 5l8 6.5V19a1 1 0 0 1-1 1h-4.5v-5h-5v5H5a1 1 0 0 1-1-1z" />
    </svg>
  );
}

function BookIcon() {
  return (
    <svg {...iconProps}>
      <path d="M12 7c-1.8-1.3-4.3-2-7.5-2v12.5c3.2 0 5.7.7 7.5 2 1.8-1.3 4.3-2 7.5-2V5c-3.2 0-5.7.7-7.5 2z" />
      <path d="M12 7v12.5" />
    </svg>
  );
}

function BookmarkIcon() {
  return (
    <svg {...iconProps}>
      <path d="M7 4h10a1 1 0 0 1 1 1v15l-6-4-6 4V5a1 1 0 0 1 1-1z" />
    </svg>
  );
}

function MoreIcon() {
  return (
    <svg {...iconProps}>
      <circle cx="6" cy="12" r="1.3" fill="currentColor" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" />
      <circle cx="18" cy="12" r="1.3" fill="currentColor" />
    </svg>
  );
}

function PlusIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-5 w-5 text-foreground-strong">
      <path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" />
    </svg>
  );
}
