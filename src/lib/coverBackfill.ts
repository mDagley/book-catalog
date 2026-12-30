// The bulk cover fill (issue #125): finds covers by title and author for
// books the ISBN cover lookup (catalogCovers.ts, tbrCovers.ts) can't help,
// shows each find for a yes, and saves only the ticked ones, downloaded into
// the uploads folder like every other cover.
//
// Which books it has looked at is saved on the row the cover would go on
// (the book's oldest print copy, or the to-buy row): coverSearchedAt and
// coverSearchResult (no_match, skipped or saved). So each "Find covers" run
// moves on to books it hasn't looked at, and the page can say what's left,
// without searching anything again (see the data freshness note in
// CLAUDE.md). "Search again" takes in the books looked at before.

import { prisma } from "@/lib/prisma";
import { saveCoverFromUrl } from "@/lib/books";
import { catalogLookupIsbn } from "@/lib/catalogCovers";
import { deleteCoverImage } from "@/lib/coverStorage";
import { findCoverByTitle, isFoundCoverUrl, type CoverSearchResult, type FoundCover } from "@/lib/coverSearch";
import {
  ensureHandPickedCoversMarked,
  HAND_PICKED_DIGITAL_COVER_COUNT,
  NO_HAND_PICKED_DIGITAL_COVER,
} from "@/lib/coverHand";

export const BACKFILL_LISTS = ["catalog", "tbr"] as const;
export type BackfillList = (typeof BACKFILL_LISTS)[number];

export function parseBackfillList(value: string): BackfillList | null {
  return (BACKFILL_LISTS as readonly string[]).includes(value) ? (value as BackfillList) : null;
}

// Books looked up per "Find covers" press: enough to make headway, few
// enough that the press answers in seconds and Open Library isn't flooded.
export const FIND_BATCH_SIZE = 20;
const SEARCH_CONCURRENCY = 4;
// The most finds one "Save ticked covers" press takes.
export const MAX_SAVE_DECISIONS = 50;
export const STATUS_EXAMPLES = 10;

export type SearchResultMark = "no_match" | "skipped" | "saved";

export interface BackfillBook {
  // The book (catalog) or to-buy row the cover is for.
  id: string;
  // The row the cover goes on: the oldest print copy, or the to-buy row.
  targetId: string;
  title: string;
  author: string | null;
  href: string;
}

interface Candidate extends BackfillBook {
  searchedAt: Date | null;
  searchResult: string | null;
}

export interface BackfillStatus {
  // Books with no cover that only this fill can help (no ISBN lookup left).
  total: number;
  notSearched: number;
  // Looked at, nothing found: these need an ISBN or a cover picked by hand.
  noMatch: number;
  noMatchExamples: BackfillBook[];
  // A cover was found and left unticked (or saved and later removed).
  skipped: number;
  skippedExamples: BackfillBook[];
}

const noCover = { coverImagePath: { not: null } };
const copyOrder = [{ createdAt: "asc" as const }, { id: "asc" as const }];

// Catalog books with a print copy and no print cover. Audiobookshelf art on
// an ebook or audiobook copy doesn't count as a cover here, since the print
// cover shows in front of it (issue #176); an ebook or audiobook cover the
// owner saved by hand does, so those books are left alone.
async function catalogCandidates(): Promise<Candidate[]> {
  await ensureHandPickedCoversMarked();
  const books = await prisma.book.findMany({
    where: {
      copies: { some: {}, none: noCover },
      ...NO_HAND_PICKED_DIGITAL_COVER,
    },
    select: {
      id: true,
      title: true,
      author: true,
      isbn: true,
      copies: {
        select: { id: true, isbn: true, coverCheckedIsbn: true, coverSearchedAt: true, coverSearchResult: true },
        orderBy: copyOrder,
      },
      ebookCopies: { select: { isbn: true } },
      audiobookCopies: { select: { isbn: true } },
    },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  const out: Candidate[] = [];
  for (const book of books) {
    const target = book.copies[0];
    // A book with an ISBN not looked up yet is left to the ISBN lookup.
    const isbn = catalogLookupIsbn(book);
    if (isbn !== null && target.coverCheckedIsbn !== isbn) continue;
    out.push({
      id: book.id,
      targetId: target.id,
      title: book.title,
      author: book.author,
      href: `/books/${book.id}`,
      searchedAt: target.coverSearchedAt,
      searchResult: target.coverSearchResult,
    });
  }
  return out;
}

async function tbrCandidates(): Promise<Candidate[]> {
  const items = await prisma.goodreadsTbrItem.findMany({
    where: {
      owned: false,
      coverImagePath: null,
      // No ISBN, or the ISBN lookup has already had its try.
      OR: [{ isbn: null }, { isbn: "" }, { coverCheckedAt: { not: null } }],
    },
    select: { id: true, title: true, author: true, coverSearchedAt: true, coverSearchResult: true },
    orderBy: [{ title: "asc" }, { id: "asc" }],
  });
  return items.map((item) => ({
    id: item.id,
    targetId: item.id,
    title: item.title,
    author: item.author,
    href: `/tbr?q=${encodeURIComponent(item.title)}`,
    searchedAt: item.coverSearchedAt,
    searchResult: item.coverSearchResult,
  }));
}

function candidatesFor(list: BackfillList): Promise<Candidate[]> {
  return list === "catalog" ? catalogCandidates() : tbrCandidates();
}

function toBook({ id, targetId, title, author, href }: Candidate): BackfillBook {
  return { id, targetId, title, author, href };
}

export function summarize(candidates: Candidate[]): BackfillStatus {
  const noMatch = candidates.filter((c) => c.searchedAt !== null && c.searchResult === "no_match");
  const skipped = candidates.filter((c) => c.searchedAt !== null && c.searchResult !== "no_match");
  return {
    total: candidates.length,
    notSearched: candidates.filter((c) => c.searchedAt === null).length,
    noMatch: noMatch.length,
    noMatchExamples: noMatch.slice(0, STATUS_EXAMPLES).map(toBook),
    skipped: skipped.length,
    skippedExamples: skipped.slice(0, STATUS_EXAMPLES).map(toBook),
  };
}

export async function getBackfillStatus(list: BackfillList): Promise<BackfillStatus> {
  return summarize(await candidatesFor(list));
}

// Records that a book was looked at, only while its row still has no cover.
async function mark(list: BackfillList, targetId: string, result: SearchResultMark): Promise<void> {
  const where = { id: targetId, coverImagePath: null };
  const data = { coverSearchedAt: new Date(), coverSearchResult: result };
  if (list === "catalog") await prisma.physicalCopy.updateMany({ where, data });
  else await prisma.goodreadsTbrItem.updateMany({ where, data });
}

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const results: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      results[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return results;
}

export interface CoverProposal extends BackfillBook {
  cover: FoundCover;
}

export interface FindReport {
  list: BackfillList;
  proposals: CoverProposal[];
  noMatch: BackfillBook[];
  // Open Library couldn't be asked; these are tried again next run.
  failed: BackfillBook[];
  status: BackfillStatus;
}

// The next books to look at: never looked at first, then (with searchAgain)
// those looked at longest ago.
export function pickDue(candidates: Candidate[], searchAgain: boolean, limit: number): Candidate[] {
  const fresh = candidates.filter((c) => c.searchedAt === null);
  if (!searchAgain) return fresh.slice(0, limit);
  const old = candidates
    .filter((c) => c.searchedAt !== null)
    .sort((a, b) => a.searchedAt!.getTime() - b.searchedAt!.getTime());
  return [...fresh, ...old].slice(0, limit);
}

// Looks up the next batch. Saves no cover: a find is only offered. Books
// with no find are marked no_match so the next run moves on.
export async function findCovers(
  list: BackfillList,
  options: {
    searchAgain?: boolean;
    limit?: number;
    search?: (book: { title: string; author: string | null }) => Promise<CoverSearchResult>;
  } = {},
): Promise<FindReport> {
  const search = options.search ?? findCoverByTitle;
  const due = pickDue(await candidatesFor(list), options.searchAgain ?? false, options.limit ?? FIND_BATCH_SIZE);
  const results = await mapLimit(due, SEARCH_CONCURRENCY, async (book) => ({
    book,
    result: await search({ title: book.title, author: book.author }).catch(
      (): CoverSearchResult => ({ status: "failed" }),
    ),
  }));

  const report: FindReport = { list, proposals: [], noMatch: [], failed: [], status: summarize([]) };
  for (const { book, result } of results) {
    if (result.status === "found") {
      report.proposals.push({ ...toBook(book), cover: result.cover });
    } else if (result.status === "no_match") {
      await mark(list, book.targetId, "no_match");
      report.noMatch.push(toBook(book));
    } else {
      report.failed.push(toBook(book));
    }
  }
  report.status = await getBackfillStatus(list);
  return report;
}

export interface CoverDecision {
  targetId: string;
  coverUrl: string;
  save: boolean;
}

export function parseDecisions(raw: string): CoverDecision[] | { error: string } {
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return { error: "Nothing to save. Press Find covers first." };
  }
  if (!Array.isArray(data) || data.length === 0) return { error: "Nothing to save. Press Find covers first." };
  if (data.length > MAX_SAVE_DECISIONS) return { error: `Save at most ${MAX_SAVE_DECISIONS} at a time.` };
  const seen = new Set<string>();
  const decisions: CoverDecision[] = [];
  for (const entry of data) {
    const item = (entry ?? {}) as Record<string, unknown>;
    const targetId = typeof item.targetId === "string" ? item.targetId.trim() : "";
    const coverUrl = typeof item.coverUrl === "string" ? item.coverUrl.trim() : "";
    // Only covers this fill found: Open Library cover ids, nothing else.
    if (!targetId || !isFoundCoverUrl(coverUrl) || seen.has(targetId)) continue;
    seen.add(targetId);
    decisions.push({ targetId, coverUrl, save: item.save === true });
  }
  if (decisions.length === 0) return { error: "Nothing to save. Press Find covers first." };
  return decisions;
}

export interface SaveReport {
  list: BackfillList;
  saved: BackfillBook[];
  // Left unticked: marked skipped, so they aren't offered again unless
  // "Search again" is ticked.
  skipped: number;
  // Got a cover some other way meanwhile (a hand pick, a sync); left alone.
  alreadyCovered: BackfillBook[];
  // The download or save failed; nothing changed, so they're offered again.
  failed: BackfillBook[];
  // No longer in this list (removed, or now owned); nothing changed.
  gone: number;
  status: BackfillStatus;
}

// Is the cover still wanted on this row? For the catalog: the copy is still
// its book's oldest print copy, no print copy has a cover, and no ebook or
// audiobook cover was saved by hand.
async function stillCoverless(
  tx: Pick<typeof prisma, "book" | "physicalCopy" | "goodreadsTbrItem">,
  list: BackfillList,
  targetId: string,
): Promise<boolean> {
  if (list === "tbr") {
    const item = await tx.goodreadsTbrItem.findUnique({ where: { id: targetId }, select: { coverImagePath: true } });
    return item !== null && item.coverImagePath === null;
  }
  const copy = await tx.physicalCopy.findUnique({ where: { id: targetId }, select: { bookId: true } });
  if (!copy) return false;
  const book = await tx.book.findUnique({
    where: { id: copy.bookId },
    select: {
      copies: { select: { id: true, coverImagePath: true }, orderBy: copyOrder },
      _count: { select: HAND_PICKED_DIGITAL_COVER_COUNT },
    },
  });
  return Boolean(
    book &&
      book.copies[0]?.id === targetId &&
      book.copies.every((c) => c.coverImagePath === null) &&
      book._count.ebookCopies === 0 &&
      book._count.audiobookCopies === 0,
  );
}

async function describeTarget(list: BackfillList, targetId: string): Promise<BackfillBook | null> {
  if (list === "tbr") {
    const item = await prisma.goodreadsTbrItem.findUnique({
      where: { id: targetId },
      select: { id: true, title: true, author: true },
    });
    return item
      ? { id: item.id, targetId, title: item.title, author: item.author, href: `/tbr?q=${encodeURIComponent(item.title)}` }
      : null;
  }
  const copy = await prisma.physicalCopy.findUnique({
    where: { id: targetId },
    select: { book: { select: { id: true, title: true, author: true } } },
  });
  return copy
    ? { id: copy.book.id, targetId, title: copy.book.title, author: copy.book.author, href: `/books/${copy.book.id}` }
    : null;
}

// Downloads and saves each ticked cover; marks each unticked one skipped.
export async function saveFoundCovers(
  list: BackfillList,
  decisions: CoverDecision[],
): Promise<SaveReport> {
  const report: SaveReport = {
    list,
    saved: [],
    skipped: 0,
    alreadyCovered: [],
    failed: [],
    gone: 0,
    status: summarize([]),
  };
  for (const decision of decisions) {
    const book = await describeTarget(list, decision.targetId);
    if (!book || (list === "tbr" && !(await isUnownedTbr(decision.targetId)))) {
      report.gone++;
      continue;
    }
    if (!decision.save) {
      await mark(list, decision.targetId, "skipped");
      report.skipped++;
      continue;
    }
    if (!(await stillCoverless(prisma, list, decision.targetId))) {
      report.alreadyCovered.push(book);
      continue;
    }
    const download = await saveCoverFromUrl(decision.coverUrl);
    if ("error" in download) {
      report.failed.push(book);
      continue;
    }
    const { coverImagePath } = download;
    let saved = false;
    try {
      saved = await prisma.$transaction(async (tx) => {
        // The row is locked and checked again: the download took a while,
        // and a cover picked by hand meanwhile always wins.
        const locked =
          list === "catalog"
            ? await tx.$queryRaw<{ id: string }[]>`
                SELECT id FROM "PhysicalCopy" WHERE id = ${decision.targetId} FOR UPDATE`
            : await tx.$queryRaw<{ id: string }[]>`
                SELECT id FROM "GoodreadsTbrItem" WHERE id = ${decision.targetId} FOR UPDATE`;
        if (locked.length === 0 || !(await stillCoverless(tx, list, decision.targetId))) return false;
        const data = { coverImagePath, coverSearchedAt: new Date(), coverSearchResult: "saved" };
        if (list === "catalog") await tx.physicalCopy.update({ where: { id: decision.targetId }, data });
        else await tx.goodreadsTbrItem.update({ where: { id: decision.targetId }, data });
        return true;
      });
    } catch {
      saved = await rowUsesCover(list, decision.targetId, coverImagePath);
      if (!saved) {
        await deleteCoverImage(coverImagePath).catch(() => {});
        report.failed.push(book);
        continue;
      }
    }
    if (saved) {
      report.saved.push(book);
    } else {
      await deleteCoverImage(coverImagePath).catch(() => {});
      report.alreadyCovered.push(book);
    }
  }
  report.status = await getBackfillStatus(list);
  return report;
}

async function isUnownedTbr(id: string): Promise<boolean> {
  const item = await prisma.goodreadsTbrItem.findUnique({ where: { id }, select: { owned: true } });
  return item !== null && !item.owned;
}

async function rowUsesCover(list: BackfillList, targetId: string, coverImagePath: string): Promise<boolean> {
  try {
    const row =
      list === "catalog"
        ? await prisma.physicalCopy.findUnique({ where: { id: targetId }, select: { coverImagePath: true } })
        : await prisma.goodreadsTbrItem.findUnique({ where: { id: targetId }, select: { coverImagePath: true } });
    return row?.coverImagePath === coverImagePath;
  } catch {
    // Can't tell, so the file is kept rather than risk a broken cover.
    return true;
  }
}
