// The stored side of categories (see src/lib/categoryRules.ts for what a
// category is and how a book's is chosen). Each book's category is worked
// out when its genre or themes change, or when a pick on the Categories page
// changes, and stored on the book, so lists and the bookshelf just read it
// (this project's data freshness model). A book whose category was set by
// hand (categoryManual) keeps it.

import { prisma } from "@/lib/prisma";
import {
  categoryForLabel,
  labelKey,
  NO_CATEGORY,
  parseCategory,
  resolveCategories,
  seriesCategoryKey,
  settleSeriesCategories,
  youngAdultInner,
  type Category,
} from "@/lib/categoryRules";

export * from "@/lib/categoryRules";

// Bump when the suggestions or the rules in categoryRules.ts change, so
// every book's stored category is worked out again once with the new ones.
export const CATEGORY_RULES_VERSION = 6;
const STATE_ID = "main";

export async function loadCategoryRules(): Promise<Map<string, Category | null>> {
  const rows = await prisma.categoryRule.findMany();
  const rules = new Map<string, Category | null>();
  for (const row of rows) {
    // A category name the app no longer has counts as "no pick".
    if (row.category === null) rules.set(row.key, null);
    else {
      const category = parseCategory(row.category);
      if (category) rules.set(row.key, category);
    }
  }
  return rules;
}

// The Young Adult switch on the Categories page (on unless turned off).
export async function getYoungAdultSplit(): Promise<boolean> {
  const state = await prisma.categoryState.findUnique({ where: { id: STATE_ID } });
  return state?.youngAdult ?? true;
}

// Works out and stores the category (and, for a Young Adult book, the
// category inside it) of the given books (every book when ids is left
// out). A book set by hand keeps its category; only the category inside
// Young Adult is worked out for it. Writes only what changed, and only
// where the book still has the genre, themes and category it was read with,
// so an edit landing meanwhile is never undone (that edit refreshes the book
// itself). Returns how many books changed.
export async function refreshBookCategories(ids?: readonly string[]): Promise<number> {
  if (ids && ids.length === 0) return 0;
  // If the picks or the Young Adult switch change while this runs, a write
  // made with the old ones could land after the new ones' refresh, so it
  // goes round again with the new ones (a few times at most).
  let changed = 0;
  for (let round = 0; round < 3; round++) {
    const settings = await categorySettingsStamp();
    changed += await refreshOnce(ids);
    if ((await categorySettingsStamp()) === settings) break;
  }
  return changed;
}

// A fingerprint of everything a book's category is worked out from besides
// its own genre and themes: the picks and the Young Adult switch.
async function categorySettingsStamp(): Promise<string> {
  const [rules, youngAdult] = await Promise.all([
    prisma.categoryRule.findMany({ orderBy: { key: "asc" }, select: { key: true, category: true } }),
    getYoungAdultSplit(),
  ]);
  return JSON.stringify([youngAdult, rules]);
}

// The given books and every other book in the same series as one of them,
// since a series goes to one category (see settleSeriesCategories).
async function withTheirSeries(ids: readonly string[]): Promise<string[]> {
  const given = await prisma.book.findMany({ where: { id: { in: [...ids] } }, select: { seriesName: true } });
  const keys = new Set(given.map((b) => seriesCategoryKey(b.seriesName)).filter((k): k is string => k !== null));
  if (keys.size === 0) return [...ids];
  const inSeries = await prisma.book.findMany({ where: { seriesName: { not: null } }, select: { id: true, seriesName: true } });
  const all = new Set(ids);
  for (const book of inSeries) {
    const key = seriesCategoryKey(book.seriesName);
    if (key && keys.has(key)) all.add(book.id);
  }
  return [...all];
}

async function refreshOnce(ids?: readonly string[]): Promise<number> {
  const scope = ids ? await withTheirSeries(ids) : undefined;
  const [rules, youngAdult, books] = await Promise.all([
    loadCategoryRules(),
    getYoungAdultSplit(),
    prisma.book.findMany({
      where: scope ? { id: { in: scope } } : {},
      select: {
        id: true,
        genre: true,
        themes: true,
        category: true,
        categoryManual: true,
        subcategory: true,
        seriesName: true,
      },
    }),
  ]);
  // Each book's own category from its labels (or what she set), then each
  // series together.
  const own = books.map((book) =>
    book.categoryManual
      ? {
          seriesName: book.seriesName,
          manual: true,
          category: parseCategory(book.category),
          subcategory: book.category === "Young Adult" ? youngAdultInner(book, rules) : null,
        }
      : { seriesName: book.seriesName, manual: false, ...resolveCategories(book, rules, { youngAdult }) },
  );
  const settled = settleSeriesCategories(own);
  // Books that change, grouped by what they had and what they get: one
  // write per group.
  const groups = new Map<string, { data: { category?: Category | null; subcategory: Category | null }; books: typeof books }>();
  books.forEach((book, index) => {
    let data: { category?: Category | null; subcategory: Category | null };
    if (book.categoryManual) {
      const subcategory = own[index].subcategory;
      if (subcategory === book.subcategory) return;
      data = { subcategory };
    } else {
      const { category, subcategory } = settled[index];
      if (category === book.category && subcategory === book.subcategory) return;
      data = { category, subcategory };
    }
    const key = JSON.stringify([
      data,
      book.genre,
      book.themes,
      book.category,
      book.categoryManual,
      book.subcategory,
      book.seriesName,
    ]);
    const group = groups.get(key) ?? { data, books: [] };
    group.books.push(book);
    groups.set(key, group);
  });
  let changed = 0;
  for (const { data, books: same } of groups.values()) {
    const { genre, themes, category, categoryManual, subcategory, seriesName } = same[0];
    const result = await prisma.book.updateMany({
      where: {
        id: { in: same.map((b) => b.id) },
        genre,
        themes: { equals: themes },
        category,
        categoryManual,
        subcategory,
        seriesName,
      },
      data,
    });
    changed += result.count;
  }
  return changed;
}

// Works out every book's category once when the stored ones were worked out
// with older rules (or never, right after this feature arrived). A single
// small read when they're up to date.
export async function ensureBookCategories(): Promise<void> {
  const state = await prisma.categoryState.findUnique({ where: { id: STATE_ID } });
  if (state?.rulesVersion === CATEGORY_RULES_VERSION) return;
  await refreshBookCategories();
  await prisma.categoryState.upsert({
    where: { id: STATE_ID },
    create: { id: STATE_ID, rulesVersion: CATEGORY_RULES_VERSION },
    update: { rulesVersion: CATEGORY_RULES_VERSION },
  });
}

// Turns the Young Adult switch on or off, then works out every book's
// category again.
export async function setYoungAdultSplit(on: boolean): Promise<void> {
  await prisma.categoryState.upsert({
    where: { id: STATE_ID },
    // A new row isn't marked up to date, so ensureBookCategories still runs
    // once; the refresh below covers it anyway.
    create: { id: STATE_ID, rulesVersion: 0, youngAdult: on },
    update: { youngAdult: on },
  });
  await refreshBookCategories();
}

// ---------- The Categories page ----------

export interface CategoryLabelRow {
  label: string;
  key: string;
  kind: "genre" | "theme";
  // How many catalog books carry it.
  books: number;
  // The category it stands for now, and whether that's the owner's pick
  // (true) or the suggestion from its words (false).
  category: Category | null;
  picked: boolean;
  suggested: Category | null;
}

// Every genre and every theme on catalog books, each once (by key, with the
// most used spelling), most used first, with the category each stands for.
export async function listCategoryLabels(): Promise<{ genres: CategoryLabelRow[]; themes: CategoryLabelRow[] }> {
  const [rules, youngAdult, genreRows, themeRows] = await Promise.all([
    loadCategoryRules(),
    getYoungAdultSplit(),
    prisma.$queryRaw<{ value: string; n: bigint }[]>`
      SELECT "genre" AS value, COUNT(*) AS n FROM "Book"
      WHERE "genre" IS NOT NULL AND "genre" <> ''
      GROUP BY "genre"`,
    prisma.$queryRaw<{ value: string; n: bigint }[]>`
      SELECT value, COUNT(*) AS n FROM (SELECT unnest("themes") AS value FROM "Book") AS t
      WHERE value IS NOT NULL AND value <> ''
      GROUP BY value`,
  ]);
  const ignore: Category[] = youngAdult ? [] : ["Young Adult"];
  const build = (rows: { value: string; n: bigint }[], kind: "genre" | "theme"): CategoryLabelRow[] => {
    const byKey = new Map<string, { label: string; labelCount: number; books: number }>();
    for (const row of rows) {
      const key = labelKey(row.value);
      const n = Number(row.n);
      const entry = byKey.get(key);
      if (!entry) byKey.set(key, { label: row.value, labelCount: n, books: n });
      else {
        entry.books += n;
        if (n > entry.labelCount) {
          entry.label = row.value;
          entry.labelCount = n;
        }
      }
    }
    return [...byKey.entries()]
      .map(([key, { label, books }]) => ({
        label,
        key,
        kind,
        books,
        // With the Young Adult switch off, young adult words count for no
        // category, as they do for books.
        category: categoryForLabel(label, rules, ignore),
        picked: rules.has(key),
        suggested: categoryForLabel(label, new Map(), ignore),
      }))
      .sort((a, b) => b.books - a.books || a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
  };
  return { genres: build(genreRows, "genre"), themes: build(themeRows, "theme") };
}

// How many books are in each category, plus how many have none yet and how
// many were set by hand.
export async function countBooksByCategory(): Promise<{
  byCategory: Map<Category, number>;
  // Young Adult books by the category inside Young Adult.
  inYoungAdult: Map<Category, number>;
  none: number;
  manual: number;
}> {
  const [rows, manual] = await Promise.all([
    prisma.book.groupBy({ by: ["category", "subcategory"], _count: { _all: true } }),
    prisma.book.count({ where: { categoryManual: true } }),
  ]);
  const byCategory = new Map<Category, number>();
  const inYoungAdult = new Map<Category, number>();
  let none = 0;
  for (const row of rows) {
    const category = parseCategory(row.category);
    if (category) byCategory.set(category, (byCategory.get(category) ?? 0) + row._count._all);
    else none += row._count._all;
    const inner = category === "Young Adult" ? parseCategory(row.subcategory) : null;
    if (inner) inYoungAdult.set(inner, (inYoungAdult.get(inner) ?? 0) + row._count._all);
  }
  return { byCategory, inYoungAdult, none, manual };
}

// The value of a category menu: a category, "none" (decides nothing / no
// category), or "auto" (back to the suggestion, or to the genre's).
export type CategoryChoice = Category | "none" | "auto";

export function parseCategoryChoice(value: string): CategoryChoice | null {
  const lower = value.trim().toLowerCase();
  if (lower === "auto" || lower === "none") return lower;
  return parseCategory(value);
}

// Sets what one genre or theme word stands for, then works out every book's
// category again. "auto" goes back to the suggestion from its words.
export async function setLabelCategory(label: string, choice: CategoryChoice): Promise<{ ok: true } | { error: string }> {
  const clean = label.replace(/\s+/g, " ").trim();
  if (!clean || clean.length > 100) return { error: "That genre or theme can't be found." };
  const key = labelKey(clean);
  if (choice === "auto") {
    await prisma.categoryRule.deleteMany({ where: { key } });
  } else {
    const category = choice === "none" ? null : choice;
    await prisma.categoryRule.upsert({
      where: { key },
      create: { key, label: clean, category },
      update: { label: clean, category },
    });
  }
  await refreshBookCategories();
  return { ok: true };
}

// Sets one book's category by hand, or ("auto") goes back to the one its
// genre and themes point to. "none" keeps it off every category shelf.
export async function setBookCategory(bookId: string, choice: CategoryChoice): Promise<{ ok: true } | { error: string }> {
  const book = await prisma.book.findUnique({ where: { id: bookId }, select: { id: true } });
  if (!book) return { error: "That book can't be found." };
  if (choice === "auto") {
    await prisma.book.update({ where: { id: bookId }, data: { categoryManual: false } });
    await refreshBookCategories([bookId]);
  } else {
    await prisma.book.update({
      where: { id: bookId },
      data: { category: choice === "none" ? null : choice, categoryManual: true },
    });
    // The category inside Young Adult, or none.
    await refreshBookCategories([bookId]);
  }
  return { ok: true };
}

// The WHERE for a category filter: a category, or NO_CATEGORY for books with
// none yet.
// A category takes in the Young Adult books with that category inside
// Young Adult too, so Fantasy finds YA fantasy.
export function categoryFilterWhere(filter: string | undefined) {
  if (!filter) return [];
  if (filter === NO_CATEGORY) return [{ category: null }];
  const category = parseCategory(filter);
  if (!category) return [];
  if (category === "Young Adult") return [{ category }];
  return [{ OR: [{ category }, { category: "Young Adult", subcategory: category }] }];
}

// The ids of the books in a series (any case).
export async function bookIdsInSeries(seriesName: string): Promise<string[]> {
  const books = await prisma.book.findMany({
    where: { seriesName: { equals: seriesName, mode: "insensitive" } },
    select: { id: true },
  });
  return books.map((b) => b.id);
}
