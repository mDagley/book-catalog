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

// Shown next to each field on the reading tracker form and on /help.
export const READING_FIELD_HINTS = {
  title: "Required. The book's title.",
  author: "Optional.",
  status: "Currently Reading, To Read, Read or Did Not Finish.",
  rating: "Optional. 1 to 5 stars.",
  source:
    "Optional. Where the book came from: Library, Borrowed, Owned or Other. Nothing here adds the book to the catalog.",
  finishedOn: "Optional. The day it was finished.",
  notes: "Optional. For example short story, or which library.",
} as const;
