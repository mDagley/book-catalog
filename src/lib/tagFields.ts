// The parts of the genre and theme tags (issue #112) that need no database,
// so client forms can use them too. The rest is in src/lib/tags.ts, which
// re-exports all of this.

export const MAX_GENRE_LENGTH = 100;
export const MAX_THEME_LENGTH = 50;
export const MAX_THEMES = 20;

// The filter value that means "no genre" or "no themes", so books still
// waiting for tags can be found and tagged.
export const NO_TAG = "__none__";

// The lists that carry tags. Each list's filters offer only its own tags.
export type TagList = "catalog" | "tbr" | "reading";

export interface TagVocabulary {
  // Lowercased tag -> the spelling already stored.
  genres: Map<string, string>;
  themes: Map<string, string>;
}

export interface ParsedTags {
  genre: string | null;
  themes: string[];
}

// Inner spaces squeezed to one, so "found  family" and "found family" are
// one theme.
function cleanTag(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

export function tagKey(tag: string): string {
  return cleanTag(tag).toLowerCase();
}

// Themes as typed: separated by commas, semicolons or new lines. Blank
// pieces are dropped and repeats (ignoring case) kept once, first spelling
// first.
export function splitThemes(raw: string): string[] {
  const seen = new Set<string>();
  const themes: string[] = [];
  for (const piece of raw.split(/[,;\n]/)) {
    const theme = cleanTag(piece);
    if (!theme || seen.has(theme.toLowerCase())) continue;
    seen.add(theme.toLowerCase());
    themes.push(theme);
  }
  return themes;
}

// The genre and themes fields of a form. "" clears either one.
export function parseTagInput(rawGenre: string, rawThemes: string): ParsedTags | { error: string } {
  const genre = cleanTag(rawGenre);
  if (genre.length > MAX_GENRE_LENGTH) {
    return { error: `Genre must be ${MAX_GENRE_LENGTH} characters or fewer` };
  }
  const themes = splitThemes(rawThemes);
  if (themes.length > MAX_THEMES) {
    return { error: `Use ${MAX_THEMES} themes or fewer` };
  }
  const tooLong = themes.find((theme) => theme.length > MAX_THEME_LENGTH);
  if (tooLong) {
    return { error: `Each theme must be ${MAX_THEME_LENGTH} characters or fewer` };
  }
  return { genre: genre || null, themes };
}

// Tags from a list of labels that each stand whole (Audiobookshelf's
// genres), not from typed text: a label with a comma stays one tag, with its
// commas and semicolons written as " / " ("Mystery, Thriller & Suspense"
// becomes "Mystery / Thriller & Suspense"), since forms and CSV files
// separate themes with them and a theme must read back as itself. Labels too
// long for a tag are dropped, repeats kept once, and themes capped.
export function tagsFromLabels(labels: readonly string[]): ParsedTags {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const label of labels) {
    const tag = cleanTag(label.replace(/\s*[,;]+\s*/g, " / ").replace(/^\/\s*|\s*\/$/g, ""));
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    clean.push(tag);
  }
  const genre = clean.find((tag) => tag.length <= MAX_GENRE_LENGTH) ?? null;
  const themes = clean
    .filter((tag) => tag !== genre && tag.length <= MAX_THEME_LENGTH)
    .slice(0, MAX_THEMES);
  return { genre, themes };
}

// Themes as one line for a form field or a CSV cell.
export function formatThemes(themes: readonly string[]): string {
  return themes.join(", ");
}

// A genre or theme filter from the URL: a tag, NO_TAG, or undefined for no
// filter. Over-long values can't be a stored tag, so they're dropped. Only
// the ends are trimmed: a genre saved before tags existed may have inner
// spacing of its own, and the filter has to match it as stored.
export function parseTagFilterParam(value: string | string[] | undefined): string | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === undefined) return undefined;
  if (raw === NO_TAG) return NO_TAG;
  const tag = raw.trim();
  return tag && tag.length <= MAX_GENRE_LENGTH ? tag : undefined;
}

export interface TagFilter {
  genre?: string;
  theme?: string;
}

// The same test as tagFilterWhere, for rows already read (the TBR list is
// put together in memory).
export function matchesTagFilter(
  row: { genre: string | null; themes: readonly string[] },
  filter: TagFilter,
): boolean {
  if (filter.genre === NO_TAG) {
    if (row.genre) return false;
  } else if (filter.genre) {
    if (!row.genre || tagKey(row.genre) !== tagKey(filter.genre)) return false;
  }
  if (filter.theme === NO_TAG) {
    if (row.themes.length > 0) return false;
  } else if (filter.theme) {
    const key = tagKey(filter.theme);
    if (!row.themes.some((theme) => tagKey(theme) === key)) return false;
  }
  return true;
}

// Label for a filter value, for "Showing ..." lines.
export function tagFilterLabel(value: string, kind: "genre" | "theme"): string {
  if (value !== NO_TAG) return value;
  return kind === "genre" ? "No genre yet" : "No themes yet";
}

// Words in a book's subjects (from Open Library or Google Books) that point
// to one of these genres, most specific first. Only a suggestion: the add
// forms show it in the genre box, where it can be changed or cleared.
const GENRE_HINTS: [RegExp, string][] = [
  [/\bmanga\b/i, "Manga"],
  [/\b(graphic novels?|comic(s| books?)?)\b/i, "Graphic Novel"],
  [/\bpoetry\b/i, "Poetry"],
  [/\b(young adult|juvenile fiction|teen)\b/i, "Young Adult"],
  [/\bromance\b|\blove stories\b/i, "Romance"],
  [/\b(science fiction|sci-fi)\b/i, "Science Fiction"],
  [/\bfantasy\b/i, "Fantasy"],
  [/\bhorror\b/i, "Horror"],
  [/\bthrillers?\b|\bsuspense\b/i, "Thriller"],
  [/\b(mystery|mysteries|detective)\b/i, "Mystery"],
  [/\bhistorical fiction\b/i, "Historical Fiction"],
  [/\b(biography|autobiography|memoirs?)\b/i, "Biography & Memoir"],
  [/\bliterary fiction\b/i, "Literary Fiction"],
];

export function suggestGenre(subjects: readonly string[]): string | null {
  for (const [pattern, genre] of GENRE_HINTS) {
    if (subjects.some((subject) => pattern.test(subject))) return genre;
  }
  return null;
}
