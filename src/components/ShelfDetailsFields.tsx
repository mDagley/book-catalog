import { SEASON_OPTIONS, SHELF_DESCRIPTION_MAX, SHELF_NAME_MAX } from "@/lib/curatedShelves";

// Name, season and description fields for making or editing a seasonal
// shelf (issue #113). The hints are shown on screen and on /help.
export const SHELF_FIELD_HINTS = {
  name: `What the shelf is called, for example "Spooky season" or "Cozy winter". Up to ${SHELF_NAME_MAX} characters.`,
  season:
    "The season it's for. Shelves for the season it is now (by the date in Chicago) are listed first. Leave it on Any time for a mood shelf.",
  description: `Optional. A line about the shelf, up to ${SHELF_DESCRIPTION_MAX} characters.`,
} as const;

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const labelClass = "block text-sm font-medium text-foreground";
const hintClass = "mt-1 text-xs text-foreground-muted";

export function ShelfDetailsFields({
  idPrefix,
  values,
}: {
  idPrefix: string;
  values?: { name: string; season: string | null; description: string | null };
}) {
  return (
    <>
      <div>
        <label htmlFor={`${idPrefix}-name`} className={labelClass}>
          Name
        </label>
        <input
          id={`${idPrefix}-name`}
          name="name"
          required
          maxLength={SHELF_NAME_MAX}
          defaultValue={values?.name ?? ""}
          aria-describedby={`${idPrefix}-name-hint`}
          className={fieldClass}
        />
        <p id={`${idPrefix}-name-hint`} className={hintClass}>
          {SHELF_FIELD_HINTS.name}
        </p>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-season`} className={labelClass}>
          Season
        </label>
        <select
          id={`${idPrefix}-season`}
          name="season"
          defaultValue={values?.season ?? ""}
          aria-describedby={`${idPrefix}-season-hint`}
          className={fieldClass}
        >
          <option value="">Any time</option>
          {SEASON_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p id={`${idPrefix}-season-hint`} className={hintClass}>
          {SHELF_FIELD_HINTS.season}
        </p>
      </div>
      <div>
        <label htmlFor={`${idPrefix}-description`} className={labelClass}>
          Description
        </label>
        <textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={2}
          maxLength={SHELF_DESCRIPTION_MAX}
          defaultValue={values?.description ?? ""}
          aria-describedby={`${idPrefix}-description-hint`}
          className={fieldClass}
        />
        <p id={`${idPrefix}-description-hint`} className={hintClass}>
          {SHELF_FIELD_HINTS.description}
        </p>
      </div>
    </>
  );
}
