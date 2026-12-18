// Labels, choices and hints for the reading tracker. Imports nothing, so
// client components and the help page can use it without pulling in Prisma.

// The statuses the tracker offers, in the order its views list them. The
// catalog's On Hold status is left out: the tracker asks for these four.
export const READING_STATUS_OPTIONS = [
  { value: "READING", label: "Currently Reading" },
  { value: "TO_READ", label: "To Read" },
  { value: "READ", label: "Read" },
  { value: "DID_NOT_FINISH", label: "Did Not Finish" },
] as const;

export type ReadingStatusValue = (typeof READING_STATUS_OPTIONS)[number]["value"];

export const READING_STATUS_VALUES = READING_STATUS_OPTIONS.map(
  (opt) => opt.value,
) as readonly ReadingStatusValue[];

export const READING_STATUS_LABELS: Record<string, string> = Object.fromEntries(
  READING_STATUS_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export const READING_SOURCE_OPTIONS = [
  { value: "LIBRARY", label: "Library" },
  { value: "BORROWED", label: "Borrowed" },
  { value: "OWNED", label: "Owned" },
  { value: "OTHER", label: "Other" },
] as const;

export type ReadingSourceValue = (typeof READING_SOURCE_OPTIONS)[number]["value"];

export const READING_SOURCE_VALUES = READING_SOURCE_OPTIONS.map(
  (opt) => opt.value,
) as readonly ReadingSourceValue[];

export const READING_SOURCE_LABELS: Record<string, string> = Object.fromEntries(
  READING_SOURCE_OPTIONS.map((opt) => [opt.value, opt.label]),
);

// The ?status= values the list page understands, one per status view.
export const READING_VIEW_PARAMS: Record<string, ReadingStatusValue> = {
  reading: "READING",
  to_read: "TO_READ",
  read: "READ",
  did_not_finish: "DID_NOT_FINISH",
};

export function parseReadingViewParam(
  raw: string | string[] | undefined,
): ReadingStatusValue | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (!value || !Object.hasOwn(READING_VIEW_PARAMS, value)) return null;
  return READING_VIEW_PARAMS[value];
}

export function readingViewParam(status: ReadingStatusValue): string {
  return status.toLowerCase();
}

// A view of the list page that isn't a status: Read books with no rating
// yet, as a queue to work through.
export const NEEDS_RATING_VIEW = "NEEDS_RATING";
export const NEEDS_RATING_LABEL = "Needs rating";
export const NEEDS_RATING_PARAM = "needs_rating";

// What the list page can show: one status, or the Needs rating queue.
export type ReadingListView = ReadingStatusValue | typeof NEEDS_RATING_VIEW;

// The list page's ?status= value: a status view, or needs_rating. The add
// form reads only real statuses, with parseReadingViewParam.
export function parseReadingListParam(
  raw: string | string[] | undefined,
): ReadingListView | null {
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (value === NEEDS_RATING_PARAM) return NEEDS_RATING_VIEW;
  return parseReadingViewParam(value);
}

export function readingListViewLabel(view: ReadingListView): string {
  return view === NEEDS_RATING_VIEW ? NEEDS_RATING_LABEL : READING_STATUS_LABELS[view];
}

// Ratings are for books started or finished. A To Read book has no rating:
// its form hides the field, saving drops any rating sent, and a stored one
// is never shown.
export function readingStatusTakesRating(status: string): boolean {
  return status !== "TO_READ";
}

// Shown next to each field on the reading tracker form and on /help.
export const READING_FIELD_HINTS = {
  title: "Required. The book's title.",
  author: "Optional.",
  status: "Currently Reading, To Read, Read or Did Not Finish.",
  rating: "Optional. Half a star to 5 stars, in half-star steps. To Read books have no rating.",
  source:
    "Optional. Where the book came from: Library, Borrowed, Owned or Other. Nothing here adds the book to the catalog.",
  finishedOn: "Optional. The day it was finished.",
  notes: "Optional. For example short story, or which library.",
} as const;

// Ratings the tracker accepts: half a star to five stars, in half steps.
export const READING_RATING_VALUES: readonly number[] = Array.from({ length: 10 }, (_, i) => (i + 1) / 2);

export function isReadingRating(n: number): boolean {
  return Number.isFinite(n) && n >= 0.5 && n <= 5 && Number.isInteger(n * 2);
}

// "4.5", "4": a rating as words use it.
export function formatReadingRating(rating: number): string {
  return String(rating);
}

// "4.5 stars", "1 star".
export function readingRatingLabel(rating: number): string {
  return `${formatReadingRating(rating)} ${rating === 1 ? "star" : "stars"}`;
}

// Five star slots, with a half star where the rating has one: 4.5 -> ★★★★½.
export function readingRatingStars(rating: number): string {
  const halves = Math.max(0, Math.min(10, Math.round(rating * 2)));
  const full = Math.floor(halves / 2);
  const half = halves % 2 === 1;
  return "★".repeat(full) + (half ? "½" : "") + "☆".repeat(5 - full - (half ? 1 : 0));
}

// The most rows one bulk import takes (see src/lib/readingImport.ts).
export const IMPORT_MAX_ROWS = 5000;
