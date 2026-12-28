import Link from "next/link";
import { bookendSide, decorTies, getBookshelfDecor, unmatchedTies } from "@/lib/bookshelf";
import { ensureBookCategories } from "@/lib/categories";
import { CATEGORIES } from "@/lib/categoryRules";
import { prisma } from "@/lib/prisma";
import {
  browseDecor,
  collectionEntries,
  decorCollectionHref,
  decorTagCounts,
  listDecorAssets,
  MAX_DECOR_FILES,
  DECOR_SIZES,
  DEFAULT_DECOR_SIZE,
  MAX_DECOR_LABEL,
  MAX_DECOR_TAGS,
  parseDecorSort,
  splitDecorTags,
  parseDecorSource,
  type CollectionEntry,
  type DecorSort,
  type DecorSource,
} from "@/lib/decorAssets";
import {
  deleteDecorAsset,
  setAllOnShelf,
  setBuiltInOnShelf,
  updateDecorAsset,
} from "@/lib/actions/bookshelf";
import { DecorPicture } from "@/components/BookshelfDecorArt";
import { EmptyState } from "@/components/Kawaii";
import { SavedNotice } from "@/components/SavedNotice";
import { Button } from "@/components/ui/Button";

// The bookshelf's decor collection (issue #107 follow-up): every decor piece,
// built-in and the owner's own, to browse by tag, put on or take off the
// shelf, and for the owner's own pieces, rename, retag or delete. New
// pictures come in through the upload form, which posts to /api/decor.
export const dynamic = "force-dynamic";

const SOURCE_OPTIONS: { value: DecorSource; label: string }[] = [
  { value: "all", label: "All decor" },
  { value: "mine", label: "My own pictures" },
  { value: "builtin", label: "Built-in drawings" },
];

const SORT_OPTIONS: { value: DecorSort; label: string }[] = [
  { value: "name", label: "Name" },
  { value: "newest", label: "Newest added first" },
];

const inputClass = "rounded-xl border-2 border-perforation bg-surface px-2 py-1";
// The Edit form's fields fill the card, never wider than it.
const editInputClass = `${inputClass} w-full min-w-0`;

function ViewFields({ tag, source, sort }: { tag: string; source: DecorSource; sort: DecorSort }) {
  return (
    <>
      <input type="hidden" name="tag" value={tag} />
      <input type="hidden" name="source" value={source} />
      <input type="hidden" name="decorSort" value={sort} />
    </>
  );
}

const TIE_NAMES = { category: "category", author: "author", series: "series", book: "book" } as const;

function DecorCard({
  entry,
  view,
  unmatched,
}: {
  entry: CollectionEntry;
  view: { tag: string; source: DecorSource; sort: DecorSort };
  // Ties that match no book in the catalog.
  unmatched: readonly string[];
}) {
  const { decor } = entry;
  const { plain, ties } = splitDecorTags(decor.tags);
  const goesWith = (Object.keys(ties) as (keyof typeof ties)[]).flatMap((kind) =>
    ties[kind].map((value) => `${value} (${TIE_NAMES[kind]})`),
  );
  return (
    // A card with its Edit open spans the whole row, so on a phone the form
    // gets the full width instead of half of it.
    <li className="paper-card flex min-w-0 flex-col gap-2 p-3 text-sm has-[details[open]]:col-span-full">
      <div className="flex h-28 items-end justify-center">
        <DecorPicture decor={decor} className="decor-card-picture" />
      </div>
      <p className="font-bold text-foreground-strong">{decor.label}</p>
      <p className="text-xs text-foreground-muted">
        {entry.source === "mine" ? "Your picture" : "Built-in drawing"}.{" "}
        {entry.onShelf ? "On the shelf." : "Off the shelf."}
        {entry.source === "mine" && decor.size ? ` Size: ${decor.size}.` : ""}
        {bookendNote(decor)}
      </p>
      {goesWith.length > 0 && (
        <p className="text-xs text-foreground">
          <span className="font-bold">Goes with:</span> {goesWith.join(", ")}. It stands only beside
          these books.
          {unmatched.length > 0 && (
            <span className="block text-foreground-muted">
              No book in your catalog matches {unmatched.join(", ")}, so check the spelling.
            </span>
          )}
        </p>
      )}
      {plain.length > 0 ? (
        <ul aria-label={`Tags for ${decor.label}`} className="flex flex-wrap gap-1">
          {plain.map((tag) => (
            <li key={tag}>
              <Link
                href={decorCollectionHref({ ...view, tag })}
                className="rounded-full bg-surface-tint px-2 py-0.5 text-xs text-link underline"
              >
                {tag}
              </Link>
            </li>
          ))}
        </ul>
      ) : goesWith.length > 0 ? null : (
        <p className="text-xs text-foreground-muted">No tags, so it suits any section.</p>
      )}

      {entry.source === "builtin" ? (
        <form action={setBuiltInOnShelf} className="mt-auto">
          <ViewFields {...view} />
          <input type="hidden" name="piece" value={entry.ref} />
          {!entry.onShelf && <input type="hidden" name="onShelf" value="on" />}
          <Button type="submit" variant="secondary">
            {entry.onShelf ? "Take off the shelf" : "Put on the shelf"}
            <span className="sr-only">: {decor.label}</span>
          </Button>
        </form>
      ) : (
        <details className="mt-auto">
          <summary className="cursor-pointer text-link underline">
            Edit<span className="sr-only"> {decor.label}</span>
          </summary>
          {/* Keyed by the saved values, so a bulk on/off or another save
              resets the fields instead of a later Save undoing it. */}
          <form
            key={`${decor.label}:${decor.tags.join(",")}:${entry.onShelf}:${decor.size}`}
            action={updateDecorAsset}
            className="mt-2 space-y-2"
          >
            <ViewFields {...view} />
            <input type="hidden" name="asset" value={entry.ref} />
            <label className="flex flex-col gap-1">
              <span>Name</span>
              <input name="label" defaultValue={decor.label} maxLength={MAX_DECOR_LABEL} className={editInputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span>Tags (theme, genre or vibe, separated by commas)</span>
              <input name="tags" defaultValue={plain.join(", ")} className={editInputClass} />
            </label>
            <label className="flex flex-col gap-1">
              <span>Size on the shelf</span>
              <select name="size" defaultValue={decor.size ?? DEFAULT_DECOR_SIZE} className={editInputClass}>
                {DECOR_SIZES.map((size) => (
                  <option key={size} value={size}>
                    {size.charAt(0).toUpperCase() + size.slice(1)}
                  </option>
                ))}
              </select>
            </label>
            <fieldset className="min-w-0 space-y-2 rounded-xl border-2 border-perforation p-2">
              <legend className="px-1 font-bold">Goes with (optional)</legend>
              <p className="text-xs text-foreground-muted">
                Tie it to books and it stands only beside them, never anywhere else. Leave these
                empty and it goes wherever its tags suit.
              </p>
              <div>
                <span className="block">Categories</span>
                <div className="flex flex-wrap gap-x-3 gap-y-1">
                  {CATEGORIES.map((category) => (
                    <label key={category} className="flex items-center gap-1">
                      <input
                        type="checkbox"
                        name="goesCategory"
                        value={category}
                        defaultChecked={ties.category.some((c) => c.toLowerCase() === category.toLowerCase())}
                      />
                      {category}
                    </label>
                  ))}
                </div>
              </div>
              <label className="flex flex-col gap-1">
                <span>Authors (one per line)</span>
                <textarea
                  name="goesAuthors"
                  rows={2}
                  defaultValue={ties.author.join("\n")}
                  placeholder="For example: Brandon Sanderson"
                  className={editInputClass}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Series (one per line)</span>
                <textarea
                  name="goesSeries"
                  rows={2}
                  defaultValue={ties.series.join("\n")}
                  placeholder="For example: Skyward"
                  className={editInputClass}
                />
              </label>
              <label className="flex flex-col gap-1">
                <span>Books, by title (one per line)</span>
                <textarea
                  name="goesBooks"
                  rows={2}
                  defaultValue={ties.book.join("\n")}
                  placeholder="For example: Starsight"
                  className={editInputClass}
                />
              </label>
            </fieldset>
            <label className="flex items-center gap-2">
              <input type="checkbox" name="onShelf" defaultChecked={entry.onShelf} />
              On the shelf
            </label>
            <Button type="submit">Save</Button>
          </form>
          <form action={deleteDecorAsset} className="mt-2">
            <ViewFields {...view} />
            <input type="hidden" name="asset" value={entry.ref} />
            <Button type="submit" variant="secondary">
              Delete this picture
            </Button>
          </form>
        </details>
      )}
    </li>
  );
}

// A repeated query parameter arrives as a list; the first one counts.
// Says which end of a section a bookend holds up (issue #128).
function bookendNote(decor: CollectionEntry["decor"]): string {
  const side = bookendSide(decor);
  if (side === "left") return " A left bookend: it stands at the start of a section.";
  if (side === "right") return " A right bookend: it stands at the end of a section.";
  if (side === "either") return " A bookend: it stands at one end of a section.";
  return "";
}

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function countParam(value: string | undefined): number | null {
  if (!value || !/^\d{1,4}$/.test(value)) return null;
  return Number.parseInt(value, 10);
}

export default async function DecorCollectionPage({
  searchParams,
}: {
  searchParams: Promise<Record<"tag" | "source" | "sort" | "saved" | "added" | "replaced" | "skipped", string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const tag = firstParam(params.tag)?.trim().toLowerCase() ?? "";
  const source = parseDecorSource(firstParam(params.source));
  const sort = parseDecorSort(firstParam(params.sort));
  const view = { tag, source, sort };

  const [settings, assets] = await Promise.all([getBookshelfDecor(), listDecorAssets()]);
  const entries = collectionEntries(settings, assets);
  // The catalog's books, read only when some piece is tied to books, to say
  // which ties match no book.
  const tied = entries.filter((entry) => decorTies(entry.decor.tags));
  let catalog: { title: string; author: string | null; seriesName: string | null; category: string | null }[] = [];
  if (tied.length > 0) {
    if (tied.some((entry) => decorTies(entry.decor.tags)?.categories.length)) await ensureBookCategories();
    catalog = await prisma.book.findMany({ select: { title: true, author: true, seriesName: true, category: true, subcategory: true } });
  }
  const tagCounts = decorTagCounts(entries);
  const shown = browseDecor(entries, view);
  const onShelf = entries.filter((entry) => entry.onShelf).length;
  const added = countParam(firstParam(params.added));
  const replaced = countParam(firstParam(params.replaced));
  const skipped = countParam(firstParam(params.skipped));

  return (
    <main className="mx-auto w-full max-w-6xl min-w-0 p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Decor collection</h1>
        <Link href="/bookshelf" className="text-sm text-link underline">
          Back to the bookshelf
        </Link>
      </div>

      <SavedNotice code={firstParam(params.saved)} />
      {(added !== null || skipped !== null) && (
        <p role="status" className="mb-3 text-sm text-foreground">
          {added ?? 0} {added === 1 ? "picture was" : "pictures were"} added.
          {replaced ? ` ${replaced} ${replaced === 1 ? "piece got its" : "pieces got their"} new picture, keeping ${replaced === 1 ? "its" : "their"} tags.` : ""}
          {skipped ? ` ${skipped} ${skipped === 1 ? "file was" : "files were"} skipped: only PNG, JPEG or WebP pictures of 5 MB or less, up to ${MAX_DECOR_FILES} at a time, can be added.` : ""}
        </p>
      )}

      <p className="mb-4 text-sm text-foreground-muted">
        Every decor piece the bookshelf can show: {entries.length} in all, {onShelf} on the shelf. The
        shelf scatters the pieces that are on it between the books. A piece tagged with a theme, genre
        or vibe (like fantasy, spooky or botanical) goes to the sections whose books carry a matching
        genre or theme. A piece with no tags, or tagged cozy or cute, suits any section. A piece
        tagged bookend holds up the start or end of a section instead; add left or right to its
        name (or tag it bookend-left or bookend-right) so a left and right piece pair up. Under
        Edit, Goes with ties one of your pieces to a category, an author, a series or a book: it
        then stands only beside those books (Muse can tag it series: Skyward, author: Brandon
        Sanderson, category: Fantasy or book: Starsight for the same). The same piece never shows on
        rows near each other, even when it was uploaded twice under one name.
      </p>

      <section aria-labelledby="add-decor" className="paper-card mb-6 p-4 text-sm">
        <h2 id="add-decor" className="mb-2 font-display text-lg font-semibold text-foreground-strong">
          Add your own decor
        </h2>
        <p className="mb-3 text-foreground-muted">
          Pictures of single cute things work best: PNG with a see-through background, about square,
          5 MB or less each, up to {MAX_DECOR_FILES} and 10 MB in all at a time. A file&apos;s name becomes its name on
          the shelf, and tags in square brackets become its tags, so{" "}
          <strong>Lotus candle [cozy, botanical].png</strong> comes in as &quot;Lotus candle&quot; tagged
          cozy and botanical. For bookends, upload the left and right pieces as two pictures, like{" "}
          <strong>Hand bookend left [bookend].png</strong> and{" "}
          <strong>Hand bookend right [bookend].png</strong>. Tags typed below go on every picture in this upload. A piece can have up
          to {MAX_DECOR_TAGS} tags. A picture named like a piece you already have replaces that
          piece&apos;s picture and keeps its tags, so a re-cropped picture never makes a second copy.
          Any see-through margin around the thing is cut off, so a piece sits on the shelf at the
          same size however it was cropped, keeping its own shape. A new piece stands medium; pick
          small or large for it under Edit.
        </p>
        <form action="/api/decor" method="post" encType="multipart/form-data" className="flex flex-col gap-3">
          <label className="flex flex-col gap-1">
            <span className="font-bold text-foreground-strong">Pictures</span>
            <input type="file" name="pictures" multiple required accept="image/png,image/jpeg,image/webp" />
          </label>
          <label className="flex flex-col gap-1">
            <span className="font-bold text-foreground-strong">Tags for all of them (optional)</span>
            <input name="tags" placeholder="cozy, botanical" className={inputClass} />
          </label>
          <div>
            <Button type="submit">Add to my decor</Button>
          </div>
        </form>
      </section>

      {/* Keyed by the filters, so following a tag link updates the menus
          instead of keeping the last ones (and Show this decor reapplying
          them). */}
      <form key={`${source}:${tag}:${sort}`} action="/bookshelf/decor" method="get" className="mb-3 flex flex-wrap items-end gap-3 text-sm">
        <label className="flex flex-col gap-1">
          <span className="font-bold text-foreground-strong">Show</span>
          <select name="source" defaultValue={source} className={inputClass}>
            {SOURCE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold text-foreground-strong">Tag</span>
          <select name="tag" defaultValue={tag} className={inputClass}>
            <option value="">Any tag</option>
            {tagCounts.map(({ tag: value, count }) => (
              <option key={value} value={value}>
                {value} ({count})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-bold text-foreground-strong">Sort by</span>
          <select name="sort" defaultValue={sort} className={inputClass}>
            {SORT_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </label>
        <Button type="submit" variant="secondary">
          Show this decor
        </Button>
      </form>

      <nav aria-label="Browse decor by tag" className="mb-4 flex flex-wrap gap-2 text-sm">
        <Link
          href={decorCollectionHref({ source, sort })}
          aria-current={tag === "" ? "page" : undefined}
          className="rounded-full bg-surface-tint px-3 py-1 text-link underline"
        >
          Any tag
        </Link>
        {tagCounts.map(({ tag: value, count }) => (
          <Link
            key={value}
            href={decorCollectionHref({ source, sort, tag: value })}
            aria-current={tag === value ? "page" : undefined}
            className="rounded-full bg-surface-tint px-3 py-1 text-link underline"
          >
            {value} ({count})
          </Link>
        ))}
      </nav>

      <div className="mb-4 flex flex-wrap gap-3">
        <form action={setAllOnShelf}>
          <ViewFields {...view} />
          <input type="hidden" name="onShelf" value="on" />
          <Button type="submit" variant="secondary">
            Put every piece on the shelf
          </Button>
        </form>
        <form action={setAllOnShelf}>
          <ViewFields {...view} />
          <Button type="submit" variant="secondary">
            Take every piece off the shelf
          </Button>
        </form>
      </div>

      {shown.length === 0 ? (
        <EmptyState>
          {tag ? `No decor is tagged ${tag} here yet.` : "No decor to show here yet. Add a picture above."}
        </EmptyState>
      ) : (
        <ul aria-label="Decor pieces" className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {shown.map((entry) => (
            <DecorCard
              key={entry.decor.id}
              entry={entry}
              view={view}
              unmatched={decorTies(entry.decor.tags) ? unmatchedTies(entry.decor.tags, catalog) : []}
            />
          ))}
        </ul>
      )}
    </main>
  );
}
