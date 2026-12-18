// Labels, choices and parsing for preorders. Imports nothing, so client
// components and the help page can use it without pulling in Prisma.

export const PREORDER_FORMAT_OPTIONS = [
  { value: "HARDCOVER", label: "Hardcover" },
  { value: "PAPERBACK", label: "Paperback" },
  { value: "MASS_MARKET", label: "Mass Market" },
  { value: "COMIC_ISSUE", label: "Comic issue" },
  { value: "OTHER", label: "Other" },
] as const;

export type PreorderFormatValue = (typeof PREORDER_FORMAT_OPTIONS)[number]["value"];

export const PREORDER_FORMAT_LABELS: Record<string, string> = Object.fromEntries(
  PREORDER_FORMAT_OPTIONS.map((opt) => [opt.value, opt.label]),
);

export const PREORDER_STATUS_LABELS = {
  CANDIDATE: "Candidate",
  ORDERED: "Ordered",
  SHIPPED: "Shipped",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
} as const;

export type PreorderStatusValue = keyof typeof PREORDER_STATUS_LABELS;

// Statuses the edit form offers. Received is left out on purpose: marking a
// preorder received makes an owned copy, so it has its own button.
export const EDITABLE_STATUSES = ["CANDIDATE", "ORDERED", "SHIPPED", "CANCELLED"] as const;
export type EditableStatus = (typeof EDITABLE_STATUSES)[number];

// Money is committed while an order is outstanding.
export const OUTSTANDING_STATUSES = ["ORDERED", "SHIPPED"] as const;
// Open = not finished yet; a book has at most one open preorder from a tap.
export const OPEN_STATUSES = ["CANDIDATE", "ORDERED", "SHIPPED"] as const;
export const CLOSED_STATUSES = ["RECEIVED", "CANCELLED"] as const;

// Shown next to each field on the preorder form and on /help.
export const PREORDER_FIELD_HINTS = {
  title: "Required. The book's title, including an issue number or cover for a comic.",
  author: "Optional.",
  isbn: "Optional. 10 or 13 digits. Stored on the owned copy when the preorder is received.",
  status:
    "Candidate means not ordered yet. Set Ordered once it is ordered, Shipped once it ships, or Cancelled. Use the Mark received button when it arrives.",
  store: "Optional. Where it was ordered, for example Third Eye Comics.",
  orderNumber: "Optional. The store's order number.",
  orderDate: "Optional. The day it was ordered.",
  priceCents: "Optional. The total paid, including shipping, for example 8.99.",
  format: "Needed before marking it received. The owned copy gets this format.",
  releaseDate: "Optional. The day it comes out.",
  notes: "Optional. For example signed copy or Cover A. Copied to the owned copy's special notes.",
} as const;

// "8.99", "$8.99", "1,208.50" -> cents. "" -> null. Anything else -> error.
export function parsePriceCents(raw: string): number | null | { error: string } {
  const cleaned = raw.trim().replace(/^\$/, "").replace(/,/g, "").trim();
  if (!cleaned) return null;
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    return { error: "Price must be an amount like 8.99" };
  }
  const [dollars, cents = ""] = cleaned.split(".");
  return Number(dollars) * 100 + Number(cents.padEnd(2, "0"));
}

// "YYYY-MM-DD" (what <input type="date"> submits) -> a Date at UTC midnight,
// which Prisma stores in a DATE column as that same calendar day.
export function parseDateOnly(raw: string, label: string): Date | null | { error: string } {
  const value = raw.trim();
  if (!value) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return { error: `${label} must be a date` };
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (
    date.getUTCFullYear() !== Number(match[1]) ||
    date.getUTCMonth() !== Number(match[2]) - 1 ||
    date.getUTCDate() !== Number(match[3])
  ) {
    return { error: `${label} must be a real date` };
  }
  return date;
}

// Date -> "YYYY-MM-DD" for a date input's default value.
export function dateInputValue(date: Date | null): string {
  return date ? date.toISOString().slice(0, 10) : "";
}

// Date -> "Dec 23, 2026", read in UTC so the stored calendar day is shown.
export function formatDateOnly(date: Date | null): string {
  if (!date) return "";
  return date.toLocaleDateString("en-US", {
    timeZone: "UTC",
    year: "numeric",
    month: "short",
    day: "numeric",
  });
}

export function formatCents(cents: number): string {
  return `$${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function priceInputValue(cents: number | null): string {
  return cents === null ? "" : (cents / 100).toFixed(2);
}

// Today's calendar day as a UTC-midnight Date, the same shape parseDateOnly
// returns and a DATE column reads back as.
export function todayDateOnly(now: Date = new Date()): Date {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
}

// True when a book's release date is known and after today. A book with no
// release date is NOT treated as unreleased: the TBR list asks for the date
// instead of offering the preorder flag (issue #79).
export function isUnreleased(releaseDate: Date | null, now: Date = new Date()): boolean {
  return releaseDate !== null && releaseDate.getTime() > todayDateOnly(now).getTime();
}
