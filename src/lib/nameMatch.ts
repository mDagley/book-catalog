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

// Words in an author field that aren't part of anyone's name: joiners,
// credit labels ("translated by", "narrator") and titles. Generational
// suffixes ("Jr.", "III") and "Ed" stay, since they tell people apart
// ("John Romita Jr." / "John Romita Sr.", "Ed Smith" / "John Smith").
const AUTHOR_FILLER = new Set([
  "and", "with", "by", "translator", "translated", "translation", "trans",
  "narrator", "narrated", "editor", "edited", "illustrator", "illustrated",
  "foreword", "introduction", "afterword", "dr", "phd", "md",
]);

// What an author field holds when nobody entered one.
const AUTHOR_PLACEHOLDERS = new Set(["unknown", "unknown author", "various", "various authors", "anonymous", "n a", "na", "none"]);

// Splits a field into its people: "A & B", "A and B", "A; B", "A / B".
const PERSON_SEPARATOR = /\s*(?:&|;|\/|\+|\band\b|\bwith\b)\s*/i;

// One person's name: its words in reading order (first name first), with
// filler dropped. Single letters are initials.
interface PersonKey {
  tokens: string[];
}

// An author field prepared for couldBeSameAuthor: the people it names.
// Null when the field is empty or only a placeholder, meaning "no author
// known".
export interface AuthorKey {
  persons: PersonKey[];
}

function personTokens(text: string): string[] {
  return nameWords(text).filter((w) => !AUTHOR_FILLER.has(w));
}

// Commas either separate people ("Cixin Liu, Ken Liu", "J. K. Rowling,
// Stephen King", "John Smith, A. Jones") or put the surname first ("Ryan,
// Anthony", "Le Guin, Ursula K.", "Tolkien, J.R.R.", "Le Guin, U."). A pair
// reads as surname-first only when the first part looks like a surname (one
// to three full words, no initials) and the second like given names: only
// initials, or one full name followed by initials.
function looksLikeSurname(tokens: string[]): boolean {
  return tokens.length >= 1 && tokens.length <= 3 && tokens.every((t) => t.length > 1);
}
function looksLikeGivenNames(tokens: string[]): boolean {
  if (tokens.length === 0) return false;
  const rest = tokens[0].length > 1 ? tokens.slice(1) : tokens;
  return rest.every((t) => t.length === 1);
}
function peopleInPart(part: string): PersonKey[] {
  const pieces = part.split(",").map(personTokens).filter((t) => t.length > 0);
  if (pieces.length === 2 && looksLikeSurname(pieces[0]) && looksLikeGivenNames(pieces[1])) {
    return [{ tokens: [...pieces[1], ...pieces[0]] }];
  }
  return pieces.map((tokens) => ({ tokens }));
}

export function authorKey(name: string | null | undefined): AuthorKey | null {
  if (AUTHOR_PLACEHOLDERS.has(nameWords(name).join(" "))) return null;
  const persons = (name ?? "")
    .split(PERSON_SEPARATOR)
    .flatMap(peopleInPart)
    // A person needs at least one word longer than an initial.
    .filter((p) => p.tokens.some((t) => t.length > 1));
  return persons.length === 0 ? null : { persons };
}

// A key's written-out form: two keys with the same id are the same.
export function authorKeyId(key: AuthorKey): string {
  return key.persons.map((p) => p.tokens.join(" ")).join(" | ");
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

// Does every full word of person `a` appear in person `b`, with `a`'s
// initials not clashing with `b`? Word order doesn't count, so "Liu Cixin"
// fits "Cixin Liu", and `b` may have more words ("George Martin" fits
// "George R. R. Martin"). A word may differ by one letter when both are
// long ("Dostoyevsky" / "Dostoevsky"), and a run of initials written as one
// word fits the same initials ("JRR" / "J. R. R."), and a given name (not the
// surname) fits its own initial ("Arthur C. Clarke" / "A. Charles Clarke").
// Once the full words are
// matched, `a`'s initials are compared in order with `b`'s leftover words
// and initials, and each pair must share a first letter: "M. Miller" fits
// "Madeline Miller", but "S. Smith" doesn't fit "Kate Smith" and "J. R.
// Smith" doesn't fit "John A. Smith". An initial with nothing left to
// compare to is fine ("V. E. Schwab" / "Victoria Schwab").
function personCovered(a: PersonKey, b: PersonKey): boolean {
  const used = new Set<number>();
  const bInitials = b.tokens.filter((t) => t.length === 1).join("");
  const surnameAt = a.tokens.length - 1;
  for (const [index, word] of a.tokens.entries()) {
    if (word.length === 1) continue;
    let found = b.tokens.findIndex((t, k) => !used.has(k) && t === word);
    if (found === -1) {
      found = b.tokens.findIndex(
        (t, k) => !used.has(k) && word.length >= 6 && t.length >= 6 && withinOneEdit(word, t),
      );
    }
    if (found !== -1) {
      used.add(found);
      continue;
    }
    if (bInitials.length > 1 && word === bInitials) {
      b.tokens.forEach((t, k) => {
        if (t.length === 1) used.add(k);
      });
      continue;
    }
    // A given name where `b` has only its initial ("Arthur" / "A."). Never
    // the surname, so "John Smith" doesn't fit "John S. Jones".
    found =
      index === surnameAt ? -1 : b.tokens.findIndex((t, k) => !used.has(k) && t.length === 1 && t === word[0]);
    if (found !== -1) {
      used.add(found);
      continue;
    }
    return false;
  }
  const aInitials = a.tokens.filter((t) => t.length === 1);
  const leftover = b.tokens.filter((_, k) => !used.has(k));
  for (let k = 0; k < Math.min(aInitials.length, leftover.length); k++) {
    if (leftover[k][0] !== aInitials[k]) return false;
  }
  return true;
}

function samePerson(a: PersonKey, b: PersonKey): boolean {
  return personCovered(a, b) || personCovered(b, a);
}

// Every person one field names is also named by the other.
function peopleCovered(a: AuthorKey, b: AuthorKey): boolean {
  return a.persons.every((pa) => b.persons.some((pb) => samePerson(pa, pb)));
}

// Could two author fields name the same author(s)? Used to keep books by
// different authors out of one duplicate group, while still matching one
// author written two ways:
// - "Ryan, Anthony" = "Anthony Ryan"; initials and a one-letter slip in a
//   long name are allowed (see personCovered);
// - one field may name more people than the other ("Brandon Sanderson"
//   fits "Brandon Sanderson and Dan Wells", "Cixin Liu" fits "Cixin Liu,
//   Ken Liu (Translator)"), but each person is matched whole, so "John
//   Smith" doesn't fit "John Doe and Jane Smith".
// Fields that each name someone the other doesn't ("Anthony Ryan" and
// "Deborah Falaye", "John Smith" and "Jane Smith") are different. A field
// that is missing or only a placeholder like "Unknown" can't be told apart,
// so it counts as a maybe.
export function authorKeysCompatible(a: AuthorKey | null, b: AuthorKey | null): boolean {
  if (a === null || b === null) return true;
  return peopleCovered(a, b) || peopleCovered(b, a);
}

export function couldBeSameAuthor(a: string | null | undefined, b: string | null | undefined): boolean {
  return authorKeysCompatible(authorKey(a), authorKey(b));
}
