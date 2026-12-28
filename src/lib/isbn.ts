// Standalone ISBN helpers, deliberately free of any Prisma/DB import.
//
// This lives outside src/lib/books.ts for two reasons:
//
// 1. books.ts pulls in the Prisma client at the top level, so it can never be
//    imported from browser code. That forced client components (see
//    ScanAddForm) and lightweight route handlers (see /api/isbn-lookup) to
//    keep their own duplicate copies of this ~3-line function.
// 2. books.ts now imports the TBR ownership maintainers from tbrGap.ts, while
//    tbrGap.ts needs normalizeIsbn -- importing it from books.ts would make
//    those two modules mutually dependent.
//
// Keeping it here gives every consumer (server, browser, and tbrGap) one
// implementation with no cycle and no Prisma dependency.

// Normalizes an ISBN for storage/comparison: strips everything except digits
// and the ISBN-10 check digit "X", and uppercases it. This lets a manually
// typed, hyphenated ISBN (e.g. "978-0-7653-2635-5") dedup-match a bare digit
// string decoded from a barcode scan (e.g. "9780765326355"). This does not
// affect how an ISBN is displayed anywhere.
export function normalizeIsbn(raw: string): string {
  return raw.replace(/[^0-9Xx]/g, "").toUpperCase();
}

// True for a normalized ISBN-13 (13 digits) or ISBN-10 (9 digits plus a
// digit-or-X check character). Accepts raw, unnormalized input.
export function isValidIsbn(raw: string): boolean {
  return /^(\d{13}|\d{9}[\dX])$/.test(normalizeIsbn(raw));
}

// The ISBN-13 form of an ISBN, so an ISBN-10 and the ISBN-13 it stands for
// (1508211450 and 9781508211457) compare as the same ISBN. Anything that
// isn't a valid-looking ISBN-10 comes back normalized but otherwise as is.
// The ISBN-10's own check digit isn't verified: the ISBN-13 gets its own.
export function isbnKey(raw: string): string {
  const isbn = normalizeIsbn(raw);
  if (!/^\d{9}[\dX]$/.test(isbn)) return isbn;
  const core = `978${isbn.slice(0, 9)}`;
  const sum = core.split("").reduce((total, digit, i) => total + Number(digit) * (i % 2 === 0 ? 1 : 3), 0);
  return `${core}${(10 - (sum % 10)) % 10}`;
}

// Every stored spelling an ISBN can have here: as given (normalized), its
// ISBN-13, and the ISBN-10 that ISBN-13 stands for when it starts with 978.
// For database lookups that must find an ISBN whichever form was stored.
export function isbnForms(raw: string): string[] {
  const isbn = normalizeIsbn(raw);
  const key = isbnKey(isbn);
  const forms = [isbn, key];
  if (/^978\d{10}$/.test(key)) {
    const core = key.slice(3, 12);
    const sum = core.split("").reduce((total, digit, i) => total + Number(digit) * (10 - i), 0);
    const check = (11 - (sum % 11)) % 11;
    forms.push(`${core}${check === 10 ? "X" : check}`);
  }
  return Array.from(new Set(forms));
}
