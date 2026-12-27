import { prisma } from "@/lib/prisma";
import { isProgressFormat, parseDuration, type ProgressFormatValue } from "@/lib/formatProgressFields";
import { addDays, dayInZone, isDay, isTimeZone, mergeDayTotals, type DayTotal } from "@/lib/readingDays";

// The reading timer and reading sessions (issue #110). A session is started
// with the timer on a reading tracker entry's page and stopped there, or
// added afterwards by hand. At most one timer runs at a time, across every
// book, and it lives in the database so it keeps running when the page is
// closed or opened on another device. Sessions never change the entry's
// status, progress (unless the stop form saves progress, which goes through
// src/lib/formatProgress.ts) or anything in the catalog.

// A timer left running longer than this is almost surely forgotten, so
// stopping it asks how long the owner actually read.
export const MAX_UNEDITED_SECONDS = 16 * 60 * 60;
// The longest time one session can be given by hand.
export const MAX_SESSION_MINUTES = 24 * 60;

export type TimerResult<T = object> = ({ ok: true } & T) | { error: string };

// The time zone for days when none comes from the browser: the
// READING_TIME_ZONE setting, then the server's own.
export function defaultTimeZone(): string {
  const configured = process.env.READING_TIME_ZONE?.trim();
  if (configured && isTimeZone(configured)) return configured;
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function zoneOrDefault(raw: string | undefined): string {
  const text = raw?.trim() ?? "";
  return isTimeZone(text) ? text : defaultTimeZone();
}

// The running timer, if any, with its book's title.
export async function getRunningTimer() {
  return prisma.readingSession.findFirst({
    where: { endedAt: null },
    orderBy: { startedAt: "desc" },
    include: { entry: { select: { id: true, title: true } } },
  });
}

export type RunningTimer = NonNullable<Awaited<ReturnType<typeof getRunningTimer>>>;

// Starts the timer on an entry. Refused while another timer runs, so time is
// never counted twice.
export async function startTimer(
  entryId: string,
  format: string,
  timeZone: string,
  now: Date = new Date(),
): Promise<TimerResult<{ id: string }>> {
  if (!isProgressFormat(format)) return { error: "Choose a format" };
  const zone = zoneOrDefault(timeZone);
  try {
    return await prisma.$transaction(
      async (tx) => {
        const running = await tx.readingSession.findFirst({ where: { endedAt: null }, select: { id: true } });
        if (running) return { error: "The timer is already running. Stop it before starting another." };
        const entry = await tx.readingEntry.findUnique({ where: { id: entryId }, select: { id: true } });
        if (!entry) return { error: "That book is no longer in your reading tracker" };
        const session = await tx.readingSession.create({
          data: { entryId, format, startedAt: now, day: dayInZone(now, zone), timeZone: zone },
        });
        return { ok: true as const, id: session.id };
      },
      { isolationLevel: "Serializable" },
    );
  } catch (err) {
    // Two starts at once: the other one won.
    if ((err as { code?: string }).code === "P2034") {
      return { error: "The timer is already running. Stop it before starting another." };
    }
    throw err;
  }
}

// How many seconds to save for a stopped timer: the time typed in, or the
// time the timer ran when that's left blank.
export function stoppedSeconds(
  startedAt: Date,
  timeRead: string,
  now: Date,
): { seconds: number } | { error: string } {
  const elapsed = Math.max(0, Math.floor((now.getTime() - startedAt.getTime()) / 1000));
  if (!timeRead.trim()) {
    if (elapsed > MAX_UNEDITED_SECONDS) {
      return {
        error:
          "The timer ran for more than 16 hours, so it was probably left on. Enter how long you read, such as 1:15.",
      };
    }
    return { seconds: elapsed };
  }
  const minutes = parseDuration(timeRead);
  if (minutes === null || minutes < 1 || minutes > MAX_SESSION_MINUTES) {
    return { error: "Time read must be a time from 1 minute to 24 hours, such as 45m or 1:15" };
  }
  return { seconds: minutes * 60 };
}

// Stops the running timer, saving the time read. `timeRead` may be blank
// to use the time the timer ran.
export async function stopTimer(
  timeRead: string,
  now: Date = new Date(),
): Promise<TimerResult<{ id: string; entryId: string; format: ProgressFormatValue; seconds: number }>> {
  const running = await prisma.readingSession.findFirst({ where: { endedAt: null } });
  if (!running) return { error: "The timer isn't running" };
  const result = stoppedSeconds(running.startedAt, timeRead, now);
  if ("error" in result) return result;
  // Only a still-running session is stopped, in case it was stopped or
  // discarded in another tab meanwhile.
  const { count } = await prisma.readingSession.updateMany({
    where: { id: running.id, endedAt: null },
    data: { endedAt: now, seconds: result.seconds },
  });
  if (count === 0) return { error: "The timer isn't running" };
  return {
    ok: true,
    id: running.id,
    entryId: running.entryId,
    format: running.format,
    seconds: result.seconds,
  };
}

// Throws the running timer away without saving any time. Returns false when
// no timer was running.
export async function discardTimer(): Promise<boolean> {
  const { count } = await prisma.readingSession.deleteMany({ where: { endedAt: null } });
  return count > 0;
}

export interface AddSessionInput {
  format: string;
  day: string;
  timeRead: string;
  timeZone: string;
}

// Adds a session that wasn't timed, such as reading before bed without the
// timer. The day can't be after today.
export async function addReadingSession(
  entryId: string,
  input: AddSessionInput,
  now: Date = new Date(),
): Promise<TimerResult<{ id: string }>> {
  if (!isProgressFormat(input.format)) return { error: "Choose a format" };
  const zone = zoneOrDefault(input.timeZone);
  const day = input.day.trim();
  if (!isDay(day)) return { error: "Choose the day you read" };
  const today = dayInZone(now, zone);
  // A day ahead is allowed, for a browser a little ahead of the server's
  // idea of the owner's day.
  if (day > addDays(today, 1)) return { error: "The day can't be in the future" };
  const minutes = parseDuration(input.timeRead);
  if (minutes === null || minutes < 1 || minutes > MAX_SESSION_MINUTES) {
    return { error: "Time read must be a time from 1 minute to 24 hours, such as 45m or 1:15" };
  }
  const entry = await prisma.readingEntry.findUnique({ where: { id: entryId }, select: { id: true } });
  if (!entry) return { error: "That book is no longer in your reading tracker" };
  // An untimed session has no real start time: today's is stamped now,
  // another day's at midday on that day, so it sorts with that day.
  const startedAt = day === today ? now : new Date(`${day}T12:00:00Z`);
  try {
    const session = await prisma.readingSession.create({
      data: {
        entryId,
        format: input.format,
        startedAt,
        endedAt: startedAt,
        seconds: minutes * 60,
        day,
        timeZone: zone,
      },
    });
    return { ok: true, id: session.id };
  } catch (err) {
    if ((err as { code?: string }).code === "P2003") {
      return { error: "That book is no longer in your reading tracker" };
    }
    throw err;
  }
}

// Removes one finished session from an entry. Returns false when it was
// already gone (or is the running timer, which Discard handles).
export async function deleteReadingSession(entryId: string, sessionId: string): Promise<boolean> {
  const { count } = await prisma.readingSession.deleteMany({
    where: { id: sessionId, entryId, endedAt: { not: null } },
  });
  return count > 0;
}

// An entry's finished sessions, newest first, with the total time read.
export async function listEntrySessions(entryId: string, take = 10) {
  const where = { entryId, endedAt: { not: null } };
  const [sessions, totals] = await Promise.all([
    prisma.readingSession.findMany({ where, orderBy: [{ day: "desc" }, { startedAt: "desc" }], take }),
    prisma.readingSession.aggregate({ where, _sum: { seconds: true }, _count: true }),
  ]);
  return { sessions, totalSeconds: totals._sum.seconds ?? 0, count: totals._count };
}

// Every day with reading: timed and added sessions, plus Audiobookshelf
// listening sessions (already filed by day there), with the time each day.
export async function loadReadingDayTotals(): Promise<DayTotal[]> {
  const [timed, listened] = await Promise.all([
    prisma.readingSession.groupBy({
      by: ["day"],
      where: { endedAt: { not: null } },
      _sum: { seconds: true },
    }),
    prisma.listeningSession.groupBy({ by: ["day"], _sum: { secondsListened: true } }),
  ]);
  return mergeDayTotals(
    timed.map((row) => ({ day: row.day, seconds: row._sum.seconds ?? 0 })),
    listened.map((row) => ({ day: row.day, seconds: row._sum.secondsListened ?? 0 })),
  );
}

// The time zone "today" is worked out in on the Reading days page: the one
// the latest session was started in, else the default.
export async function readingTimeZone(): Promise<string> {
  const latest = await prisma.readingSession.findFirst({
    orderBy: { startedAt: "desc" },
    select: { timeZone: true },
  });
  return zoneOrDefault(latest?.timeZone);
}

// The latest finished sessions across every book, for the Reading days page.
export async function listRecentSessions(take = 15) {
  return prisma.readingSession.findMany({
    where: { endedAt: { not: null } },
    orderBy: [{ day: "desc" }, { startedAt: "desc" }],
    take,
    include: { entry: { select: { id: true, title: true } } },
  });
}
