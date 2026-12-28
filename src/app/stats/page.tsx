import Link from "next/link";
import { getLibraryStats } from "@/lib/stats";
import { StatTile } from "@/components/StatTile";
import { StatBarList } from "@/components/StatBarList";
import { EmptyState } from "@/components/Kawaii";
import { formatListeningTime } from "@/lib/listeningFormat";
import { formatCents } from "@/lib/preorderFields";

function SubHeading({ children }: { children: React.ReactNode }) {
  return (
    <h3 className="mt-4 mb-2 font-display text-base font-semibold text-foreground-strong">{children}</h3>
  );
}

function hoursText(seconds: number): string {
  return seconds > 0 ? formatListeningTime(seconds) : "None yet";
}

export const dynamic = "force-dynamic";

export default async function StatsPage() {
  const stats = await getLibraryStats();
  const more = stats.more;

  if (stats.totals.books === 0) {
    return (
      <main className="mx-auto max-w-2xl p-4">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h1 className="page-title font-hand text-4xl text-foreground-strong">Library Stats</h1>
          <Link href="/" className="text-sm text-link underline">
            Back to search
          </Link>
        </div>
        <EmptyState>Nothing catalogued yet — add a book and the numbers will show up here.</EmptyState>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Library Stats</h1>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/covers" className="text-link underline">
            Missing covers
          </Link>
          <Link href="/isbns" className="text-link underline">
            Copy ISBNs
          </Link>
          <Link href="/" className="text-link underline">
            Back to search
          </Link>
        </div>
      </div>

      <section className="mb-6">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <StatTile label="Books" value={stats.totals.books} hero />
          <StatTile label="Copies" value={stats.totals.copies} />
          <StatTile label="In multiple formats" value={stats.totals.multiFormatBooks} />
          <StatTile label="Physical" value={stats.totals.physicalBooks} />
          <StatTile label="Ebook" value={stats.totals.ebookBooks} />
          <StatTile label="Audiobook" value={stats.totals.audiobookBooks} />
        </div>
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
          Formats, genres and languages
        </h2>
        <p className="mb-2 text-sm text-foreground-muted">
          By book. A book you own in two formats counts in both.
        </p>
        <StatBarList
          buckets={[
            { label: "Physical", count: stats.totals.physicalBooks },
            { label: "Ebook", count: stats.totals.ebookBooks },
            { label: "Audiobook", count: stats.totals.audiobookBooks },
          ]}
          unit="books"
        />
        <SubHeading>Genre</SubHeading>
        <StatBarList buckets={more.genres} unit="books" />
        <SubHeading>Language</SubHeading>
        <StatBarList buckets={more.languages} unit="books" />
        <p className="mt-2 text-sm text-foreground-muted">
          Genre and language are set on each book&apos;s edit page.
        </p>
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">Reading</h2>
        <p className="mb-2 text-sm text-foreground-muted">By book</p>
        <StatBarList buckets={stats.readStatus} unit="books" />
        <SubHeading>Ratings</SubHeading>
        <p className="mb-2 text-sm text-foreground-muted">
          {more.averageRating !== null
            ? `Average ${more.averageRating.toFixed(1)} of 5 stars, across ${more.ratedBooks.toLocaleString()} rated ${more.ratedBooks === 1 ? "book" : "books"}.`
            : "No books rated yet."}
        </p>
        <StatBarList buckets={stats.ratings} unit="books" />

        <SubHeading>Finished by year</SubHeading>
        {more.finished.byYear.length > 0 ? (
          <StatBarList buckets={more.finished.byYear} unit="books" />
        ) : (
          <p className="text-sm text-foreground-muted">No read dates yet.</p>
        )}
        {more.finished.year !== null && (
          <>
            <SubHeading>{`Finished by month, ${more.finished.year}`}</SubHeading>
            <StatBarList buckets={more.finished.byMonth} unit="books" />
          </>
        )}
        {/* Read books with no date are counted here rather than piled into
            one month, which made the old charts misleading. */}
        {more.finished.readWithoutDate > 0 && (
          <p className="mt-2 text-sm text-foreground-muted">
            {`${more.finished.readWithoutDate.toLocaleString()} read ${
              more.finished.readWithoutDate === 1 ? "book has" : "books have"
            } no read date. Set one on a book's edit page; books finished in Audiobookshelf use that date.`}
          </p>
        )}
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">Series</h2>
        <p className="mb-2 text-sm text-foreground-muted">
          Counts only the books of each series that are in your catalog.
        </p>
        <div className="grid grid-cols-3 gap-3">
          <StatTile label="Started" value={more.series.started} />
          <StatTile label="Complete" value={more.series.complete} />
          <StatTile label="With unread books waiting" value={more.series.waiting} />
        </div>
        {more.series.list.length > 0 && (
          <>
            <SubHeading>Largest series</SubHeading>
            <ul className="space-y-1 text-sm text-foreground">
              {more.series.list.map((row) => (
                <li key={row.name}>
                  {row.name}: {row.read} of {row.books} read
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
          Listening
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <StatTile
            label="Audiobook length owned"
            value={more.listening.ownedSeconds}
            display={hoursText(more.listening.ownedSeconds)}
          />
          <StatTile
            label="Listened in Audiobookshelf"
            value={more.listening.listenedSeconds}
            display={hoursText(more.listening.listenedSeconds)}
          />
        </div>
        {more.listening.recordingsWithoutLength > 0 && (
          <p className="mt-2 text-sm text-foreground-muted">
            {`${more.listening.recordingsWithoutLength.toLocaleString()} ${
              more.listening.recordingsWithoutLength === 1 ? "recording has" : "recordings have"
            } no length yet. Lengths fill in at the next Audiobookshelf sync.`}
          </p>
        )}
        <SubHeading>In progress</SubHeading>
        {more.listening.inProgress.length > 0 ? (
          <ul className="space-y-1 text-sm text-foreground">
            {more.listening.inProgress.map((row) => (
              <li key={row.bookId}>
                <Link href={`/books/${row.bookId}`} className="text-link underline">
                  {row.title}
                </Link>{" "}
                <span className="text-foreground-muted">
                  ({Math.min(Math.floor(row.progress * 100), 99)}%)
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground-muted">Nothing in progress in Audiobookshelf.</p>
        )}
        {more.narrators.length > 0 && (
          <>
            <SubHeading>Top narrators</SubHeading>
            <StatBarList buckets={more.narrators} unit="recordings" />
          </>
        )}
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
          Preorder money
        </h2>
        <div className="grid grid-cols-2 gap-3">
          <StatTile
            label={`Committed on ${more.money.committedCount} active ${more.money.committedCount === 1 ? "preorder" : "preorders"}`}
            value={more.money.committedCents}
            display={formatCents(more.money.committedCents)}
          />
          <StatTile
            label={`Spent on ${more.money.spentCount} received ${more.money.spentCount === 1 ? "preorder" : "preorders"}`}
            value={more.money.spentCents}
            display={formatCents(more.money.spentCents)}
          />
        </div>
        {more.money.committedWithoutPrice + more.money.spentWithoutPrice > 0 && (
          <p className="mt-2 text-sm text-foreground-muted">
            {`${(more.money.committedWithoutPrice + more.money.spentWithoutPrice).toLocaleString()} of these have no price recorded, so the totals leave them out.`}
          </p>
        )}
        {more.money.byStore.length > 0 && (
          <>
            <SubHeading>By store</SubHeading>
            <ul className="space-y-1 text-sm text-foreground">
              {more.money.byStore.map((row) => (
                <li key={row.store}>
                  {row.store}: {formatCents(row.committedCents)} committed,{" "}
                  {formatCents(row.spentCents)} spent
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
          Physical shelf
        </h2>
        {/* Stated in the UI, not just the code: these count physical copies,
            so two paperbacks of one title count twice -- unlike the
            book-level numbers above. */}
        <p className="mb-2 text-sm text-foreground-muted">By copy</p>
        <StatBarList buckets={stats.formats} unit="copies" />

        {/* Shown when there is EITHER a decade to chart or copies missing a
            year. Gating the whole section on `decades.length` alone hid the
            missing-year note in the one case it matters most: a shelf where
            no copy has a publish year at all would silently show nothing,
            rather than saying so. */}
        {(stats.decades.length > 0 || stats.publishYearUnknown > 0) && (
          <>
            <h3 className="mt-4 mb-2 font-display text-base font-semibold text-foreground-strong">
              Published
            </h3>
            {stats.decades.length > 0 && <StatBarList buckets={stats.decades} unit="copies" />}
            {stats.publishYearUnknown > 0 && (
              <p className="mt-2 text-sm text-foreground-muted">
                {`${stats.publishYearUnknown.toLocaleString()} ${
                  stats.publishYearUnknown === 1 ? "copy has" : "copies have"
                } no publish year recorded.`}
              </p>
            )}
          </>
        )}

        {stats.topPublishers.length > 0 && (
          <>
            <h3 className="mt-4 mb-2 font-display text-base font-semibold text-foreground-strong">
              Top publishers
            </h3>
            <StatBarList buckets={stats.topPublishers} unit="copies" />
          </>
        )}
      </section>

      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">Authors</h2>
        <p className="mb-2 text-sm text-foreground-muted">By book</p>
        {stats.topAuthors.length > 0 ? (
          <StatBarList buckets={stats.topAuthors} unit="books" />
        ) : (
          <p className="text-sm text-foreground-muted">No authors recorded yet.</p>
        )}
      </section>

      <section>
        <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
          To-read shelf
        </h2>
        <div className="grid grid-cols-3 gap-3">
          <StatTile label="On the shelf" value={stats.tbr.total} />
          <StatTile label="Already owned" value={stats.tbr.owned} />
          <StatTile label="Still to get" value={stats.tbr.gap} />
        </div>
        <SubHeading>Priority</SubHeading>
        <p className="mb-2 text-sm text-foreground-muted">Books still to get. Set priority on the TBR page.</p>
        <StatBarList buckets={more.tbrPriority} unit="books" />
        <SubHeading>Waiting longest</SubHeading>
        {more.oldestTbr.length > 0 ? (
          <ul className="space-y-1 text-sm text-foreground">
            {more.oldestTbr.map((row) => (
              <li key={row.id}>
                {row.title}{" "}
                <span className="text-foreground-muted">
                  (added {row.addedAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })})
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-foreground-muted">No books added in the app yet.</p>
        )}
        {more.goodreadsTbrRows > 0 && (
          <p className="mt-2 text-sm text-foreground-muted">
            {`${more.goodreadsTbrRows.toLocaleString()} ${
              more.goodreadsTbrRows === 1 ? "book" : "books"
            } from the old Goodreads list ${
              more.goodreadsTbrRows === 1 ? "isn't" : "aren't"
            } in this list, because Goodreads never said when they were added.`}
          </p>
        )}
      </section>
    </main>
  );
}
