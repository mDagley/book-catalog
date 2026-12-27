import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import {
  NO_TAG,
  parseTagInput,
  tagKey,
  type ParsedTags,
  type TagFilter,
  type TagList,
  type TagVocabulary,
} from "@/lib/tagFields";

export * from "@/lib/tagFields";

// Genre and theme tags (issue #112). A book, a to-buy (TBR) row and a reading
// tracker entry each carry their own genre (one, free text) and themes (any
// number, free text). Both are kept with the spelling already in use: saving
// "found family" when "Found family" is on another book stores "Found
// family", so filtering by a theme finds every book that carries it and the
// filter lists show it once. The spelling is settled when a tag is saved, not
// when a list is read, matching this project's data freshness model.

// Every genre and theme already stored, across the catalog, the TBR and the
// reading tracker. Where one tag is stored with two spellings (saved before
// this existed, or by two saves at once), the first in sort order wins.
export async function getTagVocabulary(): Promise<TagVocabulary> {
  const [genreRows, themeRows] = await Promise.all([
    prisma.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT value FROM (
        SELECT "genre" AS value FROM "Book"
        UNION ALL SELECT "genre" FROM "GoodreadsTbrItem"
        UNION ALL SELECT "genre" FROM "ReadingEntry"
      ) AS genres
      WHERE value IS NOT NULL AND value <> ''
      ORDER BY value`,
    prisma.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT value FROM (
        SELECT unnest("themes") AS value FROM "Book"
        UNION ALL SELECT unnest("themes") FROM "GoodreadsTbrItem"
        UNION ALL SELECT unnest("themes") FROM "ReadingEntry"
      ) AS themes
      WHERE value IS NOT NULL AND value <> ''
      ORDER BY value`,
  ]);
  const toMap = (rows: { value: string }[]) => {
    const map = new Map<string, string>();
    for (const { value } of rows) {
      const key = tagKey(value);
      if (!map.has(key)) map.set(key, value);
    }
    return map;
  };
  return { genres: toMap(genreRows), themes: toMap(themeRows) };
}

// Gives each tag the spelling already stored, if there is one. A tag new to
// the vocabulary is added to it, so later tags in the same batch (an import)
// take the first spelling too.
export function canonicalizeTags(tags: ParsedTags, vocabulary: TagVocabulary): ParsedTags {
  const pick = (map: Map<string, string>, tag: string) => {
    const key = tagKey(tag);
    const existing = map.get(key);
    if (existing) return existing;
    map.set(key, tag);
    return tag;
  };
  const genre = tags.genre ? pick(vocabulary.genres, tags.genre) : null;
  const seen = new Set<string>();
  const themes: string[] = [];
  for (const theme of tags.themes) {
    const canonical = pick(vocabulary.themes, theme);
    if (seen.has(canonical)) continue;
    seen.add(canonical);
    themes.push(canonical);
  }
  return { genre, themes };
}

// parseTagInput, then the stored spellings. For one save.
export async function prepareTags(
  rawGenre: string,
  rawThemes: string,
): Promise<ParsedTags | { error: string }> {
  const parsed = parseTagInput(rawGenre, rawThemes);
  if ("error" in parsed) return parsed;
  if (!parsed.genre && parsed.themes.length === 0) return parsed;
  return canonicalizeTags(parsed, await getTagVocabulary());
}

export interface TagOptions {
  genres: string[];
  themes: string[];
}

function sortTags(values: string[]): string[] {
  return [...values].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
}

// The genres and themes one list holds, for its filter menus. The TBR's are
// its not-yet-owned rows, the rows the TBR page shows.
export async function listTagOptions(list: TagList): Promise<TagOptions> {
  const table =
    list === "catalog"
      ? Prisma.sql`"Book"`
      : list === "tbr"
        ? Prisma.sql`"GoodreadsTbrItem"`
        : Prisma.sql`"ReadingEntry"`;
  const where = list === "tbr" ? Prisma.sql`WHERE "owned" = false` : Prisma.empty;
  const [genreRows, themeRows] = await Promise.all([
    prisma.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT "genre" AS value FROM ${table} ${where}`,
    prisma.$queryRaw<{ value: string }[]>`
      SELECT DISTINCT unnest("themes") AS value FROM ${table} ${where}`,
  ]);
  const values = (rows: { value: string | null }[]) =>
    sortTags(rows.map((r) => r.value).filter((v): v is string => typeof v === "string" && v !== ""));
  return { genres: values(genreRows), themes: values(themeRows) };
}

// The WHERE conditions for a genre and/or theme filter. Genre matches
// ignoring case. A theme must match a stored spelling, which saving keeps to
// one per tag, so it matches exactly. Works for all three tables, which name
// the fields alike.
export function tagFilterWhere(filter: TagFilter): {
  genre?: Prisma.StringNullableFilter | null;
  themes?: Prisma.StringNullableListFilter;
}[] {
  const conditions: {
    genre?: Prisma.StringNullableFilter | null;
    themes?: Prisma.StringNullableListFilter;
  }[] = [];
  if (filter.genre === NO_TAG) conditions.push({ genre: null });
  else if (filter.genre) conditions.push({ genre: { equals: filter.genre, mode: "insensitive" } });
  if (filter.theme === NO_TAG) conditions.push({ themes: { isEmpty: true } });
  else if (filter.theme) conditions.push({ themes: { has: filter.theme } });
  return conditions;
}

