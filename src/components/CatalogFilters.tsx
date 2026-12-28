import { FORMAT_OPTIONS } from "@/components/CopyFormFields";
import { STATUS_FILTER_OPTIONS } from "@/components/ReadingProgressFields";
import type { OwnershipType, ReadStatusFilterValue, StatusFilterMode } from "@/lib/search";
import type { Format } from "@prisma/client";
import { TagFilterSelects } from "@/components/TagFilterSelects";
import type { TagOptions } from "@/lib/tags";
import { ShelfTagFilterSelects } from "@/components/ShelfTagFilterSelects";
import { CATEGORIES, NO_CATEGORY, NO_CATEGORY_LABEL } from "@/lib/categoryRules";

export const OWNERSHIP_TYPE_OPTIONS: { value: OwnershipType; label: string }[] = [
  { value: "physical", label: "Physical" },
  { value: "ebook", label: "Ebook" },
  { value: "audiobook", label: "Audiobook" },
];

interface CatalogFiltersProps {
  types?: OwnershipType[];
  status?: ReadStatusFilterValue[];
  statusMode: StatusFilterMode;
  format?: Format;
  // Genre and theme filters (issue #112): the catalog's own tags to pick
  // from, and the ones chosen. Left out, the two menus aren't shown.
  tagOptions?: TagOptions;
  genre?: string;
  theme?: string;
  // Hand-set tag filters (issue #116): the catalog's tags to pick from, and
  // the ones chosen. Left out, the two menus aren't shown.
  shelfTagOptions?: string[];
  shelfTag?: string;
  notShelfTag?: string;
  // The category filter: shown when showCategory is set.
  showCategory?: boolean;
  category?: string;
  // Whether at least one filter is currently active -- when true the
  // block renders expanded (a filtered list that LOOKS unfiltered is worse
  // than the height it saves); when false it collapses to a one-line
  // "Filters" summary, which is why /books' first screen was showing only
  // 2 books despite a 900px viewport. Optional, defaulting to true (today's
  // always-expanded behavior).
  defaultOpen?: boolean;
}

// The ownership-type/status/format filter row shared between the home
// page's unified search and /books' "All Books" browse view. Rendered
// inside each page's own <form>, alongside that page's own
// SearchAutocomplete and its own submit button (a submit button living
// here would be unreachable while collapsed).
export function CatalogFilters({
  types,
  status,
  statusMode,
  format,
  tagOptions,
  genre,
  theme,
  shelfTagOptions,
  shelfTag,
  notShelfTag,
  showCategory = false,
  category,
  defaultOpen = true,
}: CatalogFiltersProps) {
  return (
    <details open={defaultOpen}>
      <summary className="cursor-pointer select-none text-sm text-foreground-muted">Filters</summary>
      <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-foreground">
        {OWNERSHIP_TYPE_OPTIONS.map((opt) => (
          <label key={opt.value} className="flex items-center gap-1">
            <input
              type="checkbox"
              name="types"
              value={opt.value}
              defaultChecked={types?.includes(opt.value) ?? false}
              className="accent-accent"
            />
            {opt.label}
          </label>
        ))}
        {STATUS_FILTER_OPTIONS.map((opt) => (
          <label key={opt.value} className="flex items-center gap-1">
            <input
              type="checkbox"
              name="status"
              value={opt.value}
              defaultChecked={status?.includes(opt.value) ?? false}
              className="accent-accent"
            />
            {opt.label}
          </label>
        ))}
        <span className="flex items-center gap-1 text-foreground-muted">
          Match:
          <label className="flex items-center gap-1">
            <input
              type="radio"
              name="statusMode"
              value="or"
              defaultChecked={statusMode === "or"}
              className="accent-accent"
            />
            Any
          </label>
          <label className="flex items-center gap-1">
            <input
              type="radio"
              name="statusMode"
              value="and"
              defaultChecked={statusMode === "and"}
              className="accent-accent"
            />
            All
          </label>
        </span>
        <select
          name="format"
          defaultValue={format ?? ""}
          className="rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link"
          aria-label="Filter by physical format"
        >
          <option value="">Any format</option>
          {FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        {showCategory && (
          <select
            name="category"
            defaultValue={category ?? ""}
            className="rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link"
            aria-label="Filter by category"
          >
            <option value="">Any category</option>
            <option value={NO_CATEGORY}>{NO_CATEGORY_LABEL}</option>
            {CATEGORIES.map((value) => (
              <option key={value} value={value}>
                {value}
              </option>
            ))}
          </select>
        )}
        {tagOptions && <TagFilterSelects options={tagOptions} genre={genre} theme={theme} />}
        {shelfTagOptions && (
          <ShelfTagFilterSelects options={shelfTagOptions} tag={shelfTag} notTag={notShelfTag} />
        )}
      </div>
    </details>
  );
}
