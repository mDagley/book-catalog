import Link from "next/link";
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
import { FrontCoverForm } from "@/components/FrontCoverForm";
import { frontCoverCopy } from "@/lib/listingCover";
import { removeBookSpine, removeCopySpine } from "@/lib/actions/covers";
import { copyLabel } from "@/lib/bookshelf";
import { updateBookCategory } from "@/lib/actions/categories";
import {
  CATEGORIES,
  categoryLabel,
  getYoungAdultSplit,
  loadCategoryRules,
  NO_CATEGORY_LABEL,
  resolveCategories,
} from "@/lib/categories";

// A print copy's own spine photo (issue #166), for each copy after the
// first: a book owned in two editions shows both spines on the bookshelf,
// and a leatherbound spine doesn't look like the paperback's. Posts to the
// same upload as the book's spine photo, naming the copy.
function CopySpinePhoto({
  bookId,
  copyId,
  spineImagePath,
  label,
}: {
  bookId: string;
  copyId: string;
  spineImagePath: string | null;
  label: string;
}) {
  const inputId = `spine-picture-${copyId}`;
  return (
    <div className="mt-4 space-y-2 border-t border-perforation pt-3">
      <h4 className="text-sm font-semibold text-foreground-strong">Spine photo of this copy</h4>
      <p className="text-xs text-foreground-muted">
        This copy stands as its own spine on the bookshelf. Without its own photo it shows the book&apos;s spine
        photo when it&apos;s the same edition and format as the first copy, or a spine drawn with its title
        when it isn&apos;t.
      </p>
      {spineImagePath ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={`/api/covers/${encodeURIComponent(spineImagePath)}`}
          alt={`Current spine photo of ${label}`}
          className="h-32 w-auto rounded border border-perforation"
        />
      ) : (
        <p className="text-sm text-foreground-muted">No spine photo of its own.</p>
      )}
      <form
        action={`/api/books/${encodeURIComponent(bookId)}/spine`}
        method="post"
        encType="multipart/form-data"
        className="flex flex-wrap items-center gap-2"
      >
        <input type="hidden" name="copyId" value={copyId} />
        <label htmlFor={inputId} className="text-sm font-medium text-foreground">
          {spineImagePath ? "Replace with" : "Add a photo"}
        </label>
        <input
          id={inputId}
          name="picture"
          type="file"
          accept="image/png,image/jpeg,image/webp"
          required
          className="text-sm"
        />
        <Button type="submit" variant="secondary">
          Save spine photo<span className="sr-only"> of {label}</span>
        </Button>
      </form>
      {spineImagePath && (
        <details>
          <summary className="cursor-pointer text-sm text-danger underline">Remove this copy&apos;s spine photo</summary>
          <form action={removeCopySpine.bind(null, bookId, copyId)} className="mt-2 flex flex-wrap items-center gap-2">
            <span className="text-sm text-foreground">The photo is deleted. The copy and its cover stay.</span>
            <Button type="submit" variant="secondary">
              Yes, remove it<span className="sr-only"> from {label}</span>
            </Button>
          </form>
        </details>
      )}
    </div>
  );
}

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
  const [allShelfTags, categoryRules, youngAdult] = await Promise.all([
    listAllShelfTags(),
    loadCategoryRules(),
    getYoungAdultSplit(),
  ]);
  // What the book's genre and themes point to, for the "From its genre"
  // choice.
  const auto = resolveCategories(book, categoryRules, { youngAdult });
  const autoCategory = categoryLabel(auto.category, auto.subcategory);
  // The copy whose cover the book shows (issue #142), for the Front cover
  // section; null when the book has no copies to put a cover on.
  const front = frontCoverCopy(book);
  const frontLookupIsbn = !front
    ? null
    : front.kind === "physical"
      ? printCopyLookupIsbn(book.copies.find((c) => c.id === front.id)?.isbn ?? null, book)
      : ([...book.ebookCopies, ...book.audiobookCopies].find((c) => c.id === front.id)?.isbn ?? book.isbn);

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

      {/* Front cover and spine photo (issue #142), two separate pictures:
          changing or removing one never touches the other. */}
      <TicketCard as="div" role="region" id="covers" aria-labelledby="covers-heading" className="scroll-mt-4 space-y-4 p-3">
        <h2 id="covers-heading" className="section-title font-display text-lg font-medium text-foreground-strong">
          Covers
        </h2>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground-strong">Front cover</h3>
          {front ? (
            <>
              <p className="text-xs text-foreground-muted">
                {front.coverImagePath
                  ? `The cover this book shows everywhere. It's saved on ${front.label}.`
                  : front.standInLabel
                    ? `This book has no print cover yet, so it shows the cover from Audiobookshelf on ${front.standInLabel} until the print cover is found. A cover saved here goes on ${front.label} and shows in its place.`
                    : `This book has no cover yet. A cover saved here goes on ${front.label}.`}{" "}
                Replace it, or remove it if it belongs to another book. Removing it doesn&apos;t bring
                the same cover back on its own later; another copy&apos;s cover shows instead if it has one.
              </p>
              <FrontCoverForm
                key={`${front.kind}-${front.id}-${front.coverImagePath ?? "none"}`}
                bookId={book.id}
                copyKind={front.kind}
                copyId={front.id}
                currentCoverPath={front.coverImagePath}
                bookIsbn={frontLookupIsbn}
                bookTitle={book.title}
                bookAuthor={book.author}
              />
            </>
          ) : (
            <p className="text-sm text-foreground-muted">
              Covers are saved on a copy, and this book has no copies. Add a copy first.
            </p>
          )}
        </div>
        <div className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground-strong">Spine photo</h3>
          <p className="text-xs text-foreground-muted">
            A photo of the book&apos;s real spine for the bookshelf. Without one, the bookshelf shows a spine
            colored from the front cover.
            {book.copies.length > 1 &&
              ` You own ${book.copies.length} print copies, and each stands on the bookshelf. This photo is for the first one (${copyLabel(
                book.copies[0],
                0,
              )}) and any copy of the same edition and format. Each other copy can have its own spine photo in its section below.`}
          </p>
          {book.spineImagePath ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={`/api/covers/${encodeURIComponent(book.spineImagePath)}`}
              alt="Current spine photo"
              className="h-32 w-auto rounded border border-perforation"
            />
          ) : (
            <p className="text-sm text-foreground-muted">No spine photo.</p>
          )}
          <form
            action={`/api/books/${encodeURIComponent(book.id)}/spine`}
            method="post"
            encType="multipart/form-data"
            className="flex flex-wrap items-center gap-2"
          >
            <label htmlFor="spine-picture" className="text-sm font-medium text-foreground">
              {book.spineImagePath ? "Replace with" : "Add a photo"}
            </label>
            <input
              id="spine-picture"
              name="picture"
              type="file"
              accept="image/png,image/jpeg,image/webp"
              required
              className="text-sm"
            />
            <Button type="submit" variant="secondary">
              Save spine photo
            </Button>
          </form>
          {book.spineImagePath && (
            // A second press to confirm, since the photo is deleted at once.
            <details>
              <summary className="cursor-pointer text-sm text-danger underline">Remove spine photo</summary>
              <form action={removeBookSpine.bind(null, book.id)} className="mt-2 flex flex-wrap items-center gap-2">
                <span className="text-sm text-foreground">The photo is deleted. The front cover stays.</span>
                <Button type="submit" variant="secondary">
                  Yes, remove the spine photo
                </Button>
              </form>
            </details>
          )}
        </div>
      </TicketCard>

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

      {/* The owner's own broad category (see src/lib/categoryRules.ts). */}
      <TicketCard as="div" className="space-y-2 p-3">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Category</h2>
        <form action={updateBookCategory.bind(null, book.id)} className="flex flex-wrap items-end gap-2">
          <div className="flex flex-col gap-1">
            <label htmlFor="category" className="text-sm font-medium text-foreground">
              Category
            </label>
            <select
              id="category"
              name="category"
              defaultValue={book.categoryManual ? (book.category ?? "none") : "auto"}
              aria-describedby="category-hint"
              className={selectClass}
            >
              <option value="auto">From its genre and themes ({autoCategory ?? NO_CATEGORY_LABEL})</option>
              {CATEGORIES.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
              <option value="none">No category</option>
            </select>
          </div>
          <Button type="submit" variant="secondary">
            Save<span className="sr-only"> category</span>
          </Button>
        </form>
        <p id="category-hint" className="text-xs text-foreground-muted">
          {book.categoryManual
            ? "Set by hand, so it stays put whatever the genre says. "
            : "Worked out from the genre and themes. "}
          {book.categoryManual && book.subcategory ? `Inside Young Adult: ${book.subcategory}. ` : ""}
          Pick a category to set this book by hand, or change what each genre stands for on the{" "}
          <Link href="/categories" className="text-link underline">
            Categories
          </Link>{" "}
          page.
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
                  bookTitle={book.title}
                  bookAuthor={book.author}
                  label={`physical copy #${index + 1}`}
                  defaultEdition={copy.edition ?? ""}
                />
                {index > 0 && (
                  <CopySpinePhoto
                    bookId={book.id}
                    copyId={copy.id}
                    spineImagePath={copy.spineImagePath}
                    label={`physical copy #${index + 1}`}
                  />
                )}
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
                  bookTitle={book.title}
                  bookAuthor={book.author}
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
                  bookTitle={book.title}
                  bookAuthor={book.author}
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
