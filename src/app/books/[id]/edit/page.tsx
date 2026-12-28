import { formatThemes } from "@/lib/tags";
import { formatShelfTags, listAllShelfTags, shelfTagChoices } from "@/lib/shelfTags";
import { updateBookShelfTags } from "@/lib/actions/shelfTags";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { printCopyLookupIsbn } from "@/lib/isbnReview";
import { EditBookForm } from "./EditBookForm";
import { EditCopyForm } from "@/components/EditCopyForm";
import { EditEbookCopyCoverForm } from "@/components/EditEbookCopyCoverForm";
import { EditAudiobookCopyCoverForm } from "@/components/EditAudiobookCopyCoverForm";
import {
  updateReadStatus,
  updateRating,
  clearReadStatusManual,
  updateFinishedOn,
  updateGenreLanguage,
} from "@/lib/actions/readingProgress";
import { READ_STATUS_OPTIONS, RATING_OPTIONS } from "@/components/ReadingProgressFields";
import { readingRatingLabel } from "@/lib/readingTrackerFields";
import { TicketCard } from "@/components/ui/TicketCard";
import { Button } from "@/components/ui/Button";
import { SavedNotice } from "@/components/SavedNotice";

export default async function EditBookPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const book = await prisma.book.findUnique({
    where: { id },
    include: {
      copies: { orderBy: { createdAt: "asc" } },
      ebookCopies: { orderBy: { createdAt: "asc" } },
      audiobookCopies: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!book) {
    notFound();
  }
  const allShelfTags = await listAllShelfTags();

  const selectClass =
    "rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

  return (
    <main className="mx-auto max-w-lg space-y-8 p-4">
      <div>
        <h1 className="mb-4 page-title font-hand text-4xl text-foreground-strong">Edit Book</h1>
        <SavedNotice code={saved} />
        <EditBookForm
          bookId={book.id}
          defaultTitle={book.title}
          defaultAuthor={book.author ?? ""}
          defaultIsbn={book.isbn ?? ""}
          defaultSeriesName={book.seriesName ?? ""}
          defaultSeriesPosition={book.seriesPosition?.toString() ?? ""}
        />
      </div>

      <TicketCard as="div" className="space-y-2 p-3">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Reading Progress</h2>
        <div className="flex flex-wrap items-center gap-2">
          <form action={updateReadStatus.bind(null, book.id)} className="flex items-center gap-2">
            <label htmlFor="readStatus" className="text-sm font-medium text-foreground">
              Status
            </label>
            <select
              id="readStatus"
              name="readStatus"
              defaultValue={book.readStatus ?? ""}
              className={selectClass}
            >
              <option value="">Not set</option>
              {READ_STATUS_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary">
              Save<span className="sr-only"> read status</span>
            </Button>
          </form>
          <span className="text-xs text-foreground-muted">
            {book.readStatusManual ? "Manually set" : "Synced from Audiobookshelf"}
          </span>
          {book.readStatusManual && (
            <form action={clearReadStatusManual.bind(null, book.id)}>
              <button type="submit" className="text-xs text-link underline">
                Let Audiobookshelf manage this again
              </button>
            </form>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form action={updateRating.bind(null, book.id)} className="flex items-center gap-2">
            <label htmlFor="rating" className="text-sm font-medium text-foreground">
              Rating
            </label>
            <select
              id="rating"
              name="rating"
              defaultValue={book.rating?.toString() ?? ""}
              className={selectClass}
            >
              <option value="">Unrated</option>
              {RATING_OPTIONS.map((n) => (
                <option key={n} value={n}>
                  {readingRatingLabel(n)}
                </option>
              ))}
            </select>
            <Button type="submit" variant="secondary">
              Save<span className="sr-only"> rating</span>
            </Button>
          </form>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <form action={updateFinishedOn.bind(null, book.id)} className="flex items-center gap-2">
            <label htmlFor="finishedOn" className="text-sm font-medium text-foreground">
              Read date
            </label>
            <input
              id="finishedOn"
              name="finishedOn"
              type="date"
              defaultValue={book.finishedOn ? book.finishedOn.toISOString().slice(0, 10) : ""}
              className={selectClass}
            />
            <Button type="submit" variant="secondary">
              Save<span className="sr-only"> read date</span>
            </Button>
          </form>
          <span className="text-xs text-foreground-muted">
            Leave blank to use the Audiobookshelf finish date, if there is one.
          </span>
        </div>
      </TicketCard>

      <TicketCard as="div" className="space-y-2 p-3">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Genre, Themes and Language</h2>
        <form action={updateGenreLanguage.bind(null, book.id)} className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="genre" className="text-sm font-medium text-foreground">
              Genre
            </label>
            <input
              id="genre"
              name="genre"
              type="text"
              maxLength={100}
              defaultValue={book.genre ?? ""}
              className={selectClass}
            />
          </div>
          <div className="flex min-w-[14rem] flex-1 flex-col gap-1">
            <label htmlFor="themes" className="text-sm font-medium text-foreground">
              Themes
            </label>
            <input
              id="themes"
              name="themes"
              type="text"
              defaultValue={formatThemes(book.themes)}
              aria-describedby="themes-hint"
              className={selectClass}
            />
          </div>
          <div className="flex flex-col gap-1">
            <label htmlFor="language" className="text-sm font-medium text-foreground">
              Language
            </label>
            <input
              id="language"
              name="language"
              type="text"
              maxLength={100}
              defaultValue={book.language ?? ""}
              className={selectClass}
            />
          </div>
          <Button type="submit" variant="secondary">
            Save<span className="sr-only"> genre, themes and language</span>
          </Button>
        </form>
        <p id="themes-hint" className="text-xs text-foreground-muted">
          Themes are separated by commas, for example &quot;found family, enemies to lovers&quot;. A
          genre or theme already used on another book keeps that spelling.
        </p>
      </TicketCard>

      {/* Hand-set tags such as whose book it is (issue #116). */}
      <TicketCard as="div" className="space-y-2 p-3">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Tags</h2>
        <form action={updateBookShelfTags.bind(null, book.id)} className="flex flex-wrap items-end gap-2">
          <div className="flex min-w-[14rem] flex-1 flex-col gap-1">
            <label htmlFor="shelfTags" className="text-sm font-medium text-foreground">
              Tags
            </label>
            <input
              id="shelfTags"
              name="shelfTags"
              type="text"
              defaultValue={formatShelfTags(book.shelfTags)}
              aria-describedby="shelf-tags-hint"
              className={selectClass}
            />
          </div>
          <Button type="submit" variant="secondary">
            Save<span className="sr-only"> tags</span>
          </Button>
        </form>
        <p id="shelf-tags-hint" className="text-xs text-foreground-muted">
          Your own labels, separated by commas, for example whose book it is:{" "}
          {shelfTagChoices(allShelfTags).slice(0, 6).join(", ")}. A tag already used on another book
          keeps that spelling. Leave blank for no tags.
        </p>
      </TicketCard>

      {book.copies.length > 0 && (
        <div>
          <h2 className="section-title mb-2 font-display text-lg font-medium text-foreground-strong">Physical Copies</h2>
          <div className="space-y-6">
            {book.copies.map((copy, index) => (
              <TicketCard as="div" key={copy.id} id={`copy-${copy.id}`} className="scroll-mt-4 p-3">
                <h3 className="mb-2 font-mono text-sm font-semibold uppercase tracking-wide text-foreground-muted">
                  Physical Copy #{index + 1}
                </h3>
                <EditCopyForm
                  copyId={copy.id}
                  bookId={book.id}
                  defaultFormat={copy.format}
                  defaultPublisher={copy.publisher ?? ""}
                  defaultPublishYear={copy.publishYear?.toString() ?? ""}
                  defaultSpecialNotes={copy.specialNotes ?? ""}
                  defaultIsbn={copy.isbn ?? ""}
                  currentCoverPath={copy.coverImagePath}
                  bookIsbn={printCopyLookupIsbn(copy.isbn, book)}
                  label={`physical copy #${index + 1}`}
                />
              </TicketCard>
            ))}
          </div>
        </div>
      )}

      {book.ebookCopies.length > 0 && (
        <div>
          <h2 className="section-title mb-2 font-display text-lg font-medium text-foreground-strong">Ebooks</h2>
          <div className="space-y-6">
            {book.ebookCopies.map((copy, index) => (
              <TicketCard as="div" key={copy.id} id={`copy-${copy.id}`} className="scroll-mt-4 p-3">
                <h3 className="mb-2 font-mono text-sm font-semibold uppercase tracking-wide text-foreground-muted">
                  Ebook #{index + 1}
                </h3>
                {copy.isbn && (
                  <p className="mb-2 font-mono text-sm text-foreground-muted">
                    ISBN: {copy.isbn} (from Audiobookshelf)
                  </p>
                )}
                <EditEbookCopyCoverForm
                  copyId={copy.id}
                  bookId={book.id}
                  currentCoverPath={copy.coverImagePath}
                  bookIsbn={copy.isbn ?? book.isbn}
                  label={`ebook #${index + 1} cover`}
                />
              </TicketCard>
            ))}
          </div>
        </div>
      )}

      {book.audiobookCopies.length > 0 && (
        <div>
          <h2 className="section-title mb-2 font-display text-lg font-medium text-foreground-strong">Audiobooks</h2>
          <div className="space-y-6">
            {book.audiobookCopies.map((copy, index) => (
              <TicketCard as="div" key={copy.id} id={`copy-${copy.id}`} className="scroll-mt-4 p-3">
                <h3 className="mb-2 font-mono text-sm font-semibold uppercase tracking-wide text-foreground-muted">
                  Audiobook #{index + 1}
                </h3>
                {copy.narrator && (
                  <p className="mb-1 text-sm text-foreground">Narrated by {copy.narrator} (from Audiobookshelf)</p>
                )}
                {copy.isbn && (
                  <p className="mb-2 font-mono text-sm text-foreground-muted">
                    ISBN: {copy.isbn} (from Audiobookshelf)
                  </p>
                )}
                <EditAudiobookCopyCoverForm
                  copyId={copy.id}
                  bookId={book.id}
                  currentCoverPath={copy.coverImagePath}
                  bookIsbn={copy.isbn ?? book.isbn}
                  label={`audiobook #${index + 1} cover`}
                />
              </TicketCard>
            ))}
          </div>
        </div>
      )}
    </main>
  );
}
