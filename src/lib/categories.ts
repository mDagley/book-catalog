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
  resolveCategory,
  suggestCategory,
  type Category,
} from "@/lib/categoryRules";

export * from "@/lib/categoryRules";

// Bump when the suggestions or the rules in categoryRules.ts change, so
// every book's stored category is worked out again once with the new ones.
export const CATEGORY_RULES_VERSION = 1;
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

// Works out and stores the category of the given books (every book when ids
// is left out), leaving books set by hand alone. Writes only what changed,
// and only where the book still has the genre and themes it was read with,
// so an edit landing meanwhile is never undone (that edit refreshes the book
// itself). Returns how many books changed.
export async function refreshBookCategories(ids?: readonly string[]): Promise<number> {
  if (ids && ids.length === 0) return 0;
  const [rules, books] = await Promise.all([
    loadCategoryRules(),
    prisma.book.findMany({
      where: { categoryManual: false, ...(ids ? { id: { in: [...ids] } } : {}) },
      select: { id: true, genre: true, themes: true, category: true },
    }),
  ]);
  // Books that change, grouped by their new category: one write per group.
  const groups = new Map<string, { category: Category | null; books: typeof books }>();
  for (const book of books) {
    const category = resolveCategory(book, rules);
    if (category === book.category) continue;
    const key = category ?? "";
    const group = groups.get(key) ?? { category, books: [] };
    group.books.push(book);
    groups.set(key, group);
  }
  let changed = 0;
  for (const { category, books: groupBooks } of groups.values()) {
    // Books with the same genre and themes can go in one statement; the
    // genre and themes in the WHERE keep a book edited meanwhile out.
    const bySignature = new Map<string, typeof books>();
    for (const book of groupBooks) {
      const signature = JSON.stringify([book.genre, book.themes]);
      const list = bySignature.get(signature) ?? [];
      list.push(book);
      bySignature.set(signature, list);
    }
    for (const sameTags of bySignature.values()) {
      const { genre, themes } = sameTags[0];
      const result = await prisma.book.updateMany({
        where: {
          id: { in: sameTags.map((b) => b.id) },
          categoryManual: false,
          genre,
          themes: { equals: themes },
        },
        data: { category },
      });
      changed += result.count;
    }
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
  const [rules, genreRows, themeRows] = await Promise.all([
    loadCategoryRules(),
    prisma.$queryRaw<{ value: string; n: bigint }[]>`
      SELECT "genre" AS value, COUNT(*) AS n FROM "Book"
      WHERE "genre" IS NOT NULL AND "genre" <> ''
      GROUP BY "genre"`,
    prisma.$queryRaw<{ value: string; n: bigint }[]>`
      SELECT value, COUNT(*) AS n FROM (SELECT unnest("themes") AS value FROM "Book") AS t
      WHERE value IS NOT NULL AND value <> ''
      GROUP BY value`,
  ]);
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
        category: categoryForLabel(label, rules),
        picked: rules.has(key),
        suggested: suggestCategory(label),
      }))
      .sort((a, b) => b.books - a.books || a.label.localeCompare(b.label, undefined, { sensitivity: "base" }));
  };
  return { genres: build(genreRows, "genre"), themes: build(themeRows, "theme") };
}

// How many books are in each category, plus how many have none yet and how
// many were set by hand.
export async function countBooksByCategory(): Promise<{
  byCategory: Map<Category, number>;
  none: number;
  manual: number;
}> {
  const [rows, manual] = await Promise.all([
    prisma.book.groupBy({ by: ["category"], _count: { _all: true } }),
    prisma.book.count({ where: { categoryManual: true } }),
  ]);
  const byCategory = new Map<Category, number>();
  let none = 0;
  for (const row of rows) {
    const category = parseCategory(row.category);
    if (category) byCategory.set(category, (byCategory.get(category) ?? 0) + row._count._all);
    else none += row._count._all;
  }
  return { byCategory, none, manual };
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
  }
  return { ok: true };
}

// The WHERE for a category filter: a category, or NO_CATEGORY for books with
// none yet.
export function categoryFilterWhere(filter: string | undefined) {
  if (!filter) return [];
  if (filter === NO_CATEGORY) return [{ category: null }];
  const category = parseCategory(filter);
  return category ? [{ category }] : [];
}

