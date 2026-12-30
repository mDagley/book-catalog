import Link from "next/link";
import { getCoverReport, type CoverCause, type CoverListReport } from "@/lib/coverReport";
import { StatTile } from "@/components/StatTile";
import { TicketCard } from "@/components/ui/TicketCard";

export const dynamic = "force-dynamic";

function CauseList({ causes }: { causes: CoverCause[] }) {
  return (
    <ul className="mt-3 space-y-3">
      {causes.map((cause) => (
        <li key={cause.key}>
          <TicketCard as="div" className="p-3">
            <p className="font-semibold text-foreground-strong">
              {cause.count.toLocaleString()} · {cause.label}
            </p>
            <ul className="mt-1 space-y-0.5 text-sm">
              {cause.examples.map((ex) => (
                <li key={ex.id}>
                  <Link href={ex.href} className="text-link underline">
                    {ex.title}
                  </Link>
                  {ex.author && <span className="text-foreground-muted"> by {ex.author}</span>}
                </li>
              ))}
              {cause.count > cause.examples.length && (
                <li className="text-foreground-muted">
                  and {(cause.count - cause.examples.length).toLocaleString()} more
                </li>
              )}
            </ul>
          </TicketCard>
        </li>
      ))}
    </ul>
  );
}

function CoverList({ title, report, unit }: { title: string; report: CoverListReport; unit: string }) {
  const causes = report.causes.filter((c) => c.count > 0);
  return (
    <section className="mb-6">
      <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">{title}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <StatTile label={unit} value={report.total} />
        <StatTile label="With a cover" value={report.withCover} />
        <StatTile label="No cover" value={report.missing} />
        <StatTile label="Cover file gone" value={report.fileMissing} />
      </div>
      {causes.length === 0 ? (
        <p className="mt-3 text-sm text-foreground-muted">Every one has a cover.</p>
      ) : (
        <CauseList causes={causes} />
      )}
    </section>
  );
}

export default async function CoversPage() {
  const report = await getCoverReport();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Missing Covers</h1>
        <Link href="/stats" className="text-sm text-link underline">
          Back to stats
        </Link>
      </div>
      <p className="mb-4 text-sm text-foreground-muted">
        Counts only. Nothing on this page itself looks up or changes a cover. Every 30 minutes the app
        looks up covers on Open Library for up to 25 to-buy books and up to 25 catalog books that
        have a print ISBN and no print cover.{" "}
        {report.uploadsFolder === "found"
          ? `The uploads folder holds ${report.storedFiles.toLocaleString()} cover files.`
          : report.uploadsFolder === "missing"
            ? "The uploads folder wasn't found, so every saved cover file is missing."
            : "The uploads folder couldn't be read, so this page can't tell whether saved cover files are still there."}
      </p>
      <TicketCard as="div" className="mb-6 p-3 text-sm">
        <h2 className="font-semibold text-foreground-strong">Fill in missing covers</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            <Link href="/covers/backfill" className="text-link underline">
              Find covers by title
            </Link>{" "}
            for books with no ISBN, or none Open Library has a cover for. You check each cover
            before it&apos;s saved.
          </li>
          <li>
            <Link href="/covers/isbns" className="text-link underline">
              Fill in ISBNs from a spreadsheet
            </Link>
            , and the lookup above fetches their covers.
          </li>
        </ul>
      </TicketCard>
      <CoverList title="Catalog" report={report.catalog} unit="Books" />
      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
          Print books showing audiobook art
        </h2>
        <p className="mb-2 text-sm text-foreground-muted">
          These books have a print copy but no print cover yet, so they show the ebook or audiobook
          cover from Audiobookshelf. Each shows its print cover once one is found. Covers you saved by
          hand aren&apos;t counted here.
        </p>
        {report.printShowingArt.total === 0 ? (
          <p className="text-sm text-foreground-muted">None. Every print book shows a print cover.</p>
        ) : (
          <>
            <p className="font-semibold text-foreground-strong">
              {report.printShowingArt.total.toLocaleString()} books
            </p>
            <CauseList causes={report.printShowingArt.causes.filter((c) => c.count > 0)} />
          </>
        )}
      </section>
      <CoverList title="To-buy list" report={report.toBuy} unit="Not yet owned" />
      <section className="mb-6">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
          Ebooks and audiobooks that may be on the wrong book
        </h2>
        <p className="mb-2 text-sm text-foreground-muted">
          The title in Audiobookshelf doesn&apos;t match the book it&apos;s linked to, so its cover
          may belong to another book.
          {report.linksNotCheckedYet > 0 &&
            ` ${report.linksNotCheckedYet.toLocaleString()} copies are checked after the next Audiobookshelf sync.`}
        </p>
        {report.linkMismatchCount === 0 ? (
          <p className="text-sm text-foreground-muted">None found.</p>
        ) : (
          <ul className="space-y-1 text-sm">
            {report.linkMismatches.map((m, i) => (
              <li key={`${m.bookId}-${i}`}>
                <Link href={`/books/${m.bookId}`} className="text-link underline">
                  {m.bookTitle}
                </Link>
                <span className="text-foreground-muted">
                  {" "}
                  has a {m.format.toLowerCase()} titled &quot;{m.absTitle}&quot; in Audiobookshelf
                </span>
              </li>
            ))}
            {report.linkMismatchCount > report.linkMismatches.length && (
              <li className="text-foreground-muted">
                and {(report.linkMismatchCount - report.linkMismatches.length).toLocaleString()} more
              </li>
            )}
          </ul>
        )}
      </section>
    </main>
  );
}
