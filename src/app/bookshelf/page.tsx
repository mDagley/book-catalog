import type { CSSProperties } from "react";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import {
  BACKDROP_OPTIONS,
  BOOKS_PER_PAGE,
  bookendGroupParts,
  bookShape,
  coverTitleSize,
  flatTitleLines,
  formatWhere,
  DENSITY_OPTIONS,
  getBookshelfDecor,
  layOutShelf,
  fillerDecor,
  sectionOfBooks,
  decorLookOf,
  seriesMark,
  shelfSeriesSizes,
  parseShelfPage,
  plaqueMaxWidthCss,
  SHELF_FINISHES,
  SHELF_FORMAT_OPTIONS,
  SHELF_SHOW_OPTIONS,
  SHELF_SORT_OPTIONS,
  shelfHref,
  shelfBookHref,
  shelfItemKey,
  shelfSlots,
  shelfUnits,
  shelfViewLabel,
  showWhere,
  sortShelfBooks,
  spineLabel,
  spineLook,
  withShelfCovers,
  type ShelfBook,
  type ShelfFormat,
  type ShelfItem,
  type ShelfPlaque,
  type ShelfShow,
  type ShelfSort,
} from "@/lib/bookshelf";
import { ensureBookCategories } from "@/lib/categories";
import { listDecorAssets, shelfDecorPool } from "@/lib/decorAssets";
import { resolveListingCover } from "@/lib/listingCover";
import {
  clearDecor,
  clearShelfDefault,
  saveDecor,
  saveShelfDefault,
  shuffleDecor,
} from "@/lib/actions/bookshelf";
import { getShelfDefaultView, resolveShelfView, shelfDefaultViewLabel } from "@/lib/shelfDefaultView";
import { DecorPicture } from "@/components/BookshelfDecorArt";
import { EmptyState } from "@/components/Kawaii";
import { SavedNotice } from "@/components/SavedNotice";
import { ShelfPicture } from "@/components/ShelfPicture";
import { ShelfPlaqueFit } from "@/components/ShelfPlaqueFit";
import { Button } from "@/components/ui/Button";

// The decoratable bookshelf (issue #107 and its follow-up): every catalog
// book on a cozy shelf, in sections with label plaques, a few lying flat in
// little stacks, with built-in and the owner's own decor scattered between
// them. The look is set in the Decorate panel below the shelf and the
// pieces in the decor collection (/bookshelf/decor). Purely cosmetic: the
// shelf only reads books.
export const dynamic = "force-dynamic";

function coverSrc(path: string): string {
  return `/api/covers/${encodeURIComponent(path)}`;
}

// One book on the shelf (issue #140), or one print copy of it: a book you
// own twice stands twice (issue #166). Standing, it shows its spine, as on a
// real shelf: its spine photo when it has one, or else a spine colored from
// its cover picture (or its own tone) with its whole title written along
// it. About one book in twelve with a cover picture stands face out as a
// display copy instead, showing its cover. Lying flat in a stack it shows
// its spine on its side the same way.
function Spine({ book, flat = false, spineOut = false }: { book: ShelfBook; flat?: boolean; spineOut?: boolean }) {
  const look = spineLook(book);
  const shape = bookShape(book, spineOut);
  const label = spineLabel(book);
  const cover = book.coverImagePath ? coverSrc(book.coverImagePath) : null;
  const photo = book.spineImagePath ? coverSrc(book.spineImagePath) : null;
  const ribbon = book.readStatus === "READING" ? <span aria-hidden="true" className="spine-ribbon" /> : null;
  // The book's height as a share of the row, so books shrink with the row on
  // a phone, and its width as a share of its height. The CSS works out each
  // size from them.
  const size = {
    "--book-h": `calc(var(--shelf-cover) * ${look.heightPercent / 100})`,
    "--book-w": `calc(var(--book-h) * ${shape.widthRatio.toFixed(4)})`,
  } as CSSProperties;
  const color = photo || cover ? "" : ` spine-${look.pattern}`;
  // A spine colored from its cover: the cover blurred into a wash.
  const tint = cover && !photo ? <ShelfPicture key={cover} src={cover} className="spine-tint-img" /> : null;

  if (flat) {
    return (
      <Link
        href={shelfBookHref(book)}
        aria-label={label}
        title={label}
        className={`spine spine-flat spine-${look.tone}${color}`}
        style={
          {
            ...size,
            "--flat-t": `calc(var(--book-h) * ${shape.flatThickness.toFixed(4)})`,
            "--flat-lines": flatTitleLines(book),
          } as CSSProperties
        }
      >
        <span aria-hidden="true" className={photo ? "spine-face spine-face-photo" : "spine-face"}>
          {tint}
          <span className="spine-title">{book.title}</span>
          {photo && <ShelfPicture key={photo} src={photo} className="spine-flat-photo" />}
        </span>
        {ribbon}
      </Link>
    );
  }

  if (shape.stance === "spine") {
    return (
      <Link
        href={shelfBookHref(book)}
        aria-label={label}
        title={label}
        className={`shelf-book shelf-spine spine-${look.tone}${color}`}
        style={size}
      >
        <span aria-hidden="true" className="shelf-book-face">
          {tint}
          <span className={`shelf-spine-title shelf-spine-title-${shape.titleSize}`}>{book.title}</span>
          {photo && <ShelfPicture key={photo} src={photo} className="shelf-spine-photo" />}
        </span>
        {ribbon}
      </Link>
    );
  }

  return (
    <Link href={shelfBookHref(book)} aria-label={label} title={label} className="shelf-book shelf-face-out" style={size}>
      {/* The plain cover waits behind the cover picture in case it can't be
          loaded. The picture is fitted whole into the book's box over a
          blurred wash of itself, so a cover of any shape shows uncut and
          nothing moves when it loads. The face clips the wash; the reading
          ribbon stays outside it so it can peek out. */}
      <span aria-hidden="true" className="shelf-book-face">
        <span className={`shelf-book-plain spine-${look.tone} spine-${look.pattern}`}>
          <span className={`shelf-book-title shelf-book-title-${coverTitleSize(book.title)}`}>{book.title}</span>
          {book.author && <span className="shelf-book-author">{book.author}</span>}
        </span>
        {cover && <ShelfPicture key={cover} src={cover} className="shelf-book-art" wash />}
      </span>
      {ribbon}
    </Link>
  );
}

// Show, format, sort and page ride along with every Decorate button, so
// saving brings the owner back to the same shelf.
function ViewFields({
  show,
  format,
  sort,
  page,
}: {
  show: ShelfShow;
  format: ShelfFormat;
  sort: ShelfSort;
  page: number;
}) {
  return (
    <>
      <input type="hidden" name="show" value={show} />
      <input type="hidden" name="format" value={format} />
      <input type="hidden" name="sort" value={sort} />
      <input type="hidden" name="page" value={page} />
    </>
  );
}

// A section's label: a little plaque hanging on the front edge of the
// board under the section's first thing (issue #130), not a thing standing
// on the shelf.
function Plaque({ label }: { label: ShelfPlaque }) {
  return (
    <span className="shelf-plaque" title={label.name} style={{ maxWidth: plaqueMaxWidthCss(label.maxWidth) }}>
      <span className="sr-only">Section: </span>
      {label.name}
    </span>
  );
}

// One thing on the shelf: a standing book, a flat stack or a piece of
// decor, with its section's plaque when it comes first.
// The data attributes tell the browser which books and sections stand on
// each row and which piece each decor slot shows, so it can fill a gap
// that wrapping leaves with a spare piece that suits the row.
function ShelfItemView({
  item,
  label,
  sectionOf,
  eager = false,
}: {
  item: ShelfItem<ShelfBook>;
  label?: ShelfPlaque;
  sectionOf?: ReadonlyMap<string, number>;
  eager?: boolean;
}) {
  const plaque = label ? <Plaque label={label} /> : null;
  const labeled = label ? " shelf-labeled" : "";
  switch (item.kind) {
    case "book":
      return (
        <li
          role="listitem"
          className={`shelf-slot${labeled}`}
          data-book-id={item.book.id}
          data-section={sectionOf?.get(item.book.id)}
          data-series-first={seriesMark(item.book)}
          data-series-last={seriesMark(item.book)}
        >
          <Spine book={item.book} spineOut={item.run !== undefined} />
          {plaque}
        </li>
      );
    case "stack":
      return (
        <li
          role="listitem"
          className={`shelf-slot shelf-stack${labeled}`}
          data-section={item.books[0] ? sectionOf?.get(item.books[0].id) : undefined}
          data-series-first={item.books[0] ? seriesMark(item.books[0]) : undefined}
          data-series-last={item.books.length > 0 ? seriesMark(item.books[item.books.length - 1]) : undefined}
        >
          <ul aria-label="Books lying flat" className="shelf-stack-books">
            {item.books.map((book) => (
              <li key={book.id} data-book-id={book.id}>
                <Spine book={book} flat />
              </li>
            ))}
          </ul>
          {plaque}
        </li>
      );
    case "label":
      return null;
    case "decor":
      // Decor is hidden from screen readers, but a plaque on it still
      // names the section, so the slot is only hidden when it has none.
      return (
        <li
          key={item.key}
          aria-hidden={label ? undefined : "true"}
          role={label ? "listitem" : undefined}
          title={item.decor.label}
          className={`shelf-slot shelf-decor${item.bookend ? ` shelf-bookend shelf-bookend-${item.bookend}` : ""}${labeled}`}
          data-decor-look={decorLookOf(item.decor)}
          data-run={item.bookend ? item.run : undefined}
        >
          <span aria-hidden="true" className="shelf-decor-art">
            <DecorPicture decor={item.decor} eager={eager} />
          </span>
          {plaque}
        </li>
      );
  }
}

const coverSelect = {
  where: { coverImagePath: { not: null } },
  select: { coverImagePath: true },
  orderBy: { createdAt: "asc" },
  take: 1,
} as const;

export default async function BookshelfPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; format?: string; sort?: string; page?: string; saved?: string }>;
}) {
  const params = await searchParams;
  // The view the bookshelf opens on is the owner's saved default (Set as
  // default), or the built-in one. A filter named in the address wins over
  // it, so links and the Show these books button work as before.
  const defaultView = await getShelfDefaultView();
  const { show, format, sort } = resolveShelfView(params, defaultView.view);
  const base = defaultView.view;
  const requestedPage = parseShelfPage(params.page);
  // Works out every book's category the first time (or after the rules
  // change); a single small read otherwise. Every arrangement needs them:
  // decor tagged with a category, or tied to one ("Goes with"), finds its
  // books by them.
  await ensureBookCategories();
  const [decor, assets] = await Promise.all([getBookshelfDecor(), listDecorAssets()]);
  const pool = shelfDecorPool(decor, assets);

  const [rows] = await Promise.all([
    prisma.book.findMany({
      where: { AND: [showWhere(show), formatWhere(format)] },
      select: {
        id: true,
        title: true,
        author: true,
        readStatus: true,
        rating: true,
        seriesName: true,
        seriesPosition: true,
        genre: true,
        themes: true,
        category: true,
        subcategory: true,
        createdAt: true,
        spineImagePath: true,
        spineAspect: true,
        // Every print copy stands as its own spine (issue #166).
        copies: {
          select: {
            id: true,
            format: true,
            edition: true,
            spineImagePath: true,
            spineAspect: true,
            coverImagePath: true,
            createdAt: true,
          },
        },
      },
    }),
  ]);
  const books = sortShelfBooks(
    shelfSlots(
      rows.map(({ copies, ...book }) => ({ ...book, printCopies: copies })),
      format,
    ),
    sort,
  );
  const bookCount = rows.length;
  const pageCount = Math.max(1, Math.ceil(books.length / BOOKS_PER_PAGE));
  const page = Math.min(requestedPage, pageCount);
  // Cover pictures only for the books on this page: a copy's own cover, or
  // else the book's, the first of each kind of copy, picked the way
  // listings pick a book's cover (print, then ebook, then audiobook).
  const shownBooks = books.slice((page - 1) * BOOKS_PER_PAGE, page * BOOKS_PER_PAGE);
  const coverRows = await prisma.book.findMany({
    where: { id: { in: [...new Set(shownBooks.map((book) => book.bookId ?? book.id))] } },
    select: { id: true, copies: coverSelect, ebookCopies: coverSelect, audiobookCopies: coverSelect },
  });
  const covers = new Map(coverRows.map((row) => [row.id, resolveListingCover(row)]));
  const pageBooks = withShelfCovers(shownBooks, covers);
  const items = layOutShelf(pageBooks, pool, {
    sort,
    seed: decor.seed,
    page,
    density: decor.density,
    labels: decor.labels,
    stacks: decor.stacks,
    seriesSizes: shelfSeriesSizes(books),
  });
  const sectionOf = sectionOfBooks(pageBooks, sort);
  const fillers = fillerDecor(pageBooks, pool, items, { sort, density: decor.density });
  const viewLabel = shelfViewLabel(show, format);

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
        Your catalog on a cozy shelf, in sections with a little plaque for each. Books stand spine out,
        colored from their covers with the title along the spine, and now and then one faces out to
        show its cover. Add photos of your real spines in{" "}
        <Link href="/bookshelf/spines" className="text-link underline">
          spine photos
        </Link>
        . A book you own in more than one print copy stands once for each copy. Give a copy an
        Edition (like Leatherbound or UK) on the book&apos;s edit page, and a series you own in two
        editions stands as two runs, one for each edition. Press a book to open it. A pink ribbon marks a book you&apos;re reading now. Change the
        shelf&apos;s finish, backdrop and how much decor with <strong>Decorate the shelf</strong> below,
        and add your own decor pictures in your{" "}
        <Link href="/bookshelf/decor" className="text-link underline">
          decor collection
        </Link>
        .
      </p>

      <form action="/bookshelf" method="get" className="mb-2 flex flex-wrap items-end gap-3 text-sm">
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
          <span className="font-bold text-foreground-strong">Format</span>
          <select
            name="format"
            defaultValue={format}
            className="rounded-xl border-2 border-perforation bg-surface px-2 py-1"
          >
            {SHELF_FORMAT_OPTIONS.map((option) => (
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
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="secondary">
            Show these books
          </Button>
          {/* Saves the three choices above as they are set now, without
              pressing Show these books first. */}
          <Button type="submit" variant="secondary" formAction={saveShelfDefault}>
            Set as default
          </Button>
        </div>
      </form>

      <div className="mb-4 flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-foreground-muted">
        {defaultView.saved ? (
          <>
            <span>
              The bookshelf opens on your default: {shelfDefaultViewLabel(defaultView.view)}.
            </span>
            <form action={clearShelfDefault}>
              <input type="hidden" name="show" value={show} />
              <input type="hidden" name="format" value={format} />
              <input type="hidden" name="sort" value={sort} />
              <input type="hidden" name="page" value={page} />
              <button type="submit" className="text-link underline">
                Go back to the built-in view
              </button>
            </form>
          </>
        ) : (
          <span>
            Set as default saves these choices, so the bookshelf opens on them on your phone and computer.
          </span>
        )}
      </div>

      {books.length === 0 ? (
        <EmptyState>
          {show === "all" && format === "any"
            ? "No books in your catalog yet, so the shelf is empty."
            : `No books to show for ${viewLabel}.`}
        </EmptyState>
      ) : (
        <>
          <p className="mb-2 text-sm text-foreground">
            {viewLabel}: {bookCount} {bookCount === 1 ? "book" : "books"}
            {books.length !== bookCount && `, ${books.length} spines (one for each print copy)`}
            {pageCount > 1 && `, shelf ${page} of ${pageCount}`}.
          </p>
          <div className={`shelf-backdrop shelf-backdrop-${decor.backdrop}`}>
            <section aria-label="Bookshelf" className={`bookshelf bookshelf-${decor.finish}`}>
              <ul className="bookshelf-rows">
                {shelfUnits(items).map((unit) =>
                  unit.kind === "bookend-group" ? (
                    // A run held up by bookends stays together on one
                    // row, and each bookend is held to the book beside it
                    // even where a narrow shelf lets the run wrap. role
                    // none keeps the shelf one flat list for screen readers.
                    <li key={unit.key} role="none" className="shelf-bookend-group">
                      <ul role="none">
                        {bookendGroupParts(unit.items).map((part) => {
                          const views = part.items.map((item) => (
                            <ShelfItemView
                              key={shelfItemKey(item)}
                              item={item}
                              label={item === unit.items[0] ? unit.label : undefined}
                              sectionOf={sectionOf}
                            />
                          ));
                          return part.hold ? (
                            <li
                              key={`hold-${shelfItemKey(part.items[0])}`}
                              role="none"
                              className={`shelf-bookend-hold shelf-bookend-hold-${part.hold}`}
                            >
                              <ul role="none">{views}</ul>
                            </li>
                          ) : (
                            views
                          );
                        })}
                      </ul>
                    </li>
                  ) : (
                    <ShelfItemView
                      key={shelfItemKey(unit.item)}
                      item={unit.item}
                      label={unit.label}
                      sectionOf={sectionOf}
                    />
                  ),
                )}
              </ul>
              {fillers.length > 0 && (
                // Spare pieces, out of sight: the browser measures them and
                // copies one into a gap that wrapping leaves on a row.
                <ul aria-hidden="true" className="bookshelf-rows shelf-fillers">
                  {fillers.map((filler, index) => (
                    <li
                      key={filler.decor.id}
                      role="none"
                      data-filler-index={index}
                      data-filler-look={filler.look}
                      data-filler-sections={JSON.stringify(filler.sections)}
                      data-filler-general={filler.general ? "true" : "false"}
                      data-filler-books={filler.books ? JSON.stringify(filler.books) : undefined}
                    >
                      <ul role="none">
                        <ShelfItemView item={{ kind: "decor", key: `filler-${index}`, decor: filler.decor }} eager />
                      </ul>
                    </li>
                  ))}
                </ul>
              )}
              <ShelfPlaqueFit />
            </section>
          </div>
          {pageCount > 1 && (
            <nav aria-label="Shelves" className="mt-3 flex flex-wrap justify-between gap-2 text-sm">
              {page > 1 ? (
                <Link href={shelfHref({ show, format, sort, page: page - 1, base })} className="text-link underline">
                  Previous shelf
                </Link>
              ) : (
                <span />
              )}
              {page < pageCount && (
                <Link href={shelfHref({ show, format, sort, page: page + 1, base })} className="text-link underline">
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

        <p className="mt-3 text-sm text-foreground">
          {pool.length === 0
            ? "No decor pieces are on the shelf right now. "
            : `${pool.length} decor ${pool.length === 1 ? "piece is" : "pieces are"} on the shelf${
                assets.some((asset) => asset.onShelf) ? ", including your own" : ""
              }. `}
          Decor is scattered between the books, and a piece tagged with a theme (like fantasy or
          cozy) goes to the sections whose books carry that genre or theme. Bookends (pieces tagged
          bookend) hold up a short run of books at the start of a section instead: name them with left or right, like
          &quot;Hand bookend left&quot; and &quot;Hand bookend right&quot;, and they stand as a pair. Add your own pictures,
          or pick which pieces are on the shelf, in your{" "}
          <Link href="/bookshelf/decor" className="text-link underline">
            decor collection
          </Link>
          .
        </p>

        {/* Keyed by the saved look, so after Shuffle or Take all decor off
            the form shows what was saved instead of keeping old choices. */}
        <form
          key={`${decor.finish}:${decor.backdrop}:${decor.density}:${decor.labels}:${decor.stacks}`}
          action={saveDecor}
          className="mt-4 space-y-4 text-sm"
        >
          <ViewFields show={show} format={format} sort={sort} page={page} />
          <fieldset>
            <legend className="mb-1 font-bold text-foreground-strong">Shelf finish</legend>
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
            <legend className="mb-1 font-bold text-foreground-strong">Backdrop</legend>
            <div className="flex flex-wrap gap-4">
              {BACKDROP_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="backdrop"
                    value={option.value}
                    defaultChecked={decor.backdrop === option.value}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset>
            <legend className="mb-1 font-bold text-foreground-strong">How much decor</legend>
            <div className="flex flex-wrap gap-4">
              {DENSITY_OPTIONS.map((option) => (
                <label key={option.value} className="flex items-center gap-2">
                  <input
                    type="radio"
                    name="density"
                    value={option.value}
                    defaultChecked={decor.density === option.value}
                  />
                  {option.label}
                </label>
              ))}
            </div>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1 font-bold text-foreground-strong">Books and plaques</legend>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="labels" defaultChecked={decor.labels} />
              A small label plaque on the shelf&apos;s front edge under each section (each series or author with
              3 or more books when arranged by author, each category, top-level genre, letter or month otherwise)
            </label>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="stacks" defaultChecked={decor.stacks} />
              Lay a few books flat in a small stack in sections of 5 or more books
            </label>
          </fieldset>
          <Button type="submit">Save the look</Button>
        </form>

        <div className="mt-4 flex flex-wrap gap-3">
          <form action={shuffleDecor}>
            <ViewFields show={show} format={format} sort={sort} page={page} />
            <Button type="submit" variant="secondary">
              Shuffle the decor
            </Button>
          </form>
          <form action={clearDecor}>
            <ViewFields show={show} format={format} sort={sort} page={page} />
            <Button type="submit" variant="secondary">
              Take all decor off
            </Button>
          </form>
        </div>
      </details>
    </main>
  );
}
