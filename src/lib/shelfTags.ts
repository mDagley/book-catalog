import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  MAX_SHELF_TAGS,
  NO_TAG,
  applyShelfTagChange,
  mergeShelfTagLists,
  parseShelfTagInput,
  shelfTagKey,
  type ShelfTagFilter,
  type ShelfTagList,
} from "@/lib/shelfTagFields";

export * from "@/lib/shelfTagFields";

// Hand-set tags on catalog books and TBR rows (issue #116), such as whose
// book it is. Like genre and themes (src/lib/tags.ts), each tag is kept with
// the spelling already in use: saving "jonathans" when "Jonathan's" is on
// another book stores "Jonathan's", so a filter finds every book carrying
// it and the menus show it once. The spelling is settled when a tag is
// saved, not when a list is read, matching this project's data freshness
// model.

// Every write of tags runs one at a time, so two saves close together can't
// each read the vocabulary before the other stores a new tag (and save two
// spellings of it), and two bulk changes can't each read a book's tags and
// overwrite the other's addition. An in-process queue is enough because the
// app runs as a single Node process, the same assumption src/lib/tbrManual.ts
// and src/lib/priceTrackingLock.ts make.
let writeQueue: Promise<unknown> = Promise.resolve();

function queued<T>(write: () => Promise<T>): Promise<T> {
  const run = writeQueue.then(write);
  // A failed write must not stop the writes queued behind it.
  writeQueue = run.catch(() => undefined);
  return run;
}

// Every tag already stored, across the catalog and the TBR: tag key -> the
// stored spelling. Where one tag is stored with two spellings, the first in
// sort order wins.
export async function getShelfTagVocabulary(): Promise<Map<string, string>> {
  const rows = await prisma.$queryRaw<{ value: string }[]>`
    SELECT DISTINCT value FROM (
      SELECT unnest("shelfTags") AS value FROM "Book"
      UNION ALL SELECT unnest("shelfTags") FROM "GoodreadsTbrItem"
    ) AS tags
    WHERE value IS NOT NULL AND value <> ''
    ORDER BY value`;
  const map = new Map<string, string>();
  for (const { value } of rows) {
    const key = shelfTagKey(value);
    if (key && !map.has(key)) map.set(key, value);
  }
  return map;
}

// Gives each tag the spelling already stored, if there is one. A tag new to
// the vocabulary joins it, so later tags in the same batch match it.
export function canonicalizeShelfTags(tags: readonly string[], vocabulary: Map<string, string>): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const tag of tags) {
    const key = shelfTagKey(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    const existing = vocabulary.get(key);
    if (existing) {
      out.push(existing);
    } else {
      vocabulary.set(key, tag);
      out.push(tag);
    }
  }
  return out;
}

// parseShelfTagInput, then the stored spellings. For one save.
export async function prepareShelfTags(raw: string): Promise<{ tags: string[] } | { error: string }> {
  const parsed = parseShelfTagInput(raw);
  if ("error" in parsed) return parsed;
  if (parsed.tags.length === 0) return parsed;
  return { tags: canonicalizeShelfTags(parsed.tags, await getShelfTagVocabulary()) };
}

// prepareShelfTags for a row that already has `current` tags. A row can be
// over MAX_SHELF_TAGS after duplicate books were merged; it may then keep
// any of the tags it has (so tags can be taken off one at a time) but not
// gain new ones while over the limit.
async function prepareShelfTagsFor(
  raw: string,
  current: readonly string[],
): Promise<{ tags: string[] } | { error: string }> {
  const parsed = parseShelfTagInput(raw, { allowOverLimit: true });
  if ("error" in parsed) return parsed;
  if (parsed.tags.length > MAX_SHELF_TAGS) {
    const had = new Set(current.map(shelfTagKey));
    if (!parsed.tags.every((tag) => had.has(shelfTagKey(tag)))) {
      return { error: `Use ${MAX_SHELF_TAGS} tags or fewer` };
    }
  }
  if (parsed.tags.length === 0) return parsed;
  return { tags: canonicalizeShelfTags(parsed.tags, await getShelfTagVocabulary()) };
}

// Puts the tags of every book in `mergeIds` onto the book `keepId`, each tag
// once, kept first (see mergeBooksData in src/lib/duplicates.ts). The
// result may be over MAX_SHELF_TAGS; no hand-set tag is dropped.
export function mergeShelfTagsInto(keepId: string, mergeIds: readonly string[]): Promise<void> {
  return queued(async () => {
    const rows = await prisma.book.findMany({
      where: { id: { in: [keepId, ...mergeIds] } },
      select: { id: true, shelfTags: true },
    });
    const keep = rows.find((row) => row.id === keepId);
    if (!keep) return;
    const merged = mergeShelfTagLists(keep.shelfTags, ...rows.filter((row) => row.id !== keepId).map((row) => row.shelfTags));
    if (merged.length === keep.shelfTags.length) return;
    await prisma.book.update({ where: { id: keepId }, data: { shelfTags: merged } });
  });
}

function sortTags(values: string[]): string[] {
  return [...values].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

// The tags one list holds, for its filter menus. The TBR's are its
// not-yet-owned rows, the rows the TBR page shows.
export async function listShelfTagOptions(list: ShelfTagList): Promise<string[]> {
  const rows =
    list === "catalog"
      ? await prisma.$queryRaw<{ value: string }[]>`
          SELECT DISTINCT unnest("shelfTags") AS value FROM "Book"`
      : await prisma.$queryRaw<{ value: string }[]>`
          SELECT DISTINCT unnest("shelfTags") AS value FROM "GoodreadsTbrItem" WHERE "owned" = false`;
  return sortTags(rows.map((r) => r.value).filter((v): v is string => typeof v === "string" && v !== ""));
}

// Every tag in use on either list, for the pickers on the edit and bulk
// forms, so a tag started on the TBR is offered on the catalog too.
export async function listAllShelfTags(): Promise<string[]> {
  return sortTags([...(await getShelfTagVocabulary()).values()]);
}

// The WHERE conditions for a tag filter on catalog books. The filter's tag
// is expected in its stored spelling (see resolveShelfTagFilter), which
// saving keeps to one per tag, so it matches exactly.
export function shelfTagFilterWhere(filter: ShelfTagFilter): Prisma.BookWhereInput[] {
  const conditions: Prisma.BookWhereInput[] = [];
  if (filter.tag === NO_TAG) conditions.push({ shelfTags: { isEmpty: true } });
  else if (filter.tag) conditions.push({ shelfTags: { has: filter.tag } });
  if (filter.notTag && filter.notTag !== NO_TAG) {
    conditions.push({ NOT: { shelfTags: { has: filter.notTag } } });
  }
  return conditions;
}

// Replaces a catalog book's tags with the ones typed. "" clears them.
export function setBookShelfTags(bookId: string, raw: string): Promise<{ ok: true } | { error: string }> {
  return queued(() => setBookShelfTagsNow(bookId, raw));
}

async function setBookShelfTagsNow(bookId: string, raw: string): Promise<{ ok: true } | { error: string }> {
  const current = await prisma.book.findUnique({ where: { id: bookId }, select: { shelfTags: true } });
  if (!current) return { error: "That book is no longer in your catalog" };
  const prepared = await prepareShelfTagsFor(raw, current.shelfTags);
  if ("error" in prepared) return prepared;
  const { count } = await prisma.book.updateMany({ where: { id: bookId }, data: { shelfTags: prepared.tags } });
  return count > 0 ? { ok: true } : { error: "That book is no longer in your catalog" };
}

// Replaces a TBR row's tags with the ones typed. "" clears them.
export function setTbrShelfTagsById(id: string, raw: string): Promise<{ ok: true } | { error: string }> {
  return queued(() => setTbrShelfTagsByIdNow(id, raw));
}

async function setTbrShelfTagsByIdNow(id: string, raw: string): Promise<{ ok: true } | { error: string }> {
  const current = await prisma.goodreadsTbrItem.findUnique({ where: { id }, select: { shelfTags: true } });
  if (!current) return { error: "That book is no longer on your TBR" };
  const prepared = await prepareShelfTagsFor(raw, current.shelfTags);
  if ("error" in prepared) return prepared;
  const { count } = await prisma.goodreadsTbrItem.updateMany({ where: { id }, data: { shelfTags: prepared.tags } });
  return count > 0 ? { ok: true } : { error: "That book is no longer on your TBR" };
}

// The most rows one bulk change can touch, the same ceiling as the longest
// list the catalog shows on one page.
export const MAX_BULK_SHELF_TAG_ROWS = 500;

// `atLimit` counts the books left alone because they already have
// MAX_SHELF_TAGS tags, so the page can say so; `unchanged` counts the rest
// left alone (they had the tag already, or didn't have it to take off, or no
// longer exist).
export type BulkShelfTagResult =
  | { changed: number; unchanged: number; atLimit: number; tag: string }
  | { error: string };

// Adds one tag to, or removes it from, each of the chosen rows (issue #116:
// "select all Star Wars titles, tag Jonathan's"). Adding takes the stored
// spelling; removing takes away every spelling of the tag. A row that
// already has the tag (or doesn't, for removing) is left alone, and so is
// an id that no longer exists. Adding never takes a row past MAX_SHELF_TAGS;
// removing always works, even on a row over it (a merge can join two books'
// tags).
export function bulkChangeShelfTag(
  list: ShelfTagList,
  rawIds: readonly string[],
  rawTag: string,
  mode: "add" | "remove",
): Promise<BulkShelfTagResult> {
  return queued(() => bulkChangeShelfTagNow(list, rawIds, rawTag, mode));
}

async function bulkChangeShelfTagNow(
  list: ShelfTagList,
  rawIds: readonly string[],
  rawTag: string,
  mode: "add" | "remove",
): Promise<BulkShelfTagResult> {
  const ids = [...new Set(rawIds.filter((id) => typeof id === "string" && id !== ""))];
  if (ids.length === 0) return { error: "Tick at least one book" };
  if (ids.length > MAX_BULK_SHELF_TAG_ROWS) {
    return { error: `Change ${MAX_BULK_SHELF_TAG_ROWS} books or fewer at a time` };
  }
  const tag = mode === "add" ? canonicalizeShelfTags([rawTag], await getShelfTagVocabulary())[0] : rawTag;
  if (!tag) return { error: "Type or pick a tag" };

  const rows =
    list === "catalog"
      ? await prisma.book.findMany({ where: { id: { in: ids } }, select: { id: true, shelfTags: true } })
      : await prisma.goodreadsTbrItem.findMany({ where: { id: { in: ids } }, select: { id: true, shelfTags: true } });

  const updates: { id: string; shelfTags: string[] }[] = [];
  let atLimit = 0;
  for (const row of rows) {
    const next = applyShelfTagChange(row.shelfTags, tag, mode);
    if (next.length === row.shelfTags.length) continue;
    if (mode === "add" && next.length > MAX_SHELF_TAGS) {
      atLimit += 1;
      continue;
    }
    updates.push({ id: row.id, shelfTags: next });
  }
  if (updates.length > 0) {
    await prisma.$transaction(
      updates.map((u) =>
        list === "catalog"
          ? prisma.book.update({ where: { id: u.id }, data: { shelfTags: u.shelfTags } })
          : prisma.goodreadsTbrItem.update({ where: { id: u.id }, data: { shelfTags: u.shelfTags } }),
      ),
    );
  }
  return { changed: updates.length, unchanged: ids.length - updates.length - atLimit, atLimit, tag };
}
