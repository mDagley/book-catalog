import Link from "next/link";
import type { ReadStatus } from "@prisma/client";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { EmptyState } from "@/components/Kawaii";
import { READ_STATUS_LABELS } from "@/components/ReadingProgressFields";
import { Button } from "@/components/ui/Button";
import { TicketCard } from "@/components/ui/TicketCard";
import { READING_STATUS_LABELS } from "@/lib/readingTrackerFields";
import {
  addToShelfAction,
  moveShelfItemAction,
  removeShelfItemAction,
} from "@/lib/actions/curatedShelves";
import {
  SHORT_LIST_LIMIT,
  type PickCandidate,
  type PickSearchResults,
  type ShelfItemSource,
  type ShelfItemView,
  type ShelfView,
} from "@/lib/curatedShelves";

// The book list and "Add a book" search shared by a seasonal shelf's page
// and the short list (issue #113).

// Where a book on a shelf lives, in words: "In your catalog: Read",
// "On your TBR: to buy", "Reading tracker: To Read".
export function shelfSourceLabel(item: {
  source: ShelfItemSource | null;
  status: ReadStatus | null;
  owned: boolean | null;
}): string {
  if (item.source === "book") {
    return item.status ? `In your catalog: ${READ_STATUS_LABELS[item.status]}` : "In your catalog";
  }
  if (item.source === "tbr") return item.owned ? "On your TBR: owned" : "On your TBR: to buy";
  if (item.source === "reading") {
    return item.status
      ? `Reading tracker: ${READING_STATUS_LABELS[item.status] ?? READ_STATUS_LABELS[item.status]}`
      : "Reading tracker";
  }
  return "No longer in the app";
}

function HiddenQuery({ query }: { query: string }) {
  return query ? <input type="hidden" name="q" value={query} /> : null;
}

function ShelfItemRow({
  shelf,
  item,
  index,
  count,
  query,
}: {
  shelf: ShelfView;
  item: ShelfItemView;
  index: number;
  count: number;
  query: string;
}) {
  const isShortList = shelf.kind === "SHORT_LIST";
  return (
    <TicketCard className="flex gap-3 p-3">
      <CoverThumbnail coverImagePath={item.coverImagePath} size="compact" alt={`Cover of ${item.title}`} />
      <div className="min-w-0 flex-1 space-y-1">
        <p className="font-medium text-foreground-strong">
          {isShortList && <span className="mr-1 text-foreground-muted">{index + 1}.</span>}
          {item.href ? (
            <Link href={item.href} className="underline decoration-dotted">
              {item.title}
            </Link>
          ) : (
            item.title
          )}
        </p>
        {item.author && <p className="text-sm text-foreground-muted">{item.author}</p>}
        <p className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
          <span>{shelfSourceLabel(item)}</span>
          {isShortList && item.finished && (
            <span className="sticker sticker-mint">Finished: take it off to make room</span>
          )}
        </p>
        <div className="flex flex-wrap items-center gap-3 text-xs">
          {index > 0 && (
            <form action={moveShelfItemAction.bind(null, shelf.id, item.id, "up")}>
              <HiddenQuery query={query} />
              <button type="submit" className="text-link underline" aria-label={`Move ${item.title} up`}>
                Move up
              </button>
            </form>
          )}
          {index < count - 1 && (
            <form action={moveShelfItemAction.bind(null, shelf.id, item.id, "down")}>
              <HiddenQuery query={query} />
              <button type="submit" className="text-link underline" aria-label={`Move ${item.title} down`}>
                Move down
              </button>
            </form>
          )}
          <form action={removeShelfItemAction.bind(null, shelf.id, item.id)}>
            <HiddenQuery query={query} />
            <button
              type="submit"
              className="text-link underline"
              aria-label={`Take ${item.title} off ${shelf.name}`}
            >
              Take off this list
            </button>
          </form>
        </div>
      </div>
    </TicketCard>
  );
}

function CandidateRow({
  shelf,
  candidate,
  query,
  full,
}: {
  shelf: ShelfView;
  candidate: PickCandidate;
  query: string;
  full: boolean;
}) {
  return (
    <li className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-perforation py-2 last:border-b-0">
      <div className="min-w-0">
        <p className="font-medium text-foreground-strong">{candidate.title}</p>
        <p className="text-xs text-foreground-muted">
          {candidate.author ? `${candidate.author} · ` : ""}
          {shelfSourceLabel(candidate)}
        </p>
      </div>
      {candidate.alreadyOnShelf ? (
        <span className="sticker sticker-aqua text-xs">On this list</span>
      ) : full ? (
        <span className="text-xs text-foreground-muted">List is full</span>
      ) : (
        <form action={addToShelfAction.bind(null, shelf.id)}>
          <input type="hidden" name="source" value={candidate.source} />
          <input type="hidden" name="sourceId" value={candidate.id} />
          <HiddenQuery query={query} />
          <button
            type="submit"
            className="sticker sticker-paper sticker-button px-3 text-sm"
            aria-label={`Add ${candidate.title} to ${shelf.name}`}
          >
            Add
          </button>
        </form>
      )}
    </li>
  );
}

const RESULT_GROUPS = [
  { key: "books", heading: "In your catalog" },
  { key: "tbr", heading: "On your TBR" },
  { key: "reading", heading: "In your reading tracker" },
] as const satisfies readonly { key: keyof PickSearchResults; heading: string }[];

export function CuratedShelfItems({ shelf, query }: { shelf: ShelfView; query: string }) {
  if (shelf.items.length === 0) {
    return (
      <EmptyState>
        {shelf.kind === "SHORT_LIST"
          ? "Your short list is empty. Search below to pick your next few reads."
          : "No books on this shelf yet. Search below to add some."}
      </EmptyState>
    );
  }
  return (
    <ol className="space-y-2" aria-label={`Books on ${shelf.name}`}>
      {shelf.items.map((item, index) => (
        <ShelfItemRow
          key={item.id}
          shelf={shelf}
          item={item}
          index={index}
          count={shelf.items.length}
          query={query}
        />
      ))}
    </ol>
  );
}

export function ShelfPicker({
  shelf,
  query,
  results,
}: {
  shelf: ShelfView;
  query: string;
  results: PickSearchResults;
}) {
  const full = shelf.kind === "SHORT_LIST" && shelf.items.length >= SHORT_LIST_LIMIT;
  const total = results.books.length + results.tbr.length + results.reading.length;
  const action = shelf.kind === "SHORT_LIST" ? "/up-next" : `/seasonal/${shelf.id}`;
  return (
    <section aria-labelledby="add-a-book" className="mt-6 space-y-3">
      <h2 id="add-a-book" className="section-title font-display text-lg font-semibold text-foreground-strong">
        Add a book
      </h2>
      {full ? (
        <p className="text-sm text-foreground-muted">
          Your short list holds {SHORT_LIST_LIMIT} books, its most. Take one off to add another.
        </p>
      ) : (
        <p className="text-sm text-foreground-muted">
          Search your catalog, your TBR and your reading tracker by title or author. Adding a book here
          doesn&apos;t change it anywhere else.
        </p>
      )}
      <form action={action} method="get" className="flex flex-wrap items-center gap-2">
        <label htmlFor="shelf-search" className="sr-only">
          Title or author
        </label>
        <input
          id="shelf-search"
          name="q"
          type="search"
          defaultValue={query}
          placeholder="Title or author"
          className="min-w-0 flex-1 rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground"
        />
        <Button type="submit" variant="secondary" className="px-4 py-2">
          Search
        </Button>
      </form>
      {query && total === 0 && <p className="text-sm text-foreground-muted">No matches for &quot;{query}&quot;.</p>}
      {RESULT_GROUPS.map(({ key, heading }) =>
        results[key].length > 0 ? (
          <div key={key}>
            <h3 className="font-display text-sm font-semibold text-foreground-strong">{heading}</h3>
            <ul>
              {results[key].map((candidate) => (
                <CandidateRow
                  key={`${candidate.source}-${candidate.id}`}
                  shelf={shelf}
                  candidate={candidate}
                  query={query}
                  full={full}
                />
              ))}
            </ul>
          </div>
        ) : null,
      )}
    </section>
  );
}
