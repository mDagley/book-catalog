import Link from "next/link";
import type { ReadingSession } from "@prisma/client";
import {
  addReadingSessionAction,
  discardReadingTimer,
  removeReadingSession,
  startReadingTimer,
  stopReadingTimer,
} from "@/lib/actions/readingTimer";
import {
  describeProgress,
  PROGRESS_FORMAT_LABELS,
  PROGRESS_UNITS_BY_FORMAT,
  progressInputValues,
  type ProgressFormatValue,
  type ProgressInput,
  type ProgressRecord,
} from "@/lib/formatProgressFields";
import { formatListeningTime } from "@/lib/listeningFormat";
import { shortDay } from "@/lib/readingDays";
import type { RunningTimer } from "@/lib/readingTimer";
import { AddSessionForm, StartTimerForm, StopTimerForm, TimerElapsed } from "@/components/ReadingTimer";

const h2Class = "section-title font-display text-lg font-medium text-foreground-strong";

// "7:42 PM" in the time zone the timer was started in.
function startTime(timer: RunningTimer): string {
  try {
    return timer.startedAt.toLocaleTimeString("en-US", {
      hour: "numeric",
      minute: "2-digit",
      timeZone: timer.timeZone,
    });
  } catch {
    return timer.startedAt.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
  }
}

// One line about the running timer, for the reading tracker and Reading
// days pages: which book, and how long so far.
export function RunningTimerNotice({ timer, now = new Date() }: { timer: RunningTimer; now?: Date }) {
  const initialSeconds = Math.max(0, Math.floor((now.getTime() - timer.startedAt.getTime()) / 1000));
  return (
    <p
      role="status"
      className="mb-4 flex flex-wrap items-center gap-x-2 rounded-2xl border-2 border-dashed border-accent-strong bg-accent-soft px-3 py-2 text-sm text-foreground"
    >
      <span>
        Reading timer running for{" "}
        <Link href={`/reading/${timer.entry.id}#timer`} className="text-link underline">
          {timer.entry.title}
        </Link>{" "}
        ({PROGRESS_FORMAT_LABELS[timer.format].toLowerCase()}), started {startTime(timer)}:
      </span>
      <TimerElapsed startedAt={timer.startedAt.toISOString()} initialSeconds={initialSeconds} />
    </p>
  );
}

// The Reading timer section of an entry's page (issue #110): start or stop
// the timer, add time read without it, and this book's sessions.
export function EntryTimerSection({
  entryId,
  progress,
  running,
  sessions,
  totalSeconds,
  sessionCount,
  now = new Date(),
}: {
  entryId: string;
  progress: ProgressRecord[];
  running: RunningTimer | null;
  sessions: ReadingSession[];
  totalSeconds: number;
  sessionCount: number;
  now?: Date;
}) {
  // New sessions start in the format whose progress was updated last.
  const defaultFormat = (progress[0]?.format as ProgressFormatValue | undefined) ?? "PRINT";
  const runningHere = running && running.entryId === entryId ? running : null;
  // Only the year matters here: this year's days are shown without it.
  const thisYear = now.toISOString().slice(0, 10);

  let stopDefaults: ProgressInput | null = null;
  let lastProgress: ProgressRecord | undefined;
  if (runningHere) {
    lastProgress = progress.find((p) => p.format === runningHere.format);
    // Unit and total carry over; how far you are starts blank, so stopping
    // without filling it in leaves progress as it was.
    stopDefaults = lastProgress
      ? { ...progressInputValues(lastProgress), position: "" }
      : {
          format: runningHere.format,
          unit: PROGRESS_UNITS_BY_FORMAT[runningHere.format][0],
          position: "",
          total: "",
        };
  }

  return (
    <section id="timer" className="mb-6 space-y-3" aria-labelledby="timer-heading">
      <h2 id="timer-heading" className={h2Class}>
        Reading timer
      </h2>

      {runningHere && stopDefaults ? (
        <div className="space-y-3">
          <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-foreground">
            <span>
              Running since {startTime(runningHere)} (
              {PROGRESS_FORMAT_LABELS[runningHere.format].toLowerCase()}):
            </span>
            <TimerElapsed
              startedAt={runningHere.startedAt.toISOString()}
              initialSeconds={Math.max(
                0,
                Math.floor((now.getTime() - runningHere.startedAt.getTime()) / 1000),
              )}
            />
          </p>
          <p className="text-xs text-foreground-muted">
            The timer keeps running if you close this page. Come back here to stop it.
          </p>
          {lastProgress && (
            <p className="text-xs text-foreground-muted">
              Last saved progress: {describeProgress(lastProgress)}
            </p>
          )}
          <StopTimerForm
            action={stopReadingTimer.bind(null, entryId)}
            sessionId={runningHere.id}
            format={runningHere.format}
            progressDefaults={stopDefaults}
          />
          <form action={discardReadingTimer.bind(null, entryId)}>
            <input type="hidden" name="sessionId" value={runningHere.id} />
            <button type="submit" className="text-xs text-link underline">
              Discard this timer without saving any time
            </button>
          </form>
        </div>
      ) : running ? (
        <p className="text-sm text-foreground">
          The timer is running for{" "}
          <Link href={`/reading/${running.entry.id}#timer`} className="text-link underline">
            {running.entry.title}
          </Link>
          . Stop it there to time this book.
        </p>
      ) : (
        <>
          <p className="text-sm text-foreground-muted">
            Start the timer when you sit down to read, and stop it when you&apos;re done. Each session counts
            toward your{" "}
            <Link href="/reading/days" className="text-link underline">
              reading days
            </Link>
            .
          </p>
          <StartTimerForm action={startReadingTimer.bind(null, entryId)} defaultFormat={defaultFormat} />
        </>
      )}

      <details className="text-sm">
        <summary className="cursor-pointer text-link underline">Read without the timer? Add the time</summary>
        <div className="mt-3">
          <AddSessionForm
            action={addReadingSessionAction.bind(null, entryId)}
            defaultFormat={defaultFormat}
          />
        </div>
      </details>

      {sessionCount > 0 && (
        <div className="space-y-2 text-sm">
          <p className="text-foreground">
            {formatListeningTime(totalSeconds)} read across {sessionCount} session
            {sessionCount === 1 ? "" : "s"}
            {sessionCount > sessions.length ? `. The ${sessions.length} most recent:` : ":"}
          </p>
          <ul className="space-y-1" aria-label="Reading sessions for this book">
            {sessions.map((s) => (
              <li key={s.id} className="flex flex-wrap items-center gap-x-2">
                <span>
                  {shortDay(s.day, thisYear)}: {formatListeningTime(s.seconds ?? 0)},{" "}
                  {PROGRESS_FORMAT_LABELS[s.format].toLowerCase()}
                </span>
                <form action={removeReadingSession.bind(null, entryId, s.id)}>
                  <button
                    type="submit"
                    className="text-xs text-link underline"
                    aria-label={`Remove the ${shortDay(s.day, thisYear)} session`}
                  >
                    Remove
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
