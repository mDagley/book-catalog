import Link from "next/link";
import { daysAwayLabel, getComingSoon, groupByMonth } from "@/lib/comingSoon";
import { formatDateOnly, PREORDER_STATUS_LABELS } from "@/lib/preorderFields";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { TicketCard } from "@/components/ui/TicketCard";
import { EmptyState, PREORDER_STATUS_TONE, Sticker } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

// Coming Soon (issue #106): every book that isn't out yet, earliest release
// first and grouped by month, from the release dates saved on TBR books and
// on open preorders (see src/lib/comingSoon.ts). Behind the login, like the
// rest of /tbr; the public shelf never shows it.
export default async function ComingSoonPage() {
  const { entries, undatedTbrCount } = await getComingSoon();
  const months = groupByMonth(entries);

  return (
    <main className="mx-auto w-full min-w-0 max-w-2xl p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Coming Soon</h1>
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <Link href="/tbr" className="text-link underline">
            TBR
          </Link>
          <Link href="/preorders" className="text-link underline">
            Preorders
          </Link>
          <Link href="/" className="text-link underline">
            Back to search
          </Link>
        </div>
      </div>

      <p className="mb-4 text-foreground-strong" aria-live="polite">
        {entries.length === 0
          ? "No upcoming releases saved."
          : `${entries.length} upcoming ${entries.length === 1 ? "release" : "releases"}, earliest first.`}{" "}
        {undatedTbrCount > 0 && (
          <span className="text-foreground-muted">
            {undatedTbrCount} {undatedTbrCount === 1 ? "TBR book has" : "TBR books have"} no release
            date yet; add one with the release date box on the{" "}
            <Link href="/tbr" className="text-link underline">
              TBR page
            </Link>
            .
          </span>
        )}
      </p>

      {months.length > 1 && (
        <nav className="mb-4 flex flex-wrap gap-3 text-sm" aria-label="Jump to month">
          {months.map((month) => (
            <a key={month.key} href={`#month-${month.key}`} className="text-link underline">
              {month.label}
            </a>
          ))}
        </nav>
      )}

      {months.length === 0 ? (
        <EmptyState>
          Nothing coming soon. Add a release date to a TBR book and it will show here until it
          comes out.
        </EmptyState>
      ) : (
        months.map((month) => (
          <section key={month.key} className="mb-4" aria-labelledby={`month-${month.key}`}>
            <h2
              id={`month-${month.key}`}
              className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong"
            >
              {month.label}
            </h2>
            <ul className="space-y-2">
              {month.entries.map((entry) => (
                <TicketCard key={entry.key} className="flex gap-3 p-3">
                  <CoverThumbnail coverImagePath={entry.coverImagePath} size="compact" />
                  <div className="min-w-0">
                    <p className="font-medium text-foreground-strong">{entry.title}</p>
                    {entry.author && <p className="text-sm text-foreground-muted">{entry.author}</p>}
                    <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-foreground">
                      <span>
                        <time dateTime={entry.releaseDate.toISOString().slice(0, 10)}>
                          {formatDateOnly(entry.releaseDate)}
                        </time>
                        {" · "}
                        {daysAwayLabel(entry.daysAway)}
                      </span>
                      {entry.preorder ? (
                        <Link href={`/preorders/${entry.preorder.id}`} className="sticker-button">
                          <Sticker tone={PREORDER_STATUS_TONE[entry.preorder.status]}>
                            {entry.preorder.status === "CANDIDATE"
                              ? "Preorder candidate"
                              : `Preordered (${PREORDER_STATUS_LABELS[entry.preorder.status]})`}
                          </Sticker>
                        </Link>
                      ) : null}
                      {entry.tbrItemId === null && (
                        <span className="text-foreground-muted">From preorders</span>
                      )}
                    </p>
                  </div>
                </TicketCard>
              ))}
            </ul>
          </section>
        ))
      )}
    </main>
  );
}
