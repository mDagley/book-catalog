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

// Generational suffixes, kept apart from the surname they follow.
const NAME_SUFFIXES = new Set(["jr", "sr", "ii", "iii", "iv"]);

// Words that belong to the surname that follows them ("Le Guin", "van
// Gogh", "de la Cruz").
const SURNAME_PARTICLES = new Set([
  "le", "la", "de", "del", "della", "di", "du", "des", "van", "von", "der", "den",
  "da", "dos", "das", "st", "ten", "ter", "bin", "ibn", "al", "el",
]);

// One person's name, with filler dropped: all its words in reading order
// (first name first), split into given names, surname and any generational
// suffix. Single letters are initials.
interface PersonKey {
  tokens: string[];
  given: string[];
  surname: string[];
  suffix: string | null;
}

// Two or three Latin letters with no vowel: initials written as one word.
const PACKED_INITIALS = /^[b-df-hj-np-tv-xz]{2,3}$/;

// "Ed." after a name is an editor credit ("Neil Gaiman (ed.)"); in front
// it is a given name ("Ed Smith").
const TRAILING_CREDITS = new Set(["ed", "eds"]);

// `reread` is for surnameFirstReading: the words were already parsed once,
// so credits and suffixes were already taken off, and a word that only
// lands at the end by the move ("JR" in "JR Ward") is not a suffix.
function makePerson(allTokens: string[], reread: { suffix: string | null } | null = null): PersonKey {
  let tokens = allTokens;
  while (!reread && tokens.length > 1 && TRAILING_CREDITS.has(tokens[tokens.length - 1])) {
    tokens = tokens.slice(0, -1);
  }
  let end = tokens.length;
  let suffix: string | null = reread ? reread.suffix : null;
  while (!reread && end > 1 && NAME_SUFFIXES.has(tokens[end - 1])) {
    suffix = tokens[end - 1];
    end--;
  }
  let start = end - 1;
  // A particle joins the surname only with a given name still in front of
  // it, so a leading "Al" in "Al Ewing" stays a given name.
  while (start > 1 && SURNAME_PARTICLES.has(tokens[start - 1])) start--;
  // A suffix can also land among the given names when a surname-first name
  // carries it at the end ("Smith, John Jr.").
  const given = tokens
    .slice(0, start)
    .filter((t) => {
      if (!reread && start > 1 && NAME_SUFFIXES.has(t)) {
        suffix = t;
        return false;
      }
      return true;
    })
    // Initials written together ("JRR", "JK") are split into single
    // initials, so they're compared one by one ("JRR" never fits "J. R. S.").
    .flatMap((t) => (PACKED_INITIALS.test(t) ? t.split("") : [t]));
  return { tokens, given, surname: tokens.slice(start, end), suffix };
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
// Anthony", "Clarke, Arthur Charles", "Le Guin, Ursula K.", "Tolkien,
// J.R.R."). A pair reads as surname-first when the first part is one word
// and the second a few names or initials, or when the first part is a
// longer surname (full words, no initials) and the second only initials or
// one name followed by initials.
function looksSurnameFirst(first: string[], second: string[]): boolean {
  if (second.length === 0 || first.some((t) => t.length === 1)) return false;
  if (first.length === 1) return second.length <= 4;
  if (first.length > 3) return false;
  const rest = second[0].length > 1 ? second.slice(1) : second;
  return rest.every((t) => t.length === 1);
}
function peopleInPart(part: string): PersonKey[] {
  const pieces = part.split(",").map(personTokens).filter((t) => t.length > 0);
  if (pieces.length === 2 && looksSurnameFirst(pieces[0], pieces[1])) {
    return [makePerson([...pieces[1], ...pieces[0]])];
  }
  return pieces.map((tokens) => makePerson(tokens));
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

// Two written-out words are the same, allowing a one-letter slip in long
// ones ("Dostoyevsky" / "Dostoevsky").
function sameWord(a: string, b: string): boolean {
  return a === b || (a.length >= 6 && b.length >= 6 && withinOneEdit(a, b));
}

// Two given names (or initials) in the same place could be the same: equal
// words, or an initial that is the other's first letter ("M." / "Madeline",
// "JRR" / "J.").
function sameGiven(a: string, b: string): boolean {
  if (a.length > 1 && b.length > 1) return sameWord(a, b);
  return a[0] === b[0];
}

// Could two people be the same person?
// - Surnames must match ("John Smith" is never "John S. Jones"; an
//   abbreviated surname fits its own letter, "John S." / "John Smith"), and
//   generational suffixes must agree when both have one ("John Romita Jr."
//   isn't "John Romita Sr.", but is "John Romita").
// - Given names are compared in order, place by place, and each place must
//   agree: "Arthur C. Clarke" fits "A. Charles Clarke" and "George Martin"
//   fits "George R. R. Martin" (missing names at the end are fine), but
//   "John Smith" doesn't fit "Jane J. Smith", "J. R. Smith" doesn't fit
//   "John A. Smith", and "John R. Smith" doesn't fit "R. J. Smith".
// - A name may also be read surname-first (see samePerson below).
function samePersonAsWritten(a: PersonKey, b: PersonKey): boolean {
  if (a.suffix !== null && b.suffix !== null && a.suffix !== b.suffix) return false;
  const surnamesMatch =
    a.surname.length === b.surname.length && a.surname.every((w, k) => sameGiven(w, b.surname[k]));
  if (!surnamesMatch) return false;
  for (let k = 0; k < Math.min(a.given.length, b.given.length); k++) {
    if (!sameGiven(a.given[k], b.given[k])) return false;
  }
  return true;
}

// The same person with the surname written first ("Liu Cixin"): the first
// word, or a surname with particles ("Le Guin Ursula K."), moved to the
// end. Both are tried, since a particle-like word can be a surname of its
// own ("Lê Minh Khuê"). None when the first word is only an initial.
function surnameFirstReadings(p: PersonKey): PersonKey[] {
  // Take off the suffix wherever the first reading found it ("Smith, John
  // Jr." / "King Jr. Martin Luther"); a "JR" that wasn't read as a suffix
  // stays.
  let base = p.tokens;
  if (p.suffix !== null) {
    const at = base.lastIndexOf(p.suffix);
    if (at !== -1) base = [...base.slice(0, at), ...base.slice(at + 1)];
  }
  if (base.length < 2 || base[0].length === 1) return [];
  const takes = [1];
  let take = 1;
  while (take < base.length - 1 && SURNAME_PARTICLES.has(base[take - 1])) take++;
  if (take > 1) takes.push(take);
  return takes.map((n) => makePerson([...base.slice(n), ...base.slice(0, n)], { suffix: p.suffix }));
}

// True when everything after the first word is initials written as such
// ("Tolkien J. R. R."), not a short word that only looks like initials
// ("John Ng").
function initialsAfterFirstWord(p: PersonKey): boolean {
  const rest = p.tokens.slice(1).filter((t) => t !== p.suffix);
  return rest.length > 0 && rest.every((t) => t.length === 1);
}

function samePerson(a: PersonKey, b: PersonKey): boolean {
  if (samePersonAsWritten(a, b)) return true;
  // Names written surname-first, as Chinese, Japanese and Korean names
  // often are: "Liu Cixin" fits "Cixin Liu" and "C. Liu".
  const aReadings = surnameFirstReadings(a);
  const bReadings = surnameFirstReadings(b);
  if (aReadings.some((a2) => samePersonAsWritten(a2, b))) return true;
  if (bReadings.some((b2) => samePersonAsWritten(a, b2))) return true;
  // Both surname-first ("Tolkien JRR" / "Tolkien J. R. R."), only when one
  // side has nothing but initials after its surname: otherwise "John Smith"
  // and "John S. Jones", or "John Ng" and "John Nash", would read as people
  // surnamed John.
  if (!initialsAfterFirstWord(a) && !initialsAfterFirstWord(b)) return false;
  return aReadings.some((a2) => bReadings.some((b2) => samePersonAsWritten(a2, b2)));
}

// Every person one field names is also named by the other.
function peopleCovered(a: AuthorKey, b: AuthorKey): boolean {
  return a.persons.every((pa) => b.persons.some((pb) => samePerson(pa, pb)));
}

// Could two author fields name the same author(s)? Used to keep books by
// different authors out of one duplicate group, while still matching one
// author written two ways:
// - "Ryan, Anthony" = "Anthony Ryan"; initials and a one-letter slip in a
//   long name are allowed (see samePerson);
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
