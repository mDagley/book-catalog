import Link from "next/link";
import {
  CATEGORIES,
  countBooksByCategory,
  ensureBookCategories,
  getYoungAdultSplit,
  listCategoryLabels,
  NO_CATEGORY,
  NO_CATEGORY_LABEL,
  type CategoryLabelRow,
} from "@/lib/categories";
import { importCategories, updateLabelCategory, updateYoungAdultSplit } from "@/lib/actions/categories";
import { CategoryImportForm } from "@/components/CategoryImportForm";
import { SavedNotice } from "@/components/SavedNotice";
import { TicketCard } from "@/components/ui/TicketCard";
import { Button } from "@/components/ui/Button";

export const dynamic = "force-dynamic";

const selectClass =
  "max-w-full rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

function booksHref(category: string): string {
  return `/books?category=${encodeURIComponent(category)}`;
}

// One genre or theme word with the menu that sets what it stands for.
// "Suggested" goes back to what its words suggest.
function LabelRow({ row, anchor }: { row: CategoryLabelRow; anchor: string }) {
  const value = row.picked ? (row.category ?? "none") : "auto";
  return (
    <li id={anchor} className="scroll-mt-20 border-b border-perforation py-2 last:border-b-0">
      <form action={updateLabelCategory} className="flex flex-wrap items-center gap-2">
        <input type="hidden" name="label" value={row.label} />
        <input type="hidden" name="anchor" value={anchor} />
        <span className="min-w-0 flex-1 basis-40 break-words text-sm text-foreground">
          <strong className="font-semibold text-foreground-strong">{row.label}</strong>{" "}
          <span className="text-foreground-muted">
            ({row.books} {row.books === 1 ? "book" : "books"}
            {row.picked ? ", your pick" : ""})
          </span>
        </span>
        <label className="sr-only" htmlFor={`${anchor}-category`}>
          Category for {row.label}
        </label>
        <select id={`${anchor}-category`} name="category" defaultValue={value} className={selectClass}>
          <option value="auto">Suggested: {row.suggested ?? "no category"}</option>
          {CATEGORIES.map((category) => (
            <option key={category} value={category}>
              {category}
            </option>
          ))}
          <option value="none">No category</option>
        </select>
        <Button type="submit" variant="secondary">
          Save<span className="sr-only"> category for {row.label}</span>
        </Button>
      </form>
    </li>
  );
}

// A short id for a row that stays the same when the row moves between
// lists, so saving it scrolls back to it.
function rowAnchor(row: CategoryLabelRow): string {
  let hash = 0;
  for (const ch of row.key) hash = (Math.imul(hash, 31) + ch.codePointAt(0)!) | 0;
  return `${row.kind}-${(hash >>> 0).toString(36)}`;
}

function LabelList({ rows }: { rows: CategoryLabelRow[] }) {
  return (
    <ul className="mt-2">
      {rows.map((row) => (
        <LabelRow key={row.key} row={row} anchor={rowAnchor(row)} />
      ))}
    </ul>
  );
}

// The owner's own broad categories, on top of the genres and themes (see
// src/lib/categoryRules.ts): what each genre and theme stands for, how many
// books each category holds, and an upload for setting many books at once.
export default async function CategoriesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  await ensureBookCategories();
  const [{ genres, themes }, counts, youngAdult] = await Promise.all([
    listCategoryLabels(),
    countBooksByCategory(),
    getYoungAdultSplit(),
  ]);
  const genresWithout = genres.filter((row) => row.category === null);
  const genresWith = genres.filter((row) => row.category !== null);
  const themesWith = themes.filter((row) => row.category !== null);
  const themesWithout = themes.filter((row) => row.category === null);

  return (
    <main className="mx-auto max-w-3xl space-y-6 p-4">
      <div>
        <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Categories</h1>
        <p className="text-sm text-foreground-muted">
          Your own broad categories, on top of each book&apos;s genre and themes. Each genre and theme
          stands for one category (or none), and a book takes the category they point to. Change what a
          genre stands for below and every book with it moves. To set one book by hand, use the Category
          box on its edit page. The{" "}
          <Link href="/bookshelf?show=all&format=any&sort=category" className="text-link underline">
            bookshelf
          </Link>{" "}
          can stand in categories, with a plaque for each.
        </p>
      </div>

      <SavedNotice code={saved} />

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Books in each category</h2>
        <ul className="mt-2 flex flex-wrap gap-2 text-sm">
          {CATEGORIES.map((category) => (
            <li key={category}>
              <Link href={booksHref(category)} className="inline-block rounded-full border-2 border-perforation px-3 py-1 text-foreground hover:border-accent-strong">
                {category} <span className="text-foreground-muted">{counts.byCategory.get(category) ?? 0}</span>
                {(counts.inYoungAdult.get(category) ?? 0) > 0 && (
                  <span className="text-foreground-muted"> (+{counts.inYoungAdult.get(category)} in Young Adult)</span>
                )}
              </Link>
            </li>
          ))}
          <li>
            <Link href={booksHref(NO_CATEGORY)} className="inline-block rounded-full border-2 border-dashed border-perforation px-3 py-1 text-foreground hover:border-accent-strong">
              {NO_CATEGORY_LABEL} <span className="text-foreground-muted">{counts.none}</span>
            </Link>
          </li>
        </ul>
        {counts.manual > 0 && (
          <p className="mt-2 text-xs text-foreground-muted">
            {counts.manual} {counts.manual === 1 ? "book was" : "books were"} set by hand and keep their
            category whatever their genre says.
          </p>
        )}
      </TicketCard>

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Young Adult</h2>
        <p className="mt-1 text-sm text-foreground">
          {youngAdult
            ? "On: Young Adult is a category of its own, with your categories inside it (a YA fantasy is Young Adult · Fantasy, and the bookshelf gives each its own plaque)."
            : "Off: YA books go to their own categories, so a YA fantasy goes to Fantasy. YA books with no other category have none."}
        </p>
        <form action={updateYoungAdultSplit} className="mt-2">
          <input type="hidden" name="youngAdult" value={youngAdult ? "off" : "on"} />
          <Button type="submit" variant="secondary">
            {youngAdult ? "Turn the Young Adult split off" : "Turn the Young Adult split on"}
          </Button>
        </form>
        <p className="mt-2 text-xs text-foreground-muted">
          Books set to Young Adult by hand stay there either way.
        </p>
      </TicketCard>

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">When a book fits two</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5 text-sm text-foreground">
          <li>Coloring Books, Manga, Light Novels, Comics and Graphic Novels win over everything.</li>
          <li>Then Children&apos;s, then Young Adult (when the switch above is on).</li>
          <li>Then Classics, so Dracula goes to Classics, not Horror.</li>
          <li>
            Then Fantasy, Sci-fi, Romance, Mystery, Horror and Historical Fiction, in the book&apos;s genre
            first. A romance with a fantasy theme goes to Fantasy.
          </li>
          <li>Then Memoir, so a memoir with a translated, literary or humor label still goes to Memoir.</li>
          <li>Then Translated Fiction, for translated books with none of those.</li>
          <li>Then the rest, the book&apos;s genre first.</li>
        </ol>
        <p className="mt-2 text-xs text-foreground-muted">
          A book whose genre is Business, Philosophy, Non Fiction, Memoir, Art, Cooking, Social Science or
          Religion &amp; Spirituality keeps it unless a theme names a format or an age (steps 1 and 2). A plain Non Fiction genre gives way to
          a more specific theme, so a cookbook filed as Nonfiction goes to Cooking and a memoir goes to Memoir.
        </p>
      </TicketCard>

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Genres</h2>
        {genres.length === 0 ? (
          <p className="mt-2 text-sm text-foreground-muted">No book has a genre yet.</p>
        ) : (
          <>
            {genresWithout.length > 0 && (
              <>
                <h3 className="mt-3 font-display text-base font-semibold text-foreground-strong">
                  Not in a category yet ({genresWithout.length})
                </h3>
                <LabelList rows={genresWithout} />
              </>
            )}
            <details className="mt-3" open={genresWithout.length === 0}>
              <summary className="cursor-pointer font-display text-base font-semibold text-foreground-strong">
                In a category ({genresWith.length})
              </summary>
              <LabelList rows={genresWith} />
            </details>
          </>
        )}
      </TicketCard>

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Themes</h2>
        <p className="mt-1 text-sm text-foreground-muted">
          Most themes (like found family) stand for no category. The ones that do can decide a book&apos;s
          category by the steps above, for example a Manga theme on a book whose genre is Fantasy.
        </p>
        <details className="mt-3">
          <summary className="cursor-pointer font-display text-base font-semibold text-foreground-strong">
            Themes that point to a category ({themesWith.length})
          </summary>
          <LabelList rows={themesWith} />
        </details>
        <details className="mt-3">
          <summary className="cursor-pointer font-display text-base font-semibold text-foreground-strong">
            Themes with no category ({themesWithout.length})
          </summary>
          <LabelList rows={themesWithout} />
        </details>
      </TicketCard>

      <TicketCard as="div" className="p-4">
        <h2 className="section-title font-display text-lg font-medium text-foreground-strong">Set many books at once</h2>
        <p className="mt-1 mb-3 text-sm text-foreground-muted">
          Download the catalog from{" "}
          <Link href="/export" className="text-link underline">
            Download lists
          </Link>
          , fill in its category column, and paste it or choose the file here. Rows are matched by id,
          so each row only changes the book it came from, and a book set this way keeps its category
          whatever its genre says. A blank cell changes nothing. Press Preview first to see what would
          change.
        </p>
        <CategoryImportForm action={importCategories} />
      </TicketCard>
    </main>
  );
}
