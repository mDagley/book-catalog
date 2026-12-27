import Link from "next/link";
import { formatThemes } from "@/lib/tagFields";
import { notFound } from "next/navigation";
import { Sticker, READING_STATUS_TONE } from "@/components/Kawaii";
import { prisma } from "@/lib/prisma";
import { findCatalogMatches } from "@/lib/readingTracker";
import {
  linkReadingEntryToBook,
  removeReadingEntry,
  saveReadingEntry,
  unlinkReadingEntryFromBook,
} from "@/lib/actions/readingTracker";
import { ReadingEntryForm } from "@/components/ReadingEntryForm";
import { ReadingNav } from "@/components/ReadingEntryList";
import { SavedNotice } from "@/components/SavedNotice";
import { dateInputValue, formatDateOnly } from "@/lib/preorderFields";
import {
  formatReadingRating,
  READING_STATUS_LABELS,
  readingRatingStars,
  readingStatusTakesRating,
} from "@/lib/readingTrackerFields";
import { Button } from "@/components/ui/Button";
import { EntryDiversityForm } from "@/components/DiversityForms";
import { saveReadingDiversity } from "@/lib/actions/readingDiversity";
import { authorPeople } from "@/lib/readingTracker";

export const dynamic = "force-dynamic";

const h2Class = "section-title font-display text-lg font-medium text-foreground-strong";

// One reading tracker entry: its catalog link (or catalog books it could be
// linked to), its details form, and Delete.
export default async function ReadingEntryPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const entry = await prisma.readingEntry.findUnique({
    where: { id },
    include: { book: { select: { id: true, title: true, author: true } } },
  });
  if (!entry) notFound();

  const matches = entry.book ? [] : await findCatalogMatches(entry);

  return (
    <main className="mx-auto max-w-lg p-4">
      <SavedNotice code={saved} />
      <h1 className="page-title font-hand text-4xl text-foreground-strong">{entry.title}</h1>
      {entry.author && <p className="text-foreground-muted">{entry.author}</p>}
      <p className="mb-2 flex flex-wrap items-center gap-x-2 text-foreground">
        <span>Status:</span>
        <Sticker tone={READING_STATUS_TONE[entry.status] ?? "paper"}>
          {READING_STATUS_LABELS[entry.status] ?? entry.status}
        </Sticker>
        {entry.rating !== null && readingStatusTakesRating(entry.status) && (
          <span aria-label={`Rated ${formatReadingRating(entry.rating)} of 5`}>
            {readingRatingStars(entry.rating)}
          </span>
        )}
      </p>
      <ReadingNav current={null} />

      <section className="mb-6 space-y-2 text-sm" aria-labelledby="catalog-link">
        <h2 id="catalog-link" className={h2Class}>
          Your catalog
        </h2>
        {entry.book ? (
          <>
            <p>
              Linked to{" "}
              <Link href={`/books/${entry.book.id}`} className="text-link underline">
                {entry.book.title}
              </Link>
              {entry.book.author && ` by ${entry.book.author}`} in your catalog.
            </p>
            <form action={unlinkReadingEntryFromBook.bind(null, entry.id)}>
              <button type="submit" className="text-link underline">
                Unlink from the catalog book
              </button>
            </form>
          </>
        ) : matches.length > 0 ? (
          <>
            <p className="text-foreground-muted">
              Not linked. If you own this book, link it to its catalog entry. Linking never changes
              the catalog book.
            </p>
            <ul className="space-y-2">
              {matches.map((book) => (
                <li key={book.id} className="flex flex-wrap items-center gap-2">
                  <Link href={`/books/${book.id}`} className="text-link underline">
                    {book.title}
                  </Link>
                  {book.author && <span className="text-foreground-muted">by {book.author}</span>}
                  <form action={linkReadingEntryToBook.bind(null, entry.id, book.id)}>
                    <Button type="submit" variant="secondary" aria-label={`Link to ${book.title}`}>
                      Link
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          </>
        ) : (
          <p className="text-foreground-muted">
            Not in your catalog. That&apos;s fine for a library or borrowed book. If you add an owned
            copy later, you can link it here.
          </p>
        )}
      </section>

      <section className="space-y-2" aria-labelledby="details">
        <h2 id="details" className={h2Class}>
          Details
        </h2>
        <ReadingEntryForm
          action={saveReadingEntry.bind(null, entry.id)}
          submitLabel="Save"
          defaults={{
            title: entry.title,
            author: entry.author ?? "",
            status: entry.status,
            rating: entry.rating === null ? "" : String(entry.rating),
            source: entry.source ?? "",
            finishedOn: dateInputValue(entry.finishedOn),
            notes: entry.notes ?? "",
            genre: entry.genre ?? "",
            themes: formatThemes(entry.themes),
          }}
        />
      </section>

      <section className="mt-6 space-y-2" aria-labelledby="diversity">
        <h2 id="diversity" className={h2Class}>
          Diversity details
        </h2>
        <p className="text-sm text-foreground-muted">
          For the{" "}
          <Link href="/reading/stats" className="text-link underline">
            reading diversity stats
          </Link>
          . Fill in only what is documented.{" "}
          {entry.diversityFilledAt
            ? `Last filled in ${formatDateOnly(entry.diversityFilledAt)}.`
            : "Not filled in yet."}
        </p>
        {authorPeople(entry.author).length > 0 && (
          <p className="text-sm text-foreground-muted">
            Author details:{" "}
            {authorPeople(entry.author).map((person, i) => (
              <span key={person}>
                {i > 0 && ", "}
                <Link
                  href={`/reading/authors/edit?name=${encodeURIComponent(person)}&back=${encodeURIComponent(`/reading/${entry.id}`)}`}
                  className="text-link underline"
                >
                  {person}
                </Link>
              </span>
            ))}
          </p>
        )}
        <EntryDiversityForm
          action={saveReadingDiversity.bind(null, entry.id)}
          defaults={{
            workForm: entry.workForm ?? "",
            setting: entry.setting ?? "",
            translatedFrom: entry.translatedFrom ?? "",
            leadPoc: entry.leadPoc,
            leadLgbtq: entry.leadLgbtq,
            leadDisability: entry.leadDisability,
            diversityNote: entry.diversityNote ?? "",
          }}
        />
      </section>

      <form action={removeReadingEntry.bind(null, entry.id)} className="mt-6">
        <button type="submit" className="text-sm text-danger underline">
          Delete from the reading tracker
        </button>
        <p className="mt-1 text-xs text-foreground-muted">
          Removes only this reading record. It never removes a book or copy from your catalog.
        </p>
      </form>
    </main>
  );
}
