// Reading days and streaks (issue #110): which calendar days the owner read
// on, and the runs of days and weeks in a row. Imports nothing, so client
// components and tests can use it without Prisma. The loading side is
// src/lib/readingTimer.ts.
//
// The owner reads in bursts around a heavy work schedule, so nothing here
// treats a gap as a failure: a run that ended is history, today not read
// yet never ends a run, and the page leads with days read rather than a
// count that drops to zero. Days are YYYY-MM-DD strings in the owner's own
// time zone; day arithmetic is done on UTC dates so no time zone or summer
// time change can shift a day.

const DAY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;

// A real calendar day written as YYYY-MM-DD.
export function isDay(raw: string): boolean {
  const m = DAY_RE.exec(raw);
  if (!m) return false;
  const date = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
  return date.toISOString().slice(0, 10) === raw;
}

// An IANA time zone name the runtime knows, such as "America/Chicago".
export function isTimeZone(raw: string): boolean {
  if (!raw || raw.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: raw });
    return true;
  } catch {
    return false;
  }
}

// The calendar day a moment falls on in a time zone.
export function dayInZone(date: Date, timeZone: string): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return `${get("year")}-${get("month")}-${get("day")}`;
}

function toUtc(day: string): number {
  const [y, m, d] = day.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

function fromUtc(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(day: string, n: number): string {
  return fromUtc(toUtc(day) + n * DAY_MS);
}

// Days from a to b (positive when b is later).
export function daysBetween(a: string, b: string): number {
  return Math.round((toUtc(b) - toUtc(a)) / DAY_MS);
}

// The Monday that starts the week a day is in.
export function weekStartOf(day: string): string {
  // getUTCDay: 0 is Sunday. Monday-based offset: Monday 0 ... Sunday 6.
  const offset = (new Date(toUtc(day)).getUTCDay() + 6) % 7;
  return addDays(day, -offset);
}

export interface DayTotal {
  day: string;
  seconds: number;
}

// A run of days (or weeks) in a row. For weeks, start and end are the
// Mondays that start the first and last week.
export interface Run {
  length: number;
  start: string;
  end: string;
}

export interface ReadingDaysSummary {
  today: string;
  totalDays: number;
  lastDay: string | null;
  // The run that includes today or yesterday, so a day not read yet never
  // ends it. Null when the last reading day was before yesterday.
  currentRun: Run | null;
  longestRun: Run | null;
  // Weeks with any reading, in a row, through this week or last week.
  currentWeekRun: Run | null;
  longestWeekRun: Run | null;
  daysThisWeek: number;
  secondsThisWeek: number;
  daysThisMonth: number;
  secondsThisMonth: number;
}

// Adds up seconds per day, dropping days with no time and bad days.
export function mergeDayTotals(...lists: DayTotal[][]): DayTotal[] {
  const totals = new Map<string, number>();
  for (const list of lists) {
    for (const { day, seconds } of list) {
      if (!isDay(day) || !(seconds > 0)) continue;
      totals.set(day, (totals.get(day) ?? 0) + seconds);
    }
  }
  return [...totals.entries()]
    .map(([day, seconds]) => ({ day, seconds }))
    .sort((a, b) => (a.day < b.day ? -1 : a.day > b.day ? 1 : 0));
}

// Runs of consecutive values, where `step` says how far apart neighbours are
// (1 for days, 7 for weeks). `sorted` holds unique days, oldest first.
function runsOf(sorted: string[], step: number): Run[] {
  const runs: Run[] = [];
  for (const day of sorted) {
    const last = runs[runs.length - 1];
    if (last && daysBetween(last.end, day) === step) {
      last.end = day;
      last.length += 1;
    } else {
      runs.push({ length: 1, start: day, end: day });
    }
  }
  return runs;
}

// The longest run; the most recent one wins a tie.
function longest(runs: Run[]): Run | null {
  let best: Run | null = null;
  for (const run of runs) {
    if (!best || run.length >= best.length) best = run;
  }
  return best;
}

export function summarizeReadingDays(dayTotals: DayTotal[], today: string): ReadingDaysSummary {
  // A day after today (an added session dated tomorrow, or a clock a little
  // ahead) counts once today reaches it, never before.
  const totals = mergeDayTotals(dayTotals).filter((t) => t.day <= today);
  const days = totals.map((t) => t.day);

  const dayRuns = runsOf(days, 1);
  const lastRun = dayRuns[dayRuns.length - 1] ?? null;
  const yesterday = addDays(today, -1);
  const currentRun = lastRun && lastRun.end >= yesterday ? lastRun : null;

  const weeks = [...new Set(days.map(weekStartOf))];
  const weekRuns = runsOf(weeks, 7);
  const lastWeekRun = weekRuns[weekRuns.length - 1] ?? null;
  const thisWeek = weekStartOf(today);
  const lastWeek = addDays(thisWeek, -7);
  const currentWeekRun = lastWeekRun && lastWeekRun.end >= lastWeek ? lastWeekRun : null;

  const monthPrefix = today.slice(0, 7);
  let daysThisWeek = 0;
  let secondsThisWeek = 0;
  let daysThisMonth = 0;
  let secondsThisMonth = 0;
  for (const { day, seconds } of totals) {
    if (day >= thisWeek) {
      daysThisWeek += 1;
      secondsThisWeek += seconds;
    }
    if (day.startsWith(monthPrefix)) {
      daysThisMonth += 1;
      secondsThisMonth += seconds;
    }
  }

  return {
    today,
    totalDays: days.length,
    lastDay: days[days.length - 1] ?? null,
    currentRun,
    longestRun: longest(dayRuns),
    currentWeekRun,
    longestWeekRun: longest(weekRuns),
    daysThisWeek,
    secondsThisWeek,
    daysThisMonth,
    secondsThisMonth,
  };
}

export interface TimeSpan {
  start: Date;
  end: Date;
}

// Seconds of `span` that the other spans cover, counting time covered by
// two of them only once.
export function overlapSeconds(span: TimeSpan, others: TimeSpan[]): number {
  const start = span.start.getTime();
  const end = span.end.getTime();
  if (!(end > start)) return 0;
  const clipped = others
    .map((o) => [Math.max(start, o.start.getTime()), Math.min(end, o.end.getTime())] as const)
    .filter(([a, b]) => b > a)
    .sort((x, y) => x[0] - y[0]);
  let covered = 0;
  let reach = start;
  for (const [a, b] of clipped) {
    const from = Math.max(a, reach);
    if (b > from) {
      covered += b - from;
      reach = b;
    }
  }
  return Math.floor(covered / 1000);
}

export interface CalendarDay {
  day: string;
  seconds: number;
  // 0 for no reading, then 1 (under 15 minutes), 2 (under 45) and 3.
  level: 0 | 1 | 2 | 3;
  future: boolean;
}

export interface CalendarWeek {
  start: string;
  days: CalendarDay[];
}

export function readingLevel(seconds: number): 0 | 1 | 2 | 3 {
  if (!(seconds > 0)) return 0;
  if (seconds < 15 * 60) return 1;
  if (seconds < 45 * 60) return 2;
  return 3;
}

// The last `weeks` weeks, Monday to Sunday, oldest first, ending with the
// week today is in. Days after today are marked future.
export function calendarWeeks(dayTotals: DayTotal[], today: string, weeks = 12): CalendarWeek[] {
  const totals = new Map(mergeDayTotals(dayTotals).map((t) => [t.day, t.seconds]));
  const firstWeek = addDays(weekStartOf(today), -7 * (weeks - 1));
  return Array.from({ length: weeks }, (_, w) => {
    const start = addDays(firstWeek, 7 * w);
    return {
      start,
      days: Array.from({ length: 7 }, (_, d) => {
        const day = addDays(start, d);
        const seconds = totals.get(day) ?? 0;
        return { day, seconds, level: readingLevel(seconds), future: day > today };
      }),
    };
  });
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

// "Dec 3" for a YYYY-MM-DD day, with the year when it isn't today's year.
export function shortDay(day: string, today?: string): string {
  const sameYear = today ? today.slice(0, 4) === day.slice(0, 4) : false;
  return new Date(`${day}T12:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    ...(sameYear ? {} : { year: "numeric" }),
    timeZone: "UTC",
  });
}

// "Dec 3 to Dec 9", or "Dec 3" for a run of one day.
export function describeRunDates(run: Run, today?: string): string {
  if (run.start === run.end) return shortDay(run.start, today);
  return `${shortDay(run.start, today)} to ${shortDay(run.end, today)}`;
}

// The line the Reading days page leads with. Never mentions a run ending:
// a gap is shown as when the owner last read, and today not read yet is
// just open.
export function describeCurrentDays(summary: ReadingDaysSummary): string {
  const { currentRun, lastDay, today } = summary;
  if (!lastDay) {
    return "No reading days yet. Start the timer on a book's page, or add time you read.";
  }
  if (currentRun) {
    const readToday = currentRun.end >= today;
    if (currentRun.length === 1) {
      return readToday ? "You read today." : "You read yesterday.";
    }
    return readToday
      ? `${plural(currentRun.length, "day")} in a row, including today.`
      : `${plural(currentRun.length, "day")} in a row, through yesterday.`;
  }
  return `You last read on ${shortDay(lastDay, today)}.`;
}

// Weeks with reading, in a row: the gentler streak for reading in bursts.
export function describeCurrentWeeks(summary: ReadingDaysSummary): string | null {
  const run = summary.currentWeekRun;
  if (!run) return null;
  const thisWeek = weekStartOf(summary.today);
  if (run.length === 1) {
    return run.end >= thisWeek ? "You've read this week." : "You read last week.";
  }
  return run.end >= thisWeek
    ? `You've read in ${plural(run.length, "week")} in a row, including this one.`
    : `You read in ${plural(run.length, "week")} in a row, through last week.`;
}
