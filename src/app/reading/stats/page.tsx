import Link from "next/link";
import { ReadingNav } from "@/components/ReadingEntryList";
import { StatBarList } from "@/components/StatBarList";
import { StatTile } from "@/components/StatTile";
import { SavedNotice } from "@/components/SavedNotice";
import { EmptyState } from "@/components/Kawaii";
import {
  computeDiversityStats,
  loadDiversityYear,
  type DiversityEntry,
  type DiversityFacet,
  type FacetId,
  type StatsAuthor,
} from "@/lib/readingDiversity";
import { formatDateOnly } from "@/lib/preorderFields";

export const dynamic = "force-dynamic";

const FACET_TEXT: Record<FacetId, { title: string; note?: string }> = {
  country: {
    title: "Where the authors are from",
    note: "A book by co-authors from different countries is listed under both, together.",
  },
  gender: { title: "Author gender", note: "As publicly documented." },
  poc: {
    title: "Authors of color",
    note: "Counted only where it's publicly documented or self-identified. Never guessed from a name, photo, surname or nationality.",
  },
  translated: { title: "Translated works" },
  setting: { title: "Where the books are set" },
  lead: {
    title: "Lead-character diversity",
    note: "Documented only. A book can count in more than one row.",
  },
  form: { title: "Format" },
};

type Params = { year?: string; per?: string; show?: string; bulk?: string; saved?: string };

function firstParam(raw: string | string[] | undefined): string | undefined {
  return Array.isArray(raw) ? raw[0] : raw;
}

function href(base: { year: number | null; per: string; bulk: boolean }, extra: Partial<{ show: string; year: number; per: string; bulk: boolean }> = {}): string {
  const q = new URLSearchParams();
  const year = extra.year ?? base.year;
  const per = extra.per ?? base.per;
  const bulk = extra.bulk ?? base.bulk;
  if (year !== null) q.set("year", String(year));
  if (per === "author") q.set("per", "author");
  if (bulk) q.set("bulk", "include");
  if (extra.show) q.set("show", extra.show);
  return `/reading/stats?${q.toString()}`;
}

function BookList({ entries }: { entries: DiversityEntry[] }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
      {entries.map((e) => (
        <li key={e.id}>
          <Link href={`/reading/${e.id}`} className="text-link underline">
            {e.title}
          </Link>
          {e.author && <span className="text-foreground-muted"> by {e.author}</span>}
          {e.finishedOn && <span className="text-foreground-muted">, finished {formatDateOnly(e.finishedOn)}</span>}
        </li>
      ))}
    </ul>
  );
}

function AuthorList({ authors, returnTo }: { authors: StatsAuthor[]; returnTo: string }) {
  return (
    <ul className="list-disc space-y-1 pl-5 text-sm text-foreground">
      {authors.map((a) => (
        <li key={a.key}>
          <Link
            href={`/reading/authors/edit?name=${encodeURIComponent(a.name)}&back=${encodeURIComponent(returnTo)}`}
            className="text-link underline"
          >
            {a.name}
          </Link>
          <span className="text-foreground-muted">
            {" "}
            ({a.bookIds.length} {a.bookIds.length === 1 ? "book" : "books"})
          </span>
        </li>
      ))}
    </ul>
  );
}

// Yearly reading diversity stats (issue #99), over the books in the reading
// tracker marked Read and finished in the chosen year.
export default async function ReadingDiversityStatsPage({
  searchParams,
}: {
  searchParams: Promise<Record<keyof Params, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const rawYear = Number(firstParam(params.year));
  const per = firstParam(params.per) === "author" ? "author" : "book";
  const includeBulk = firstParam(params.bulk) === "include";
  const show = firstParam(params.show) ?? null;

  const data = await loadDiversityYear({
    year: Number.isInteger(rawYear) && rawYear > 0 ? rawYear : null,
    includeBulk,
  });
  const base = { year: data.year, per, bulk: includeBulk };
  const stats = computeDiversityStats(data.entries, data.profiles, per);
  const entryById = new Map(data.entries.map((e) => [e.id, e]));
  const authorByKey = new Map(stats.authors.map((a) => [a.key, a]));
  const here = href(base);

  // What a drill-down link asked to see: one bucket of one facet, or one
  // import date's books.
  let drill: { title: string; body: React.ReactNode } | null = null;
  if (show?.startsWith("bulk:")) {
    const day = data.bulkDays.find((d) => d.day === show.slice(5));
    if (day) {
      drill = {
        title: `Books dated ${formatDateOnly(day.entries[0].finishedOn)} (${day.entries.length})`,
        body: (
          <>
            <p className="mb-2 text-sm text-foreground-muted">
              Open a book to correct its finished date, or fill in real dates in bulk on the{" "}
              <Link href="/reading/diversity/import" className="text-link underline">
                fill-in page
              </Link>
              .
            </p>
            <BookList entries={day.entries} />
          </>
        ),
      };
    }
  } else if (show) {
    const colon = show.indexOf(":");
    const facet = stats.facets.find((f) => f.id === show.slice(0, colon));
    const bucket = facet?.buckets.find((b) => b.label === show.slice(colon + 1));
    if (facet && bucket) {
      drill = {
        title: `${FACET_TEXT[facet.id].title}: ${bucket.label} (${bucket.count})`,
        body:
          facet.unit === "authors" ? (
            <AuthorList authors={bucket.members.map((k) => authorByKey.get(k)!)} returnTo={here} />
          ) : (
            <BookList entries={bucket.members.map((id) => entryById.get(id)!)} />
          ),
      };
    }
  }

  const facetSection = (facet: DiversityFacet) => (
    <section key={facet.id} className="mb-6" aria-labelledby={`facet-${facet.id}`}>
      <h2
        id={`facet-${facet.id}`}
        className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong"
      >
        {FACET_TEXT[facet.id].title}
      </h2>
      <p className="mb-2 text-sm text-foreground-muted">
        {facet.unit === "authors" ? "By unique author." : "By book."} {FACET_TEXT[facet.id].note ?? ""}
      </p>
      <StatBarList
        unit={facet.unit}
        total={facet.total}
        buckets={facet.buckets.map((b) => ({
          label: b.label,
          count: b.count,
          href: `${href(base, { show: `${facet.id}:${b.label}` })}#books`,
        }))}
      />
    </section>
  );

  const bulkTotal = data.bulkDays.reduce((n, d) => n + d.entries.length, 0);

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={firstParam(params.saved)} />
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Reading diversity</h1>
      <ReadingNav current="stats" />
      <p className="mb-2 text-sm text-foreground-muted">
        Books in your reading tracker marked Read and finished in the year. Details are filled in by
        hand on each book&apos;s page and on the{" "}
        <Link href={`/reading/authors${data.year ? `?year=${data.year}` : ""}`} className="text-link underline">
          authors page
        </Link>
        , or many at once on the{" "}
        <Link href="/reading/diversity/import" className="text-link underline">
          fill-in page
        </Link>
        . Anything not filled in counts as &quot;No details yet&quot;, never as a guess.
      </p>

      {data.year === null ? (
        <EmptyState>No books marked Read with a finished date yet.</EmptyState>
      ) : (
        <>
          <nav aria-label="Years" className="mb-2 flex flex-wrap items-center gap-3 text-sm">
            {data.years.map((y) =>
              y === data.year ? (
                <span key={y} aria-current="page" className="sticker sticker-aqua text-sm">
                  {y}
                </span>
              ) : (
                <Link key={y} href={href(base, { year: y })} className="text-link underline">
                  {y}
                </Link>
              ),
            )}
          </nav>
          <nav aria-label="Count authors" className="mb-4 flex flex-wrap items-center gap-3 text-sm">
            <span className="text-foreground-muted">Author stats:</span>
            {(["book", "author"] as const).map((p) => {
              const label = p === "book" ? "By book" : "By unique author";
              return p === per ? (
                <span key={p} aria-current="page" className="sticker sticker-aqua text-sm">
                  {label}
                </span>
              ) : (
                <Link key={p} href={href(base, { per: p })} className="text-link underline">
                  {label}
                </Link>
              );
            })}
          </nav>

          {data.bulkDays.length > 0 && (
            <p role="note" className="mb-4 rounded-2xl border-2 border-perforation bg-surface p-3 text-sm text-foreground">
              {includeBulk ? "Included: " : "Left out: "}
              {data.bulkDays.map((d, i) => (
                <span key={d.day}>
                  {i > 0 && (i === data.bulkDays.length - 1 ? " and " : ", ")}
                  <Link href={`${href(base, { show: `bulk:${d.day}` })}#books`} className="text-link underline">
                    {d.entries.length} books dated {formatDateOnly(d.entries[0].finishedOn)}
                  </Link>
                </span>
              ))}
              . That many books finished on one day looks like an import date, not real finishes.{" "}
              <Link href={href(base, { bulk: !includeBulk })} className="text-link underline">
                {includeBulk ? "Leave them out" : `Count ${bulkTotal === 1 ? "it" : "them"} anyway`}
              </Link>
            </p>
          )}

          <section className="mb-6">
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
              <StatTile label={`Books finished in ${data.year}`} value={stats.books} hero />
              <StatTile
                label="Books with details"
                value={stats.booksWithDetails}
                display={`${stats.booksWithDetails} of ${stats.books}`}
              />
              <StatTile
                label="Authors with details"
                value={stats.authorsWithDetails}
                display={`${stats.authorsWithDetails} of ${stats.authors.length}`}
              />
              <StatTile label="Translated" value={stats.translated} />
              <StatTile label="Any documented lead diversity" value={stats.anyLeadDiversity} />
            </div>
          </section>

          {drill && (
            <section id="books" className="mb-6 rounded-2xl border-2 border-perforation bg-surface p-3" aria-labelledby="drill-title">
              <h2 id="drill-title" className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
                {drill.title}
              </h2>
              {drill.body}
              <p className="mt-2 text-sm">
                <Link href={here} className="text-link underline">
                  Close this list
                </Link>
              </p>
            </section>
          )}

          {stats.books === 0 ? (
            <EmptyState>No books counted for {data.year}.</EmptyState>
          ) : (
            stats.facets.map(facetSection)
          )}
        </>
      )}
    </main>
  );
}
