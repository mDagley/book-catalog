import Link from "next/link";
import { getTbrGap, groupByInitial } from "@/lib/tbrGap";
import { getViewMode } from "@/lib/viewMode";
import { setViewMode } from "@/lib/actions/viewMode";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { CoverGridCard } from "@/components/CoverGridCard";
import { RecomputeOwnershipButton } from "@/components/RecomputeOwnershipButton";
import { RetailerPriceBadge } from "@/components/RetailerPriceBadge";
import { RunPriceTrackingButton } from "@/components/RunPriceTrackingButton";
import { removeTbrItem, setTbrPriority, setTbrReleaseDate } from "@/lib/actions/tbr";
import { TBR_PRIORITY_OPTIONS } from "@/components/TbrPriorityOptions";
import type { TbrPriority } from "@prisma/client";
import { SearchAutocomplete } from "@/components/SearchAutocomplete";
import { TicketCard } from "@/components/ui/TicketCard";
import { SavedNotice } from "@/components/SavedNotice";
import { openPreordersByTbrItem } from "@/lib/preorders";
import { toggleTbrCandidate } from "@/lib/actions/preorders";
import {
  PREORDER_STATUS_LABELS,
  dateInputValue,
  formatDateOnly,
  isUnreleased,
} from "@/lib/preorderFields";
import type { PreorderStatus } from "@prisma/client";
import { EmptyState } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

// The "#" bucket (groupByInitial's catch-all for non-letter first characters)
// can't be used directly in an href/id -- "#" is meaningful in a URL fragment
// and awkward to reference from a CSS/JS selector, so it gets a dedicated
// anchor token here while the visible jump-nav label stays "#".
function anchorId(letter: string): string {
  return letter === "#" ? "letter-hash" : `letter-${letter}`;
}

// A Remove button on every TBR book -- the way to take one off the list short
// of adding it to the catalog. Books that came from Goodreads can be removed
// too, since no sync brings them back any more. Books added in the app also
// get a small "Added here" label. Each book also has a priority picker
// (high, medium, low or not set) and a release date box, each saving on its
// own Save button. The release date decides whether the preorder flag shows.
function TbrItemControls({
  id,
  title,
  addedManually,
  onListTwice,
  priority,
  releaseDate,
  query,
  pendingOnly,
}: {
  id: string;
  title: string;
  addedManually: boolean;
  onListTwice: boolean;
  priority: TbrPriority | null;
  releaseDate: Date | null;
  query: string;
  pendingOnly: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
      {addedManually && <span className="sticker sticker-aqua">Added here</span>}
      {/* The same book saved twice (issue #78): Remove takes one copy off. */}
      {onListTwice && <span className="sticker sticker-pink">On your list twice</span>}
      <form action={setTbrPriority.bind(null, id)} className="flex items-center gap-1">
        {query && <input type="hidden" name="q" value={query} />}
        {pendingOnly && <input type="hidden" name="pending" value="1" />}
        <label htmlFor={`priority-${id}`}>Priority</label>
        <select
          id={`priority-${id}`}
          name="priority"
          defaultValue={priority ?? ""}
          className="rounded-xl border-2 border-perforation bg-surface px-1 py-0.5 text-xs text-foreground"
        >
          <option value="">Not set</option>
          {TBR_PRIORITY_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <button type="submit" className="text-link underline" aria-label={`Save priority for ${title}`}>
          Save
        </button>
      </form>
      <form action={setTbrReleaseDate.bind(null, id)} className="flex items-center gap-1">
        {query && <input type="hidden" name="q" value={query} />}
        {pendingOnly && <input type="hidden" name="pending" value="1" />}
        <label htmlFor={`release-${id}`}>Release date</label>
        <input
          id={`release-${id}`}
          name="releaseDate"
          type="date"
          defaultValue={dateInputValue(releaseDate)}
          className="rounded-xl border-2 border-perforation bg-surface px-1 py-0.5 text-xs text-foreground"
        />
        <button
          type="submit"
          className="text-link underline"
          aria-label={`Save release date for ${title}`}
        >
          Save
        </button>
      </form>
      <form action={removeTbrItem.bind(null, id)}>
        {/* Carried through so removing an item returns to this same view. */}
        {query && <input type="hidden" name="q" value={query} />}
        {pendingOnly && <input type="hidden" name="pending" value="1" />}
        <button type="submit" className="text-link underline" aria-label={`Remove ${title} from TBR`}>
          Remove
        </button>
      </form>
    </div>
  );
}

// The one-tap preorder flag on a TBR row (manual and Goodreads alike): flags
// the book as a preorder candidate, or unflags it. It is offered only for a
// book whose release date is after today (issue #79); a book with no release
// date, or one that's already out, shows no flag, and the release date box in
// TbrItemControls is how a date gets added. A book that's already flagged
// keeps its sticker and Unflag link whatever its date. Once it has been
// ordered, the row links to the preorder instead, since unflagging would lose
// the order details. Flagging never adds a copy to the catalog.
function PreorderFlag({
  tbrItemId,
  title,
  releaseDate,
  open,
  query,
  pendingOnly,
}: {
  tbrItemId: string;
  title: string;
  releaseDate: Date | null;
  open: { id: string; status: PreorderStatus } | undefined;
  query: string;
  pendingOnly: boolean;
}) {
  if (!open && !isUnreleased(releaseDate)) {
    return null;
  }
  if (open && open.status !== "CANDIDATE") {
    return (
      <p className="text-xs text-foreground-muted">
        <Link href={`/preorders/${open.id}`} className="sticker sticker-butter sticker-button">
          Preordered ({PREORDER_STATUS_LABELS[open.status]})
        </Link>
      </p>
    );
  }
  return (
    <form
      action={toggleTbrCandidate.bind(null, tbrItemId, open?.id ?? null)}
      className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted"
    >
      {query && <input type="hidden" name="q" value={query} />}
      {pendingOnly && <input type="hidden" name="pending" value="1" />}
      {open && (
        <Link href={`/preorders/${open.id}`} className="sticker sticker-pink sticker-button">
          Preorder candidate
        </Link>
      )}
      {!open && releaseDate && <span>Out {formatDateOnly(releaseDate)}</span>}
      <button
        type="submit"
        className="text-link underline"
        aria-label={
          open ? `Unflag ${title} as a preorder candidate` : `Flag ${title} as a preorder candidate`
        }
      >
        {open ? "Unflag" : "Flag as preorder candidate"}
      </button>
    </form>
  );
}

export default async function TbrGapPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; pending?: string; saved?: string }>;
}) {
  const { q, pending, saved } = await searchParams;
  const query = q?.trim() ?? "";
  const pendingOnly = pending === "1";
  const fullGap = await getTbrGap(query);
  // retailerMatches already excludes rejected matches (see getTbrGap), so
  // any remaining confirmed:false entry is a genuine pending decision.
  const gap = pendingOnly
    ? fullGap.filter((item) => item.retailerMatches.some((match) => !match.confirmed))
    : fullGap;
  const groups = groupByInitial(gap);
  const openPreorders = await openPreordersByTbrItem(gap.map((item) => item.id));
  const viewMode = await getViewMode("tbr");
  const toggleFilterHref = pendingOnly
    ? `/tbr${query ? `?q=${encodeURIComponent(query)}` : ""}`
    : `/tbr?${[query && `q=${encodeURIComponent(query)}`, "pending=1"].filter(Boolean).join("&")}`;

  return (
    <main className={`mx-auto w-full min-w-0 p-4 ${viewMode === "grid" ? "max-w-6xl" : "max-w-2xl"}`}>
      <SavedNotice code={saved} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">TBR — Not Yet Owned</h1>
        <div className="flex flex-wrap items-center gap-3">
          <form action={setViewMode.bind(null, "tbr", viewMode === "grid" ? "list" : "grid")}>
            <button type="submit" className="text-sm text-link underline">
              {viewMode === "grid" ? "Switch to list view" : "Switch to grid view"}
            </button>
          </form>
          <Link href="/tbr/new" className="text-sm text-link underline">
            Add a book to buy
          </Link>
          <Link href="/preorders" className="text-sm text-link underline">
            Preorders
          </Link>
          <Link href="/tbr/coming-soon" className="text-sm text-link underline">
            Coming soon
          </Link>
          <Link href="/up-next" className="text-sm text-link underline">
            Up next (short list)
          </Link>
          <RecomputeOwnershipButton />
          <RunPriceTrackingButton />
          <Link href={toggleFilterHref} className="text-sm text-link underline">
            {pendingOnly ? "Show all items" : "Show pending matches only"}
          </Link>
          <Link href="/" className="text-sm text-link underline">
            Back to search
          </Link>
        </div>
      </div>

      <form action="/tbr" method="get" className="mb-4">
        {pendingOnly && <input type="hidden" name="pending" value="1" />}
        <SearchAutocomplete
          scope="tbr"
          name="q"
          defaultValue={query}
          placeholder="Search by title, author, or ISBN"
        />
      </form>

      {groups.length > 0 && (
        <nav className="mb-4 flex flex-wrap gap-2 text-sm" aria-label="Jump to letter">
          {groups.map((group) => (
            <a key={group.letter} href={`#${anchorId(group.letter)}`} className="text-link underline">
              {group.letter}
            </a>
          ))}
        </nav>
      )}

      {gap.length === 0 ? (
        <EmptyState>
          {pendingOnly
            ? query
              ? "No matches found with a pending confirmation."
              : "No items have a pending match confirmation right now."
            : query
              ? "No matches found."
              : "Everything on your to-read shelf is already owned in some form."}
        </EmptyState>
      ) : (
        groups.map((group) => (
          <section key={group.letter} className="mb-4">
            <h2
              id={anchorId(group.letter)}
              className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong"
            >
              {group.letter}
            </h2>
            {viewMode === "grid" ? (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
                {group.items.map((item) => (
                  <CoverGridCard key={item.id} result={item}>
                    {item.retailerMatches.length > 0 && (
                      <div className="mt-1 space-y-1 px-1">
                        {item.retailerMatches.map((match) => (
                          <RetailerPriceBadge key={match.id} match={match} />
                        ))}
                      </div>
                    )}
                    <div className="mt-1 px-1">
                      <PreorderFlag
                        tbrItemId={item.id}
                        title={item.title}
                        releaseDate={item.releaseDate}
                        open={openPreorders.get(item.id)}
                        query={query}
                        pendingOnly={pendingOnly}
                      />
                    </div>
                    <div className="mt-1 px-1">
                      <TbrItemControls
                        id={item.id}
                        title={item.title}
                        addedManually={item.addedManually}
                        onListTwice={item.onListTwice}
                        priority={item.priority}
                        releaseDate={item.releaseDate}
                        query={query}
                        pendingOnly={pendingOnly}
                      />
                    </div>
                  </CoverGridCard>
                ))}
              </ul>
            ) : (
              <ul className="space-y-2">
                {group.items.map((item) => (
                  <TicketCard key={item.id} className="p-3">
                    <CoverThumbnail coverImagePath={item.coverImagePath} className="mb-2" />
                    <p className="font-medium text-foreground-strong">{item.title}</p>
                    {item.author && <p className="text-sm text-foreground-muted">{item.author}</p>}
                    {item.retailerMatches.length > 0 && (
                      <div className="mt-1 space-y-1">
                        {item.retailerMatches.map((match) => (
                          <RetailerPriceBadge key={match.id} match={match} />
                        ))}
                      </div>
                    )}
                    <div className="mt-1">
                      <PreorderFlag
                        tbrItemId={item.id}
                        title={item.title}
                        releaseDate={item.releaseDate}
                        open={openPreorders.get(item.id)}
                        query={query}
                        pendingOnly={pendingOnly}
                      />
                    </div>
                    <div className="mt-1">
                      <TbrItemControls
                        id={item.id}
                        title={item.title}
                        addedManually={item.addedManually}
                        onListTwice={item.onListTwice}
                        priority={item.priority}
                        releaseDate={item.releaseDate}
                        query={query}
                        pendingOnly={pendingOnly}
                      />
                    </div>
                  </TicketCard>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
    </main>
  );
}
