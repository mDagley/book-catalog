import Link from "next/link";
import { prisma } from "@/lib/prisma";
import {
  groupSeries,
  SERIES_BOOK_STATE_LABELS,
  type SeriesBook,
  type SeriesBookState,
  type SeriesProgress,
  type SeriesStage,
} from "@/lib/seriesProgress";
import { ratingStars } from "@/components/ReadingProgressFields";
import { StatTile } from "@/components/StatTile";
import { TicketCard } from "@/components/ui/TicketCard";
import { EmptyState, Sticker, type PastelTone } from "@/components/Kawaii";

// Every series in the catalog in reading order, with what's read, what's
// next and what was skipped (issue #105). Worked out from each book's saved
// series name, number and read status on every visit, like /stats: the page
// only groups fields that are already stored, so nothing extra is saved.
export const dynamic = "force-dynamic";

const STATE_TONE: Record<SeriesBookState, PastelTone> = {
  read: "mint",
  reading: "aqua",
  on_hold: "lavender",
  dnf: "paper",
  unread: "butter",
};

const STAGES: { stage: SeriesStage; title: string; empty: string }[] = [
  { stage: "in_progress", title: "In progress", empty: "No series started and still going." },
  { stage: "not_started", title: "Not started", empty: "Every series has been started." },
  { stage: "finished", title: "Finished", empty: "No series finished yet." },
];

function bookLabel(book: SeriesBook): string {
  return book.seriesPosition === null ? book.title : `#${book.seriesPosition} ${book.title}`;
}

function BookLinks({ books }: { books: SeriesBook[] }) {
  return (
    <>
      {books.map((book, i) => (
        <span key={book.id}>
          {i > 0 && ", "}
          <Link href={`/books/${book.id}`} className="text-link underline">
            {bookLabel(book)}
          </Link>
        </span>
      ))}
    </>
  );
}

function SeriesCard({ series }: { series: SeriesProgress }) {
  return (
    <TicketCard id={series.slug} className="scroll-mt-4 p-3">
      <h3 className="font-display text-base font-semibold text-foreground-strong">{series.name}</h3>
      <p className="text-sm text-foreground">
        {series.read} of {series.total} read
        {series.averageRating !== null && (
          <>
            {" · "}
            Average rating: <span aria-hidden="true">{ratingStars(series.averageRating)}</span>{" "}
            <span className="text-foreground-muted">
              ({series.averageRating} of 5, from {series.ratedCount} rated)
            </span>
          </>
        )}
      </p>
      <ul className="mt-1 space-y-0.5 text-sm">
        {series.current.length > 0 && (
          <li>
            Reading now: <BookLinks books={series.current} />
          </li>
        )}
        {series.next ? (
          <li>
            Next up: <BookLinks books={[series.next]} />
          </li>
        ) : (
          series.stage !== "finished" && <li className="text-foreground-muted">Nothing unread after where you are.</li>
        )}
        {series.skipped.length > 0 && (
          <li>
            Skipped: <BookLinks books={series.skipped} />
          </li>
        )}
        {series.unnumbered && series.total > 1 && (
          <li className="text-foreground-muted">
            No book numbers yet, so these are in title order. Add numbers on each book&apos;s edit page.
          </li>
        )}
      </ul>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-link underline">
          All {series.total} {series.total === 1 ? "book" : "books"} in order
        </summary>
        <ol className="mt-2 space-y-1">
          {series.books.map((book) => (
            <li key={book.id} className="flex flex-wrap items-center gap-2">
              <span className="text-foreground-muted">
                {book.seriesPosition === null ? "—" : `${book.seriesPosition}.`}
              </span>
              <Link href={`/books/${book.id}`} className="text-link underline">
                {book.title}
              </Link>
              <Sticker tone={STATE_TONE[book.state]} className="text-xs">
                {SERIES_BOOK_STATE_LABELS[book.state]}
              </Sticker>
              {book.readingNow && book.state === "read" && (
                <Sticker tone="aqua" className="text-xs">Rereading</Sticker>
              )}
              {book.skipped && <Sticker tone="pink" className="text-xs">Skipped</Sticker>}
              {book.isNext && <Sticker tone="aqua" className="text-xs">Next up</Sticker>}
            </li>
          ))}
        </ol>
      </details>
    </TicketCard>
  );
}

export default async function SeriesPage() {
  const books = await prisma.book.findMany({
    where: { seriesName: { not: null } },
    select: {
      id: true,
      title: true,
      author: true,
      seriesName: true,
      seriesPosition: true,
      readStatus: true,
      rating: true,
      // Newest first, like the book page, so a book with no rating of its
      // own takes its most recently updated entry's rating.
      readingEntries: {
        orderBy: [{ updatedAt: "desc" }, { id: "asc" }],
        select: { status: true, rating: true },
      },
    },
  });
  const series = groupSeries(books);
  const byStage = (stage: SeriesStage) => series.filter((s) => s.stage === stage);

  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Series</h1>
        <Link href="/" className="text-sm text-link underline">
          Back to search
        </Link>
      </div>

      {series.length === 0 ? (
        <EmptyState>
          No series yet. Set a book&apos;s series and number on its edit page and it shows up here.
        </EmptyState>
      ) : (
        <>
          <p className="mb-4 text-sm text-foreground-muted">
            Every series in your catalog, in reading order. Counts only the books of each series that
            are in your catalog, so &quot;3 of 5 read&quot; means 3 of the 5 you have. A book counts as
            read when it, or a reading tracker entry linked to it, says Read. Skipped means not read and
            earlier in the series than a book you&apos;ve read, are reading, put on hold or didn&apos;t
            finish. Books with no series aren&apos;t listed; set a book&apos;s series and number on its
            edit page.
          </p>
          <div className="mb-6 grid grid-cols-3 gap-3">
            {STAGES.map(({ stage, title }) => (
              <StatTile key={stage} label={title} value={byStage(stage).length} />
            ))}
          </div>
          {STAGES.map(({ stage, title, empty }) => {
            const list = byStage(stage);
            return (
              <section key={stage} className="mb-6" aria-labelledby={`stage-${stage}`}>
                <h2
                  id={`stage-${stage}`}
                  className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong"
                >
                  {title} ({list.length})
                </h2>
                {list.length === 0 ? (
                  <p className="text-sm text-foreground-muted">{empty}</p>
                ) : (
                  <ul className="space-y-3">
                    {list.map((s) => (
                      <SeriesCard key={s.key} series={s} />
                    ))}
                  </ul>
                )}
              </section>
            );
          })}
        </>
      )}
    </main>
  );
}
