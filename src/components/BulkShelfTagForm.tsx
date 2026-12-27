import Link from "next/link";
import { bulkShelfTags } from "@/lib/actions/shelfTags";
import { MAX_SHELF_TAG_LENGTH, formatShelfTags, type ShelfTagList } from "@/lib/shelfTagFields";
import { Button } from "@/components/ui/Button";

export interface BulkShelfTagRow {
  id: string;
  title: string;
  author: string | null;
  shelfTags: string[];
}

const inputClass =
  "rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

// The bulk tag form (issue #116), shared by /books/tag and /tbr/tag: every
// book the list's view showed, each ticked, and one tag to add to or take
// off the ticked ones. Untick a book to leave it as it is. Saving returns to
// the list view (passed in `viewQuery`).
export function BulkShelfTagForm({
  list,
  rows,
  total,
  choices,
  viewQuery,
  backHref,
}: {
  list: ShelfTagList;
  rows: BulkShelfTagRow[];
  // How many books the view holds, which can be more than `rows` shows.
  total: number;
  // Tags to offer: those in use, then the suggested ones.
  choices: string[];
  viewQuery: string;
  backHref: string;
}) {
  const listId = `shelf-tag-choices-${list}`;
  return (
    <form action={bulkShelfTags.bind(null, list)} className="space-y-4">
      <input type="hidden" name="view" value={viewQuery} />
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-foreground">What to do</legend>
        <div className="flex flex-wrap items-center gap-4 text-sm text-foreground">
          <label className="flex items-center gap-1">
            <input type="radio" name="mode" value="add" defaultChecked className="accent-accent" />
            Add this tag
          </label>
          <label className="flex items-center gap-1">
            <input type="radio" name="mode" value="remove" className="accent-accent" />
            Take this tag off
          </label>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="bulk-tag" className="text-sm font-medium text-foreground">
            Tag
          </label>
          <input
            id="bulk-tag"
            name="tag"
            required
            maxLength={MAX_SHELF_TAG_LENGTH}
            list={listId}
            aria-describedby="bulk-tag-hint"
            className={inputClass}
          />
          <datalist id={listId}>
            {choices.map((choice) => (
              <option key={choice} value={choice} />
            ))}
          </datalist>
        </div>
        <p id="bulk-tag-hint" className="text-xs text-foreground-muted">
          One tag, for example {choices.slice(0, 3).join(", ")}. A tag already in use keeps its
          spelling, so &quot;jonathans&quot; is saved as &quot;Jonathan&apos;s&quot; if that&apos;s
          how it&apos;s already written.
        </p>
      </fieldset>

      <div>
        <p className="mb-2 text-sm text-foreground-muted">
          {rows.length === total
            ? `${total} book${total === 1 ? "" : "s"}, all ticked. Untick any to leave as they are.`
            : `Showing the first ${rows.length} of ${total} books, all ticked. Narrow the list to reach the rest.`}
        </p>
        <ul className="space-y-1">
          {rows.map((row) => (
            <li key={row.id}>
              <label className="flex items-start gap-2 text-sm text-foreground">
                <input type="checkbox" name="ids" value={row.id} defaultChecked className="mt-1 accent-accent" />
                <span>
                  <span className="font-medium text-foreground-strong">{row.title}</span>
                  {row.author && <span className="text-foreground-muted"> · {row.author}</span>}
                  {row.shelfTags.length > 0 && (
                    <span className="text-foreground-muted"> · Tags: {formatShelfTags(row.shelfTags)}</span>
                  )}
                </span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center gap-4">
        <Button type="submit">Save tags</Button>
        <Link href={backHref} className="text-sm text-link underline">
          Cancel
        </Link>
      </div>
    </form>
  );
}
