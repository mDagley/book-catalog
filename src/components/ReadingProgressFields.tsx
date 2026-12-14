export const READ_STATUS_OPTIONS = [
  { value: "TO_READ", label: "To Read" },
  { value: "READING", label: "Reading" },
  { value: "READ", label: "Read" },
  { value: "DID_NOT_FINISH", label: "Did Not Finish" },
  { value: "ON_HOLD", label: "On Hold" },
] as const;

export const READ_STATUS_LABELS: Record<string, string> = Object.fromEntries(
  READ_STATUS_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export const STATUS_FILTER_OPTIONS = [
  { value: "to_read", label: "To Read" },
  { value: "reading", label: "Reading" },
  { value: "read", label: "Read" },
  { value: "did_not_finish", label: "Did Not Finish" },
  { value: "on_hold", label: "On Hold" },
  { value: "unrated", label: "Unrated" },
] as const;

export const RATING_OPTIONS = [1, 2, 3, 4, 5] as const;

// Clamped to 0-5 so a rating outside that range (unexpected DB data, or a
// future sync/parser bug) can't make `.repeat()` throw a RangeError on a
// negative count and take down the whole page render over one bad row.
export function ratingStars(rating: number): string {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  return "★".repeat(clamped) + "☆".repeat(5 - clamped);
}
