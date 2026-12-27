import Link from "next/link";
import { ReadingNav } from "@/components/ReadingEntryList";
import { SavedNotice } from "@/components/SavedNotice";
import { formatDateOnly } from "@/lib/preorderFields";
import { listQuotes, QUOTES_PAGE_SIZE } from "@/lib/quotes";

export const dynamic = "force-dynamic";

const fieldClass =
  "w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

function pageHref(search: string, page: number): string {
  const params = new URLSearchParams();
  if (search) params.set("q", search);
  if (page > 1) params.set("page", String(page));
  const query = params.toString();
  return query ? `/reading/quotes?${query}` : "/reading/quotes";
}

// Every saved quote (issue #109), newest first, with a search. Quotes are
// added on each book's page in the reading tracker.
export default async function QuotesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string; saved?: string }>;
}) {
  const { q, page: pageParam, saved } = await searchParams;
  const search = (typeof q === "string" ? q : "").trim().slice(0, 200);
  const page = Math.max(1, Number.parseInt(pageParam ?? "1", 10) || 1);
  const { quotes, total } = await listQuotes({ search, page });
  const pages = Math.max(1, Math.ceil(total / QUOTES_PAGE_SIZE));

  return (
    <main className="mx-auto max-w-lg p-4">
      <SavedNotice code={saved} />
      <h1 className="page-title font-hand text-4xl text-foreground-strong">Quotes</h1>
      <ReadingNav current="quotes" />
      <p className="mb-3 text-sm text-foreground-muted">
        Favorite lines saved from your books. To add one, open the book in the{" "}
        <Link href="/reading" className="text-link underline">
          reading tracker
        </Link>{" "}
        and use <strong>Add a quote</strong>, typing it or reading it from a photo of the page.
      </p>
      <form action="/reading/quotes" className="mb-4 flex gap-2" role="search">
        <label htmlFor="quote-search" className="sr-only">
          Search quotes
        </label>
        <input
          id="quote-search"
          name="q"
          defaultValue={search}
          placeholder="Search quotes, notes, titles or authors"
          className={fieldClass}
        />
        <button type="submit" className="text-sm text-link underline">
          Search
        </button>
      </form>
      <p className="mb-2 text-sm text-foreground" role="status">
        {search
          ? `${total} ${total === 1 ? "quote matches" : "quotes match"} “${search}”.`
          : `${total} ${total === 1 ? "quote" : "quotes"} saved.`}
        {search && (
          <>
            {" "}
            <Link href="/reading/quotes" className="text-link underline">
              Show all
            </Link>
          </>
        )}
      </p>
      <ul className="space-y-3">
        {quotes.map((quote) => (
          <li key={quote.id} className="rounded-2xl border-2 border-perforation bg-surface p-3 text-sm">
            <blockquote className="whitespace-pre-line text-foreground">{quote.text}</blockquote>
            <p className="mt-1 text-xs text-foreground-muted">
              <Link href={`/reading/${quote.entry.id}#quotes`} className="text-link underline">
                {quote.entry.title}
              </Link>
              {quote.entry.author && ` by ${quote.entry.author}`}
              {quote.location && ` · ${quote.location}`} · saved {formatDateOnly(quote.createdAt)}
            </p>
            {quote.note && <p className="mt-1 text-xs text-foreground-muted">Note: {quote.note}</p>}
            <Link href={`/reading/quotes/${quote.id}`} className="mt-1 inline-block text-link underline">
              Quote card
            </Link>
          </li>
        ))}
      </ul>
      {pages > 1 && (
        <nav aria-label="Quote pages" className="mt-4 flex items-center gap-4 text-sm">
          {page > 1 && (
            <Link href={pageHref(search, page - 1)} className="text-link underline">
              Newer
            </Link>
          )}
          <span>
            Page {Math.min(page, pages)} of {pages}
          </span>
          {page < pages && (
            <Link href={pageHref(search, page + 1)} className="text-link underline">
              Older
            </Link>
          )}
        </nav>
      )}
    </main>
  );
}
