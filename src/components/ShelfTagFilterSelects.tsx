import { NO_TAG } from "@/lib/shelfTagFields";

const selectClass =
  "rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

// The hand-set tag filters (issue #116), shared by the catalog and the TBR
// page: one menu to show only books with a tag (or books with no tags yet,
// so they can be found and tagged) and one to leave out books with a tag,
// for example everything except Jonathan's. Rendered inside the page's own
// GET form; the fields are named tag and notTag.
export function ShelfTagFilterSelects({
  options,
  tag,
  notTag,
}: {
  options: string[];
  tag?: string;
  notTag?: string;
}) {
  // A chosen tag no book carries any more still shows as chosen, so the menu
  // never claims a filter is off while it's on.
  const withChosen = (chosen: string | undefined) =>
    chosen && chosen !== NO_TAG && !options.includes(chosen) ? [chosen, ...options] : options;
  return (
    <>
      <select name="tag" defaultValue={tag ?? ""} className={selectClass} aria-label="Show only books with this tag">
        <option value="">Any tags</option>
        <option value={NO_TAG}>No tags yet</option>
        {withChosen(tag).map((value) => (
          <option key={value} value={value}>
            Tagged {value}
          </option>
        ))}
      </select>
      <select
        name="notTag"
        defaultValue={notTag ?? ""}
        className={selectClass}
        aria-label="Leave out books with this tag"
      >
        <option value="">Leave nothing out</option>
        {withChosen(notTag).map((value) => (
          <option key={value} value={value}>
            Not tagged {value}
          </option>
        ))}
      </select>
    </>
  );
}
