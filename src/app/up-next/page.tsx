import Link from "next/link";
import { CuratedShelfItems, ShelfPicker } from "@/components/CuratedShelfView";
import { SavedNotice } from "@/components/SavedNotice";
import {
  SHORT_LIST_ID,
  SHORT_LIST_LIMIT,
  getShelf,
  searchShelfCandidates,
} from "@/lib/curatedShelves";

export const dynamic = "force-dynamic";

// The short list (issue #113): the next few books the owner means to read,
// picked from the TBR, the catalog and the reading tracker, in the order
// she'll read them. It holds at most SHORT_LIST_LIMIT books, so it stays a
// short list and never turns into a second TBR.
export default async function UpNextPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; saved?: string }>;
}) {
  const { q, saved } = await searchParams;
  const shelf = await getShelf(SHORT_LIST_ID);
  // getShelf makes the short list if it's missing, so this is always set.
  if (!shelf) throw new Error("The short list could not be loaded");
  const query = q?.trim() ?? "";
  const results = await searchShelfCandidates(shelf.id, query);

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-1 page-title font-hand text-4xl text-foreground-strong">Up next</h1>
      <p className="mb-4 text-sm text-foreground-muted">
        Your short list: the next few books you mean to read, in order, picked from your TBR, catalog
        and reading tracker. It holds up to {SHORT_LIST_LIMIT} books ({shelf.items.length} now).
        Nothing here changes those lists.{" "}
        <Link href="/seasonal" className="text-link underline">
          Seasonal shelves
        </Link>{" "}
        ·{" "}
        <Link href="/tbr" className="text-link underline">
          Full TBR
        </Link>{" "}
        ·{" "}
        <Link href="/" className="text-link underline">
          Back to search
        </Link>
      </p>

      <CuratedShelfItems shelf={shelf} query={query} />
      <ShelfPicker shelf={shelf} query={query} results={results} />
    </main>
  );
}
