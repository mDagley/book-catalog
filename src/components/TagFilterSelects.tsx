import { NO_TAG } from "@/lib/tagFields";
import type { TagOptions } from "@/lib/tags";

const selectClass =
  "rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

// The genre and theme filter menus (issue #112), shared by the catalog, the
// TBR page and the reading tracker. Each lists the tags its own list holds,
// plus a choice for books with none yet, so they can be found and tagged.
// Rendered inside the page's own GET form; the fields are named genre and
// theme.
export function TagFilterSelects({
  options,
  genre,
  theme,
}: {
  options: TagOptions;
  genre?: string;
  theme?: string;
}) {
  // A chosen tag that no book carries any more still shows as chosen, so the
  // menu never claims a filter is off while it's on.
  const genres = genre && genre !== NO_TAG && !options.genres.includes(genre) ? [genre, ...options.genres] : options.genres;
  const themes = theme && theme !== NO_TAG && !options.themes.includes(theme) ? [theme, ...options.themes] : options.themes;
  return (
    <>
      <select name="genre" defaultValue={genre ?? ""} className={selectClass} aria-label="Filter by genre">
        <option value="">Any genre</option>
        <option value={NO_TAG}>No genre yet</option>
        {genres.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
      <select name="theme" defaultValue={theme ?? ""} className={selectClass} aria-label="Filter by theme">
        <option value="">Any theme</option>
        <option value={NO_TAG}>No themes yet</option>
        {themes.map((value) => (
          <option key={value} value={value}>
            {value}
          </option>
        ))}
      </select>
    </>
  );
}
