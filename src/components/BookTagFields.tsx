import { MAX_GENRE_LENGTH } from "@/lib/tagFields";

// The genre and themes fields of the add and edit forms (issue #112): the
// add-a-book, scan, add-to-TBR and reading tracker forms. Uncontrolled, so a
// form remounts them (with a key) to apply new defaults. `idPrefix` keeps the
// ids apart when a page has more than one form.
export const TAG_FIELD_HINTS = {
  genre: "Optional. One genre, for example Fantasy or Romance.",
  themes:
    "Optional. Themes separated by commas, for example found family, enemies to lovers. A genre or theme already used elsewhere keeps that spelling.",
} as const;

export function BookTagFields({
  defaultGenre = "",
  defaultThemes = "",
  idPrefix = "",
  genreNote,
}: {
  defaultGenre?: string;
  defaultThemes?: string;
  idPrefix?: string;
  // Shown under the genre box, for example to say a lookup suggested it.
  genreNote?: string | null;
}) {
  const fieldClass =
    "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
  const hintClass = "mt-1 text-xs text-foreground-muted";
  const genreId = `${idPrefix}genre`;
  const themesId = `${idPrefix}themes`;
  return (
    <>
      <div>
        <label htmlFor={genreId} className="block text-sm font-medium text-foreground">
          Genre
        </label>
        <input
          id={genreId}
          name="genre"
          maxLength={MAX_GENRE_LENGTH}
          aria-describedby={`${genreId}-hint`}
          defaultValue={defaultGenre}
          className={fieldClass}
        />
        <p id={`${genreId}-hint`} className={hintClass}>
          {genreNote ? `${genreNote} ` : ""}
          {TAG_FIELD_HINTS.genre}
        </p>
      </div>
      <div>
        <label htmlFor={themesId} className="block text-sm font-medium text-foreground">
          Themes
        </label>
        <input
          id={themesId}
          name="themes"
          aria-describedby={`${themesId}-hint`}
          defaultValue={defaultThemes}
          className={fieldClass}
        />
        <p id={`${themesId}-hint`} className={hintClass}>
          {TAG_FIELD_HINTS.themes}
        </p>
      </div>
    </>
  );
}
