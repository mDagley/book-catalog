// The parts of the hand-set tags (issue #116) that need no database, so
// client forms can use them too. The rest is in src/lib/shelfTags.ts, which
// re-exports all of this.
//
// Tags sort books into the owner's own groups. The first use is whose book
// it is: "Mine", "Jonathan's" or "Shared". A book or a TBR row can carry any
// number of them. They are called "Tags" in the app and "shelf tags" in the
// code, because src/lib/tags.ts already means the genre and themes, which
// describe the book itself rather than the owner's shelves.

import { NO_TAG } from "@/lib/tagFields";

export { NO_TAG };

export const MAX_SHELF_TAG_LENGTH = 50;
export const MAX_SHELF_TAGS = 20;

// Offered on the forms before any book carries them, for the ownership use
// the feature was asked for (issue #116). Once a tag is in use, its stored
// spelling is what the forms offer.
export const SUGGESTED_SHELF_TAGS = ["Mine", "Jonathan's", "Shared"] as const;

// The lists that carry these tags.
export type ShelfTagList = "catalog" | "tbr";

// Inner spaces squeezed to one.
function cleanShelfTag(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

// Two tags are the same tag when they match ignoring case and apostrophes,
// so "jonathans", "Jonathan's" and "Jonathan’s" are one tag, however it was
// typed.
export function shelfTagKey(tag: string): string {
  return cleanShelfTag(tag).toLowerCase().replace(/['’‘`]/g, "");
}

// Tags as typed: separated by commas, semicolons or new lines. Blank pieces
// are dropped and repeats kept once, first spelling first.
export function splitShelfTags(raw: string): string[] {
  const seen = new Set<string>();
  const tags: string[] = [];
  for (const piece of raw.split(/[,;\n]/)) {
    const tag = cleanShelfTag(piece);
    const key = shelfTagKey(tag);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    tags.push(tag);
  }
  return tags;
}

// NO_TAG means "no tags yet" in a filter, so it can't be saved as a tag.
function isReservedShelfTag(tag: string): boolean {
  return shelfTagKey(tag) === shelfTagKey(NO_TAG);
}

const RESERVED_TAG_ERROR = `"${NO_TAG}" can't be used as a tag`;

// The tags field of a form. "" clears every tag.
// allowOverLimit skips the count check, for a caller that checks it against
// the row's current tags itself (see src/lib/shelfTags.ts).
export function parseShelfTagInput(
  raw: string,
  { allowOverLimit = false }: { allowOverLimit?: boolean } = {},
): { tags: string[] } | { error: string } {
  const tags = splitShelfTags(raw);
  if (tags.some(isReservedShelfTag)) return { error: RESERVED_TAG_ERROR };
  if (!allowOverLimit && tags.length > MAX_SHELF_TAGS) return { error: `Use ${MAX_SHELF_TAGS} tags or fewer` };
  if (tags.some((tag) => tag.length > MAX_SHELF_TAG_LENGTH)) {
    return { error: `Each tag must be ${MAX_SHELF_TAG_LENGTH} characters or fewer` };
  }
  return { tags };
}

// One tag typed for a bulk change. Commas aren't allowed, since a tag list
// is written with them.
export function parseSingleShelfTag(raw: string): { tag: string } | { error: string } {
  const tag = cleanShelfTag(raw);
  if (!shelfTagKey(tag)) return { error: "Type or pick a tag" };
  if (/[,;\n]/.test(tag)) return { error: "Add or remove one tag at a time" };
  if (isReservedShelfTag(tag)) return { error: RESERVED_TAG_ERROR };
  if (tag.length > MAX_SHELF_TAG_LENGTH) {
    return { error: `A tag must be ${MAX_SHELF_TAG_LENGTH} characters or fewer` };
  }
  return { tag };
}

export function formatShelfTags(tags: readonly string[]): string {
  return tags.join(", ");
}

// A tag filter from the URL: a tag, NO_TAG ("no tags yet", only where
// allowNone), or undefined for no filter. Over-long values can't be a stored
// tag, so they're dropped.
export function parseShelfTagFilterParam(
  value: string | string[] | undefined,
  { allowNone = true }: { allowNone?: boolean } = {},
): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined) return undefined;
  if (raw === NO_TAG) return allowNone ? NO_TAG : undefined;
  const tag = cleanShelfTag(raw);
  return shelfTagKey(tag) && tag.length <= MAX_SHELF_TAG_LENGTH ? tag : undefined;
}

// A tag filter typed by hand ("jonathans") gets the spelling stored on the
// list ("Jonathan's"), so it matches. A tag no row carries stays as typed.
export function resolveShelfTagFilter(tag: string | undefined, options: readonly string[]): string | undefined {
  if (!tag || tag === NO_TAG) return tag;
  const key = shelfTagKey(tag);
  return options.find((option) => shelfTagKey(option) === key) ?? tag;
}

// Show only books with `tag` (or with no tags at all, for NO_TAG), and leave
// out books with `notTag`. Both can be set at once ("Shared, but not
// Jonathan's" makes no sense, but "anything except Jonathan's" does).
export interface ShelfTagFilter {
  tag?: string;
  notTag?: string;
}

// The same test as shelfTagFilterWhere, for rows already read (the TBR list
// is put together in memory). Compares by shelfTagKey.
export function matchesShelfTagFilter(row: { shelfTags: readonly string[] }, filter: ShelfTagFilter): boolean {
  const keys = row.shelfTags.map(shelfTagKey);
  if (filter.tag === NO_TAG) {
    if (keys.length > 0) return false;
  } else if (filter.tag) {
    if (!keys.includes(shelfTagKey(filter.tag))) return false;
  }
  if (filter.notTag && filter.notTag !== NO_TAG && keys.includes(shelfTagKey(filter.notTag))) {
    return false;
  }
  return true;
}

// A row's tags with `tag` added (if no tag with its key is there yet) or
// removed (every spelling with its key). For bulk changes.
export function applyShelfTagChange(tags: readonly string[], tag: string, mode: "add" | "remove"): string[] {
  const key = shelfTagKey(tag);
  if (mode === "remove") return tags.filter((existing) => shelfTagKey(existing) !== key);
  if (tags.some((existing) => shelfTagKey(existing) === key)) return [...tags];
  return [...tags, tag];
}

// Several rows' tags together, each tag once, in first-seen order. Used when
// duplicate books are merged, so no hand-set tag is lost.
export function mergeShelfTagLists(...lists: readonly (readonly string[])[]): string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const list of lists) {
    for (const tag of list) {
      const key = shelfTagKey(tag);
      if (!key || seen.has(key)) continue;
      seen.add(key);
      merged.push(tag);
    }
  }
  return merged;
}

// The tags a form offers to pick from: those in use, then the suggestions
// not already among them, A to Z within each.
export function shelfTagChoices(inUse: readonly string[]): string[] {
  const used = new Set(inUse.map(shelfTagKey));
  return [...inUse, ...SUGGESTED_SHELF_TAGS.filter((tag) => !used.has(shelfTagKey(tag)))];
}

// The params the bulk-tag pages carry back to their list (and the list
// passes to them), so the person returns to the view they were on.
export const BULK_TAG_PARAM_NAMES = {
  catalog: ["q", "types", "format", "status", "statusMode", "genre", "theme", "tag", "notTag", "category", "sort", "startsWith", "limit"],
  tbr: ["q", "pending", "genre", "theme", "tag", "notTag", "group"],
} as const satisfies Record<ShelfTagList, readonly string[]>;

// The query string of a list's view, keeping only its own params.
export function listViewQuery(
  list: ShelfTagList,
  params: Record<string, string | string[] | undefined>,
): string {
  const out = new URLSearchParams();
  for (const name of BULK_TAG_PARAM_NAMES[list]) {
    const value = params[name];
    const first = Array.isArray(value) ? value.join(",") : value;
    if (first) out.set(name, first);
  }
  return out.toString();
}
