import Link from "next/link";
import {
  searchCatalog,
  parseFormatParam,
  parseTypesParam,
  parseStatusParam,
  parseStatusModeParam,
} from "@/lib/search";
import { listTagOptions, parseTagFilterParam } from "@/lib/tags";
import { listShelfTagOptions, parseShelfTagFilterParam, resolveShelfTagFilter } from "@/lib/shelfTags";
import { getDensity } from "@/lib/density";
import { setDensity } from "@/lib/actions/density";
import { getViewMode } from "@/lib/viewMode";
import { setViewMode } from "@/lib/actions/viewMode";
import { RefreshSyncButton } from "@/components/RefreshSyncButton";
import { SearchAutocomplete } from "@/components/SearchAutocomplete";
import { CatalogResultCard } from "@/components/CatalogResultCard";
import { CatalogFilters } from "@/components/CatalogFilters";
import { CoverGridCard } from "@/components/CoverGridCard";
import { Button } from "@/components/ui/Button";
import { EmptyState } from "@/components/Kawaii";
import { LogOut } from "@/components/SiteNav";
import { TicketCard } from "@/components/ui/TicketCard";
import { ProgressLine } from "@/components/ProgressBar";
import { ReadingQuickActions } from "@/components/ReadingQuickActions";
import { listCurrentlyReading } from "@/lib/readingTracker";
import { getNeedsYou } from "@/lib/needsYou";

export const dynamic = "force-dynamic";

// How many recently added books the home page lists before any search. The
// home page used to load the whole catalog, which was slow on the server, so
// it became search-only. A fixed, small page (smaller than /books' 50) keeps
// the first load cheap; "See all books" goes to the paginated list.
const HOME_RECENT_COUNT = 24;

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    types?: string | string[];
    format?: string;
    status?: string | string[];
    statusMode?: string;
    genre?: string;
    theme?: string;
    tag?: string;
    notTag?: string;
  }>;
}) {
  const {
    q,
    types: typesParam,
    format: formatParam,
    status: statusParam,
    statusMode: statusModeParam,
    genre: genreParam,
    theme: themeParam,
    tag: tagParam,
    notTag: notTagParam,
  } = await searchParams;
  const query = q?.trim() ?? "";
  const types = parseTypesParam(typesParam);
  const format = parseFormatParam(formatParam);
  const status = parseStatusParam(statusParam);
  const statusMode = parseStatusModeParam(statusModeParam);
  const genre = parseTagFilterParam(genreParam);
  const theme = parseTagFilterParam(themeParam);
  // Hand-set tag filters (issue #116), in the spelling the catalog stores.
  const shelfTagOptions = await listShelfTagOptions("catalog");
  const shelfTag = resolveShelfTagFilter(parseShelfTagFilterParam(tagParam), shelfTagOptions);
  const notShelfTag = resolveShelfTagFilter(
    parseShelfTagFilterParam(notTagParam, { allowNone: false }),
    shelfTagOptions,
  );

  const density = await getDensity("home");
  const viewMode = await getViewMode("home");
  // Whether ANY search input is active (query included) -- used to decide
  // whether "No matches found" is meaningful (an empty, filter-less page
  // load should never show it).
  const hasActiveSearch = Boolean(
    query || types || format || status || genre || theme || shelfTag || notShelfTag,
  );
  // With no search, the most recently added books, newest first, instead of
  // an empty page.
  const results = hasActiveSearch
    ? await searchCatalog({ query, types, format, status, statusMode, genre, theme, shelfTag, notShelfTag })
    : await searchCatalog({ browseAll: true, sortBy: "createdAt", limit: HOME_RECENT_COUNT });
  // Whether the filter CHROME specifically is active -- deliberately
  // excludes `query`, per the design spec: the search box is always
  // visible regardless of the filter block's state, so typing a query
  // shouldn't force the types/status/format disclosure open too.
  const hasActiveFilterChrome = Boolean(
    types || format || status || genre || theme || shelfTag || notShelfTag,
  );
  const [tagOptions, readingNow, needsYou] = await Promise.all([
    listTagOptions("catalog"),
    // The Reading now strip and Needs you list (issue #178) sit above the
    // recently added books on a plain visit. During a search they step
    // aside, so the results come straight after the search box.
    hasActiveSearch ? Promise.resolve([]) : listCurrentlyReading(),
    hasActiveSearch ? Promise.resolve(null) : getNeedsYou(),
  ]);

  return (
    <main className={`mx-auto w-full min-w-0 p-4 ${viewMode === "grid" ? "max-w-6xl" : "max-w-2xl"}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Book Catalog</h1>
        <RefreshSyncButton />
      </div>

      <form action="/" method="get" className="mb-4 space-y-2">
        <SearchAutocomplete
          scope="home"
          name="q"
          defaultValue={query}
          placeholder="Do I already own this?"
        />
        <CatalogFilters
          types={types}
          status={status}
          statusMode={statusMode}
          format={format}
          tagOptions={tagOptions}
          genre={genre}
          theme={theme}
          shelfTagOptions={shelfTagOptions}
          shelfTag={shelfTag}
          notShelfTag={notShelfTag}
          defaultOpen={hasActiveFilterChrome}
        />
        <Button type="submit">Search</Button>
      </form>

      {readingNow.length > 0 && (
        <section aria-labelledby="reading-now" className="mb-6">
          <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="reading-now" className="section-title font-display text-lg font-semibold text-foreground-strong">
              Reading now
            </h2>
            <Link href="/reading?status=reading" className="text-sm text-link underline">
              Reading tracker
            </Link>
          </div>
          <ul className="space-y-2">
            {readingNow.map((entry) => (
              <li key={entry.id}>
                <TicketCard as="div" className="p-3">
                  <p className="font-display font-bold leading-tight text-foreground-strong">
                    <Link href={`/reading/${entry.id}`} className="underline">
                      {entry.title}
                    </Link>
                  </p>
                  {entry.author && <p className="text-sm text-foreground-muted">{entry.author}</p>}
                  {entry.progress?.[0] && (
                    <div className="my-1">
                      <ProgressLine progress={entry.progress[0]} />
                    </div>
                  )}
                  <div className="mt-2">
                    <ReadingQuickActions entry={entry} />
                  </div>
                </TicketCard>
              </li>
            ))}
          </ul>
        </section>
      )}

      {needsYou && (
        <section aria-labelledby="needs-you" className="mb-6">
          <h2 id="needs-you" className="mb-2 section-title font-display text-lg font-semibold text-foreground-strong">
            Needs you
          </h2>
          <ul className="flex flex-wrap gap-2">
            {needsYou.map((item) => (
              <li key={item.key}>
                <Link
                  href={item.href}
                  className="sticker sticker-butter sticker-button min-h-9 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link"
                >
                  {item.label}: {item.count}
                </Link>
              </li>
            ))}
            {/* Lists with no count here, so each is always one tap away:
                the duplicates page also finds TBR books you now own, and
                missing covers need the cover files listed (see needsYou.ts). */}
            {!needsYou.some((item) => item.key === "duplicates") && (
              <li>
                <Link
                  href="/books/duplicates"
                  className="sticker sticker-paper sticker-button min-h-9 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link"
                >
                  Duplicates
                </Link>
              </li>
            )}
            <li>
              <Link
                href="/covers"
                className="sticker sticker-paper sticker-button min-h-9 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link"
              >
                Missing covers
              </Link>
            </li>
          </ul>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-end gap-2 text-sm">
        <div className="flex flex-wrap items-center gap-4">
          <form action={setViewMode.bind(null, "home", viewMode === "grid" ? "list" : "grid")}>
            <button type="submit" className="text-link underline">
              {viewMode === "grid" ? "Switch to list view" : "Switch to grid view"}
            </button>
          </form>
          {viewMode === "list" && (
            <form
              action={setDensity.bind(null, "home", density === "compact" ? "comfortable" : "compact")}
            >
              <button type="submit" className="text-link underline">
                {density === "compact" ? "Switch to comfortable view" : "Switch to compact view"}
              </button>
            </form>
          )}
        </div>
      </div>

      {hasActiveSearch && results.length === 0 && (
        <EmptyState>No matches found.</EmptyState>
      )}

      {!hasActiveSearch && results.length > 0 && (
        <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="section-title font-display text-lg font-semibold text-foreground-strong">
            Recently added
          </h2>
          <Link href="/books?sort=createdAt" className="text-sm text-link underline">
            See all books
          </Link>
        </div>
      )}

      {results.length > 0 &&
        (viewMode === "grid" ? (
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
            {results.map((result) => (
              <CoverGridCard key={result.bookId ?? result.title} result={result} />
            ))}
          </ul>
        ) : (
          <ul className={density === "compact" ? "space-y-1" : "space-y-3"}>
            {results.map((result) => (
              <CatalogResultCard key={result.bookId ?? result.title} result={result} density={density} />
            ))}
          </ul>
        ))}

      <LogOut className="mt-6" buttonClassName="text-sm text-link underline" />
    </main>
  );
}
