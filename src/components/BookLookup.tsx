"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import type { BookSuggestion, EditionDetails, EditionPage } from "@/lib/bookLookup";

export interface BookPrefill {
  title: string;
  author: string;
  isbn: string;
  format: string;
  publisher: string;
  publishYear: string;
  coverUrl: string | null;
  // A genre the lookup suggested (issue #112), or "".
  genre: string;
}

interface BookLookupProps {
  onPick: (prefill: BookPrefill) => void;
}

const MIN_QUERY_LENGTH = 2;
const DEBOUNCE_MS = 350;

export function prefillFrom(work: BookSuggestion, edition: EditionDetails | null): BookPrefill {
  return {
    // The work's title, not the edition's: editions often carry series
    // tags or subtitles that would make the same book look like two.
    title: work.title,
    author: work.author ?? "",
    isbn: edition?.isbn ?? "",
    format: edition?.format ?? "",
    publisher: edition?.publisher ?? "",
    publishYear: edition?.publishYear?.toString() ?? "",
    coverUrl: edition?.coverUrl ?? work.coverUrl,
    genre: work.genre ?? "",
  };
}

function editionLabel(edition: EditionDetails): string {
  return [edition.formatLabel ?? "Format unknown", edition.publisher, edition.publishYear, edition.isbn]
    .filter((part) => part !== null && part !== "")
    .join(" · ");
}

export function BookLookup({ onPick }: BookLookupProps) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<BookSuggestion[]>([]);
  const [status, setStatus] = useState<"idle" | "searching" | "empty">("idle");
  const [selectedWork, setSelectedWork] = useState<BookSuggestion | null>(null);
  const [editions, setEditions] = useState<EditionDetails[] | null>(null);
  const [nextOffset, setNextOffset] = useState<number | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [loadMoreFailed, setLoadMoreFailed] = useState(false);
  // Bumped on every keystroke or pick; a response only applies if its id is
  // still the latest, so a slow earlier response can't overwrite a newer one.
  const requestIdRef = useRef(0);

  useEffect(() => {
    const trimmed = query.trim();
    if (trimmed.length < MIN_QUERY_LENGTH) {
      requestIdRef.current++;
      return;
    }

    const requestId = ++requestIdRef.current;
    const timeoutId = setTimeout(() => {
      fetch(`/api/book-lookup?q=${encodeURIComponent(trimmed)}`)
        .then((response) => (response.ok ? response.json() : []))
        .then((data: BookSuggestion[]) => {
          if (requestId !== requestIdRef.current) return;
          setResults(data);
          setStatus(data.length > 0 ? "idle" : "empty");
        })
        .catch(() => {
          if (requestId !== requestIdRef.current) return;
          setResults([]);
          setStatus("empty");
        });
    }, DEBOUNCE_MS);

    return () => clearTimeout(timeoutId);
  }, [query]);

  function finish(prefill: BookPrefill) {
    requestIdRef.current++;
    onPick(prefill);
    setQuery("");
    setResults([]);
    setStatus("idle");
    setSelectedWork(null);
    setEditions(null);
    setNextOffset(null);
  }

  function loadEditions(work: BookSuggestion, offset: number) {
    if (!work.workId) return;
    const requestId = ++requestIdRef.current;
    setLoadMoreFailed(false);
    if (offset > 0) setLoadingMore(true);
    fetch(`/api/book-lookup/editions?work=${encodeURIComponent(work.workId)}&offset=${offset}`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((page: EditionPage) => {
        if (requestId !== requestIdRef.current) return;
        setEditions((current) => (offset > 0 && current ? [...current, ...page.editions] : page.editions));
        setNextOffset(page.nextOffset);
        setLoadingMore(false);
      })
      .catch(() => {
        if (requestId !== requestIdRef.current) return;
        setLoadingMore(false);
        if (offset > 0) {
          // Keep nextOffset so the same page can be tried again.
          setLoadMoreFailed(true);
        } else {
          setEditions([]);
          setNextOffset(null);
        }
      });
  }

  function chooseWork(work: BookSuggestion) {
    // Google Books results are already a single edition.
    if (work.edition || !work.workId) {
      finish(prefillFrom(work, work.edition));
      return;
    }

    setSelectedWork(work);
    setEditions(null);
    setNextOffset(null);
    setLoadMoreFailed(false);
    loadEditions(work, 0);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    // This box isn't a form field; Enter here must not submit the add-book form.
    if (event.key === "Enter") event.preventDefault();
  }

  const fieldClass =
    "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
  const rowClass =
    "block w-full rounded-lg px-3 py-2 text-left text-sm text-foreground hover:bg-accent/15";

  return (
    <div className="rounded-2xl border-2 border-dashed border-perforation bg-surface p-3">
      <label htmlFor="book-lookup" className="block text-sm font-medium text-foreground">
        Look up a book
      </label>
      <input
        id="book-lookup"
        type="search"
        value={query}
        onChange={(e) => {
          const next = e.target.value;
          setQuery(next);
          setSelectedWork(null);
          setEditions(null);
          if (next.trim().length < MIN_QUERY_LENGTH) {
            setResults([]);
            setStatus("idle");
          } else {
            setStatus("searching");
          }
        }}
        onKeyDown={handleKeyDown}
        placeholder="Title or author"
        autoComplete="off"
        className={fieldClass}
      />

      {selectedWork ? (
        <div className="mt-2 space-y-1">
          <p className="text-sm text-foreground-muted">
            Which edition of <span className="font-medium">{selectedWork.title}</span>?
          </p>
          {editions === null && <p className="text-sm text-foreground-muted">Loading editions...</p>}
          {editions?.map((edition, index) => (
            <button
              key={`${edition.isbn ?? "none"}-${index}`}
              type="button"
              onClick={() => finish(prefillFrom(selectedWork, edition))}
              className={rowClass}
            >
              {editionLabel(edition)}
            </button>
          ))}
          {nextOffset !== null && (
            <button
              type="button"
              disabled={loadingMore}
              onClick={() => loadEditions(selectedWork, nextOffset)}
              className={`${rowClass} text-foreground-muted`}
            >
              {loadingMore
                ? "Loading more editions..."
                : loadMoreFailed
                  ? "Couldn't load more editions. Try again"
                  : "Show more editions"}
            </button>
          )}
          <button
            type="button"
            onClick={() => finish(prefillFrom(selectedWork, null))}
            className={`${rowClass} text-foreground-muted`}
          >
            {editions?.length === 0 ? "No editions found. Use the title and author" : "Just use the title and author"}
          </button>
        </div>
      ) : (
        <>
          {status === "searching" && <p className="mt-2 text-sm text-foreground-muted">Searching...</p>}
          {status === "empty" && <p className="mt-2 text-sm text-foreground-muted">No matches found.</p>}
          {results.length > 0 && (
            <ul className="mt-2 space-y-1">
              {results.map((work, index) => (
                <li key={`${work.workId ?? work.title}-${index}`}>
                  <button type="button" onClick={() => chooseWork(work)} className={rowClass}>
                    <span className="font-medium">{work.title}</span>
                    {work.author && <span className="ml-1 text-foreground-muted">by {work.author}</span>}
                    {work.firstPublishYear !== null && (
                      <span className="ml-1 text-foreground-muted">({work.firstPublishYear})</span>
                    )}
                    {(work.editionCount ?? 0) > 1 && (
                      <span className="ml-1 text-foreground-muted">· {work.editionCount} editions</span>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
