import { suggestGenre } from "@/lib/tagFields";

export interface IsbnLookupResult {
  title: string | null;
  author: string | null;
  publisher: string | null;
  publishYear: number | null;
  coverUrl: string | null;
  // A genre suggested from Open Library's subjects for the book (issue
  // #112); left out when none of them points to one.
  genre?: string;
  // Set only when Open Library couldn't be asked (a network error or an
  // error status), as opposed to answering that it has nothing for the ISBN.
  // Lets the to-buy cover lookup tell a retryable failure from a real miss
  // (issue #87).
  failed?: true;
}

// A deadline for the whole request, body included, so a slow Open Library
// response can't hold up the 30-minute job that runs the cover lookups.
export const ISBN_LOOKUP_TIMEOUT_MS = 15_000;

const EMPTY_RESULT: IsbnLookupResult = {
  title: null,
  author: null,
  publisher: null,
  publishYear: null,
  coverUrl: null,
};

export async function lookupIsbn(isbn: string): Promise<IsbnLookupResult> {
  try {
    const url = `https://openlibrary.org/api/books?bibkeys=ISBN:${encodeURIComponent(
      isbn,
    )}&format=json&jscmd=data`;
    const response = await fetch(url, { signal: AbortSignal.timeout(ISBN_LOOKUP_TIMEOUT_MS) });
    if (!response.ok) {
      return { ...EMPTY_RESULT, failed: true };
    }

    const data = await response.json();
    const entry = data[`ISBN:${isbn}`];
    if (!entry) {
      return EMPTY_RESULT;
    }

    const yearMatch = /\d{4}/.exec(entry.publish_date ?? "");
    const subjects: string[] = Array.isArray(entry.subjects)
      ? entry.subjects
          .map((subject: unknown) =>
            typeof subject === "string"
              ? subject
              : typeof (subject as { name?: unknown })?.name === "string"
                ? (subject as { name: string }).name
                : null,
          )
          .filter((subject: string | null): subject is string => subject !== null)
      : [];
    const genre = suggestGenre(subjects);

    return {
      title: entry.title ?? null,
      author: entry.authors?.[0]?.name ?? null,
      publisher: entry.publishers?.[0]?.name ?? null,
      publishYear: yearMatch ? parseInt(yearMatch[0], 10) : null,
      coverUrl: entry.cover?.medium ?? entry.cover?.large ?? entry.cover?.small ?? null,
      ...(genre ? { genre } : {}),
    };
  } catch {
    return { ...EMPTY_RESULT, failed: true };
  }
}
