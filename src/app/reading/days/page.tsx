import Link from "next/link";
import { ReadingNav } from "@/components/ReadingEntryList";
import { StatTile } from "@/components/StatTile";
import { SavedNotice } from "@/components/SavedNotice";
import { RunningTimerNotice } from "@/components/EntryTimerSection";
import {
  calendarWeeks,
  dayInZone,
  describeCurrentDays,
  describeCurrentWeeks,
  describeRunDates,
  shortDay,
  summarizeReadingDays,
  type CalendarDay,
} from "@/lib/readingDays";
import {
  getRunningTimer,
  listRecentSessions,
  loadReadingDayTotals,
  readingTimeZone,
} from "@/lib/readingTimer";
import { formatListeningTime } from "@/lib/listeningFormat";
import { PROGRESS_FORMAT_LABELS } from "@/lib/formatProgressFields";

export const dynamic = "force-dynamic";

const h2Class = "section-title font-display text-lg font-medium text-foreground-strong";

const LEVEL_CLASS: Record<CalendarDay["level"], string> = {
  0: "bg-surface",
  1: "bg-accent-soft",
  2: "bg-accent",
  3: "bg-accent-strong",
};

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function dayLabel(day: CalendarDay, today: string): string {
  const when = shortDay(day.day, today);
  if (day.future) return `${when}: still to come`;
  return day.seconds > 0 ? `${when}: read ${formatListeningTime(day.seconds)}` : `${when}: no reading`;
}

// Reading days and streaks (issue #110): which days the owner read, from
// timed and added sessions plus Audiobookshelf listening. Built to show
// history, not guilt: it leads with days read, a run that ended is shown
// as a past run, and a day not read yet never ends one.
export default async function ReadingDaysPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const zone = await readingTimeZone();
  const [dayTotals, recent, running] = await Promise.all([
    loadReadingDayTotals(zone),
    listRecentSessions(),
    getRunningTimer(),
  ]);
  const today = dayInZone(new Date(), zone);
  const summary = summarizeReadingDays(dayTotals, today);
  const weeks = calendarWeeks(dayTotals, today, 12);
  const weeksLine = describeCurrentWeeks(summary);
  const longest = summary.longestRun;
  const longestWeeks = summary.longestWeekRun;

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Reading days</h1>
      <ReadingNav current="days" />
      {running && <RunningTimerNotice timer={running} />}
      <p className="mb-4 text-sm text-foreground-muted">
        Every day you read: sessions timed or added on a book&apos;s page in the{" "}
        <Link href="/reading" className="text-link underline">
          reading tracker
        </Link>
        , plus listening from Audiobookshelf. Reading in bursts counts just the same.
      </p>

      <section className="mb-6 space-y-3" aria-labelledby="days-now">
        <h2 id="days-now" className={h2Class}>
          Lately
        </h2>
        <p className="text-foreground">{describeCurrentDays(summary)}</p>
        {weeksLine && <p className="text-foreground">{weeksLine}</p>}
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          <StatTile label="Days read this week" value={summary.daysThisWeek} />
          <StatTile
            label="Read this week"
            value={summary.secondsThisWeek}
            display={summary.secondsThisWeek > 0 ? formatListeningTime(summary.secondsThisWeek) : "None yet"}
          />
          <StatTile label="Days read this month" value={summary.daysThisMonth} />
          <StatTile
            label="Read this month"
            value={summary.secondsThisMonth}
            display={
              summary.secondsThisMonth > 0 ? formatListeningTime(summary.secondsThisMonth) : "None yet"
            }
          />
        </div>
      </section>

      <section className="mb-6 space-y-2" aria-labelledby="days-calendar">
        <h2 id="days-calendar" className={h2Class}>
          The last 12 weeks
        </h2>
        <div className="overflow-x-auto">
          <table className="border-separate border-spacing-1 text-xs text-foreground-muted">
            <caption className="sr-only">Reading by day for the last 12 weeks, Monday to Sunday</caption>
            <thead>
              <tr>
                <th scope="col" className="sr-only">
                  Week of
                </th>
                {WEEKDAYS.map((d) => (
                  <th key={d} scope="col" className="font-normal">
                    {d}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {weeks.map((week) => (
                <tr key={week.start}>
                  <th scope="row" className="pr-2 text-right font-normal">
                    {shortDay(week.start, today)}
                  </th>
                  {week.days.map((day) => (
                    <td key={day.day} className="p-0">
                      <span
                        role="img"
                        aria-label={dayLabel(day, today)}
                        title={dayLabel(day, today)}
                        className={`block h-6 w-6 rounded-md border ${
                          day.future ? "border-dashed border-perforation opacity-40" : "border-perforation"
                        } ${LEVEL_CLASS[day.level]} ${day.day === today ? "ring-2 ring-link" : ""}`}
                      />
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="text-xs text-foreground-muted">
          Lighter squares are shorter days: under 15 minutes, under 45 minutes, then 45 minutes or more. Today
          has an outline.
        </p>
      </section>

      {summary.totalDays > 0 && (
        <section className="mb-6 space-y-2 text-sm text-foreground" aria-labelledby="days-history">
          <h2 id="days-history" className={h2Class}>
            Your history
          </h2>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              {summary.totalDays} day{summary.totalDays === 1 ? "" : "s"} with reading in all.
            </li>
            {longest && longest.length > 1 && (
              <li>
                Most days in a row: {longest.length} ({describeRunDates(longest, today)}).
              </li>
            )}
            {longestWeeks && longestWeeks.length > 1 && (
              <li>
                Most weeks in a row with reading: {longestWeeks.length} (weeks of{" "}
                {describeRunDates(longestWeeks, today)}).
              </li>
            )}
          </ul>
        </section>
      )}

      <section className="space-y-2 text-sm" aria-labelledby="days-sessions">
        <h2 id="days-sessions" className={h2Class}>
          Recent sessions
        </h2>
        {recent.length === 0 ? (
          <p className="text-foreground-muted">
            No timed sessions yet. Open a book from the{" "}
            <Link href="/reading?status=reading" className="text-link underline">
              Currently Reading
            </Link>{" "}
            list and press Start the timer. Audiobookshelf listening shows on each book&apos;s catalog page.
          </p>
        ) : (
          <ul className="space-y-1 text-foreground" aria-label="Recent reading sessions">
            {recent.map((s) => (
              <li key={s.id}>
                {shortDay(s.day, today)}:{" "}
                <Link href={`/reading/${s.entry.id}`} className="text-link underline">
                  {s.entry.title}
                </Link>
                , {formatListeningTime(s.seconds ?? 0)} ({PROGRESS_FORMAT_LABELS[s.format].toLowerCase()})
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
