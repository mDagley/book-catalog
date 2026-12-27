import { describe, it, expect, afterEach, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  addReadingSession,
  deleteReadingSession,
  discardTimer,
  getRunningTimer,
  listEntrySessions,
  loadReadingDayTotals,
  startTimer,
  stopTimer,
  stoppedSeconds,
  TIMER_GONE_ERROR,
} from "@/lib/readingTimer";

// Titles unique to this file, so nothing here collides with other test files'
// fixtures.
const PREFIX = "Reading Timer Fixture";
const ABS_ITEM = "reading-timer-fixture-item";

async function cleanUp() {
  // Sessions go with their entry (onDelete: Cascade). A running timer left by
  // another file would block starts here, so clear any.
  await prisma.readingSession.deleteMany({ where: { endedAt: null } });
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.listeningSession.deleteMany({ where: { absItemId: ABS_ITEM } });
}

beforeEach(cleanUp);
afterEach(cleanUp);

async function entry(name = "Book") {
  return prisma.readingEntry.create({ data: { title: `${PREFIX} ${name}`, status: "READING" } });
}

const at = (iso: string) => new Date(iso);

describe("the reading timer", () => {
  it("starts, runs on one book at a time, and stops with the time read", async () => {
    const a = await entry("A");
    const b = await entry("B");
    const started = await startTimer(a.id, "AUDIOBOOK", "America/Chicago", at("2026-12-27T03:00:00Z"));
    expect(started).toMatchObject({ ok: true });

    const running = await getRunningTimer();
    expect(running).toMatchObject({ entryId: a.id, format: "AUDIOBOOK", endedAt: null, seconds: null });
    // 3 AM UTC is still the evening of Dec 26 in Chicago.
    expect(running?.day).toBe("2026-12-26");
    expect(running?.entry.title).toBe(`${PREFIX} A`);

    expect(await startTimer(b.id, "PRINT", "America/Chicago")).toEqual({
      error: "The timer is already running. Stop it before starting another.",
    });

    const id = (started as { id: string }).id;
    const stopped = await stopTimer(id, "", at("2026-12-27T03:42:30Z"));
    expect(stopped).toMatchObject({ ok: true, entryId: a.id, format: "AUDIOBOOK", seconds: 42 * 60 + 30 });
    expect(await getRunningTimer()).toBeNull();
    expect(await stopTimer(id, "")).toEqual({ error: TIMER_GONE_ERROR });

    // Now another book can be timed.
    expect(await startTimer(b.id, "PRINT", "America/Chicago")).toMatchObject({ ok: true });
  });

  it("uses a typed time when given, and asks for one after a forgotten timer", async () => {
    const a = await entry();
    const { id } = (await startTimer(a.id, "PRINT", "UTC", at("2026-12-26T08:00:00Z"))) as { id: string };
    // 20 hours later: left on by mistake.
    expect(await stopTimer(id, "", at("2026-12-27T04:00:00Z"))).toEqual({
      error: expect.stringMatching(/probably left on/),
    });
    expect(await getRunningTimer()).not.toBeNull();
    expect(await stopTimer(id, "1:15", at("2026-12-27T04:00:00Z"))).toMatchObject({
      ok: true,
      seconds: 75 * 60,
    });
  });

  it("refuses a bad time read", () => {
    const start = at("2026-12-27T00:00:00Z");
    expect(stoppedSeconds(start, "soon", at("2026-12-27T01:00:00Z"))).toHaveProperty("error");
    expect(stoppedSeconds(start, "0", at("2026-12-27T01:00:00Z"))).toHaveProperty("error");
    expect(stoppedSeconds(start, "25:00", at("2026-12-27T01:00:00Z"))).toHaveProperty("error");
    expect(stoppedSeconds(start, "45m", at("2026-12-27T01:00:00Z"))).toEqual({ seconds: 2700 });
  });

  it("discards a timer without saving time", async () => {
    const a = await entry();
    const { id } = (await startTimer(a.id, "EBOOK", "UTC")) as { id: string };
    expect(await discardTimer("")).toBe(false);
    expect(await discardTimer(id)).toBe(true);
    expect(await discardTimer(id)).toBe(false);
    expect((await listEntrySessions(a.id)).count).toBe(0);
  });

  it("refuses a bad format or a missing book, and falls back from a bad time zone", async () => {
    const a = await entry();
    expect(await startTimer(a.id, "SCROLL", "UTC")).toEqual({ error: "Choose a format" });
    expect(await startTimer("no-such-entry", "PRINT", "UTC")).toEqual({
      error: "That book is no longer in your reading tracker",
    });
    expect(await startTimer(a.id, "PRINT", "Not/AZone")).toMatchObject({ ok: true });
    const running = await getRunningTimer();
    expect(running?.timeZone).not.toBe("Not/AZone");
  });

  it("never changes the book's status or progress", async () => {
    const a = await entry();
    const { id } = (await startTimer(a.id, "PRINT", "UTC")) as { id: string };
    await stopTimer(id, "30m");
    const after = await prisma.readingEntry.findUniqueOrThrow({
      where: { id: a.id },
      include: { progress: true },
    });
    expect(after.status).toBe("READING");
    expect(after.progress).toEqual([]);
  });
});

describe("added sessions", () => {
  it("adds time read without the timer, and removes it", async () => {
    const a = await entry();
    const now = at("2026-12-27T18:00:00Z");
    const added = await addReadingSession(
      a.id,
      { format: "PRINT", day: "2026-12-25", timeRead: "1h 10m", timeZone: "America/Chicago" },
      now,
    );
    expect(added).toMatchObject({ ok: true });
    await addReadingSession(
      a.id,
      { format: "EBOOK", day: "2026-12-27", timeRead: "20m", timeZone: "UTC" },
      now,
    );

    const listed = await listEntrySessions(a.id);
    expect(listed.count).toBe(2);
    expect(listed.totalSeconds).toBe(90 * 60);
    expect(listed.sessions.map((s) => s.day)).toEqual(["2026-12-27", "2026-12-25"]);

    const id = listed.sessions[0].id;
    expect(await deleteReadingSession(a.id, id)).toBe(true);
    expect(await deleteReadingSession(a.id, id)).toBe(false);
    expect((await listEntrySessions(a.id)).count).toBe(1);
  });

  it("refuses a future day, a bad time or a missing book", async () => {
    const a = await entry();
    const now = at("2026-12-27T18:00:00Z");
    const base = { format: "PRINT", day: "2026-12-26", timeRead: "30m", timeZone: "UTC" };
    expect(await addReadingSession(a.id, { ...base, day: "2027-01-05" }, now)).toEqual({
      error: "The day can't be in the future",
    });
    expect(await addReadingSession(a.id, { ...base, day: "nope" }, now)).toEqual({
      error: "Choose the day you read",
    });
    expect(await addReadingSession(a.id, { ...base, timeRead: "lots" }, now)).toHaveProperty("error");
    expect(await addReadingSession("no-such-entry", base, now)).toEqual({
      error: "That book is no longer in your reading tracker",
    });
  });

  it("doesn't remove the running timer as a session", async () => {
    const a = await entry();
    await startTimer(a.id, "PRINT", "UTC");
    const running = await getRunningTimer();
    expect(await deleteReadingSession(a.id, running!.id)).toBe(false);
    expect(await getRunningTimer()).not.toBeNull();
  });
});

describe("loadReadingDayTotals", () => {
  it("adds up timed sessions and Audiobookshelf listening by day, leaving out a running timer", async () => {
    const a = await entry();
    const now = at("2026-12-27T18:00:00Z");
    await addReadingSession(
      a.id,
      { format: "PRINT", day: "2026-12-20", timeRead: "30m", timeZone: "UTC" },
      now,
    );
    await prisma.listeningSession.create({
      data: {
        id: `${ABS_ITEM}-1`,
        absItemId: ABS_ITEM,
        day: "2026-12-20",
        startedAt: at("2026-12-20T20:00:00Z"),
        endedAt: at("2026-12-20T20:15:00Z"),
        secondsListened: 900,
        startPosition: 0,
        endPosition: 900,
      },
    });
    await startTimer(a.id, "PRINT", "UTC", at("2026-12-21T10:00:00Z"));

    const totals = await loadReadingDayTotals("UTC");
    expect(totals.find((t) => t.day === "2026-12-20")?.seconds).toBeGreaterThanOrEqual(45 * 60);
    expect(totals.find((t) => t.day === "2026-12-21")).toBeUndefined();
  });

  it("files listening by the reader's own day, not Audiobookshelf's", async () => {
    await prisma.listeningSession.create({
      data: {
        id: `${ABS_ITEM}-tz`,
        absItemId: ABS_ITEM,
        // Audiobookshelf (on UTC) filed it under Dec 27; in Chicago it was Dec 26.
        day: "2026-12-27",
        startedAt: at("2026-12-27T03:00:00Z"),
        endedAt: at("2026-12-27T03:20:00Z"),
        secondsListened: 1200,
        startPosition: 0,
        endPosition: 1200,
      },
    });
    const totals = await loadReadingDayTotals("America/Chicago");
    expect(totals.find((t) => t.day === "2026-12-26")?.seconds).toBeGreaterThanOrEqual(1200);
    expect(totals.find((t) => t.day === "2026-12-27")).toBeUndefined();
  });

  it("counts time once when a timed audiobook session overlaps Audiobookshelf listening", async () => {
    const book = await prisma.book.create({ data: { title: `${PREFIX} Linked Book` } });
    await prisma.audiobookCopy.create({ data: { bookId: book.id, absItemId: ABS_ITEM } });
    const a = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Linked`, status: "READING", bookId: book.id },
    });
    try {
      // Timed 19:00-20:00; Audiobookshelf logged 19:30-20:15 on the same copy.
      const { id } = (await startTimer(a.id, "AUDIOBOOK", "UTC", at("2026-12-15T19:00:00Z"))) as {
        id: string;
      };
      await stopTimer(id, "", at("2026-12-15T20:00:00Z"));
      await prisma.listeningSession.create({
        data: {
          id: `${ABS_ITEM}-overlap`,
          absItemId: ABS_ITEM,
          day: "2026-12-15",
          startedAt: at("2026-12-15T19:30:00Z"),
          endedAt: at("2026-12-15T20:15:00Z"),
          secondsListened: 45 * 60,
          startPosition: 0,
          endPosition: 2700,
        },
      });
      const totals = await loadReadingDayTotals("UTC");
      // 30 minutes timed alone plus 45 listened, not 60 + 45.
      expect(totals.find((t) => t.day === "2026-12-15")?.seconds).toBe(75 * 60);
    } finally {
      await prisma.readingEntry.delete({ where: { id: a.id } });
      await prisma.audiobookCopy.deleteMany({ where: { absItemId: ABS_ITEM } });
      await prisma.book.delete({ where: { id: book.id } });
    }
  });
});
