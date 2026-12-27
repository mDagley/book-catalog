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

// sameFullTitle, with a numbered series note ignored on either side, unless
// both titles carry one and the numbers differ ("Saga (Saga, #1)" and
// "Saga (Saga, #2)" are different books). Other parentheses count.
export function sameShelfTitle(a: string, b: string): boolean {
  const noteA = SERIES_NOTE.exec(a);
  const noteB = SERIES_NOTE.exec(b);
  if (noteA && noteB && Number(noteA[1]) !== Number(noteB[1])) return false;
  return sameFullTitle(a.replace(SERIES_NOTE, ""), b.replace(SERIES_NOTE, ""));
}
