import Link from "next/link";
import { countReadingEntries, listReadingEntries } from "@/lib/readingTracker";
import {
  NEEDS_RATING_VIEW,
  parseReadingListParam,
  readingListViewLabel,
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
  searchParams: Promise<{ saved?: string; status?: string | string[] }>;
}) {
  const { saved, status: statusParam } = await searchParams;
  const view = parseReadingListParam(statusParam);
  const [entries, counts, running] = await Promise.all([
    listReadingEntries(view),
    countReadingEntries(),
    getRunningTimer(),
  ]);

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
      {view === NEEDS_RATING_VIEW && (
        <p className="mb-2 text-sm text-foreground-muted">
          Books marked Read that have no rating yet. Open one and pick a rating to take it off this
          list.
        </p>
      )}

      {entries.length === 0 ? (
        <EmptyState>
          {view === NEEDS_RATING_VIEW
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
