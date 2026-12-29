// Categories: the owner's own broad shelves (Fantasy, Manga, Cooking...),
// set on top of each book's genre and themes, which are often too narrow
// ("Action & Adventure / Epic / Dragons") to sort a bookshelf by. This file
// holds the parts that need no database, so forms and tests can use them;
// the stored side is src/lib/categories.ts.
//
// Each genre or theme word ("label") stands for at most one category: the
// one picked for it on the Categories page, or else the one suggested here
// from its words. A book's category is then the one its labels point to,
// settled by these rules when they point to more than one (the owner's
// picks, Dec 28):
//   1. Format first: Coloring Books, Manga, Light Novels, Comics and Graphic
//      Novels win over everything, so a fantasy manga goes to Manga.
//   1b. Then the age shelves, Children's and Young Adult (added Dec 28 with
//      issue #152). Young Adult can be switched off on the Categories page;
//      on, a YA book also gets the category inside Young Adult that its
//      other labels point to (a YA fantasy is Young Adult, Fantasy).
//   2. Classics next, so Dracula goes to Classics, not Horror.
//   3. Then Fantasy, Sci-fi, Romance, Mystery, Horror and Historical
//      Fiction, which also win
//      over Translated Fiction: a translated sci-fi novel goes to Sci-fi.
//      Romantasy and science fantasy go to Fantasy (a romance with a fantasy
//      theme too, whichever of the two is its genre).
//   3b. Memoir (memoirs and autobiographies, issue #162), so a memoir
//      with a "Translated", "Literary" or "Humor" label still goes to Memoir.
//   4. Translated Fiction, for translated books with none of those.
//   5. The rest (Literary Fiction, Humor, Poetry, Business, Philosophy, Non
//      Fiction, Art, Cooking, Social Science, Religion & Spirituality).
// Within a step the book's genre comes before its themes. A book whose
// genre is non-fiction (Business, Philosophy, Non Fiction, Memoir, Art,
// Cooking, Social Science) keeps that category unless a theme names a format (not an
// age: a parenting book about teens isn't Young Adult): a
// "Fantasy" theme on a book about writing fantasy doesn't make it a novel.
// A plain Non Fiction genre does give way to a more specific non-fiction
// theme, so a cookbook filed as "Nonfiction" goes to Cooking and a memoir
// filed as "Nonfiction" goes to Memoir.
// A book set by hand keeps its own category whatever its labels say.

import { tagKey } from "@/lib/tagFields";

export const CATEGORIES = [
  "Fantasy",
  "Sci-fi",
  "Romance",
  "Mystery",
  "Horror",
  "Translated Fiction",
  "Literary Fiction",
  "Historical Fiction",
  "Manga",
  "Light Novels",
  "Young Adult",
  "Children's",
  "Graphic Novels",
  "Comics",
  "Classics",
  "Business",
  "Philosophy",
  "Non Fiction",
  "Memoir",
  "Art",
  "Cooking",
  "Coloring Books",
  "Social Science",
  "Humor",
  "Poetry",
  "Religion & Spirituality",
] as const;

export type Category = (typeof CATEGORIES)[number];

// The shelf heading and filter label for books with no category.
export const NO_CATEGORY_LABEL = "No category yet";

// The filter value for books with no category.
export const NO_CATEGORY = "__none__";

const CATEGORY_BY_KEY = new Map<string, Category>(CATEGORIES.map((c) => [c.toLowerCase(), c]));

// A category as stored, from any casing ("sci-fi", "SCI-FI"). Also takes a
// few other ways of writing one, so an upload from a spreadsheet reads back.
const CATEGORY_ALIASES: Record<string, Category> = {
  "science fiction": "Sci-fi",
  "sci fi": "Sci-fi",
  scifi: "Sci-fi",
  "non-fiction": "Non Fiction",
  nonfiction: "Non Fiction",
  "light novel": "Light Novels",
  "graphic novel": "Graphic Novels",
  comic: "Comics",
  classic: "Classics",
  "coloring book": "Coloring Books",
  "colouring books": "Coloring Books",
  "colouring book": "Coloring Books",
  "translated": "Translated Fiction",
  "literary": "Literary Fiction",
  historical: "Historical Fiction",
  ya: "Young Adult",
  "young adults": "Young Adult",
  childrens: "Children's",
  children: "Children's",
  "children's books": "Children's",
  "kids": "Children's",
  humour: "Humor",
  memoirs: "Memoir",
  autobiography: "Memoir",
  autobiographies: "Memoir",
  "biography & memoir": "Memoir",
  "biography and memoir": "Memoir",
  "religion and spirituality": "Religion & Spirituality",
  religion: "Religion & Spirituality",
  spirituality: "Religion & Spirituality",
};

export function parseCategory(value: string | null | undefined): Category | null {
  const key = (value ?? "").replace(/\s+/g, " ").trim().toLowerCase();
  if (!key) return null;
  // Own keys only: "constructor" or "__proto__" must not read Object's.
  return CATEGORY_BY_KEY.get(key) ?? (Object.hasOwn(CATEGORY_ALIASES, key) ? CATEGORY_ALIASES[key] : null);
}

// A category filter from the URL: a category, NO_CATEGORY, or undefined.
export function parseCategoryFilterParam(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined) return undefined;
  if (raw === NO_CATEGORY) return NO_CATEGORY;
  return parseCategory(raw) ?? undefined;
}

// The place of each category on the shelf, in the owner's order.
export function categoryOrder(category: string | null): number {
  const index = category ? CATEGORIES.indexOf(category as Category) : -1;
  return index === -1 ? CATEGORIES.length : index;
}

// ---------- Suggestions from a label's words ----------

// Checked in order: the first rule whose pattern matches a label wins, so
// the more specific words come first ("science fantasy" before "science",
// "true crime" before "crime", "comics & graphic novels" before "comics").
const SUGGESTION_RULES: readonly [RegExp, Category | null][] = [
  // Umbrella labels that name two categories decide nothing on their own;
  // the book's other labels (or a deeper part of the path) decide.
  [/\b(science fiction|sci-?fi) (&|and) fantasy\b|\bfantasy (&|and) (science fiction|sci-?fi)\b|\bsff\b|\bmartial arts?\b/, null],
  [/\bcolou?ring\b/, "Coloring Books"],
  [/\blight novels?\b/, "Light Novels"],
  [/\b(manga|manhwa|manhua|shonen|shounen|shojo|shoujo|seinen|josei)\b/, "Manga"],
  [/\bcomics?\s*(&|and)\s*graphic novels?\b/, "Graphic Novels"],
  [/\bgraphic (novels?|memoirs?|nonfiction|non-fiction)\b/, "Graphic Novels"],
  [/\b(comics?|comic books?|superheroe?s?)\b/, "Comics"],
  // Age: children's books before young adult, so "Kids & Young Adults"
  // goes to Children's.
  // Audience words only: a parenting book about kids or teens isn't one.
  [/\bkids (&|and) young adults?\b|\b(children'?s|childrens|juvenile|picture books?|middle grade|chapter books?|board books?)\b/, "Children's"],
  [/\b(young adults?|teen (&|and) young adults?|ya)\b/, "Young Adult"],
  [/\bclassics?\b/, "Classics"],
  [/\b(romantasy|science fantasy|fantasy)\b/, "Fantasy"],
  [/\b(alternate|alternative) histor(y|ies)\b/, "Sci-fi"],
  [/\bromantic suspense\b/, "Romance"],
  [/\b(science fiction|sci-?fi|sf|space opera|cyberpunk|steampunk|dystopian|dystopias?|post-?apocalyptic|apocalyptic|time travel|aliens?|first contact|military science|hard science|warhammer|star wars|star trek|robots?|artificial intelligence)\b/, "Sci-fi"],
  [/\b(fae|faeries?|fairies|dragons?|epic|sword (and|&) sorcery|magic|wizards?|witches|witchcraft|litrpg|gamelit|cultivation|mythology|myths?|fairy tales?|retellings?|portal)\b/, "Fantasy"],
  [/\b(horror|ghosts?|gothic|vampires?|zombies?|haunted|occult|monsters?)\b/, "Horror"],
  // A true-crime memoir is a Memoir (the Memoir rule below comes after the
  // crime words).
  [/\btrue[- ]crime\b.*\b(memoirs?|autobiograph\w*)\b|\b(memoirs?|autobiograph\w*)\b.*\btrue[- ]crime\b/, "Memoir"],
  [/\btrue[- ]crime\b/, "Non Fiction"],
  [/\b(mystery|mysteries|thrillers?|suspense|crime|detectives?|whodunit|noir|police procedurals?|espionage|spy)\b/, "Mystery"],
  [/\b(romance|romances|rom-?com|romantic|love stor(y|ies)|chick lit)\b/, "Romance"],
  [/\bparanormal\b/, "Fantasy"],
  // Historical Fiction for "Historical Fiction" and labels that start with
  // "Historical" (but not historical non-fiction, biography or memoir). A
  // bare "Historical" part of a path counts only when no other part does
  // (see categoryForLabel), so "Romance / Historical" stays Romance.
  [/\bhistorical (fiction|novels?)\b|^historical\b(?!.*\b(non-?fiction|biograph\w*|autobiograph\w*|memoirs?|history|essays?)\b)/, "Historical Fiction"],
  // Memoirs and autobiographies (issue #162), before "translated" (a
  // translated memoir isn't Translated Fiction), including umbrella labels
  // like "Biography & Memoir" or "Biographies & Memoirs". A plain
  // "Biography" (someone else's life) stays Non Fiction; a graphic memoir
  // went to Graphic Novels above.
  [/\b(memoirs?|autobiograph(y|ies|ical))\b/, "Memoir"],
  // After the genre words, so "Translated Science Fiction" goes to Sci-fi.
  [/\b(translated|in translation|translations?)\b/, "Translated Fiction"],
  [/\b(humou?r|humou?rous|comedy|comedic|funny|satire|jokes?)\b/, "Humor"],
  [/\b(poetry|poems?|verse)\b/, "Poetry"],
  [/\b(religion|religious|spiritual|spirituality|christian|christianity|faith|bible|biblical|theology|buddhism|buddhist|prayers?|devotionals?|church)\b/, "Religion & Spirituality"],
  [/\b(business|management|leadership|entrepreneurs?(hip)?|marketing|careers?|personal finance|finance|investing|money|productivity|sales)\b/, "Business"],
  [/\b(philosophy|philosophical|stoicism|stoic|ethics|existentialism)\b/, "Philosophy"],
  [/\b(cook(ing|books?)?|recipes?|baking|culinary|food (&|and) (wine|drink))\b/, "Cooking"],
  [/\b(social sciences?|sociology|psychology|anthropology|politics|political|economics|linguistics|gender studies|feminism|education|law|criminology|race relations)\b/, "Social Science"],
  [/\b(arts?|drawing|painting|design|photography|crafts?|illustration|architecture)\b/, "Art"],
  [/\b(non-?fiction|biograph(y|ies)|history|self-help|self help|science|nature|travel|health|essays?|journalism|true stor(y|ies)|reference|parenting|sports?)\b/, "Non Fiction"],
  [/\b(literary|literature|fiction|general fiction|contemporary|women's fiction|short stories|novels?)\b/, "Literary Fiction"],
];

function normalizeLabel(label: string): string {
  return label
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’`]/g, "'")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

// Categories in ignore are passed over, so "Young Adult Fantasy" still
// suggests Fantasy when Young Adult is left out.
function suggestForWords(words: string, ignore: readonly Category[] = []): Category | null {
  for (const [pattern, category] of SUGGESTION_RULES) {
    if (category && ignore.includes(category)) continue;
    if (pattern.test(words)) return category;
  }
  return null;
}

// The parts of a label that is a path ("Science Fiction & Fantasy / Science
// Fiction / Space Opera"), most specific (last) first. Audiobookshelf's
// genres often come this way, and the deepest part says most.
export function labelParts(label: string): string[] {
  return label
    .split(/\s*[/>]\s*/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0)
    .reverse();
}

// The category a label's own words suggest, or null when they suggest none
// (say "Young Adult" or "Audiobook"). For a path, see categoryForLabel.
export function suggestCategory(label: string): Category | null {
  return categoryForLabel(label, NO_RULES);
}

// ---------- A book's category ----------

// What the Categories page set for each label, by labelKey. null means the
// owner said that label decides no category.
export type CategoryRules = ReadonlyMap<string, Category | null>;

const NO_RULES: CategoryRules = new Map();

// The same key as a genre or theme (see tagKey): case and extra spaces
// don't matter.
export const labelKey = tagKey;

// A label's category: the owner's pick for the whole label, or else the
// suggestion from its words. For a path ("Juvenile Fiction / Comics &
// Graphic Novels / Fantasy"), each part counts with the owner's pick for
// it, or else its own words' suggestion (a part she set to no category
// counts for nothing), and the parts are ranked like a book's genre and
// themes: a format first, then Classics, and so on, the most specific
// (last) part first within a step. So that path goes to Graphic Novels.
// Categories in ignore count as none, so with Young Adult switched off,
// "Teen & Young Adult / Fantasy" goes to Fantasy.
export function categoryForLabel(
  label: string,
  rules: CategoryRules,
  ignore: readonly Category[] = [],
): Category | null {
  const usable = (c: Category | null) => (c && !ignore.includes(c) ? c : null);
  const whole = labelKey(label);
  if (rules.has(whole)) return usable(rules.get(whole) ?? null);
  const parts = labelParts(label);
  if (parts.length <= 1) return usable(suggestForWords(normalizeLabel(label), ignore));
  let best: Category | null = null;
  let weak: Category | null = null;
  for (const part of parts) {
    const key = labelKey(part);
    const picked = rules.has(key);
    const category = usable(picked ? (rules.get(key) ?? null) : suggestForWords(normalizeLabel(part), ignore));
    // A bare "Historical" under another part only says the kind of that
    // part ("Romance / Historical", "Biographies & Memoirs / Historical").
    if (!picked && key === "historical") {
      weak = category;
      continue;
    }
    if (category && (best === null || stepOf(category) < stepOf(best) || fantasyOverRomance(category, best))) {
      best = category;
    }
  }
  // It still beats a plain "Fiction" part: "Fiction / Historical" is
  // Historical Fiction.
  return best === null || best === "Literary Fiction" ? (weak ?? best) : best;
}

const FORMATS: readonly Category[] = ["Coloring Books", "Manga", "Light Novels", "Comics", "Graphic Novels"];
const AGES: readonly Category[] = ["Children's", "Young Adult"];
const GENRE_FICTION: readonly Category[] = ["Fantasy", "Sci-fi", "Romance", "Mystery", "Horror", "Historical Fiction"];
const NON_FICTION: readonly Category[] = [
  "Business",
  "Philosophy",
  "Non Fiction",
  "Memoir",
  "Art",
  "Cooking",
  "Social Science",
];

// The steps of the rules above, highest first.
const STEPS: readonly (readonly Category[])[] = [
  FORMATS,
  AGES,
  ["Classics"],
  GENRE_FICTION,
  // Memoir (issue #162) wins over Translated Fiction (a memoir isn't
  // fiction) and the rest, so a memoir with a "Translated", "Literary",
  // "Humor" or "Politics" label is still a Memoir.
  ["Memoir"],
  ["Translated Fiction"],
  // Religion & Spirituality is here but not in NON_FICTION, so a Christian
  // novel with a romance theme still goes to Romance.
  ["Literary Fiction", "Humor", "Poetry", ...NON_FICTION.filter((c) => c !== "Memoir"), "Religion & Spirituality"],
];

// Fantasy wins over Romance wherever the two meet, as in "Fantasy /
// Romance" (Melissa, Dec 28).
function fantasyOverRomance(candidate: Category, current: Category): boolean {
  return candidate === "Fantasy" && current === "Romance";
}

// Which step a category belongs to (0 is the highest).
function stepOf(category: Category): number {
  return STEPS.findIndex((step) => step.includes(category));
}

export interface CategoryInput {
  genre: string | null;
  themes: readonly string[];
}

export interface CategoryOptions {
  // Whether Young Adult is a category of its own, with the owner's
  // categories inside it (the switch on the Categories page). Off, a
  // young adult label decides nothing, so a YA fantasy goes to Fantasy.
  youngAdult?: boolean;
}

// The category a book's genre and themes point to, or null when none does.
export function resolveCategory(
  book: CategoryInput,
  rules: CategoryRules,
  options: CategoryOptions = {},
): Category | null {
  return pickCategory(book, rules, options.youngAdult === false ? ["Young Adult"] : []);
}

// The category and, for a Young Adult book, the category inside Young
// Adult that its other labels point to (a YA fantasy is Young Adult,
// Fantasy). The inner one is null for any other category, or when nothing
// else points anywhere.
export function resolveCategories(
  book: CategoryInput,
  rules: CategoryRules,
  options: CategoryOptions = {},
): { category: Category | null; subcategory: Category | null } {
  const category = resolveCategory(book, rules, options);
  return { category, subcategory: category === "Young Adult" ? youngAdultInner(book, rules) : null };
}

// The category a Young Adult book goes to inside Young Adult: what its
// labels point to with the young adult ones left out.
export function youngAdultInner(book: CategoryInput, rules: CategoryRules): Category | null {
  return pickCategory(book, rules, AGES);
}

function pickCategory(book: CategoryInput, rules: CategoryRules, ignore: readonly Category[]): Category | null {
  const genreCategory = book.genre?.trim() ? categoryForLabel(book.genre, rules, ignore) : null;
  const themeCategories = book.themes
    .filter((theme) => theme.trim())
    .map((theme) => categoryForLabel(theme, rules, ignore))
    .filter((c): c is Category => c !== null);

  // A non-fiction genre only gives way to a format, or, when it is the
  // general Non Fiction, to a more specific non-fiction theme (a cookbook
  // whose genre is just "Nonfiction" goes to Cooking).
  if (genreCategory && NON_FICTION.includes(genreCategory)) {
    const higher = FORMATS.find((f) => themeCategories.includes(f));
    if (higher) return higher;
    if (genreCategory === "Non Fiction") {
      // Memoir first, as in the steps, so a memoir about politics is a
      // Memoir whichever theme is listed first.
      const specific = themeCategories.includes("Memoir")
        ? "Memoir"
        : themeCategories.find((c) => NON_FICTION.includes(c) && c !== "Non Fiction");
      if (specific) return specific;
    }
    return genreCategory;
  }

  for (const step of STEPS) {
    // Romantasy goes to Fantasy: a romance with a fantasy theme is Fantasy.
    if (step === GENRE_FICTION && genreCategory === "Romance" && themeCategories.includes("Fantasy")) {
      return "Fantasy";
    }
    if (genreCategory && step.includes(genreCategory)) return genreCategory;
    // Themes in this step: the step's own order (so a book that is both
    // fantasy and romance goes to Fantasy), except in the last step, where
    // the first theme listed wins.
    const inStep = themeCategories.filter((c) => step.includes(c));
    if (inStep.length === 0) continue;
    if (step === STEPS[STEPS.length - 1]) return inStep[0];
    return step.find((c) => inStep.includes(c)) ?? inStep[0];
  }
  return null;
}

// How a category reads on a plaque or a book's page: "Young Adult ·
// Fantasy" for a Young Adult book with a category inside it.
export function categoryLabel(category: string | null, subcategory?: string | null): string | null {
  if (!category) return null;
  return subcategory ? `${category} · ${subcategory}` : category;
}

// ---------- Books in one series ----------

// The key that says two books are in the same series: case, accents and
// extra spaces don't matter. null for a book in no series.
export function seriesCategoryKey(seriesName: string | null | undefined): string | null {
  if (!seriesName) return null;
  const key = normalizeLabel(seriesName);
  return key.length > 0 ? key : null;
}

export interface SeriesCategoryBook {
  seriesName: string | null;
  manual: boolean;
  category: Category | null;
  subcategory: Category | null;
}

function isFormat(category: Category | null): boolean {
  return category !== null && FORMATS.includes(category);
}

// Keeps a series together (Melissa, Dec 28: books of one series were
// spread over several categories because their genres differ from book to
// book). Each series goes to the category most of its books get, a tie to
// the one that comes first in her order. A book set by hand counts but
// stays where she put it. Formats stay apart: a manga or light novel
// edition keeps its own category and doesn't count, so the novels of a
// series that also has a manga don't move to Manga. A book with no
// category yet joins its series too. Returns each book's category, in the
// order given.
export function settleSeriesCategories<T extends SeriesCategoryBook>(
  books: readonly T[],
): { category: Category | null; subcategory: Category | null }[] {
  const result = books.map((book) => ({ category: book.category, subcategory: book.subcategory }));
  const bySeries = new Map<string, number[]>();
  books.forEach((book, index) => {
    const key = seriesCategoryKey(book.seriesName);
    if (!key || isFormat(book.category)) return;
    const list = bySeries.get(key) ?? [];
    list.push(index);
    bySeries.set(key, list);
  });
  for (const indexes of bySeries.values()) {
    if (indexes.length < 2) continue;
    const votes = new Map<string, { category: Category; subcategory: Category | null; count: number }>();
    for (const index of indexes) {
      const { category, subcategory } = books[index];
      if (!category) continue;
      const key = JSON.stringify([category, subcategory]);
      const vote = votes.get(key) ?? { category, subcategory, count: 0 };
      vote.count++;
      votes.set(key, vote);
    }
    const winner = [...votes.values()].sort(
      (a, b) =>
        b.count - a.count ||
        categoryOrder(a.category) - categoryOrder(b.category) ||
        categoryOrder(a.subcategory) - categoryOrder(b.subcategory),
    )[0];
    if (!winner) continue;
    for (const index of indexes) {
      if (books[index].manual) continue;
      result[index] = { category: winner.category, subcategory: winner.subcategory };
    }
  }
  return result;
}
