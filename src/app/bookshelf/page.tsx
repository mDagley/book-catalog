import Link from "next/link";
import { prisma } from "@/lib/prisma";
import {
  BOOKS_PER_PAGE,
  DECOR_KIND_LABELS,
  DECOR_PIECES,
  getBookshelfDecor,
  layOutShelf,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  SHELF_FINISHES,
  SHELF_SHOW_OPTIONS,
  SHELF_SORT_OPTIONS,
  shelfHref,
  showWhere,
  sortShelfBooks,
  spineLabel,
  spineLook,
  spotFieldName,
  spotLabel,
  type DecorKind,
  type ShelfBook,
  type ShelfShow,
  type ShelfSort,
} from "@/lib/bookshelf";
import { clearDecor, saveDecor, shuffleDecor } from "@/lib/actions/bookshelf";
import { DecorArt } from "@/components/BookshelfDecorArt";
import { EmptyState } from "@/components/Kawaii";
import { SavedNotice } from "@/components/SavedNotice";
import { Button } from "@/components/ui/Button";

// The decoratable bookshelf (issue #107): every catalog book as a spine on a
// cozy shelf, with plants, candles and little treasures the owner can swap
// from the Decorate form below the shelf. Purely cosmetic: the shelf only
// reads books, and the decor is the one thing it saves.
export const dynamic = "force-dynamic";

const KINDS: DecorKind[] = ["plant", "candle", "treasure"];

function Spine({ book }: { book: ShelfBook }) {
  const look = spineLook(book);
  const label = spineLabel(book);
  return (
    <Link
      href={`/books/${book.id}`}
      aria-label={label}
      title={label}
      className={`spine spine-${look.tone} spine-${look.pattern}`}
      style={{ height: `${look.heightPercent}%`, width: look.width }}
    >
      {book.readStatus === "READING" && <span aria-hidden="true" className="spine-ribbon" />}
      <span aria-hidden="true" className="spine-title">
        {book.title}
      </span>
    </Link>
  );
}

// Show, sort and page ride along with every Decorate button, so saving
// brings the owner back to the same shelf.
function ViewFields({ show, sort, page }: { show: ShelfShow; sort: ShelfSort; page: number }) {
  return (
    <>
      <input type="hidden" name="show" value={show} />
      <input type="hidden" name="sort" value={sort} />
      <input type="hidden" name="page" value={page} />
    </>
  );
}

export default async function BookshelfPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; sort?: string; page?: string; saved?: string }>;
}) {
  const params = await searchParams;
  const show = parseShelfShow(params.show);
  const sort = parseShelfSort(params.sort);
  const requestedPage = parseShelfPage(params.page);

  const [rows, decor] = await Promise.all([
    prisma.book.findMany({
      where: showWhere(show),
      select: {
        id: true,
        title: true,
        author: true,
        readStatus: true,
        rating: true,
        seriesName: true,
        seriesPosition: true,
        createdAt: true,
      },
    }),
    getBookshelfDecor(),
  ]);
  const books = sortShelfBooks(rows, sort);
  const pageCount = Math.max(1, Math.ceil(books.length / BOOKS_PER_PAGE));
  const page = Math.min(requestedPage, pageCount);
  const pageBooks = books.slice((page - 1) * BOOKS_PER_PAGE, page * BOOKS_PER_PAGE);
  const items = layOutShelf(pageBooks, decor.spots);
  const showLabel = SHELF_SHOW_OPTIONS.find((o) => o.value === show)?.label ?? "All books";

  return (
    <main className="mx-auto w-full max-w-6xl min-w-0 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Bookshelf</h1>
        <Link href="/" className="text-sm text-link underline">
          Back to search
        </Link>
      </div>

      <SavedNotice code={params.saved} />

      <p className="mb-3 text-sm text-foreground-muted">
        Your catalog as spines on a cozy shelf. Press a spine to open that book. A pink ribbon marks a
        book you&apos;re reading now. Swap the plants, candles and treasures, or change the shelf&apos;s
        color, with <strong>Decorate the shelf</strong> below.
      </p>

      <form action="/bookshelf" method="get" className="mb-4 flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="font-bold text-foreground-strong">Show</span>
          <select name="show" defaultValue={show} className="rounded-xl border-2 border-perforation bg-surface px-2 py-1">
            {SHELF_SHOW_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold text-foreground-strong">Arrange by</span>
          <select name="sort" defaultValue={sort} className="rounded-xl border-2 border-perforation bg-surface px-2 py-1">
            {SHELF_SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="secondary">
          Show these books
        </Button>
      </form>

      {books.length === 0 ? (
        <EmptyState>
          {show === "all"
            ? "No books in your catalog yet, so the shelf is empty."
            : `No books to show for ${showLabel}.`}
        </EmptyState>
      ) : (
        <>
          <p className="mb-2 text-sm text-foreground">
            {showLabel}: {books.length} {books.length === 1 ? "book" : "books"}
            {pageCount > 1 && `, shelf ${page} of ${pageCount}`}.
          </p>
          <section aria-label="Bookshelf" className={`bookshelf bookshelf-${decor.finish}`}>
            <ul className="bookshelf-rows">
              {items.map((item) =>
                item.kind === "book" ? (
                  <li key={item.book.id} className="shelf-slot">
                    <Spine book={item.book} />
                  </li>
                ) : (
                  <li key={`decor-${item.spot}`} aria-hidden="true" title={item.piece.label} className="shelf-slot shelf-decor">
                    <DecorArt id={item.piece.id} />
                  </li>
                ),
              )}
            </ul>
          </section>
          {pageCount > 1 && (
            <nav aria-label="Shelves" className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
              {page > 1 ? (
                <Link href={shelfHref({ show, sort, page: page - 1 })} className="text-link underline">
                  Previous shelf
                </Link>
              ) : (
                <span />
              )}
              {page < pageCount && (
                <Link href={shelfHref({ show, sort, page: page + 1 })} className="text-link underline">
                  Next shelf
                </Link>
              )}
            </nav>
          )}
        </>
      )}

      <details className="paper-card mt-6 p-4">
        <summary className="cursor-pointer font-display text-lg font-semibold text-foreground-strong">
          Decorate the shelf
        </summary>

        <ul className="mt-3 grid grid-cols-3 gap-2 sm:grid-cols-6 lg:grid-cols-12" aria-label="Decor pieces">
          {DECOR_PIECES.map((piece) => (
            <li key={piece.id} className="flex flex-col items-center text-center text-xs text-foreground">
              <DecorArt id={piece.id} className="h-14 w-12" />
              {piece.label}
            </li>
          ))}
        </ul>

        {/* Keyed by the saved decor, so after Shuffle or Take all decor off
            the dropdowns show the new arrangement instead of keeping the
            old choices (and a later Save putting them back). */}
        <form key={`${decor.finish}:${decor.spots.join(",")}`} action={saveDecor} className="mt-4 space-y-4 text-sm">
          <ViewFields show={show} sort={sort} page={page} />
          <fieldset>
            <legend className="mb-1 font-bold text-foreground-strong">Shelf color</legend>
            <div className="flex flex-wrap gap-4">
              {SHELF_FINISHES.map((finish) => (
                <label key={finish.id} className="flex items-center gap-2">
                  <input type="radio" name="finish" value={finish.id} defaultChecked={decor.finish === finish.id} />
                  {finish.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 font-bold text-foreground-strong">Decor spots</legend>
            <p className="mb-2 text-foreground-muted">
              A spot sits before every tenth book on a shelf page. Pick a piece for each spot, or leave it
              empty. The same piece can go in more than one spot.
            </p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {decor.spots.map((pieceId, index) => (
                <label key={spotFieldName(index)} className="flex flex-col gap-1">
                  <span>{spotLabel(index)}</span>
                  <select
                    name={spotFieldName(index)}
                    defaultValue={pieceId}
                    className="rounded-xl border-2 border-perforation bg-surface px-2 py-1"
                  >
                    <option value="">Empty</option>
                    {KINDS.map((kind) => (
                      <optgroup key={kind} label={DECOR_KIND_LABELS[kind]}>
                        {DECOR_PIECES.filter((piece) => piece.kind === kind).map((piece) => (
                          <option key={piece.id} value={piece.id}>
                            {piece.label}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </label>
              ))}
            </div>
          </fieldset>
          <Button type="submit">Save decor</Button>
        </form>

        <div className="mt-4 flex flex-wrap gap-3">
          <form action={shuffleDecor}>
            <ViewFields show={show} sort={sort} page={page} />
            <Button type="submit" variant="secondary">
              Shuffle the decor
            </Button>
          </form>
          <form action={clearDecor}>
            <ViewFields show={show} sort={sort} page={page} />
            <Button type="submit" variant="secondary">
              Take all decor off
            </Button>
          </form>
        </div>
      </details>
    </main>
  );
}
