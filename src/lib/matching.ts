// Faithful TypeScript port of ../audiobook-compare/compare_audiobooks.py's
// normalize_title / strip_series_suffix / _title_forms / find_best_match_score,
// including a hand-rolled port of Python's difflib.SequenceMatcher.ratio()
// (what thefuzz.fuzz.ratio() calls under the hood) — NOT a Levenshtein ratio,
// which would score differently. This logic is already tuned against the
// user's real Goodreads/ABS data; don't change the algorithm without also
// re-validating MATCH_THRESHOLD in the callers that use it.

export const DEFAULT_MATCH_THRESHOLD = 85;

const CHAR_MAP: Record<string, string> = {
  ø: "o",
  ö: "o",
  ô: "o",
  å: "a",
  ä: "a",
  â: "a",
  ñ: "n",
  ß: "ss",
};

export function normalizeTitle(title: string): string {
  let result = title.toLowerCase();
  for (const [char, replacement] of Object.entries(CHAR_MAP)) {
    result = result.split(char).join(replacement);
  }
  // Decompose remaining accented characters (NFKD) and drop anything that
  // doesn't reduce to plain ASCII.
  result = result
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^\x00-\x7F]/g, "");
  result = result.replace(/_/g, " ");
  result = result.replace(/[^a-z0-9\s]/g, "");
  result = result.replace(/\s+/g, " ").trim();
  return result;
}

export function stripSeriesSuffix(title: string): string {
  let result = title;
  result = result.replace(/\s*\([^)]+\)\s*$/, "");
  result = result.replace(/:\s*.+,\s*Book\s+\d+\s*$/i, "");
  result = result.replace(/,\s*Book\s+\d+\s*$/i, "");
  return result.trim();
}

// A trailing Goodreads-style series note, "Title (Series, #1)". Kept apart
// from stripSeriesSuffix, which also strips ": X, Book N" endings and so can
// make two volumes of one series look alike. Used by the exact to-buy list
// duplicate checks (issue #86), which must still tell volumes apart.
const SERIES_PARENTHETICAL = /\s*\([^()]*#\s*(\d+(?:\.\d+)?)\s*\)\s*$/;

export function listTitleKey(title: string): { base: string; volume: string | null } {
  const match = SERIES_PARENTHETICAL.exec(title);
  const stripped = match ? title.slice(0, match.index) : title;
  return { base: normalizeTitle(stripped), volume: match ? match[1] : null };
}

// True when two titles are the same book once a "(Series, #N)" ending is
// ignored on either side, unless both carry a volume number and they differ.
// normalizeTitle drops non-ASCII letters, so a title like "三体" has no base;
// two such titles count as the same only when they're identical apart from
// case and spacing.
export function isSameListTitle(a: string, b: string): boolean {
  const ka = listTitleKey(a);
  const kb = listTitleKey(b);
  if (!ka.base && !kb.base) {
    const plain = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
    return plain(a) !== "" && plain(a) === plain(b);
  }
  if (!ka.base || ka.base !== kb.base) return false;
  return ka.volume === null || kb.volume === null || ka.volume === kb.volume;
}

// For the "may be on the wrong book" list (issue #85): stricter than
// isTitleMatch. Two titles that each name a different volume never match,
// and when both have a "Title: Subtitle" form, both parts have to match, so
// two books of one series don't pass on the series name alone ("Mistborn:
// The Final Empire" and "Mistborn: The Well of Ascension"), and two books
// don't pass on a shared subtitle alone ("...: A Novel").
export function isSameLinkedTitle(a: string, b: string): boolean {
  const va = listTitleKey(a).volume ?? volumeNumber(a);
  const vb = listTitleKey(b).volume ?? volumeNumber(b);
  if (va !== null && vb !== null && va !== vb) return false;
  const sa = stripSeriesSuffix(a);
  const sb = stripSeriesSuffix(b);
  if (sa.includes(":") && sb.includes(":")) {
    const beforeA = sa.slice(0, sa.indexOf(":"));
    const beforeB = sb.slice(0, sb.indexOf(":"));
    const afterA = sa.slice(sa.indexOf(":") + 1);
    const afterB = sb.slice(sb.indexOf(":") + 1);
    return isTitleMatch(beforeA, beforeB) && isTitleMatch(afterA, afterB);
  }
  return isTitleMatch(a, b);
}

export function titleForms(title: string): string[] {
  const forms = new Set<string>();
  const stripped = stripSeriesSuffix(title);

  forms.add(normalizeTitle(title));
  forms.add(normalizeTitle(stripped));

  if (stripped.includes(":")) {
    const idx = stripped.indexOf(":");
    const before = stripped.slice(0, idx).trim();
    const after = stripped.slice(idx + 1).trim();
    forms.add(normalizeTitle(before));
    forms.add(normalizeTitle(after));
  }

  for (const form of Array.from(forms)) {
    forms.add(form.replace(LEADING_ARTICLE, ""));
    // Every leading article, so a title opening with two ("The A List")
    // still has a form with none, which areFormsComparable relies on.
    forms.add(form.replace(LEADING_ARTICLES, ""));
  }

  return Array.from(forms);
}

// A leading "the", "a" or "an", as titleForms() strips it, and a run of
// them ("the a to z ...").
const LEADING_ARTICLE = /^(the|a|an)\s+/;
const LEADING_ARTICLES = /^(?:(?:the|a|an)\s+)+/;

// False when both forms open with an article (issue #103). Two such forms
// are never compared as they stand: the shared article is padding that
// lifts the score of two different short titles over the threshold ("the
// seep" vs "the deep" scores 87.5, though "seep" vs "deep" scores 75).
// titleForms() always also gives each form without its article, so the
// titles are still compared, just on the words after the article. Titles
// long enough to match on their own are unaffected ("the colour purple" and
// "the color purple" still match as "colour purple" vs "color purple").
// titleForms() also strips a run of articles, so "The A to Z of Everything"
// is compared as "to z of everything". Identical forms always compare, so a
// title that is nothing but articles and one word still matches itself.
export function areFormsComparable(formA: string, formB: string): boolean {
  return formA === formB || !(LEADING_ARTICLE.test(formA) && LEADING_ARTICLE.test(formB));
}

interface MatchBlock {
  aStart: number;
  bStart: number;
  size: number;
}

function findLongestMatch(
  a: string,
  b: string,
  b2j: Map<string, number[]>,
  aLo: number,
  aHi: number,
  bLo: number,
  bHi: number,
): MatchBlock {
  let bestI = aLo;
  let bestJ = bLo;
  let bestSize = 0;
  let j2len = new Map<number, number>();

  for (let i = aLo; i < aHi; i++) {
    const newJ2Len = new Map<number, number>();
    const indices = b2j.get(a[i]) ?? [];
    for (const j of indices) {
      if (j < bLo) continue;
      if (j >= bHi) break;
      const k = (j2len.get(j - 1) ?? 0) + 1;
      newJ2Len.set(j, k);
      if (k > bestSize) {
        bestI = i - k + 1;
        bestJ = j - k + 1;
        bestSize = k;
      }
    }
    j2len = newJ2Len;
  }

  while (bestI > aLo && bestJ > bLo && a[bestI - 1] === b[bestJ - 1]) {
    bestI--;
    bestJ--;
    bestSize++;
  }
  while (
    bestI + bestSize < aHi &&
    bestJ + bestSize < bHi &&
    a[bestI + bestSize] === b[bestJ + bestSize]
  ) {
    bestSize++;
  }

  return { aStart: bestI, bStart: bestJ, size: bestSize };
}

function getMatchingBlocks(a: string, b: string): MatchBlock[] {
  const b2j = new Map<string, number[]>();
  for (let j = 0; j < b.length; j++) {
    const ch = b[j];
    const list = b2j.get(ch);
    if (list) list.push(j);
    else b2j.set(ch, [j]);
  }

  const blocks: MatchBlock[] = [];
  const queue: Array<[number, number, number, number]> = [[0, a.length, 0, b.length]];

  while (queue.length > 0) {
    const [aLo, aHi, bLo, bHi] = queue.pop()!;
    const match = findLongestMatch(a, b, b2j, aLo, aHi, bLo, bHi);
    if (match.size > 0) {
      blocks.push(match);
      if (aLo < match.aStart && bLo < match.bStart) {
        queue.push([aLo, match.aStart, bLo, match.bStart]);
      }
      if (match.aStart + match.size < aHi && match.bStart + match.size < bHi) {
        queue.push([match.aStart + match.size, aHi, match.bStart + match.size, bHi]);
      }
    }
  }

  return blocks;
}

// Port of Python's difflib.SequenceMatcher(None, a, b).ratio() — the
// Ratcliff/Obershelp algorithm (2 * matching-character-count / total length),
// NOT a Levenshtein-distance ratio. thefuzz.fuzz.ratio() is exactly this.
export function sequenceMatcherRatio(a: string, b: string): number {
  if (a.length === 0 && b.length === 0) return 1;
  const blocks = getMatchingBlocks(a, b);
  const matches = blocks.reduce((sum, block) => sum + block.size, 0);
  return (2 * matches) / (a.length + b.length);
}

// Character-frequency map, precomputed per string so the bound below stays
// O(|a| + |b|) rather than rebuilding both maps on every comparison.
//
// Indexed by UTF-16 CODE UNIT (s[i], not `for...of`'s code-point iteration),
// to match sequenceMatcherRatio/getMatchingBlocks, which also index by code
// unit (a[i], a.length). A surrogate pair (one astral character, e.g. an
// emoji) is TWO code units but ONE code point -- counting it as one entry
// here while the ratio's own length/matching math counts two would make the
// bound's numerator and denominator disagree, producing a real
// underestimate (confirmed: two identical single-emoji strings scored 100
// via sequenceMatcherRatio but bounded at 50 with the code-point version).
export function charCounts(s: string): Map<string, number> {
  const counts = new Map<string, number>();
  for (let i = 0; i < s.length; i++) counts.set(s[i], (counts.get(s[i]) ?? 0) + 1);
  return counts;
}

// A true UPPER BOUND on sequenceMatcherRatio(a, b) * 100, computed in
// O(|a| + |b|) instead of the ratio's own O(|a| * |b|).
//
// Why it holds: the ratio is 2M / (|a| + |b|), where M is the total size of
// the matching blocks. Those blocks are common substrings, so the characters
// they match form a common subsequence of a and b -- meaning the match's
// character multiset is contained in BOTH strings. Hence
// M <= sum_c min(count_a(c), count_b(c)), and the bound follows directly.
//
// This is a filter on WORK, not on RESULTS: when the bound is below the
// match threshold the real score cannot reach it either, so the pair is
// skipped with no possible change to any match decision. That distinction
// matters here -- two earlier attempts to speed this code up restricted
// which CANDIDATES were compared, and both silently lost real matches (see
// the long comment above reconcileTbrItems in the since-removed
// goodreadsSync.ts, in git history).
export function scoreUpperBound(
  a: string,
  countsA: Map<string, number>,
  b: string,
  countsB: Map<string, number>,
): number {
  const total = a.length + b.length;
  // Mirrors sequenceMatcherRatio's own two-empty-strings special case.
  if (total === 0) return 100;
  // Cheap length-only bound first, since common <= min(|a|, |b|). Needs no
  // map iteration at all and rejects most pairs on its own. Returning it
  // early yields a LOOSER (never lower) bound than the multiset one, so
  // soundness holds for any caller threshold, including below the default.
  const lengthBound = (200 * Math.min(a.length, b.length)) / total;
  if (lengthBound < DEFAULT_MATCH_THRESHOLD) return lengthBound;

  let common = 0;
  // Iterate the smaller map; the result is symmetric either way.
  const [small, large] = countsA.size <= countsB.size ? [countsA, countsB] : [countsB, countsA];
  for (const [ch, n] of small) {
    const other = large.get(ch);
    if (other !== undefined) common += Math.min(n, other);
  }
  return (200 * common) / total;
}

// Compares every normalized form of titleA against every form of titleB and
// returns the best score, 0-100 (matching thefuzz.fuzz.ratio()'s 0-100 scale).
export function titleMatchScore(titleA: string, titleB: string): number {
  const formsA = titleForms(titleA);
  const formsB = titleForms(titleB);
  let best = 0;
  for (const fa of formsA) {
    for (const fb of formsB) {
      if (!areFormsComparable(fa, fb)) continue;
      const score = sequenceMatcherRatio(fa, fb) * 100;
      if (score > best) best = score;
    }
  }
  return best;
}

export function isTitleMatch(
  titleA: string,
  titleB: string,
  threshold: number = DEFAULT_MATCH_THRESHOLD,
): boolean {
  return titleMatchScore(titleA, titleB) >= threshold;
}

export interface TitleIndex<T> {
  findBest(title: string, threshold?: number): T | null;
  // Every candidate scoring at or above the threshold, in the order added.
  findAll(title: string, threshold?: number): T[];
  // Adds one more candidate, so a pool that grows (rows taken so far in an
  // import) can be searched too.
  add(candidate: T): void;
}

interface IndexedCandidate<T> {
  candidate: T;
  forms: string[];
  counts: Map<string, number>[];
}

// Builds a reusable match index over `candidates`, precomputing each one's
// titleForms() and per-form character counts ONCE. Callers that match many
// incoming items against the same pool (the sync paths) build this once and
// reuse it, instead of paying the setup cost per item.
//
// Every comparison is gated by scoreUpperBound first, so pairs that cannot
// reach the threshold never run the O(n*m) matching-blocks algorithm.
// Results are identical to a naive full scan by construction -- see
// scoreUpperBound's comment, and the equivalence test in matching.test.ts.
export function createTitleIndex<T extends { title: string }>(candidates: T[]): TitleIndex<T> {
  const toIndexed = (candidate: T): IndexedCandidate<T> => {
    const forms = titleForms(candidate.title);
    return { candidate, forms, counts: forms.map(charCounts) };
  };
  const indexed: IndexedCandidate<T>[] = candidates.map(toIndexed);

  function scoreOf(entry: IndexedCandidate<T>, probeForms: string[], probeCounts: Map<string, number>[], threshold: number): number {
    let score = 0;
    for (let i = 0; i < entry.forms.length; i++) {
      for (let j = 0; j < probeForms.length; j++) {
        if (!areFormsComparable(entry.forms[i], probeForms[j])) continue;
        const bound = scoreUpperBound(entry.forms[i], entry.counts[i], probeForms[j], probeCounts[j]);
        if (bound < threshold || bound <= score) continue;
        const candidateScore = sequenceMatcherRatio(entry.forms[i], probeForms[j]) * 100;
        if (candidateScore > score) score = candidateScore;
      }
    }
    return score;
  }

  return {
    add(candidate: T): void {
      indexed.push(toIndexed(candidate));
    },
    findAll(title: string, threshold: number = DEFAULT_MATCH_THRESHOLD): T[] {
      const probeForms = titleForms(title);
      const probeCounts = probeForms.map(charCounts);
      return indexed
        .filter((entry) => scoreOf(entry, probeForms, probeCounts, threshold) >= threshold)
        .map((entry) => entry.candidate);
    },
    findBest(title: string, threshold: number = DEFAULT_MATCH_THRESHOLD): T | null {
      const probeForms = titleForms(title);
      const probeCounts = probeForms.map(charCounts);

      let best: T | null = null;
      let bestScore = -1;
      for (const entry of indexed) {
        let score = 0;
        for (let i = 0; i < entry.forms.length; i++) {
          for (let j = 0; j < probeForms.length; j++) {
            if (!areFormsComparable(entry.forms[i], probeForms[j])) continue;
            // Skip the expensive ratio when it provably cannot beat what we
            // already have, or cannot reach the threshold at all.
            const bound = scoreUpperBound(
              entry.forms[i],
              entry.counts[i],
              probeForms[j],
              probeCounts[j],
            );
            if (bound < threshold || bound <= score) continue;
            const candidateScore = sequenceMatcherRatio(entry.forms[i], probeForms[j]) * 100;
            if (candidateScore > score) score = candidateScore;
          }
        }
        // `>` not `>=`, matching findBestTitleMatch's original tie-breaking:
        // the FIRST candidate at the best score wins.
        if (score >= threshold && score > bestScore) {
          best = entry.candidate;
          bestScore = score;
        }
      }
      return best;
    },
  };
}

// Scans `candidates` for the best fuzzy title match to `title`, returning
// null if nothing scores at or above `threshold`. Generic over any shape
// that carries a `title` string, so every fuzzy-match-then-attach-or-create
// call site (absSync.ts, createBookWithCopyData) shares
// one implementation instead of each maintaining a near-identical private
// copy.
//
// A one-shot wrapper over createTitleIndex. Callers matching MANY titles
// against the SAME pool should build the index once themselves -- this
// rebuilds it on every call.
export function findBestTitleMatch<T extends { title: string }>(
  candidates: T[],
  title: string,
  threshold: number = DEFAULT_MATCH_THRESHOLD,
): T | null {
  return createTitleIndex(candidates).findBest(title, threshold);
}

// The volume/book/issue number a title carries, if any ("Vol. 2", "Volume 2",
// "Book 2", "Part 2", "Issue 2", "#2"), as a plain number string ("2").
// Used to keep different volumes of one series apart when titles otherwise
// match: titleForms() strips the part after a colon or the series suffix, so
// "Dungeon Crawler Carl: The Graphic Novel Vol. 1" and "... Vol. 2" share the
// form "dungeon crawler carl" and would otherwise score 100.
const VOLUME_WORDS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16,
  seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
};
const VOLUME_ROMAN: Record<string, number> = {
  i: 1, ii: 2, iii: 3, iv: 4, v: 5, vi: 6, vii: 7, viii: 8, ix: 9, x: 10,
  xi: 11, xii: 12, xiii: 13, xiv: 14, xv: 15, xvi: 16, xvii: 17, xviii: 18, xix: 19, xx: 20,
};
const VOLUME_MARKER = String.raw`\b(?:vol(?:ume)?|book|bk|part|pt|issue|no)\.?\s*#?\s*`;
const VOLUME_PATTERNS = [
  new RegExp(VOLUME_MARKER + String.raw`(\d+(?:\.\d+)?)\b`, "i"),
  /#\s*(\d+(?:\.\d+)?)\b/,
];
// "Volume Two", "Book Three": a number word straight after a volume word.
// Not after "no" or "issue", where the word is ordinary English ("No One
// Lives Forever"). Roman numerals only after "vol"/"volume"/"book"/"part"
// ("Book II").
const VOLUME_WORD_PATTERN = new RegExp(
  String.raw`\b(?:vol(?:ume)?|book|bk|part|pt)(?:\.\s*|\s+)(` + Object.keys(VOLUME_WORDS).join("|") + String.raw`)\b`,
  "i",
);
const VOLUME_ROMAN_PATTERN = /\b(?:vol(?:ume)?|book|part)\.?\s+([ivx]+)\b/i;

export function volumeNumber(title: string): string | null {
  for (const pattern of VOLUME_PATTERNS) {
    const match = title.match(pattern);
    if (match) return String(Number(match[1]));
  }
  const word = title.match(VOLUME_WORD_PATTERN);
  if (word) return String(VOLUME_WORDS[word[1].toLowerCase()]);
  const roman = title.match(VOLUME_ROMAN_PATTERN);
  if (roman) {
    const value = VOLUME_ROMAN[roman[1].toLowerCase()];
    if (value !== undefined) return String(value);
  }
  return null;
}

// True when the title names an adaptation into another medium ("The
// Graphic Novel", "The Manga"). An adaptation is a different book from the
// novel it adapts even though the series name matches, so "Dungeon Crawler
// Carl" (the novel) and "Dungeon Crawler Carl: The Graphic Novel Vol. 1"
// are never duplicates.
const ADAPTATION_PATTERN = /\b(?:graphic\s+novel|manga|comic\s+(?:book\s+)?adaptation)\b/i;
export function isAdaptation(title: string): boolean {
  return ADAPTATION_PATTERN.test(title);
}

// True only when BOTH titles name a volume number and the numbers differ.
// A title with no number never conflicts ("The Way of Kings" vs "The Way of
// Kings (The Stormlight Archive, #1)" is still the same book).
export function haveDifferentVolumes(titleA: string, titleB: string): boolean {
  const a = volumeNumber(titleA);
  const b = volumeNumber(titleB);
  return a !== null && b !== null && a !== b;
}
