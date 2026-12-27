import Link from "next/link";
import { IsbnImportForm } from "@/components/IsbnImportForm";
import { TicketCard } from "@/components/ui/TicketCard";
import { Button } from "@/components/ui/Button";
import { importIsbns } from "@/lib/actions/coverBackfill";
import { moveBookIsbnToCopyAction } from "@/lib/actions/copyIsbns";
import { loadCopyIsbnBooks, PRINT_FORMAT_NAMES, reviewReasons } from "@/lib/copyIsbns";
import { ISBN_REVIEW_LABELS } from "@/lib/isbnReview";

export const dynamic = "force-dynamic";

// Books listed here at most; the review download always has every one.
const SHOWN_LIMIT = 300;

function isbnList(copies: { isbn: string | null }[]): string {
  return Array.from(new Set(copies.flatMap((c) => (c.isbn ? [c.isbn] : [])))).join(", ");
}

// Copy ISBNs (issue #137): each copy carries its own format's ISBN. This
// page lists the books whose ISBNs need a look (worked out whenever ISBNs
// change, see src/lib/isbnReview.ts), offers the print copies as a
// spreadsheet, and takes corrected ISBNs back.
export default async function CopyIsbnsPage({
  searchParams,
}: {
  searchParams: Promise<{ moved?: string | string[]; error?: string | string[] }>;
}) {
  const { moved, error } = await searchParams;
  const books = await loadCopyIsbnBooks("review");
  const shown = books.slice(0, SHOWN_LIMIT);
  const errorText = typeof error === "string" ? error : null;

  return (
    <main className="mx-auto max-w-3xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Copy ISBNs</h1>
      <p className="mb-4 text-sm text-foreground-muted">
        Each copy keeps the ISBN of its own format: the print copy the one printed on the book, the
        ebook and audiobook the ones Audiobookshelf has for them. A book-level ISBN from before is
        kept as it is, and is never used as a print copy&apos;s ISBN when it belongs to the ebook or
        audiobook.
      </p>

      {moved === "1" && (
        <p role="status" className="mb-4 text-sm text-foreground-strong">
          Done. The ISBN is on that copy now.
        </p>
      )}
      {errorText && (
        <p role="alert" className="mb-4 text-sm text-danger">
          {errorText}
        </p>
      )}

      <TicketCard as="div" className="mb-6 p-3 text-sm">
        <h2 className="font-semibold text-foreground-strong">Correct ISBNs from a spreadsheet</h2>
        <ul className="mt-1 list-disc space-y-1 pl-5">
          <li>
            <a href="/isbns/review" download className="text-link underline">
              Download the print copies of the books listed below
            </a>
          </li>
          <li>
            <a href="/isbns/print" download className="text-link underline">
              Download every print copy
            </a>
            , to check each one against the book on the shelf
          </li>
        </ul>
        <p className="mt-2 text-foreground-muted">
          One row per print copy. Put the copy&apos;s own ISBN in the isbn column (format it as text
          first so every digit stays), then paste or upload the file below. Only the id and isbn
          columns are read. A blank cell changes nothing. An ISBN that is another book&apos;s, or this
          book&apos;s ebook or audiobook ISBN, is refused. Ebook and audiobook ISBNs come from
          Audiobookshelf, so they&apos;re corrected there.
        </p>
      </TicketCard>

      <section className="mb-8">
        <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
          Books to look at ({books.length.toLocaleString()})
        </h2>
        {books.length === 0 ? (
          <p className="text-sm text-foreground-muted">None. Every ISBN is on the copy it belongs to.</p>
        ) : (
          <ul className="space-y-3 text-sm">
            {shown.map((book) => {
              const reasons = reviewReasons(book);
              const canMove =
                reasons.includes("unplaced") &&
                book.isbn !== null &&
                ![...book.ebookCopies, ...book.audiobookCopies].some((c) => c.isbn === book.isbn);
              return (
                <li key={book.id} id={`book-${book.id}`}>
                  <TicketCard as="div" className="p-3">
                    <Link href={`/books/${book.id}`} className="font-semibold text-link underline">
                      {book.title}
                    </Link>
                    {book.author && <span className="text-foreground-muted"> by {book.author}</span>}
                    <ul className="mt-1 list-disc pl-5 text-foreground-muted">
                      {reasons.map((reason) => (
                        <li key={reason}>{ISBN_REVIEW_LABELS[reason]}</li>
                      ))}
                    </ul>
                    <dl className="mt-2 grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 font-mono text-xs">
                      {book.isbn && (
                        <>
                          <dt>Book-level</dt>
                          <dd>{book.isbn}</dd>
                        </>
                      )}
                      {book.ebookCopies.length > 0 && (
                        <>
                          <dt>Ebook</dt>
                          <dd>{isbnList(book.ebookCopies) || "no ISBN"}</dd>
                        </>
                      )}
                      {book.audiobookCopies.length > 0 && (
                        <>
                          <dt>Audiobook</dt>
                          <dd>{isbnList(book.audiobookCopies) || "no ISBN"}</dd>
                        </>
                      )}
                      {book.copies.map((copy) => (
                        <div key={copy.id} className="contents">
                          <dt>{PRINT_FORMAT_NAMES[copy.format] ?? copy.format}</dt>
                          <dd className="flex flex-wrap items-center gap-2">
                            <span>{copy.isbn || "no ISBN"}</span>
                            {canMove && !copy.isbn && (
                              <form action={moveBookIsbnToCopyAction}>
                                <input type="hidden" name="bookId" value={book.id} />
                                <input type="hidden" name="copyId" value={copy.id} />
                                <Button type="submit" variant="secondary" className="!px-2 !py-1 font-sans">
                                  Put the book-level ISBN here
                                </Button>
                              </form>
                            )}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </TicketCard>
                </li>
              );
            })}
            {books.length > shown.length && (
              <li className="text-foreground-muted">
                {(books.length - shown.length).toLocaleString()} more are in the download.
              </li>
            )}
          </ul>
        )}
      </section>

      <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
        Upload corrected ISBNs
      </h2>
      <IsbnImportForm
        action={importIsbns}
        fixedList="catalog"
        defaultOnlyEmpty={false}
        back={{ href: "/books", label: "Back to the catalog" }}
      />
    </main>
  );
}
