import Link from "next/link";
import {
  countReadingEntries,
  listReadingEntries,
  parseReadingSortParam,
} from "@/lib/readingTracker";
import { listTagOptions, parseTagFilterParam, tagFilterLabel } from "@/lib/tags";
import { TagFilterSelects } from "@/components/TagFilterSelects";
import {
  NEEDS_RATING_PARAM,
  NEEDS_RATING_VIEW,
  parseReadingListParam,
  readingListViewLabel,
  readingViewParam,
} from "@/lib/readingTrackerFields";
import { ReadingEntryCard, ReadingNav } from "@/components/ReadingEntryList";
import { SavedNotice } from "@/components/SavedNotice";
import { EmptyState } from "@/components/Kawaii";
import { getRunningTimer } from "@/lib/readingTimer";
import { RunningTimerNotice } from "@/components/EntryTimerSection";

export const dynamic = "force-dynamic";

// The reading tracker: every book the owner has read, is reading, wants to
// read or gave up on, owned or not (library and borrowed books included). It
// sits beside the catalog and never changes it; see the ReadingEntry model.
export default async function ReadingTrackerPage({
  searchParams,
}: {
  searchParams: Promise<{
    saved?: string;
    status?: string | string[];
    genre?: string | string[];
    theme?: string | string[];
    sort?: string | string[];
  }>;
}) {
  const { saved, status: statusParam, genre: genreParam, theme: themeParam, sort: sortParam } =
    await searchParams;
  const view = parseReadingListParam(statusParam);
  // Genre and theme filters and the genre sort (issue #112).
  const genre = parseTagFilterParam(genreParam);
  const theme = parseTagFilterParam(themeParam);
  const sort = parseReadingSortParam(sortParam);
  const tagFilterActive = Boolean(genre || theme);
  const statusValue =
    view === NEEDS_RATING_VIEW ? NEEDS_RATING_PARAM : view ? readingViewParam(view) : null;
  const [entries, counts, running, tagOptions] = await Promise.all([
    listReadingEntries(view, { genre, theme, sort }),
    countReadingEntries(),
    getRunningTimer(),
    listTagOptions("reading"),
  ]);
  const tagSummary = [
    genre ? `genre ${tagFilterLabel(genre, "genre")}` : null,
    theme ? `theme ${tagFilterLabel(theme, "theme")}` : null,
  ]
    .filter(Boolean)
    .join(" and ");

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Reading tracker</h1>
      <p className="mb-2 text-sm text-foreground-muted">
        Books you&apos;ve read, are reading or want to read, whether or not you own them. Adding a book
        here never adds it to your catalog.{" "}
        <Link href="/" className="text-link underline">
          Back to search
        </Link>
      </p>
      <ReadingNav current={view ?? "all"} counts={counts} />
      {running && <RunningTimerNotice timer={running} />}
      <form action="/reading" method="get" className="mb-4 flex flex-wrap items-center gap-3 text-sm text-foreground">
        {statusValue && <input type="hidden" name="status" value={statusValue} />}
        <TagFilterSelects options={tagOptions} genre={genre} theme={theme} />
        <label className="flex items-center gap-1 text-foreground-muted">
          Sort
          <select
            name="sort"
            defaultValue={sort}
            className="rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link"
          >
            <option value="default">{view === "READ" || view === NEEDS_RATING_VIEW ? "Newest finished" : "Recently changed"}</option>
            <option value="genre">Genre A–Z</option>
          </select>
        </label>
        <button type="submit" className="text-link underline">
          Apply
        </button>
        {(tagFilterActive || sort !== "default") && (
          <Link
            href={statusValue ? `/reading?status=${statusValue}` : "/reading"}
            className="text-foreground-muted underline"
          >
            Clear
          </Link>
        )}
      </form>
      {tagFilterActive && (
        <p className="mb-2 text-sm text-foreground-muted">
          Showing {entries.length} book{entries.length === 1 ? "" : "s"} with {tagSummary}.
        </p>
      )}
      {view === NEEDS_RATING_VIEW && (
        <p className="mb-2 text-sm text-foreground-muted">
          Books marked Read that have no rating yet. Open one and pick a rating to take it off this
          list.
        </p>
      )}

      {entries.length === 0 ? (
        <EmptyState>
          {tagFilterActive
            ? `No books here with ${tagSummary}.`
            : view === NEEDS_RATING_VIEW
            ? "Every book you've read has a rating."
            : view
              ? `No books marked ${readingListViewLabel(view)} yet.`
              : "No books in your reading tracker yet."}
        </EmptyState>
      ) : (
        <ul className="space-y-2" aria-label={view ? readingListViewLabel(view) : "All books"}>
          {entries.map((entry) => (
            <ReadingEntryCard key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
    </main>
  );
}
