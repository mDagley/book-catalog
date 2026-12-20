import Link from "next/link";
import { ReadingNav } from "@/components/ReadingEntryList";
import { SavedNotice } from "@/components/SavedNotice";
import { EmptyState } from "@/components/Kawaii";
import { authorHasDetails, listReadAuthors } from "@/lib/readingDiversity";
import { AUTHOR_GENDER_LABELS } from "@/lib/diversityFields";

export const dynamic = "force-dynamic";

// Every author of a book marked Read (in one year, or ever) and what is
// documented about them, for the reading diversity stats (issue #99).
// Authors with no details yet come first.
export default async function ReadingAuthorsPage({
  searchParams,
}: {
  searchParams: Promise<{ year?: string; saved?: string }>;
}) {
  const { year: rawYear, saved } = await searchParams;
  const year = Number(rawYear);
  const chosen = Number.isInteger(year) && year > 0 ? year : null;
  const authors = await listReadAuthors(chosen);
  const missing = authors.filter((a) => !authorHasDetails(a)).length;
  const here = `/reading/authors${chosen ? `?year=${chosen}` : ""}`;

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Authors you&apos;ve read</h1>
      <ReadingNav current={null} />
      <p className="mb-2 text-sm text-foreground-muted">
        {chosen ? `Authors of books finished in ${chosen}.` : "Authors of every book marked Read."}{" "}
        {missing > 0 ? `${missing} of ${authors.length} have no details yet and are listed first.` : ""}{" "}
        {chosen ? (
          <Link href="/reading/authors" className="text-link underline">
            Show every year
          </Link>
        ) : null}{" "}
        <Link href={`/reading/stats${chosen ? `?year=${chosen}` : ""}`} className="text-link underline">
          Back to the diversity stats
        </Link>
      </p>
      {authors.length === 0 ? (
        <EmptyState>No authors of books marked Read yet.</EmptyState>
      ) : (
        <ul className="space-y-1 text-sm text-foreground">
          {authors.map((a) => {
            const p = a.profile;
            const details = p
              ? [
                  p.country,
                  p.gender ? AUTHOR_GENDER_LABELS[p.gender] : null,
                  p.poc === "YES"
                    ? "Documented author of color"
                    : p.poc === "NOT_DOCUMENTED"
                      ? "Author of color: not documented"
                      : null,
                ].filter(Boolean)
              : [];
            return (
              <li key={a.key}>
                <Link
                  href={`/reading/authors/edit?name=${encodeURIComponent(a.name)}&back=${encodeURIComponent(here)}`}
                  className="text-link underline"
                >
                  {a.name}
                </Link>
                <span className="text-foreground-muted">
                  {" "}
                  ({a.bookIds.length} {a.bookIds.length === 1 ? "book" : "books"})
                  {details.length > 0 ? `: ${details.join(", ")}` : ": no details yet"}
                </span>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
