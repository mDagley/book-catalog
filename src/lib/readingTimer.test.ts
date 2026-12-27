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

    const stopped = await stopTimer("", at("2026-12-27T03:42:30Z"));
    expect(stopped).toMatchObject({ ok: true, entryId: a.id, format: "AUDIOBOOK", seconds: 42 * 60 + 30 });
    expect(await getRunningTimer()).toBeNull();
    expect(await stopTimer("")).toEqual({ error: "The timer isn't running" });

    // Now another book can be timed.
    expect(await startTimer(b.id, "PRINT", "America/Chicago")).toMatchObject({ ok: true });
  });

  it("uses a typed time when given, and asks for one after a forgotten timer", async () => {
    const a = await entry();
    await startTimer(a.id, "PRINT", "UTC", at("2026-12-26T08:00:00Z"));
    // 20 hours later: left on by mistake.
    expect(await stopTimer("", at("2026-12-27T04:00:00Z"))).toEqual({
      error: expect.stringMatching(/probably left on/),
    });
    expect(await getRunningTimer()).not.toBeNull();
    expect(await stopTimer("1:15", at("2026-12-27T04:00:00Z"))).toMatchObject({ ok: true, seconds: 75 * 60 });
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
    await startTimer(a.id, "EBOOK", "UTC");
    expect(await discardTimer()).toBe(true);
    expect(await discardTimer()).toBe(false);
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
    await startTimer(a.id, "PRINT", "UTC");
    await stopTimer("30m");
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

    const totals = await loadReadingDayTotals();
    expect(totals.find((t) => t.day === "2026-12-20")?.seconds).toBeGreaterThanOrEqual(45 * 60);
    expect(totals.find((t) => t.day === "2026-12-21")).toBeUndefined();
  });
});
