import type { PreorderStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { normalizeTitle } from "@/lib/matching";
import { authorKey } from "@/lib/readingDiversity";
import { OPEN_STATUSES, todayDateOnly } from "@/lib/preorderFields";

// The Coming Soon list (issue #106): books that aren't out yet, earliest
// release first, so the owner can see what comes out next and when. It reads
// two places, both behind the login:
//   - TBR books not owned yet whose release date is today or later (the
//     release date box on each /tbr row, or the one on /tbr/new);
//   - open preorders (candidate, ordered or shipped) with a release date of
//     today or later, for books that aren't on the TBR list that way, such as
//     a preorder added straight on /preorders/new.
// A TBR book with an open preorder is listed once, by the TBR book's date,
// with the preorder's status beside it. That includes a preorder added on
// /preorders/new with no link to the TBR book: it counts as that book's when
// the titles match the way findOpenPreorderFor (src/lib/preorders.ts) matches
// them, so the book isn't listed twice. Nothing here is ever written: the
// list is read fresh from the saved dates on each page load.

export interface ComingSoonPreorder {
  id: string;
  status: PreorderStatus;
}

export interface ComingSoonEntry {
  // "tbr-<id>" or "preorder-<id>", unique across both sources.
  key: string;
  title: string;
  author: string | null;
  coverImagePath: string | null;
  // A UTC-midnight calendar day, as a DATE column reads back.
  releaseDate: Date;
  // Whole days from today: 0 is today, 1 tomorrow.
  daysAway: number;
  // The TBR row this came from, or null for a preorder with no TBR row here.
  tbrItemId: string | null;
  preorder: ComingSoonPreorder | null;
}

export interface ComingSoonMonth {
  // "2027-01", for an anchor id.
  key: string;
  // "January 2027".
  label: string;
  entries: ComingSoonEntry[];
}

export interface ComingSoonTbrRow {
  id: string;
  title: string;
  author: string | null;
  coverImagePath: string | null;
  releaseDate: Date | null;
}

export interface ComingSoonPreorderRow {
  id: string;
  title: string;
  author: string | null;
  status: PreorderStatus;
  releaseDate: Date | null;
  tbrItemId: string | null;
  createdAt: Date;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function isOpen(status: PreorderStatus): boolean {
  return (OPEN_STATUSES as readonly string[]).includes(status);
}

// The title key for matching an unlinked preorder to a TBR book.
// normalizeTitle drops letters outside plain ASCII, so a title written
// entirely in another script (三体) would come out empty and match every
// other such title; those fall back to the title itself, lowercased with
// its spaces collapsed.
function titleKey(title: string): string {
  const normalized = normalizeTitle(title);
  if (normalized) return normalized;
  return `raw:${title.toLowerCase().replace(/\s+/g, " ").trim()}`;
}

// Two records can be the same book only when their authors don't conflict:
// either one has no author saved, or both name the same author by authorKey
// (src/lib/readingDiversity.ts), which sets aside case, accents, punctuation
// and word order, so "Sanderson, Brandon" and "Brandon Sanderson" agree.
function authorsAgree(a: string | null, b: string | null): boolean {
  if (!a?.trim() || !b?.trim()) return true;
  return authorKey(a) === authorKey(b);
}

// Earliest release first, then by title, so the order never wobbles.
function byReleaseThenTitle(a: ComingSoonEntry, b: ComingSoonEntry): number {
  const diff = a.releaseDate.getTime() - b.releaseDate.getTime();
  if (diff !== 0) return diff;
  return a.title.localeCompare(b.title, undefined, { sensitivity: "base" });
}

// The pure part: turns unowned TBR rows and preorders into the list. Rows
// with no release date, or one before today, are left out; so are closed
// (received or cancelled) preorders.
export function buildComingSoon(
  tbrRows: ComingSoonTbrRow[],
  preorders: ComingSoonPreorderRow[],
  now: Date = new Date(),
): ComingSoonEntry[] {
  const today = todayDateOnly(now).getTime();
  const daysAway = (date: Date) => Math.round((date.getTime() - today) / DAY_MS);

  const openPreorders = preorders
    .filter((p) => isOpen(p.status))
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  // The oldest open preorder for each TBR row, like the flag on /tbr.
  const preorderByTbr = new Map<string, ComingSoonPreorderRow>();
  for (const p of openPreorders) {
    if (p.tbrItemId && !preorderByTbr.has(p.tbrItemId)) preorderByTbr.set(p.tbrItemId, p);
  }

  // Open preorders with no TBR link, oldest first, by normalized title.
  const unlinkedByTitle = new Map<string, ComingSoonPreorderRow[]>();
  for (const p of openPreorders) {
    if (p.tbrItemId) continue;
    const key = titleKey(p.title);
    unlinkedByTitle.set(key, [...(unlinkedByTitle.get(key) ?? []), p]);
  }

  const entries: ComingSoonEntry[] = [];
  const listedTbrIds = new Set<string>();
  // Unlinked preorders already shown on a TBR book's entry.
  const usedPreorderIds = new Set<string>();
  for (const row of tbrRows) {
    if (!row.releaseDate || row.releaseDate.getTime() < today) continue;
    const titleMatches = (unlinkedByTitle.get(titleKey(row.title)) ?? []).filter((p) =>
      authorsAgree(p.author, row.author),
    );
    const preorder =
      preorderByTbr.get(row.id) ?? titleMatches.find((p) => !usedPreorderIds.has(p.id));
    // Every unlinked preorder with this title (and no other author) belongs
    // to this book, so none of them is listed again on its own.
    for (const p of titleMatches) usedPreorderIds.add(p.id);
    listedTbrIds.add(row.id);
    entries.push({
      key: `tbr-${row.id}`,
      title: row.title,
      author: row.author,
      coverImagePath: row.coverImagePath,
      releaseDate: row.releaseDate,
      daysAway: daysAway(row.releaseDate),
      tbrItemId: row.id,
      preorder: preorder ? { id: preorder.id, status: preorder.status } : null,
    });
  }

  // Preorders listed on their own below.
  const listedPreorders: ComingSoonPreorderRow[] = [];
  // Same book as an already-listed preorder: same title, no conflicting
  // author, and not linked to two different TBR books.
  const sameBookAsListed = (p: ComingSoonPreorderRow) =>
    listedPreorders.some(
      (other) =>
        titleKey(other.title) === titleKey(p.title) &&
        authorsAgree(other.author, p.author) &&
        (other.tbrItemId === null || p.tbrItemId === null || other.tbrItemId === p.tbrItemId),
    );
  for (const p of openPreorders) {
    if (p.tbrItemId && listedTbrIds.has(p.tbrItemId)) continue;
    if (usedPreorderIds.has(p.id)) continue;
    if (!p.releaseDate || p.releaseDate.getTime() < today) continue;
    // One entry per book: a later open preorder for the same TBR book, or
    // for the same book by sameBookAsListed, is skipped, like the flag on
    // /tbr (oldest first). That covers a linked and an unlinked preorder for
    // one book whose TBR row has no date of its own (or one that has passed).
    if (sameBookAsListed(p)) continue;
    listedPreorders.push(p);
    if (p.tbrItemId) listedTbrIds.add(p.tbrItemId);
    entries.push({
      key: `preorder-${p.id}`,
      title: p.title,
      author: p.author,
      coverImagePath: null,
      releaseDate: p.releaseDate,
      daysAway: daysAway(p.releaseDate),
      tbrItemId: null,
      preorder: { id: p.id, status: p.status },
    });
  }

  return entries.sort(byReleaseThenTitle);
}

// Splits a sorted list into calendar months, in the order given.
export function groupByMonth(entries: ComingSoonEntry[]): ComingSoonMonth[] {
  const months: ComingSoonMonth[] = [];
  for (const entry of entries) {
    const key = entry.releaseDate.toISOString().slice(0, 7);
    let month = months[months.length - 1];
    if (!month || month.key !== key) {
      month = {
        key,
        label: entry.releaseDate.toLocaleDateString("en-US", {
          timeZone: "UTC",
          month: "long",
          year: "numeric",
        }),
        entries: [],
      };
      months.push(month);
    }
    month.entries.push(entry);
  }
  return months;
}

// "Out today", "Out tomorrow", "In 12 days".
export function daysAwayLabel(daysAway: number): string {
  if (daysAway <= 0) return "Out today";
  if (daysAway === 1) return "Out tomorrow";
  return `In ${daysAway} days`;
}

export interface ComingSoon {
  entries: ComingSoonEntry[];
  // Unowned TBR books with no release date saved, so the page can say how
  // many could still be added.
  undatedTbrCount: number;
}

export async function getComingSoon(now: Date = new Date()): Promise<ComingSoon> {
  const today = todayDateOnly(now);
  const [tbrRows, preorders, undatedTbrCount] = await Promise.all([
    prisma.goodreadsTbrItem.findMany({
      where: { owned: false, releaseDate: { gte: today } },
      select: { id: true, title: true, author: true, coverImagePath: true, releaseDate: true },
    }),
    prisma.preorder.findMany({
      where: { status: { in: [...OPEN_STATUSES] } },
      select: {
        id: true,
        title: true,
        author: true,
        status: true,
        releaseDate: true,
        tbrItemId: true,
        createdAt: true,
      },
    }),
    prisma.goodreadsTbrItem.count({ where: { owned: false, releaseDate: null } }),
  ]);
  return { entries: buildComingSoon(tbrRows, preorders, now), undatedTbrCount };
}
