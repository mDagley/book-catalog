import { ensureBookCategories, parseCategoryFilterParam } from "@/lib/categories";
import Link from "next/link";
import {
  searchCatalog,
  countCatalog,
  parseFormatParam,
  parseTypesParam,
  parseStatusParam,
  parseStatusModeParam,
  parseSortParam,
  parseStartsWithLetter,
} from "@/lib/search";
import { parseTagFilterParam } from "@/lib/tags";
import {
  MAX_BULK_SHELF_TAG_ROWS,
  listAllShelfTags,
  listShelfTagOptions,
  listViewQuery,
  parseShelfTagFilterParam,
  resolveShelfTagFilter,
  shelfTagChoices,
} from "@/lib/shelfTags";
import { BulkShelfTagForm } from "@/components/BulkShelfTagForm";
import { SavedNotice } from "@/components/SavedNotice";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// Bulk tagging for the catalog (issue #116): the books the All Books view
// showed (same search, filters, sort and letter), each ticked, to add one
// tag to or take one off. Reached from "Tag these books" on /books.
export default async function BulkTagBooksPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const shelfTagOptions = await listShelfTagOptions("catalog");
  const sortBy = parseSortParam(first(params.sort));
  const category = parseCategoryFilterParam(params.category);
  if (category) await ensureBookCategories();
  const letterField: "title" | "author" = sortBy === "author" ? "author" : "title";
  const letter = sortBy === "title" || sortBy === "author" ? parseStartsWithLetter(first(params.startsWith)) : undefined;
  const options = {
    query: first(params.q)?.trim() ?? "",
    types: parseTypesParam(params.types),
    format: parseFormatParam(first(params.format)),
    status: parseStatusParam(params.status),
    statusMode: parseStatusModeParam(first(params.statusMode)),
    genre: parseTagFilterParam(params.genre),
    theme: parseTagFilterParam(params.theme),
    shelfTag: resolveShelfTagFilter(parseShelfTagFilterParam(params.tag), shelfTagOptions),
    notShelfTag: resolveShelfTagFilter(parseShelfTagFilterParam(params.notTag, { allowNone: false }), shelfTagOptions),
    category,
    browseAll: true,
    sortBy,
    ...(letter ? { startsWith: { letter, field: letterField } } : {}),
  };
  const [results, total, allTags] = await Promise.all([
    searchCatalog({ ...options, limit: MAX_BULK_SHELF_TAG_ROWS }),
    countCatalog(options),
    listAllShelfTags(),
  ]);
  const viewQuery = listViewQuery("catalog", params);
  const backHref = viewQuery ? `/books?${viewQuery}` : "/books";

  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Tag these books</h1>
      <SavedNotice code={params.saved} />
      <p className="mb-4 text-sm text-foreground-muted">
        Add a tag to many books at once, or take one off, for example tag every Star Wars book
        Jonathan&apos;s. These are the books from the list you were on.{" "}
        <Link href="/help#shelf-tags" className="text-link underline">
          More on tags
        </Link>
        .
      </p>
      {results.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No books to tag.{" "}
          <Link href={backHref} className="text-link underline">
            Back to the list
          </Link>
        </p>
      ) : (
        <BulkShelfTagForm
          list="catalog"
          rows={results.map((r) => ({ id: r.bookId, title: r.title, author: r.author, shelfTags: r.shelfTags }))}
          total={total}
          choices={shelfTagChoices(allTags)}
          viewQuery={viewQuery}
          backHref={backHref}
        />
      )}
    </main>
  );
}
