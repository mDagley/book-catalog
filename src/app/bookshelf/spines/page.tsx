import Link from "next/link";
import { removeSpinePhoto } from "@/lib/actions/bookshelf";
import { listSpineBooks, MAX_SPINE_BYTES, MAX_SPINE_FILES } from "@/lib/spineImages";
import { parseSpinesNotice } from "@/lib/spinesPage";
import { EmptyState } from "@/components/Kawaii";
import { Button } from "@/components/ui/Button";

// Spine photos (issue #140): photos of books' real spines, uploaded in a
// batch, each named with its book's id from the spines list, and drawn on
// /bookshelf in place of the colored spine.
export const dynamic = "force-dynamic";

export default async function SpinePhotosPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const notice = parseSpinesNotice(params);
  const books = await listSpineBooks();

  return (
    <main className="mx-auto w-full max-w-3xl min-w-0 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Spine photos</h1>
        <Link href="/bookshelf" className="text-sm text-link underline">
          Back to the bookshelf
        </Link>
      </div>

      <p className="mb-4 text-sm text-foreground-muted">
        A book with a photo of its real spine shows that photo on the bookshelf. Books without one show
        a spine colored from their cover, with the title written along it. A book you own in more than
        one print copy stands once for each copy, and each copy after the first can have its own spine
        photo, so a leatherbound copy doesn&apos;t show the paperback&apos;s spine.
      </p>

      {notice && (
        <div role="status" className="mb-4 text-sm text-foreground-strong">
          <p>
            {notice.tooBig
              ? "That upload was too big to read, so nothing was added. Send fewer photos at a time (10 MB in all)."
              : `Added ${notice.added} spine ${notice.added === 1 ? "photo" : "photos"}${
                  notice.skipped > 0 ? `, skipped ${notice.skipped}` : ""
                }.`}
          </p>
          {notice.why.length > 0 && (
            <ul className="mt-1 list-disc pl-5 text-foreground-muted">
              {notice.why.map((line, i) => (
                <li key={i}>{line}</li>
              ))}
            </ul>
          )}
        </div>
      )}
      {(Array.isArray(params.removed) ? params.removed[0] : params.removed) === "1" && (
        <p role="status" className="mb-4 text-sm text-foreground-strong">
          Done. That book shows its colored spine again.
        </p>
      )}

      <section aria-labelledby="add-spines" className="paper-card mb-6 p-4 text-sm">
        <h2 id="add-spines" className="mb-2 font-display text-lg font-semibold text-foreground-strong">
          Add spine photos
        </h2>
        <ol className="mb-3 list-decimal space-y-1 pl-5 text-foreground-muted">
          <li>
            <a href="/bookshelf/spines/list" download className="text-link underline">
              Download the spines list
            </a>
            : every book&apos;s id, title and author, and whether it has a spine photo yet. A book you
            own in more than one print copy has a row for each further copy too, with that copy&apos;s own
            id and which copy it is (its edition and format) under &quot;copy&quot;. A photo named with
            the book&apos;s id is for its first copy.
          </li>
          <li>
            Crop each photo to one book&apos;s spine, standing up. A spine photographed lying down (wider
            than tall, title reading left to right) is turned upright for you.
          </li>
          <li>
            Name each photo with its book&apos;s id from the list, like <strong>cmabc123.jpg</strong>.
            Anything after the id and a space, dash, underscore or dot is ignored, so{" "}
            <strong>cmabc123 Kindred.jpg</strong> works too.
          </li>
          <li>
            Upload them below: JPEG, PNG or WebP, up to {MAX_SPINE_FILES} at a time,{" "}
            {Math.round(MAX_SPINE_BYTES / (1024 * 1024))} MB each and 10 MB in all. A new photo for a
            book replaces its old one.
          </li>
        </ol>
        <form action="/api/spines" method="post" encType="multipart/form-data" className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-bold text-foreground-strong">Spine photos</span>
            <input type="file" name="pictures" multiple required accept="image/png,image/jpeg,image/webp" />
          </label>
          <div>
            <Button type="submit">Add spine photos</Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="have-spines">
        <h2
          id="have-spines"
          className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong"
        >
          Spine photos ({books.length.toLocaleString()})
        </h2>
        {books.length === 0 ? (
          <EmptyState>No spine photos yet.</EmptyState>
        ) : (
          <ul className="flex flex-wrap gap-3">
            {books.map((book) => (
              <li key={book.copyId ?? book.id} className="paper-card flex w-36 flex-col items-center gap-2 p-2 text-center text-xs">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={`/api/covers/${encodeURIComponent(book.spineImagePath)}`}
                  alt={`Spine of ${book.title}${book.copyLabel ? ` (${book.copyLabel})` : ""}`}
                  loading="lazy"
                  className="h-32 w-auto max-w-full object-contain"
                />
                <Link
                  href={book.copyId ? `/books/${book.bookId}/edit#copy-${book.copyId}` : `/books/${book.bookId}`}
                  className="text-link underline"
                >
                  {book.title}
                </Link>
                {book.copyLabel && <span className="text-foreground-muted">{book.copyLabel}</span>}
                {book.author && <span className="text-foreground-muted">{book.author}</span>}
                <form action={removeSpinePhoto}>
                  <input type="hidden" name="bookId" value={book.bookId} />
                  {book.copyId && <input type="hidden" name="copyId" value={book.copyId} />}
                  <Button type="submit" variant="secondary">
                    Remove
                  </Button>
                </form>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
