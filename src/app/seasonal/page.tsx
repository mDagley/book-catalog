import Link from "next/link";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { EmptyState } from "@/components/Kawaii";
import { SavedNotice } from "@/components/SavedNotice";
import { ShelfDetailsFields } from "@/components/ShelfDetailsFields";
import { Button } from "@/components/ui/Button";
import { TicketCard } from "@/components/ui/TicketCard";
import { createShelfAction } from "@/lib/actions/curatedShelves";
import { SEASON_LABELS, currentSeason, listSeasonalShelves } from "@/lib/curatedShelves";

export const dynamic = "force-dynamic";

// Seasonal shelves (issue #113): collections the owner puts together by
// hand for a season or a mood, from the catalog, the TBR and the reading
// tracker. This season's shelves come first.
export default async function SeasonalShelvesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const shelves = await listSeasonalShelves();
  const season = SEASON_LABELS[currentSeason()];

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Seasonal shelves</h1>
      <p className="mb-4 text-sm text-foreground-muted">
        Shelves you fill by hand for a season or a mood. It&apos;s {season.toLowerCase()} now, so{" "}
        {season.toLowerCase()} shelves are listed first. Putting a book on a shelf doesn&apos;t change it
        anywhere else.{" "}
        <Link href="/up-next" className="text-link underline">
          Up next (short list)
        </Link>{" "}
        ·{" "}
        <Link href="/" className="text-link underline">
          Back to search
        </Link>
      </p>

      {shelves.length === 0 ? (
        <EmptyState>No seasonal shelves yet. Make your first one below.</EmptyState>
      ) : (
        <ul className="space-y-3" aria-label="Seasonal shelves">
          {shelves.map((shelf) => (
            <TicketCard key={shelf.id} className="p-3" tape={shelf.inSeason ? "aqua" : undefined}>
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <Link
                  href={`/seasonal/${shelf.id}`}
                  className="font-display text-lg font-semibold text-foreground-strong underline decoration-dotted"
                >
                  {shelf.name}
                </Link>
                <span className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
                  {shelf.inSeason && <span className="sticker sticker-mint">In season now</span>}
                  <span>{shelf.season ? SEASON_LABELS[shelf.season] : "Any time"}</span>
                  <span>
                    {shelf.itemCount} {shelf.itemCount === 1 ? "book" : "books"}
                  </span>
                </span>
              </div>
              {shelf.description && <p className="mt-1 text-sm text-foreground-muted">{shelf.description}</p>}
              {shelf.previewCovers.length > 0 && (
                <div className="mt-2 flex gap-2" aria-hidden="true">
                  {shelf.previewCovers.map((cover, i) => (
                    <CoverThumbnail key={`${cover}-${i}`} coverImagePath={cover} size="compact" alt="" />
                  ))}
                </div>
              )}
            </TicketCard>
          ))}
        </ul>
      )}

      <section aria-labelledby="new-shelf" className="mt-6">
        <h2 id="new-shelf" className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
          Make a shelf
        </h2>
        <form action={createShelfAction} className="space-y-3">
          <ShelfDetailsFields idPrefix="new-shelf" />
          <Button type="submit">Make shelf</Button>
        </form>
      </section>
    </main>
  );
}
