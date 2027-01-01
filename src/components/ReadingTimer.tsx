"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import type { AddSessionFormState, StopTimerFormState } from "@/lib/actions/readingTimer";
import {
  PROGRESS_FORMAT_LABELS,
  PROGRESS_FORMAT_OPTIONS,
  type ProgressFormatValue,
  type ProgressInput,
} from "@/lib/formatProgressFields";
import { formatListeningTime } from "@/lib/listeningFormat";
import { ProgressFields } from "@/components/FormatProgressForm";
import { Button } from "@/components/ui/Button";

// The reading timer's forms (issue #110), on a reading tracker entry's page.

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  } catch {
    return "";
  }
}

// The browser's time zone, sent with the form so a session counts for the
// owner's own day. Filled in after the page loads; left blank, the server
// uses its default.
export function TimeZoneInput() {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.value = browserTimeZone();
  }, []);
  return <input ref={ref} type="hidden" name="timeZone" defaultValue="" />;
}

// Seconds since the timer started, counting up once a second. Starts from
// the server's count so the first render matches.
export function TimerElapsed({ startedAt, initialSeconds }: { startedAt: string; initialSeconds: number }) {
  const [seconds, setSeconds] = useState(initialSeconds);
  useEffect(() => {
    const start = new Date(startedAt).getTime();
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - start) / 1000)));
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [startedAt]);
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const clock = `${h > 0 ? `${h}:` : ""}${String(m).padStart(h > 0 ? 2 : 1, "0")}:${String(s).padStart(2, "0")}`;
  return (
    <span className="font-display text-2xl font-semibold tabular-nums text-foreground-strong">
      <span aria-hidden="true">{clock}</span>
      <span className="sr-only">{formatListeningTime(seconds)} so far</span>
    </span>
  );
}

function FormatSelect({ id, defaultValue }: { id: string; defaultValue: ProgressFormatValue }) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        Format
      </label>
      <select id={id} name="format" defaultValue={defaultValue} className={fieldClass}>
        {PROGRESS_FORMAT_OPTIONS.map((opt) => (
          <option key={opt.value} value={opt.value}>
            {opt.label}
          </option>
        ))}
      </select>
    </div>
  );
}

export function StartTimerForm({
  action,
  defaultFormat,
}: {
  action: (formData: FormData) => void | Promise<void>;
  defaultFormat: ProgressFormatValue;
}) {
  return (
    <form action={action} className="space-y-3">
      <TimeZoneInput />
      <FormatSelect id="timer-format" defaultValue={defaultFormat} />
      <Button type="submit" className="w-full">
        Start the timer
      </Button>
    </form>
  );
}

// Stops the running timer. Time read is optional (blank uses the timer's
// time); "how far you are" is optional and, when filled in, updates the
// session format's progress.
export function StopTimerForm({
  action,
  sessionId,
  format,
  progressDefaults,
}: {
  action: (state: StopTimerFormState, formData: FormData) => Promise<StopTimerFormState>;
  // The timer this page shows, so the form never stops a newer one.
  sessionId: string;
  format: ProgressFormatValue;
  progressDefaults: ProgressInput;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const progress = state.progress ?? progressDefaults;
  return (
    <form key={JSON.stringify(state)} action={formAction} className="space-y-4">
      <input type="hidden" name="sessionId" value={sessionId} />
      <div>
        <label htmlFor="timer-time-read" className="block text-sm font-medium text-foreground">
          Time read
        </label>
        <input
          id="timer-time-read"
          name="timeRead"
          inputMode="text"
          placeholder="Leave blank to use the timer"
          defaultValue={state.timeRead ?? ""}
          aria-describedby="timer-time-read-hint"
          className={fieldClass}
        />
        <p id="timer-time-read-hint" className={hintClass}>
          Optional. Leave blank to save the time the timer ran, or type how long you read, such as 45m or
          1:15, if you stopped reading a while ago.
        </p>
      </div>
      <p className="text-sm text-foreground">
        Where are you now in the {PROGRESS_FORMAT_LABELS[format].toLowerCase()}?
      </p>
      <ProgressFields
        values={{ ...progress, format }}
        saved={{}}
        fixedFormat
        optional
        idPrefix="timer-progress"
      />
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Saving..." : "Stop and save"}
      </Button>
    </form>
  );
}

function todayInBrowser(): string {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

// Adds a session that wasn't timed. The day starts as today in the browser.
export function AddSessionForm({
  action,
  defaultFormat,
}: {
  action: (state: AddSessionFormState, formData: FormData) => Promise<AddSessionFormState>;
  defaultFormat: ProgressFormatValue;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const dayRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (dayRef.current && !dayRef.current.value) dayRef.current.value = todayInBrowser();
  }, [state]);
  const values = state.values;
  return (
    <form key={JSON.stringify(state)} action={formAction} className="space-y-4">
      <TimeZoneInput />
      <FormatSelect
        id="session-format"
        defaultValue={(values?.format as ProgressFormatValue | undefined) ?? defaultFormat}
      />
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="session-day" className="block text-sm font-medium text-foreground">
            Day
          </label>
          <input
            ref={dayRef}
            id="session-day"
            name="day"
            type="date"
            required
            defaultValue={values?.day ?? ""}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="session-time-read" className="block text-sm font-medium text-foreground">
            Time read
          </label>
          <input
            id="session-time-read"
            name="timeRead"
            required
            inputMode="text"
            placeholder="45m"
            defaultValue={values?.timeRead ?? ""}
            aria-describedby="session-time-read-hint"
            className={fieldClass}
          />
          <p id="session-time-read-hint" className={hintClass}>
            Such as 45m, 1:15 or 1h 15m.
          </p>
        </div>
      </div>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={isPending} className="w-full">
        {isPending ? "Saving..." : "Add the time"}
      </Button>
    </form>
  );
}
