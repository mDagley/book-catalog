import Link from "next/link";
import { notFound } from "next/navigation";
import { CuratedShelfItems, ShelfPicker } from "@/components/CuratedShelfView";
import { SavedNotice } from "@/components/SavedNotice";
import { ShelfDetailsFields } from "@/components/ShelfDetailsFields";
import { Button } from "@/components/ui/Button";
import { deleteShelfAction, updateShelfAction } from "@/lib/actions/curatedShelves";
import {
  SEASON_LABELS,
  SHORT_LIST_ID,
  currentSeason,
  getShelf,
  searchShelfCandidates,
} from "@/lib/curatedShelves";

export const dynamic = "force-dynamic";

// One seasonal shelf (issue #113): its books in the owner's order, a search
// to add more, and the shelf's own name, season and description.
export default async function SeasonalShelfPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ q?: string; saved?: string }>;
}) {
  const { id } = await params;
  const { q, saved } = await searchParams;
  // The short list has its own page.
  if (id === SHORT_LIST_ID) notFound();
  const shelf = await getShelf(id);
  if (!shelf || shelf.kind !== "SEASONAL") notFound();
  const query = q?.trim() ?? "";
  const results = await searchShelfCandidates(shelf.id, query);
  const inSeason = shelf.season !== null && shelf.season === currentSeason();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-1 page-title font-hand text-4xl text-foreground-strong">{shelf.name}</h1>
      <p className="mb-2 flex flex-wrap items-center gap-2 text-sm text-foreground-muted">
        <span>{shelf.season ? SEASON_LABELS[shelf.season] : "Any time"}</span>
        {inSeason && <span className="sticker sticker-mint">In season now</span>}
        <span>
          {shelf.items.length} {shelf.items.length === 1 ? "book" : "books"}
        </span>
        <Link href="/seasonal" className="text-link underline">
          All seasonal shelves
        </Link>
      </p>
      {shelf.description && <p className="mb-4 text-foreground">{shelf.description}</p>}

      <CuratedShelfItems shelf={shelf} query={query} />
      <ShelfPicker shelf={shelf} query={query} results={results} />

      <details className="mt-8">
        <summary className="cursor-pointer text-sm text-link underline">Rename or delete this shelf</summary>
        <form action={updateShelfAction.bind(null, shelf.id)} className="mt-3 space-y-3">
          <ShelfDetailsFields
            idPrefix="edit-shelf"
            values={{ name: shelf.name, season: shelf.season, description: shelf.description }}
          />
          <Button type="submit">Save shelf</Button>
        </form>
        <form action={deleteShelfAction.bind(null, shelf.id)} className="mt-4">
          <p className="mb-2 text-xs text-foreground-muted">
            Deleting the shelf removes only the shelf. Its books stay in your catalog, TBR and reading
            tracker.
          </p>
          <Button type="submit" variant="secondary">
            Delete this shelf
          </Button>
        </form>
      </details>
    </main>
  );
}
