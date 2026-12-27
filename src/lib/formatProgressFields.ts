// Reading progress that fits the format (issue #111): print and ebooks by
// pages or percent, audiobooks by time listened or percent. Imports nothing,
// so client components and the help page can use it without pulling in
// Prisma. The saving side is src/lib/formatProgress.ts.
//
// One reading tracker entry keeps one progress record per format, so a book
// read partly in print and partly as an audiobook keeps both, and the entry
// shows whichever was updated last.

export const PROGRESS_FORMAT_OPTIONS = [
  { value: "PRINT", label: "Print" },
  { value: "EBOOK", label: "Ebook" },
  { value: "AUDIOBOOK", label: "Audiobook" },
] as const;

export type ProgressFormatValue = (typeof PROGRESS_FORMAT_OPTIONS)[number]["value"];

export const PROGRESS_FORMAT_VALUES = PROGRESS_FORMAT_OPTIONS.map(
  (opt) => opt.value,
) as readonly ProgressFormatValue[];

export const PROGRESS_FORMAT_LABELS: Record<string, string> = Object.fromEntries(
  PROGRESS_FORMAT_OPTIONS.map((opt) => [opt.value, opt.label]),
);

// How progress is counted. Time is stored as whole minutes and shown as
// hours and minutes.
export const PROGRESS_UNIT_OPTIONS = [
  { value: "PAGES", label: "Pages" },
  { value: "PERCENT", label: "Percent" },
  { value: "MINUTES", label: "Hours and minutes" },
] as const;

export type ProgressUnitValue = (typeof PROGRESS_UNIT_OPTIONS)[number]["value"];

export const PROGRESS_UNIT_LABELS: Record<string, string> = Object.fromEntries(
  PROGRESS_UNIT_OPTIONS.map((opt) => [opt.value, opt.label]),
);

// The units each format takes, the usual one first.
export const PROGRESS_UNITS_BY_FORMAT: Record<ProgressFormatValue, readonly ProgressUnitValue[]> = {
  PRINT: ["PAGES", "PERCENT"],
  EBOOK: ["PERCENT", "PAGES"],
  AUDIOBOOK: ["MINUTES", "PERCENT"],
};

export function isProgressFormat(raw: string): raw is ProgressFormatValue {
  return (PROGRESS_FORMAT_VALUES as readonly string[]).includes(raw);
}

export function formatTakesUnit(format: ProgressFormatValue, unit: string): unit is ProgressUnitValue {
  return (PROGRESS_UNITS_BY_FORMAT[format] as readonly string[]).includes(unit);
}

// Shown next to each progress field on the entry page and on /help.
export const PROGRESS_FIELD_HINTS = {
  format: "Print, Ebook or Audiobook. Each format keeps its own progress.",
  unit: "Print and ebooks: pages or percent. Audiobooks: hours and minutes, or percent.",
  position:
    "How far you are: a page number, a percent from 0 to 100, or time listened such as 5:30 or 5h 30m.",
  total:
    "Optional, for pages and time: the book's page count or the audiobook's length, so the percent can be worked out. Not used with percent.",
} as const;

// Time typed by hand, as whole minutes: "5:30", "5h 30m", "5h", "45m",
// "45 min", or a bare number taken as hours ("5.5" is 5h 30m). Returns
// null when it isn't a time.
export function parseDuration(raw: string): number | null {
  const text = raw.trim().toLowerCase();
  if (!text) return null;

  const clock = /^(\d+):([0-5]\d)(?::([0-5]\d))?$/.exec(text);
  if (clock) {
    const seconds = clock[3] ? Number(clock[3]) : 0;
    return Number(clock[1]) * 60 + Number(clock[2]) + Math.round(seconds / 60);
  }

  if (/^\d+(\.\d+)?$/.test(text)) {
    return Math.round(Number(text) * 60);
  }

  const words =
    /^(?:(\d+(?:\.\d+)?)\s*(?:h|hr|hrs|hour|hours))?\s*(?:(\d+)\s*(?:m|min|mins|minute|minutes))?$/.exec(
      text,
    );
  if (words && (words[1] !== undefined || words[2] !== undefined)) {
    const hours = words[1] !== undefined ? Number(words[1]) : 0;
    const minutes = words[2] !== undefined ? Number(words[2]) : 0;
    return Math.round(hours * 60 + minutes);
  }
  return null;
}

// Whole minutes as words: 330 -> "5h 30m", 300 -> "5h", 45 -> "45m".
export function formatDuration(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  const hours = Math.floor(total / 60);
  const rest = total % 60;
  if (hours === 0) return `${rest}m`;
  return rest === 0 ? `${hours}h` : `${hours}h ${rest}m`;
}

// Whole minutes as the edit field shows them: 330 -> "5:30".
export function durationInputValue(minutes: number): string {
  const total = Math.max(0, Math.round(minutes));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

export interface ProgressInput {
  format: string;
  unit: string;
  position: string;
  total: string;
}

export interface ParsedProgress {
  format: ProgressFormatValue;
  unit: ProgressUnitValue;
  position: number;
  total: number | null;
}

const MAX_PAGES = 100_000;
// 1,000 hours: longer than any audiobook.
const MAX_MINUTES = 60_000;

function parseWholeNumber(raw: string): number | null {
  const text = raw.trim().replace(/,/g, "");
  if (!/^\d+$/.test(text)) return null;
  return Number(text);
}

export function parseProgressInput(input: ProgressInput): ParsedProgress | { error: string } {
  if (!isProgressFormat(input.format)) return { error: "Choose a format" };
  const format = input.format;
  if (!formatTakesUnit(format, input.unit)) {
    return {
      error: `${PROGRESS_FORMAT_LABELS[format]} progress is counted in ${PROGRESS_UNITS_BY_FORMAT[format]
        .map((u) => PROGRESS_UNIT_LABELS[u].toLowerCase())
        .join(" or ")}`,
    };
  }
  const unit = input.unit;
  const rawPosition = input.position.trim();
  const rawTotal = input.total.trim();
  if (!rawPosition) return { error: "Enter how far you are" };

  if (unit === "PERCENT") {
    const text = rawPosition.replace(/%$/, "").trim();
    const n = /^\d+(\.\d+)?$/.test(text) ? Number(text) : NaN;
    if (!Number.isFinite(n) || n < 0 || n > 100) {
      return { error: "Percent must be a number from 0 to 100" };
    }
    // Percent needs no total, so any total sent with it is dropped.
    return { format, unit, position: Math.round(n * 10) / 10, total: null };
  }

  if (unit === "PAGES") {
    const position = parseWholeNumber(rawPosition);
    if (position === null || position > MAX_PAGES) {
      return { error: "Page must be a whole number" };
    }
    let total: number | null = null;
    if (rawTotal) {
      total = parseWholeNumber(rawTotal);
      if (total === null || total < 1 || total > MAX_PAGES) {
        return { error: "Page count must be a whole number, 1 or more" };
      }
      if (position > total) return { error: "Page can't be past the page count" };
    }
    return { format, unit, position, total };
  }

  // Time listened.
  const position = parseDuration(rawPosition);
  if (position === null || position > MAX_MINUTES) {
    return { error: "Time listened must be a time, such as 5:30 or 5h 30m" };
  }
  let total: number | null = null;
  if (rawTotal) {
    total = parseDuration(rawTotal);
    if (total === null || total < 1 || total > MAX_MINUTES) {
      return { error: "Length must be a time, such as 11:15 or 11h 15m" };
    }
    if (position > total) return { error: "Time listened can't be past the length" };
  }
  return { format, unit, position, total };
}

export interface ProgressRecord {
  format: string;
  unit: string;
  position: number;
  total: number | null;
}

// How far through the book, 0 to 100, or null when there's no total to
// work it out from.
export function progressPercent(progress: ProgressRecord): number | null {
  if (progress.unit === "PERCENT") return Math.min(100, Math.max(0, progress.position));
  if (progress.total === null || progress.total <= 0) return null;
  // Multiply first: 29 / 100 * 100 is 28.999... in floating point.
  return Math.min(100, Math.max(0, (progress.position * 100) / progress.total));
}

// A percent in words, rounded down to a whole number so 99.6% never reads
// as done: 34.7 -> "34%", 0.4 -> "under 1%".
function percentWords(n: number): string {
  if (n > 0 && n < 1) return "under 1%";
  return `${Math.floor(n)}%`;
}

// The progress in words, without the format: "Page 120 of 350 (34%)",
// "45%", "5h 30m of 11h 15m (48%)", "5h 30m listened".
export function describeProgress(progress: ProgressRecord): string {
  const percent = progressPercent(progress);
  if (progress.unit === "PERCENT") return `${String(progress.position)}%`;
  if (progress.unit === "PAGES") {
    if (progress.total === null) return `Page ${progress.position}`;
    return `Page ${progress.position} of ${progress.total} (${percentWords(percent ?? 0)})`;
  }
  if (progress.total === null) return `${formatDuration(progress.position)} listened`;
  return `${formatDuration(progress.position)} of ${formatDuration(progress.total)} (${percentWords(percent ?? 0)})`;
}

// "Audiobook: 5h 30m of 11h 15m (48%)".
export function describeFormatProgress(progress: ProgressRecord): string {
  return `${PROGRESS_FORMAT_LABELS[progress.format] ?? progress.format}: ${describeProgress(progress)}`;
}

// The values the edit form starts from for a saved record.
export function progressInputValues(progress: ProgressRecord): ProgressInput {
  const asText = (n: number) =>
    progress.unit === "MINUTES" ? durationInputValue(n) : String(n);
  return {
    format: progress.format,
    unit: progress.unit,
    position: asText(progress.position),
    total: progress.total === null ? "" : asText(progress.total),
  };
}

// A finished book's progress isn't shown on its card; every other status
// shows where the owner is (or stopped).
export function statusShowsProgress(status: string): boolean {
  return status !== "READ";
}
