import Link from "next/link";
import { getPublicCatalogPage } from "@/lib/publicShelf";
import { PublicBookCard } from "@/components/PublicBookCard";
import { Button } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

function pageHref(query: string, page: number): string {
  const params = new URLSearchParams();
  if (query) params.set("q", query);
  if (page > 1) params.set("page", String(page));
  const qs = params.toString();
  return qs ? `/shelf?${qs}` : "/shelf";
}

// Public, read-only catalog. Reads only through getPublicCatalogPage, whose
// field allow-list is the single place that decides what is shown here.
export default async function PublicCatalogPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; page?: string }>;
}) {
  const { q, page: pageParam } = await searchParams;
  const query = (typeof q === "string" ? q : "").trim().slice(0, 200);
  const requestedPage = pageParam ? Number(pageParam) : 1;
  const { books, total, page, pageCount } = await getPublicCatalogPage(query, requestedPage);

  return (
    <main>
      <h1 className="mb-4 font-display text-2xl font-semibold text-foreground-strong">Bookshelf</h1>

      <form action="/shelf" method="get" className="mb-4 flex flex-wrap gap-2">
        <label htmlFor="shelf-q" className="sr-only">
          Search by title or author
        </label>
        <input
          id="shelf-q"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Search by title or author"
          className="min-w-0 flex-1 rounded border border-perforation bg-surface px-3 py-2"
        />
        <Button type="submit">Search</Button>
      </form>

      <p className="mb-4 text-sm text-foreground/70">
        {total === 0
          ? query
            ? "No matches found."
            : "No books yet."
          : `${total} ${total === 1 ? "book" : "books"}${query ? " found" : ""}`}
      </p>

      {books.length > 0 && (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
          {books.map((book, index) => (
            <PublicBookCard key={`${page}-${index}`} book={book} />
          ))}
        </ul>
      )}

      {pageCount > 1 && (
        <nav className="mt-6 flex items-center justify-between text-sm" aria-label="Pages">
          {page > 1 ? (
            <Link href={pageHref(query, page - 1)} className="text-link underline">
              Previous
            </Link>
          ) : (
            <span />
          )}
          <span className="text-foreground/70">
            Page {page} of {pageCount}
          </span>
          {page < pageCount ? (
            <Link href={pageHref(query, page + 1)} className="text-link underline">
              Next
            </Link>
          ) : (
            <span />
          )}
        </nav>
      )}
    </main>
  );
}
