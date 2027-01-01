import Link from "next/link";
import { getTbrGap, groupByGenre, groupByInitial } from "@/lib/tbrGap";
import { parseTbrPage, sliceTbrPage } from "@/lib/tbrPages";
import { listTagOptions, matchesTagFilter, parseTagFilterParam, formatThemes } from "@/lib/tags";
import { TagFilterSelects } from "@/components/TagFilterSelects";
import {
  formatShelfTags,
  listShelfTagOptions,
  matchesShelfTagFilter,
  parseShelfTagFilterParam,
  resolveShelfTagFilter,
} from "@/lib/shelfTags";
import { ShelfTagFilterSelects } from "@/components/ShelfTagFilterSelects";
import { setTbrShelfTags } from "@/lib/actions/shelfTags";
import { getViewMode } from "@/lib/viewMode";
import { setViewMode } from "@/lib/actions/viewMode";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { CoverGridCard } from "@/components/CoverGridCard";
import { RecomputeOwnershipButton } from "@/components/RecomputeOwnershipButton";
import { RetailerPriceBadge } from "@/components/RetailerPriceBadge";
import { RunPriceTrackingButton } from "@/components/RunPriceTrackingButton";
import { removeTbrItem, setTbrPriority, setTbrReleaseDate, setTbrTags } from "@/lib/actions/tbr";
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

// The view a row's forms send back, so saving or removing returns to it:
// the search, the pending-match filter, and the genre and theme filters and
// genre grouping (issue #112), and the hand-set tag filters (issue #116).
interface TbrPageView {
  query: string;
  pendingOnly: boolean;
  genre?: string;
  theme?: string;
  byGenre: boolean;
  tag?: string;
  notTag?: string;
  // The page of the list shown (issue #178 follow-up); 1 when left out.
  page?: number;
}

function TbrViewFields({ view }: { view: TbrPageView }) {
  return (
    <>
      {view.query && <input type="hidden" name="q" value={view.query} />}
      {view.pendingOnly && <input type="hidden" name="pending" value="1" />}
      {view.genre && <input type="hidden" name="viewGenre" value={view.genre} />}
      {view.theme && <input type="hidden" name="viewTheme" value={view.theme} />}
      {view.byGenre && <input type="hidden" name="viewGroup" value="genre" />}
      {view.tag && <input type="hidden" name="viewTag" value={view.tag} />}
      {view.notTag && <input type="hidden" name="viewNotTag" value={view.notTag} />}
      {view.page && view.page > 1 && <input type="hidden" name="page" value={view.page} />}
    </>
  );
}

// The /tbr URL for this view with a change applied, for the links that
// switch a filter on or off. Changing a filter starts again from page 1, so
// the page is kept only when the change names one.
function tbrViewHref(view: TbrPageView, change: Partial<TbrPageView>): string {
  const next = { ...view, page: undefined, ...change };
  const params = new URLSearchParams();
  if (next.query) params.set("q", next.query);
  if (next.pendingOnly) params.set("pending", "1");
  if (next.genre) params.set("genre", next.genre);
  if (next.theme) params.set("theme", next.theme);
  if (next.byGenre) params.set("group", "genre");
  if (next.tag) params.set("tag", next.tag);
  if (next.notTag) params.set("notTag", next.notTag);
  if (next.page && next.page > 1) params.set("page", String(next.page));
  const search = params.toString();
  return search ? `/tbr?${search}` : "/tbr";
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
  genre,
  themes,
  shelfTags,
  view,
}: {
  id: string;
  title: string;
  addedManually: boolean;
  onListTwice: boolean;
  priority: TbrPriority | null;
  releaseDate: Date | null;
  genre: string | null;
  themes: string[];
  shelfTags: string[];
  view: TbrPageView;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs text-foreground-muted">
      {addedManually && <span className="sticker sticker-aqua">Added here</span>}
      {/* The same book saved twice (issue #78): Remove takes one copy off. */}
      {onListTwice && <span className="sticker sticker-pink">On your list twice</span>}
      <form action={setTbrPriority.bind(null, id)} className="flex items-center gap-1">
        <TbrViewFields view={view} />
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
        <TbrViewFields view={view} />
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
      {/* Genre and themes (issue #112): one form for both, themes
          separated by commas. */}
      <form action={setTbrTags.bind(null, id)} className="flex flex-wrap items-center gap-1">
        <TbrViewFields view={view} />
        <label htmlFor={`genre-${id}`}>Genre</label>
        <input
          id={`genre-${id}`}
          name="genre"
          maxLength={100}
          defaultValue={genre ?? ""}
          className="w-28 rounded-xl border-2 border-perforation bg-surface px-1 py-0.5 text-xs text-foreground"
        />
        <label htmlFor={`themes-${id}`}>Themes</label>
        <input
          id={`themes-${id}`}
          name="themes"
          defaultValue={formatThemes(themes)}
          placeholder="comma-separated"
          className="w-40 rounded-xl border-2 border-perforation bg-surface px-1 py-0.5 text-xs text-foreground"
        />
        <button
          type="submit"
          className="text-link underline"
          aria-label={`Save genre and themes for ${title}`}
        >
          Save
        </button>
      </form>
      {/* Hand-set tags such as whose book it is (issue #116), separated
          by commas. */}
      <form action={setTbrShelfTags.bind(null, id)} className="flex flex-wrap items-center gap-1">
        <TbrViewFields view={view} />
        <label htmlFor={`shelf-tags-${id}`}>Tags</label>
        <input
          id={`shelf-tags-${id}`}
          name="shelfTags"
          defaultValue={formatShelfTags(shelfTags)}
          placeholder="e.g. Mine, Shared"
          className="w-36 rounded-xl border-2 border-perforation bg-surface px-1 py-0.5 text-xs text-foreground"
        />
        <button type="submit" className="text-link underline" aria-label={`Save tags for ${title}`}>
          Save
        </button>
      </form>
      <form action={removeTbrItem.bind(null, id)}>
        {/* Carried through so removing an item returns to this same view. */}
        <TbrViewFields view={view} />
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
  view,
}: {
  tbrItemId: string;
  title: string;
  releaseDate: Date | null;
  open: { id: string; status: PreorderStatus } | undefined;
  view: TbrPageView;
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
      <TbrViewFields view={view} />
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
  searchParams: Promise<{
    q?: string;
    pending?: string;
    saved?: string;
    genre?: string;
    theme?: string;
    group?: string;
    tag?: string;
    notTag?: string;
    page?: string;
  }>;
}) {
  const {
    q,
    pending,
    saved,
    genre: genreParam,
    theme: themeParam,
    group,
    tag: tagParam,
    notTag: notTagParam,
    page: pageParam,
  } = await searchParams;
  const shelfTagOptions = await listShelfTagOptions("tbr");
  const query = q?.trim() ?? "";
  const pendingOnly = pending === "1";
  const view: TbrPageView = {
    query,
    pendingOnly,
    genre: parseTagFilterParam(genreParam),
    theme: parseTagFilterParam(themeParam),
    byGenre: group === "genre",
    tag: resolveShelfTagFilter(parseShelfTagFilterParam(tagParam), shelfTagOptions),
    notTag: resolveShelfTagFilter(parseShelfTagFilterParam(notTagParam, { allowNone: false }), shelfTagOptions),
  };
  const tagFilterActive = Boolean(view.genre || view.theme);
  const shelfTagFilterActive = Boolean(view.tag || view.notTag);
  const fullGap = await getTbrGap(query);
  // retailerMatches already excludes rejected matches (see getTbrGap), so
  // any remaining confirmed:false entry is a genuine pending decision.
  const gap = fullGap.filter(
    (item) =>
      (!pendingOnly || item.retailerMatches.some((match) => !match.confirmed)) &&
      matchesTagFilter(item, view) &&
      matchesShelfTagFilter(item, view),
  );
  const groups = view.byGenre ? groupByGenre(gap) : groupByInitial(gap);
  // One page of the list at a time (issue #178 follow-up): the whole
  // filtered list is grouped and counted, then cut to the page asked for.
  const slice = sliceTbrPage(groups, parseTbrPage(pageParam));
  view.page = slice.page;
  const pageItems = slice.groups.flatMap((group) => group.items);
  // Genre headings can hold any text, so their anchors go by position.
  const groupAnchor = (letter: string, index: number) =>
    view.byGenre ? `genre-${index}` : anchorId(letter);
  // A jump link goes to the page where its group starts.
  const groupHref = (letter: string, index: number) => {
    const onPage = slice.groupPages[index];
    const anchor = `#${groupAnchor(letter, index)}`;
    return onPage === slice.page ? anchor : `${tbrViewHref(view, { page: onPage })}${anchor}`;
  };
  const pageHref = (page: number) => tbrViewHref(view, { page });
  const pager =
    slice.pageCount > 1 ? (
      <nav aria-label="TBR pages" className="my-4 flex flex-wrap items-center gap-3 text-sm">
        {slice.page > 1 ? (
          <Link href={pageHref(slice.page - 1)} className="sticker sticker-paper sticker-button min-h-9 px-3 text-sm">
            Previous
          </Link>
        ) : null}
        <span className="text-foreground-muted">
          Page {slice.page} of {slice.pageCount}
        </span>
        {slice.page < slice.pageCount ? (
          <Link href={pageHref(slice.page + 1)} className="sticker sticker-paper sticker-button min-h-9 px-3 text-sm">
            Next
          </Link>
        ) : null}
      </nav>
    ) : null;
  const [openPreorders, tagOptions] = await Promise.all([
    openPreordersByTbrItem(pageItems.map((item) => item.id)),
    listTagOptions("tbr"),
  ]);
  const viewMode = await getViewMode("tbr");
  const toggleFilterHref = tbrViewHref(view, { pendingOnly: !pendingOnly });
  const tbrTagHref = tbrViewHref(view, {}).replace(/^\/tbr/, "/tbr/tag");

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

      <form action="/tbr" method="get" className="mb-4 space-y-2">
        {pendingOnly && <input type="hidden" name="pending" value="1" />}
        <SearchAutocomplete
          scope="tbr"
          name="q"
          defaultValue={query}
          placeholder="Search by title, author, or ISBN"
        />
        {/* Genre and theme filters and grouping (issue #112). */}
        <div className="flex flex-wrap items-center gap-3 text-sm text-foreground">
          <TagFilterSelects options={tagOptions} genre={view.genre} theme={view.theme} />
          <ShelfTagFilterSelects options={shelfTagOptions} tag={view.tag} notTag={view.notTag} />
          <label className="flex items-center gap-1 text-foreground-muted">
            Group by
            <select
              name="group"
              defaultValue={view.byGenre ? "genre" : ""}
              className="rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link"
            >
              <option value="">Author A–Z</option>
              <option value="genre">Genre</option>
            </select>
          </label>
          <button type="submit" className="text-link underline">
            Apply
          </button>
          {(tagFilterActive || view.byGenre) && (
            <Link
              href={tbrViewHref(view, { genre: undefined, theme: undefined, byGenre: false })}
              className="text-foreground-muted underline"
            >
              Clear genre and theme
            </Link>
          )}
          {shelfTagFilterActive && (
            <Link href={tbrViewHref(view, { tag: undefined, notTag: undefined })} className="text-foreground-muted underline">
              Clear tags
            </Link>
          )}
          {/* Bulk tagging (issue #116) for the books this view shows. */}
          {gap.length > 0 && (
            <Link href={tbrTagHref} className="text-link underline">
              Tag these books
            </Link>
          )}
        </div>
      </form>

      {groups.length > 0 && (
        <nav
          className="mb-4 flex flex-wrap gap-2 text-sm"
          aria-label={view.byGenre ? "Jump to genre" : "Jump to letter"}
        >
          {groups.map((group, index) => (
            <a key={group.letter} href={groupHref(group.letter, index)} className="text-link underline">
              {group.letter}
            </a>
          ))}
        </nav>
      )}

      {gap.length > 0 && (
        <p className="mb-2 text-sm text-foreground-muted">
          {slice.pageCount > 1
            ? `Showing ${slice.first}–${slice.last} of ${slice.total} books.`
            : `${slice.total} book${slice.total === 1 ? "" : "s"}.`}
        </p>
      )}
      {pager}

      {gap.length === 0 ? (
        <EmptyState>
          {pendingOnly
            ? query
              ? "No matches found with a pending confirmation."
              : "No items have a pending match confirmation right now."
            : query || tagFilterActive || shelfTagFilterActive
              ? "No matches found."
              : "Everything on your to-read shelf is already owned in some form."}
        </EmptyState>
      ) : (
        slice.groups.map((group) => (
          <section key={group.letter} className="mb-4">
            <h2
              id={groupAnchor(group.letter, group.index)}
              className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong"
            >
              {group.letter}
              {group.continued && <span className="text-sm font-normal text-foreground-muted"> (continued)</span>}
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
                        view={view}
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
                        genre={item.genre}
                        themes={item.themes}
                        shelfTags={item.shelfTags}
                        view={view}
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
                        view={view}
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
                        genre={item.genre}
                        themes={item.themes}
                        shelfTags={item.shelfTags}
                        view={view}
                      />
                    </div>
                  </TicketCard>
                ))}
              </ul>
            )}
          </section>
        ))
      )}
      {pager}
    </main>
  );
}
