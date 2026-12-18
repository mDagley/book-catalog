import { prisma } from "@/lib/prisma";
import { isSameListTitle, listTitleKey, normalizeTitle } from "@/lib/matching";
import { normalizeIsbn } from "@/lib/isbn";
import { isbnCompatible, loadCopyIsbnsByBook } from "@/lib/duplicates";
import { resolveListingCover } from "@/lib/listingCover";

// Possible duplicates that involve the to-buy (TBR) list, shown on the
// Duplicates page under the catalog's own groups (issue #78). The catalog
// check (findDuplicateBookGroups) only ever looks at Book rows, so a book
// saved twice on the TBR, like "Yesteryear", never showed up there.
//
// Two kinds of group:
// - the same book saved on the TBR more than once;
// - a TBR book that is already in the catalog under the same ISBN or title.
//   Ownership is worked out by a fuzzy title match (markTbrItemsOwnedByTitles),
//   so an unowned row that still matches a catalog book here is one that
//   match missed, most often an ISBN match with a differently worded title.
//
// The rules are deliberately the exact ones, never the fuzzy tier: the same
// full title after normalizeTitle, ignoring only a trailing "(Series, #1)"
// note and never joining two different volume numbers (issue #86); not the
// stripped titleForms variants, which let two volumes of one series share
// "mistborn". Authors must agree when both are entered and ISBNs must not
// conflict; or a shared ISBN.
// A full-title match can't join two volumes or a novel and its graphic novel
// adaptation, since their full titles differ. Nothing is merged: a TBR row
// can only be removed, and a catalog book is only linked to.
//
// Worked out when the page loads rather than stored like the catalog groups:
// it is two plain queries and one pass over the rows with Map lookups, with
// none of the fuzzy matching that made the catalog check worth persisting.

export interface ListDuplicateEntry {
  kind: "tbr" | "book";
  id: string;
  title: string;
  author: string | null;
  isbns: string[];
  coverImagePath: string | null;
  // TBR: "Added here" or "From Goodreads". Catalog: "2 copies, ebook".
  detail: string;
}

export interface ListDuplicateGroup {
  entries: ListDuplicateEntry[];
}

function authorsAgree(a: string | null, b: string | null): boolean {
  if (!a || !b) return true;
  return normalizeTitle(a) === normalizeTitle(b);
}

export async function findTbrDuplicateGroups(): Promise<ListDuplicateGroup[]> {
  const [tbrItems, books, copyIsbns] = await Promise.all([
    prisma.goodreadsTbrItem.findMany({
      where: { owned: false },
      select: { id: true, title: true, author: true, isbn: true, coverImagePath: true, source: true },
      orderBy: { id: "asc" },
    }),
    prisma.book.findMany({
      select: {
        id: true,
        title: true,
        author: true,
        isbn: true,
        hasEbook: true,
        hasAudiobook: true,
        _count: { select: { copies: true } },
        copies: { where: { coverImagePath: { not: null } }, take: 1, select: { coverImagePath: true } },
        ebookCopies: { where: { coverImagePath: { not: null } }, take: 1, select: { coverImagePath: true } },
        audiobookCopies: {
          where: { coverImagePath: { not: null } },
          take: 1,
          select: { coverImagePath: true },
        },
      },
      orderBy: { createdAt: "asc" },
    }),
    loadCopyIsbnsByBook(),
  ]);

  const tbrEntries: ListDuplicateEntry[] = tbrItems.map((item) => ({
    kind: "tbr",
    id: item.id,
    title: item.title,
    author: item.author,
    isbns: item.isbn ? [normalizeIsbn(item.isbn)] : [],
    coverImagePath: item.coverImagePath,
    detail: item.source === "MANUAL" ? "Added here" : "From Goodreads",
  }));
  const bookEntries: ListDuplicateEntry[] = books.map((book) => {
    const isbns = new Set<string>();
    for (const isbn of [book.isbn, ...(copyIsbns.get(book.id) ?? [])]) {
      if (isbn) isbns.add(normalizeIsbn(isbn));
    }
    const copies = `${book._count.copies} ${book._count.copies === 1 ? "copy" : "copies"}`;
    return {
      kind: "book",
      id: book.id,
      title: book.title,
      author: book.author,
      isbns: [...isbns],
      coverImagePath: resolveListingCover(book),
      detail: `${copies}${book.hasEbook ? ", ebook" : ""}${book.hasAudiobook ? ", audiobook" : ""}`,
    };
  });

  // Catalog books indexed by normalized title and by ISBN, so each TBR row
  // is looked up rather than compared against every book.
  const booksByTitle = new Map<string, ListDuplicateEntry[]>();
  const booksByIsbn = new Map<string, ListDuplicateEntry[]>();
  for (const book of bookEntries) {
    const title = listTitleKey(book.title).base;
    if (title) booksByTitle.set(title, [...(booksByTitle.get(title) ?? []), book]);
    for (const isbn of book.isbns) booksByIsbn.set(isbn, [...(booksByIsbn.get(isbn) ?? []), book]);
  }

  // Union-find over entry keys ("tbr:<id>", "book:<id>").
  const parent = new Map<string, string>();
  const key = (e: ListDuplicateEntry) => `${e.kind}:${e.id}`;
  function find(k: string): string {
    while (parent.get(k) !== k) {
      const up = parent.get(parent.get(k)!)!;
      parent.set(k, up);
      k = up;
    }
    return k;
  }
  // Each group remembers the "(Series, #N)" volume numbers its titles name.
  // A title match never joins two groups that would then hold two different
  // volumes, so an unnumbered "Saga" can't pull "Saga (Saga, #1)" and
  // "Saga (Saga, #2)" into one group. A shared ISBN always joins.
  const groupVolumes = new Map<string, Set<string>>();
  function ensure(e: ListDuplicateEntry): void {
    if (parent.has(key(e))) return;
    parent.set(key(e), key(e));
    const volume = listTitleKey(e.title).volume;
    groupVolumes.set(key(e), new Set(volume === null ? [] : [volume]));
  }
  function union(a: ListDuplicateEntry, b: ListDuplicateEntry, viaIsbn = true): void {
    ensure(a);
    ensure(b);
    const rootA = find(key(a));
    const rootB = find(key(b));
    if (rootA === rootB) return;
    const merged = new Set([...groupVolumes.get(rootA)!, ...groupVolumes.get(rootB)!]);
    if (!viaIsbn && merged.size > 1) return;
    parent.set(rootA, rootB);
    groupVolumes.set(rootB, merged);
    groupVolumes.delete(rootA);
  }
  function sameBook(a: ListDuplicateEntry, b: ListDuplicateEntry): boolean {
    return isSameListTitle(a.title, b.title) && authorsAgree(a.author, b.author) && isbnCompatible(a.isbns, b.isbns);
  }

  const tbrByTitle = new Map<string, ListDuplicateEntry[]>();
  const tbrByIsbn = new Map<string, ListDuplicateEntry[]>();
  for (const item of tbrEntries) {
    const title = listTitleKey(item.title).base;
    // normalizeTitle strips non-ASCII, so two different non-Latin titles can
    // both come out "" -- never a match on that.
    if (title) {
      for (const other of tbrByTitle.get(title) ?? []) {
        if (sameBook(item, other)) union(item, other, false);
      }
      tbrByTitle.set(title, [...(tbrByTitle.get(title) ?? []), item]);
      for (const book of booksByTitle.get(title) ?? []) {
        if (sameBook(item, book)) union(item, book, false);
      }
    }
    for (const isbn of item.isbns) {
      for (const other of tbrByIsbn.get(isbn) ?? []) union(item, other);
      tbrByIsbn.set(isbn, [...(tbrByIsbn.get(isbn) ?? []), item]);
      for (const book of booksByIsbn.get(isbn) ?? []) union(item, book);
    }
  }

  const byEntry = new Map([...tbrEntries, ...bookEntries].map((e) => [key(e), e]));
  const groups = new Map<string, ListDuplicateEntry[]>();
  for (const k of parent.keys()) {
    const root = find(k);
    groups.set(root, [...(groups.get(root) ?? []), byEntry.get(k)!]);
  }
  return [...groups.values()]
    .filter((entries) => entries.some((e) => e.kind === "tbr") && entries.length > 1)
    .map((entries) => ({
      // Catalog books first, then TBR rows, each in a stable order.
      entries: entries.sort((a, b) =>
        a.kind === b.kind ? a.id.localeCompare(b.id) : a.kind === "book" ? -1 : 1,
      ),
    }))
    .sort((a, b) => a.entries[0].title.localeCompare(b.entries[0].title, undefined, { sensitivity: "base" }));
}
