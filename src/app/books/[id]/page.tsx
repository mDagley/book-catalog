import { categoryLabel, ensureBookCategories } from "@/lib/categories";
import Link from "next/link";
import { PREORDER_STATUS_TONE, READING_STATUS_TONE } from "@/components/Kawaii";
import {
  READING_STATUS_LABELS as READING_TRACKER_STATUS_LABELS,
  readingStatusTakesRating,
} from "@/lib/readingTrackerFields";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { sortSeriesMembers } from "@/lib/series";
import { seriesSlug } from "@/lib/seriesProgress";
import { deleteCopy } from "@/lib/actions/copies";
import { FORMAT_LABELS } from "@/components/CopyFormFields";
import { TicketCard } from "@/components/ui/TicketCard";
import { BUTTON_VARIANT_CLASSES } from "@/components/ui/Button";
import { resolveListingCover } from "@/lib/listingCover";
import { PandaStamp } from "@/components/PandaStamp";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { describeLabelledIsbn, labelledBookIsbns } from "@/lib/editions";
import { READ_STATUS_LABELS, ratingStars } from "@/components/ReadingProgressFields";
import { bookReadDate } from "@/lib/readDate";
import { SavedNotice } from "@/components/SavedNotice";
import { describeFormatProgress, statusShowsProgress } from "@/lib/formatProgressFields";
import { toggleBookCandidate } from "@/lib/actions/preorders";
import { OPEN_STATUSES, PREORDER_STATUS_LABELS, formatDateOnly } from "@/lib/preorderFields";
import {
  describeAbsProgress,
  formatDay,
  formatListeningTime,
  formatPosition,
} from "@/lib/listeningFormat";

// Enough to see recent listening without a very long page; the heading still
// gives the full count.
const SESSIONS_SHOWN = 50;

export default async function BookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  await ensureBookCategories();
  const book = await prisma.book.findUnique({
    where: { id },
    include: {
      copies: { orderBy: { createdAt: "asc" } },
      ebookCopies: { orderBy: { createdAt: "asc" } },
      audiobookCopies: { orderBy: { createdAt: "asc" } },
      preorders: { orderBy: { createdAt: "desc" } },
      readingEntries: {
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          status: true,
          rating: true,
          // The format updated last (issue #111).
          progress: { orderBy: { updatedAt: "desc" }, take: 1 },
        },
      },
    },
  });

  if (!book) {
    notFound();
  }

  // Audiobookshelf listening sessions for this book's ebook/audiobook copies,
  // newest first (see src/lib/absHistory.ts).
  const absItemIds = [...book.ebookCopies, ...book.audiobookCopies].map((c) => c.absItemId);
  const sessionWhere = { absItemId: { in: absItemIds } };
  const [listeningSessions, listeningSessionCount] = await Promise.all([
    absItemIds.length > 0
      ? prisma.listeningSession.findMany({
          where: sessionWhere,
          orderBy: { startedAt: "desc" },
          take: SESSIONS_SHOWN,
        })
      : [],
    absItemIds.length > 0 ? prisma.listeningSession.count({ where: sessionWhere }) : 0,
  ]);

  const heroCoverPath = resolveListingCover(book);
  // Main ISBN first, then any other edition's, each labelled with the
  // formats it belongs to (each copy card below also shows its own).
  const isbns = labelledBookIsbns(book);
  const readDate = bookReadDate(book);

  // Case-insensitive so "The Daevabad Trilogy" and "the daevabad trilogy"
  // group together. Exact equality only -- no fuzzy matching, deliberately,
  // so two genuinely different series with similar names never merge (see
  // the spec's non-goals). Only queried when this book has a series at all.
  const seriesMembers = book.seriesName
    ? sortSeriesMembers(
        await prisma.book.findMany({
          where: { seriesName: { equals: book.seriesName, mode: "insensitive" } },
          select: { id: true, title: true, seriesPosition: true },
        }),
      )
    : [];

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-start gap-4">
          {heroCoverPath && (
            <div className="paper-card relative aspect-[2/3] w-32 shrink-0 -rotate-2 overflow-hidden border-4 border-surface">
              <CoverThumbnail
                coverImagePath={heroCoverPath}
                size="poster"
                alt="Cover"
                className="h-full w-full"
              />
              {book.readStatus === "READ" && (
                <PandaStamp
                  title="Read"
                  className="absolute right-2 top-2 h-6 w-6 rounded-full bg-surface/90 p-1 text-status-positive"
                />
              )}
            </div>
          )}
          <div>
            <h1 className="page-title font-hand text-4xl text-foreground-strong">{book.title}</h1>
            {book.author && <p className="text-foreground-muted">{book.author}</p>}
            {isbns.length > 0 && (
              <p className="font-mono text-sm text-foreground-muted">
                {isbns.length === 1 ? "ISBN" : "ISBNs"}: {isbns.map(describeLabelledIsbn).join(", ")}
              </p>
            )}
            {book.isbnReview.length > 0 && (
              <p className="text-sm text-foreground-muted">
                These ISBNs need a look:{" "}
                <Link href={`/isbns#book-${book.id}`} className="text-link underline">
                  see Copy ISBNs
                </Link>
              </p>
            )}
            {/* Read status and rating as words as well as stars, so people
                and agents can read them without opening the edit page. */}
            <p className="mt-1 text-sm text-foreground">
              Status: {book.readStatus ? READ_STATUS_LABELS[book.readStatus] : "No status"}
              {" · "}
              {book.rating !== null ? (
                <span>
                  Rating: <span aria-hidden="true">{ratingStars(book.rating)}</span>{" "}
                  <span className="text-foreground-muted">({book.rating} of 5)</span>
                </span>
              ) : (
                "Not rated"
              )}
            </p>
            {(book.category || book.genre || book.themes.length > 0 || book.language || readDate) && (
              <p className="text-sm text-foreground-muted">
                {[
                  book.category ? `Category: ${categoryLabel(book.category, book.subcategory)}` : null,
                  book.genre ? `Genre: ${book.genre}` : null,
                  book.themes.length > 0 ? `Themes: ${book.themes.join(", ")}` : null,
                  book.language ? `Language: ${book.language}` : null,
                  readDate
                    ? `Read: ${formatDay(readDate.source === "manual" ? readDate.date.toISOString().slice(0, 10) : readDate.date)}${readDate.source === "abs" ? " (from Audiobookshelf)" : ""}`
                    : null,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
            {/* Hand-set tags (issue #116), each linking to every book with
                that tag. */}
            {book.shelfTags.length > 0 && (
              <p className="text-sm text-foreground-muted">
                Tags:{" "}
                {book.shelfTags.map((tag, index) => (
                  <span key={tag}>
                    {index > 0 && ", "}
                    <Link href={`/books?tag=${encodeURIComponent(tag)}`} className="text-link underline">
                      {tag}
                    </Link>
                  </span>
                ))}
              </p>
            )}
            {/* The "Part of" list below only appears when another book shares
                the series, so a lone series book says its series here. */}
            {book.seriesName && seriesMembers.length <= 1 && (
              <p className="text-sm text-foreground-muted">
                Series: {book.seriesName}
                {book.seriesPosition !== null ? `, book ${book.seriesPosition}` : ""}
                {" · "}
                <Link href={`/series#${seriesSlug(book.seriesName)}`} className="text-link underline">
                  Series progress
                </Link>
              </p>
            )}
          </div>
        </div>
        <div className="flex flex-col items-end gap-1">
        <Link
          href={`/books/${book.id}/edit`}
          // The accessible name starts with the visible word "Edit" (so voice
          // control "click Edit" still works) but says what it edits, since
          // every physical copy below has its own "Edit" link too.
          aria-label="Edit book details"
          className={`px-4 py-2 text-sm font-bold ${BUTTON_VARIANT_CLASSES.secondary}`}
        >
          Edit
        </Link>
        {/* Straight to the edit page's Covers section (issue #142), where the
            front cover and the spine photo are each replaced or removed. */}
        <Link href={`/books/${book.id}/edit#covers`} className="text-sm text-link underline">
          Change cover or spine
        </Link>
        </div>
      </div>

      {/* Shown only when at least one OTHER book shares the series -- a
          "series" listing just this book tells the reader nothing. */}
      {seriesMembers.length > 1 && (
        <section className="mb-4">
          <h2 className="section-title mb-2 font-display text-lg font-medium text-foreground-strong">
            Part of: {book.seriesName}
          </h2>
          {/* What's read, next and skipped in this series (issue #105). */}
          <p className="mb-2 text-sm">
            <Link href={`/series#${seriesSlug(book.seriesName!)}`} className="text-link underline">
              Series progress
            </Link>
          </p>
          <ol className="space-y-1 text-sm">
            {seriesMembers.map((member) => (
              <li key={member.id}>
                {/* No trailing period for an un-numbered entry -- "—." reads
                    as a malformed list marker rather than a missing number. */}
                <span className="text-foreground-muted">
                  {member.seriesPosition === null ? "—" : `${member.seriesPosition}.`}{" "}
                </span>
                {member.id === book.id ? (
                  <span className="text-foreground">
                    {member.title} <span className="text-foreground-muted">(this book)</span>
                  </span>
                ) : (
                  <Link href={`/books/${member.id}`} className="text-link underline">
                    {member.title}
                  </Link>
                )}
              </li>
            ))}
          </ol>
        </section>
      )}

      <BookPreorders bookId={book.id} title={book.title} preorders={book.preorders} />

      {book.readingEntries.length > 0 && (
        // Reading tracker entries linked to this book. Their status and
        // rating are the tracker's own and don't change this book's.
        <section className="mb-4 text-sm" aria-label="Reading tracker">
          <ul className="flex flex-wrap gap-2">
            {book.readingEntries.map((entry) => (
              <li key={entry.id}>
                <Link
                  href={`/reading/${entry.id}`}
                  className={`sticker sticker-button sticker-${READING_STATUS_TONE[entry.status] ?? "paper"}`}
                >
                  Reading tracker: {READING_TRACKER_STATUS_LABELS[entry.status] ?? entry.status}
                  {entry.rating !== null &&
                    readingStatusTakesRating(entry.status) &&
                    `, ${entry.rating} of 5`}
                  {entry.progress[0] &&
                    statusShowsProgress(entry.status) &&
                    `, ${describeFormatProgress(entry.progress[0])}`}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">
          Copies ({book.copies.length})
        </h2>
        <Link
          href={`/books/${book.id}/copies/new`}
          className={`px-4 py-2 text-sm font-bold ${BUTTON_VARIANT_CLASSES.primary}`}
        >
          + Add a copy
        </Link>
      </div>

      <ul className="space-y-5 pt-2">
        {book.copies.map((copy, index) => (
          <TicketCard key={copy.id} tape={index % 2 === 0 ? "aqua" : "sakura"} className="p-4">
            <p className="font-medium text-foreground-strong">
              {FORMAT_LABELS[copy.format]}
              {copy.edition && <span className="font-normal text-foreground-muted"> · {copy.edition}</span>}
            </p>
            {copy.publisher && <p className="text-sm text-foreground-muted">{copy.publisher}</p>}
            {copy.publishYear && <p className="font-mono text-sm text-foreground-muted">{copy.publishYear}</p>}
            {copy.isbn && <p className="font-mono text-sm text-foreground-muted">ISBN: {copy.isbn}</p>}
            {copy.specialNotes && <p className="text-sm text-foreground-muted">{copy.specialNotes}</p>}
            {copy.coverImagePath && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/covers/${encodeURIComponent(copy.coverImagePath)}`}
                alt="Cover"
                className="mt-2 h-32 w-24 rounded object-cover"
              />
            )}
            <div className="mt-2 flex gap-2">
              <Link
                href={`/books/${book.id}/edit#copy-${copy.id}`}
                aria-label={`Edit physical copy #${index + 1}`}
                className="text-sm text-link underline"
              >
                Edit
              </Link>
              <form action={deleteCopy.bind(null, copy.id)}>
                <button
                  type="submit"
                  aria-label={`Delete physical copy #${index + 1}`}
                  className="text-sm text-danger underline"
                >
                  Delete
                </button>
              </form>
            </div>
          </TicketCard>
        ))}
      </ul>

      {book.ebookCopies.length > 0 && (
        <>
          <h2 className="section-title mb-2 mt-6 font-display text-lg font-medium text-foreground-strong">
            Ebooks ({book.ebookCopies.length})
          </h2>
          <ul className="space-y-5 pt-2">
            {book.ebookCopies.map((copy) => (
              <TicketCard key={copy.id} tape="lavender" className="p-4">
                <AbsProgressLine copy={copy} />
                {copy.isbn && <p className="mb-2 font-mono text-sm text-foreground-muted">ISBN: {copy.isbn}</p>}
                {copy.coverImagePath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/covers/${encodeURIComponent(copy.coverImagePath)}`}
                    alt="Cover"
                    className="h-32 w-24 rounded object-cover"
                  />
                ) : (
                  <p className="text-sm text-foreground-muted">No cover set.</p>
                )}
                <Link
                  href={`/books/${book.id}/edit#copy-${copy.id}`}
                  className="mt-2 inline-block text-sm text-link underline"
                >
                  Edit cover
                </Link>
              </TicketCard>
            ))}
          </ul>
        </>
      )}

      {book.audiobookCopies.length > 0 && (
        <>
          <h2 className="section-title mb-2 mt-6 font-display text-lg font-medium text-foreground-strong">
            Audiobooks ({book.audiobookCopies.length})
          </h2>
          <ul className="space-y-5 pt-2">
            {book.audiobookCopies.map((copy) => (
              <TicketCard key={copy.id} tape="butter" className="p-4">
                <AbsProgressLine copy={copy} />
                {copy.narrator && <p className="mb-1 text-sm text-foreground">Narrated by {copy.narrator}</p>}
                {copy.isbn && <p className="mb-2 font-mono text-sm text-foreground-muted">ISBN: {copy.isbn}</p>}
                {copy.coverImagePath ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={`/api/covers/${encodeURIComponent(copy.coverImagePath)}`}
                    alt="Cover"
                    className="h-32 w-24 rounded object-cover"
                  />
                ) : (
                  <p className="text-sm text-foreground-muted">No cover set.</p>
                )}
                <Link
                  href={`/books/${book.id}/edit#copy-${copy.id}`}
                  className="mt-2 inline-block text-sm text-link underline"
                >
                  Edit cover
                </Link>
              </TicketCard>
            ))}
          </ul>
        </>
      )}

      {listeningSessionCount > 0 && (
        <section className="mt-6" aria-labelledby="listening-sessions">
          <h2
            id="listening-sessions"
            className="section-title mb-2 font-display text-lg font-medium text-foreground-strong"
          >
            Listening sessions ({listeningSessionCount})
          </h2>
          {listeningSessionCount > listeningSessions.length && (
            <p className="mb-2 text-sm text-foreground-muted">
              Showing the {listeningSessions.length} most recent, from Audiobookshelf.
            </p>
          )}
          <ul className="divide-y divide-perforation text-sm">
            {listeningSessions.map((session) => (
              <li key={session.id} className="flex flex-wrap justify-between gap-x-4 py-2">
                <span className="text-foreground">{formatDay(session.day)}</span>
                <span className="text-foreground-muted">
                  {formatListeningTime(session.secondsListened)}, {formatPosition(session.startPosition)}{" "}
                  to {formatPosition(session.endPosition)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}

// A copy's progress from Audiobookshelf, e.g. "Finished Nov 20, 2026" or
// "42% done, started Nov 1, 2026". Nothing when Audiobookshelf has none.
function AbsProgressLine({
  copy,
}: {
  copy: {
    absProgress: number | null;
    absFinished: boolean;
    absStartedAt: Date | null;
    absFinishedAt: Date | null;
  };
}) {
  const text = describeAbsProgress(copy);
  if (!text) return null;
  return <p className="mb-1 text-sm font-medium text-foreground">{text}</p>;
}

// Preorders linked to this book, and the one-tap preorder candidate flag (for
// example for a new edition). Flagging never adds a copy; only marking a
// preorder received does.
function BookPreorders({
  bookId,
  title,
  preorders,
}: {
  bookId: string;
  title: string;
  preorders: {
    id: string;
    status: keyof typeof PREORDER_STATUS_LABELS;
    releaseDate: Date | null;
  }[];
}) {
  const open = preorders.find((p) => (OPEN_STATUSES as readonly string[]).includes(p.status));
  const showToggle = !open || open.status === "CANDIDATE";
  return (
    <section className="mb-4 text-sm" aria-label="Preorders">
      {preorders.length > 0 && (
        <ul className="mb-1 space-y-1">
          {preorders.map((p) => (
            <li key={p.id}>
              <Link href={`/preorders/${p.id}`} className={`sticker sticker-button sticker-${PREORDER_STATUS_TONE[p.status]}`}>
                {p.status === "CANDIDATE" ? "Preorder candidate" : `Preorder: ${PREORDER_STATUS_LABELS[p.status]}`}
              </Link>
              {p.releaseDate && (
                <span className="text-foreground-muted"> · Releases {formatDateOnly(p.releaseDate)}</span>
              )}
            </li>
          ))}
        </ul>
      )}
      {showToggle && (
        <form action={toggleBookCandidate.bind(null, bookId, open?.id ?? null)}>
          <button
            type="submit"
            className="text-link underline"
            aria-label={
              open ? `Unflag ${title} as a preorder candidate` : `Flag ${title} as a preorder candidate`
            }
          >
            {open ? "Unflag as preorder candidate" : "Flag as preorder candidate"}
          </button>
        </form>
      )}
    </section>
  );
}
