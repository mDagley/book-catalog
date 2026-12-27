// Plain, Unicode-aware comparisons of titles and author names, used where a
// wrong match would put a book in the wrong place (the shelf scan). No
// Prisma here, so any module can use it.

// A name or title as lowercase words. Accents come off Latin letters only
// ("García" = "Garcia"); marks that are part of the spelling in other
// scripts stay, so Hindi "दिन" and "दान" remain different words.
export function nameWords(text: string | null | undefined): string[] {
  const folded = (text ?? "")
    .normalize("NFKD")
    .replace(/(\p{Script=Latin})\p{M}+/gu, "$1")
    .normalize("NFC")
    .toLowerCase();
  return folded.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
}

// True when two author names are the same person as far as the text shows:
// the same words, or the same words after a first name that is just an
// initial fitting the other ("M. Miller" and "Madeline Miller", but never
// "John Smith" and "Jane Smith", or "J. R. Smith" and "John A. Smith").
// Null when either name is missing.
export function authorsMatch(a: string | null | undefined, b: string | null | undefined): boolean | null {
  const x = nameWords(a);
  const y = nameWords(b);
  if (x.length === 0 || y.length === 0) return null;
  if (x.join(" ") === y.join(" ")) return true;
  if (x.length === 1 || y.length === 1) return false;
  const initialFits = (x[0].length === 1 || y[0].length === 1) && x[0][0] === y[0][0];
  return initialFits && x.slice(1).join(" ") === y.slice(1).join(" ");
}

function titleKey(title: string): string {
  return nameWords(title)
    .filter((w, i) => !(i === 0 && ["the", "a", "an"].includes(w)))
    .join(" ");
}

// The whole title compared plainly: case, punctuation and a leading article
// don't count, but subtitles and volume numbers do, so "Mistborn: The Final
// Empire" never stands in for "Mistborn: The Well of Ascension".
export function sameFullTitle(a: string, b: string): boolean {
  const x = titleKey(a);
  return x !== "" && x === titleKey(b);
}

// A trailing numbered series note, "(Series, #1)", which catalog titles from
// Goodreads and Audiobookshelf often carry and spines never do.
const SERIES_NOTE = /\s*\([^()]*#\s*(\d+(?:\.\d+)?)\s*\)\s*$/;

// sameFullTitle, with a numbered series note ignored when only one title
// carries one. When both do, the notes must agree too (series and number),
// so "Saga (Saga, #1)" and "Saga (Saga, #2)" stay apart. Other parentheses
// always count.
export function sameShelfTitle(a: string, b: string): boolean {
  if (SERIES_NOTE.test(a) && SERIES_NOTE.test(b)) return sameFullTitle(a, b);
  return sameFullTitle(a.replace(SERIES_NOTE, ""), b.replace(SERIES_NOTE, ""));
}

// Words in an author field that aren't part of anyone's name: joiners
// ("and"), credit labels ("translated by", "narrator") and suffixes.
const AUTHOR_FILLER = new Set([
  "and", "with", "by", "translator", "translated", "translation", "trans",
  "narrator", "narrated", "editor", "edited", "ed", "eds",
  "illustrator", "illustrated", "foreword", "introduction", "afterword",
  "jr", "sr", "ii", "iii", "dr", "phd", "md",
]);

// What an author field holds when nobody entered one.
const AUTHOR_PLACEHOLDERS = new Set(["unknown", "unknown author", "various", "various authors", "anonymous", "n a", "na", "none"]);

// An author field prepared for couldBeSameAuthor: its name words (two or
// more letters, filler dropped) and its initials run together ("J. R. R."
// -> "jrr"). Null when the field is empty or only a placeholder, meaning
// "no author known".
export interface AuthorKey {
  words: string[];
  initials: string;
}

export function authorKey(name: string | null | undefined): AuthorKey | null {
  const all = nameWords(name);
  if (all.length === 0 || AUTHOR_PLACEHOLDERS.has(all.join(" "))) return null;
  const words = all.filter((w) => w.length > 1 && !AUTHOR_FILLER.has(w));
  if (words.length === 0) return null;
  const initials = all.filter((w) => w.length === 1).join("");
  return { words, initials };
}

// Edit distance of at most one (one letter added, dropped or changed).
function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}

function wordFound(word: string, other: AuthorKey): boolean {
  return other.words.some(
    (w) =>
      w === word ||
      // A one-letter slip in a longer name ("Dostoyevsky" / "Dostoevsky").
      (word.length >= 6 && w.length >= 6 && withinOneEdit(word, w)),
  ) || (other.initials.length > 1 && word === other.initials); // "JRR" / "J. R. R."
}

// Every name word of `a` appears in `b`, and `a`'s first initial, if it has
// one, fits a name or initial in `b` ("J. Smith" fits "Jane Smith" but not
// "Kate Smith").
function wordsCovered(a: AuthorKey, b: AuthorKey): boolean {
  if (!a.words.every((word) => wordFound(word, b))) return false;
  if (a.initials === "") return true;
  const first = a.initials[0];
  return b.initials.includes(first) || b.words.some((w) => w[0] === first);
}

// Could two author fields name the same author(s)? Used to keep books by
// different authors out of one duplicate group, so it errs toward "maybe"
// only where the text plausibly is the same person:
// - word order doesn't count ("Ryan, Anthony" = "Anthony Ryan");
// - one field may name more people or more of a name than the other
//   ("Brandon Sanderson" fits "Brandon Sanderson and Dan Wells", "George
//   Martin" fits "George R. R. Martin");
// - initials and a one-letter slip in a long name are allowed.
// Two fields that each name someone the other doesn't ("Anthony Ryan" and
// "Deborah Falaye", "John Smith" and "Jane Smith") are different. A field
// that is missing or only a placeholder like "Unknown" can't be told apart,
// so it counts as a maybe.
export function authorKeysCompatible(a: AuthorKey | null, b: AuthorKey | null): boolean {
  if (a === null || b === null) return true;
  return wordsCovered(a, b) || wordsCovered(b, a);
}

export function couldBeSameAuthor(a: string | null | undefined, b: string | null | undefined): boolean {
  return authorKeysCompatible(authorKey(a), authorKey(b));
}
