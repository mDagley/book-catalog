import Link from "next/link";
import { getTbrGap } from "@/lib/tbrGap";
import { matchesTagFilter, parseTagFilterParam } from "@/lib/tags";
import {
  MAX_BULK_SHELF_TAG_ROWS,
  listAllShelfTags,
  listShelfTagOptions,
  listViewQuery,
  matchesShelfTagFilter,
  parseShelfTagFilterParam,
  resolveShelfTagFilter,
  shelfTagChoices,
} from "@/lib/shelfTags";
import { BulkShelfTagForm } from "@/components/BulkShelfTagForm";
import { SavedNotice } from "@/components/SavedNotice";

export const dynamic = "force-dynamic";

type Params = Record<string, string | string[] | undefined>;

const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value);

// Bulk tagging for the TBR (issue #116): the books the TBR page showed (same
// search and filters), each ticked, to add one tag to or take one off.
// Reached from "Tag these books" on /tbr.
export default async function BulkTagTbrPage({ searchParams }: { searchParams: Promise<Params> }) {
  const params = await searchParams;
  const shelfTagOptions = await listShelfTagOptions("tbr");
  const pendingOnly = first(params.pending) === "1";
  const tagFilter = { genre: parseTagFilterParam(params.genre), theme: parseTagFilterParam(params.theme) };
  const shelfFilter = {
    tag: resolveShelfTagFilter(parseShelfTagFilterParam(params.tag), shelfTagOptions),
    notTag: resolveShelfTagFilter(parseShelfTagFilterParam(params.notTag, { allowNone: false }), shelfTagOptions),
  };
  const [gap, allTags] = await Promise.all([getTbrGap(first(params.q)?.trim() ?? ""), listAllShelfTags()]);
  const matching = gap.filter(
    (item) =>
      (!pendingOnly || item.retailerMatches.some((match) => !match.confirmed)) &&
      matchesTagFilter(item, tagFilter) &&
      matchesShelfTagFilter(item, shelfFilter),
  );
  const rows = matching.slice(0, MAX_BULK_SHELF_TAG_ROWS);
  const viewQuery = listViewQuery("tbr", params);
  const backHref = viewQuery ? `/tbr?${viewQuery}` : "/tbr";

  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Tag these books</h1>
      <SavedNotice code={params.saved} />
      <p className="mb-4 text-sm text-foreground-muted">
        Add a tag to many books on your TBR at once, or take one off. These are the books from the
        TBR view you were on.{" "}
        <Link href="/help#shelf-tags" className="text-link underline">
          More on tags
        </Link>
        .
      </p>
      {rows.length === 0 ? (
        <p className="text-sm text-foreground-muted">
          No books to tag.{" "}
          <Link href={backHref} className="text-link underline">
            Back to the TBR
          </Link>
        </p>
      ) : (
        <BulkShelfTagForm
          list="tbr"
          rows={rows.map((r) => ({ id: r.id, title: r.title, author: r.author, shelfTags: r.shelfTags }))}
          total={matching.length}
          choices={shelfTagChoices(allTags)}
          viewQuery={viewQuery}
          backHref={backHref}
        />
      )}
    </main>
  );
}
