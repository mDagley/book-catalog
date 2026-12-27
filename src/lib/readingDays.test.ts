import { describe, it, expect } from "vitest";
import {
  addDays,
  calendarWeeks,
  dayInZone,
  describeCurrentDays,
  describeCurrentWeeks,
  describeRunDates,
  isDay,
  isTimeZone,
  mergeDayTotals,
  overlapSeconds,
  readingLevel,
  summarizeReadingDays,
  weekStartOf,
} from "@/lib/readingDays";

const d = (day: string, minutes = 30) => ({ day, seconds: minutes * 60 });

describe("day helpers", () => {
  it("checks real days and time zones", () => {
    expect(isDay("2026-12-27")).toBe(true);
    expect(isDay("2026-02-30")).toBe(false);
    expect(isDay("12/27/2026")).toBe(false);
    expect(isTimeZone("America/Chicago")).toBe(true);
    expect(isTimeZone("Mars/Olympus")).toBe(false);
    expect(isTimeZone("")).toBe(false);
  });

  it("works out the day in a time zone, not the server's", () => {
    // 3 AM UTC on Dec 27 is still Dec 26 in Chicago.
    const moment = new Date("2026-12-27T03:00:00Z");
    expect(dayInZone(moment, "America/Chicago")).toBe("2026-12-26");
    expect(dayInZone(moment, "UTC")).toBe("2026-12-27");
  });

  it("does day arithmetic across months, years and summer time", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-08", 1)).toBe("2026-03-09");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
    // Dec 27 2026 is a Sunday; its week starts Monday Dec 21.
    expect(weekStartOf("2026-12-27")).toBe("2026-12-21");
    expect(weekStartOf("2026-12-21")).toBe("2026-12-21");
  });

  it("adds time per day and drops empty or bad days", () => {
    expect(
      mergeDayTotals(
        [d("2026-12-02", 10), d("2026-12-01", 5)],
        [d("2026-12-02", 20), d("bad", 9), d("2026-12-03", 0)],
      ),
    ).toEqual([
      { day: "2026-12-01", seconds: 300 },
      { day: "2026-12-02", seconds: 1800 },
    ]);
  });
});

describe("summarizeReadingDays", () => {
  const today = "2026-12-27"; // a Sunday

  it("has nothing to say about an empty history but an invitation", () => {
    const s = summarizeReadingDays([], today);
    expect(s).toMatchObject({ totalDays: 0, lastDay: null, currentRun: null, longestRun: null });
    expect(describeCurrentDays(s)).toMatch(/^No reading days yet/);
    expect(describeCurrentWeeks(s)).toBeNull();
  });

  it("counts a run through today", () => {
    const s = summarizeReadingDays([d("2026-12-25"), d("2026-12-26"), d("2026-12-27")], today);
    expect(s.currentRun).toEqual({ length: 3, start: "2026-12-25", end: "2026-12-27" });
    expect(describeCurrentDays(s)).toBe("3 days in a row, including today.");
  });

  it("keeps a run going when today isn't read yet", () => {
    const s = summarizeReadingDays([d("2026-12-25"), d("2026-12-26")], today);
    expect(s.currentRun?.length).toBe(2);
    expect(describeCurrentDays(s)).toBe("2 days in a row, through yesterday.");
  });

  it("shows a gap as when you last read, never as a broken streak", () => {
    const s = summarizeReadingDays(
      [d("2026-12-10"), d("2026-12-11"), d("2026-12-12"), d("2026-12-20")],
      today,
    );
    expect(s.currentRun).toBeNull();
    expect(s.longestRun).toEqual({ length: 3, start: "2026-12-10", end: "2026-12-12" });
    const line = describeCurrentDays(s);
    expect(line).toBe("You last read on Dec 20.");
    expect(line).not.toMatch(/broke|lost|missed|0 days|streak/i);
  });

  it("counts weeks with reading in a row, the gentler streak for bursts", () => {
    // One day in each of the last three weeks, none this week yet.
    const s = summarizeReadingDays([d("2026-12-02"), d("2026-12-09"), d("2026-12-20")], today);
    expect(s.currentRun).toBeNull();
    expect(s.currentWeekRun).toEqual({ length: 3, start: "2026-11-30", end: "2026-12-14" });
    expect(describeCurrentWeeks(s)).toBe("You read in 3 weeks in a row, through last week.");
    const withThisWeek = summarizeReadingDays([d("2026-12-20"), d("2026-12-22")], today);
    expect(describeCurrentWeeks(withThisWeek)).toBe("You've read in 2 weeks in a row, including this one.");
  });

  it("drops the week run after a whole week without reading", () => {
    const s = summarizeReadingDays([d("2026-12-01"), d("2026-12-08")], today);
    expect(s.currentWeekRun).toBeNull();
    expect(s.longestWeekRun?.length).toBe(2);
    expect(describeCurrentWeeks(s)).toBeNull();
  });

  it("totals this week and this month", () => {
    const s = summarizeReadingDays(
      [d("2026-11-30", 60), d("2026-12-20", 10), d("2026-12-21", 20), d("2026-12-27", 40)],
      today,
    );
    expect(s.daysThisWeek).toBe(2);
    expect(s.secondsThisWeek).toBe(60 * 60);
    expect(s.daysThisMonth).toBe(3);
    expect(s.secondsThisMonth).toBe(70 * 60);
  });

  it("prefers the most recent of two equally long runs", () => {
    const s = summarizeReadingDays(
      [d("2026-12-01"), d("2026-12-02"), d("2026-12-10"), d("2026-12-11")],
      today,
    );
    expect(s.longestRun).toEqual({ length: 2, start: "2026-12-10", end: "2026-12-11" });
    expect(describeRunDates(s.longestRun!, today)).toBe("Dec 10 to Dec 11");
  });

  it("speaks of a single day plainly", () => {
    expect(describeCurrentDays(summarizeReadingDays([d(today)], today))).toBe("You read today.");
    expect(describeCurrentDays(summarizeReadingDays([d("2026-12-26")], today))).toBe("You read yesterday.");
  });
});

describe("calendarWeeks", () => {
  it("lays out Monday-to-Sunday weeks ending with this week", () => {
    const weeks = calendarWeeks([d("2026-12-24", 50), d("2026-12-01", 5)], "2026-12-24", 4);
    expect(weeks).toHaveLength(4);
    expect(weeks[0].start).toBe("2026-11-30");
    expect(weeks[3].start).toBe("2026-12-21");
    const thursday = weeks[3].days[3];
    expect(thursday).toMatchObject({ day: "2026-12-24", level: 3, future: false });
    expect(weeks[3].days[4].future).toBe(true);
    expect(weeks[0].days[1]).toMatchObject({ day: "2026-12-01", level: 1 });
  });

  it("grades time read", () => {
    expect(readingLevel(0)).toBe(0);
    expect(readingLevel(30)).toBe(1);
    expect(readingLevel(20 * 60)).toBe(2);
    expect(readingLevel(45 * 60)).toBe(3);
  });
});

describe("future days and overlaps", () => {
  it("leaves a day after today out of runs and history", () => {
    const s = summarizeReadingDays([d("2026-12-26"), d("2026-12-28")], "2026-12-27");
    expect(s.lastDay).toBe("2026-12-26");
    expect(s.totalDays).toBe(1);
    expect(describeCurrentDays(s)).toBe("You read yesterday.");
  });

  it("counts overlapping time once", () => {
    const t = (iso: string) => new Date(`2026-12-15T${iso}:00Z`);
    const span = { start: t("19:00"), end: t("20:00") };
    expect(overlapSeconds(span, [])).toBe(0);
    expect(overlapSeconds(span, [{ start: t("19:30"), end: t("20:15") }])).toBe(30 * 60);
    expect(
      overlapSeconds(span, [
        { start: t("18:00"), end: t("19:10") },
        { start: t("19:05"), end: t("19:20") },
        { start: t("19:50"), end: t("19:55") },
      ]),
    ).toBe(25 * 60);
    expect(overlapSeconds({ start: t("19:00"), end: t("19:00") }, [span])).toBe(0);
  });
});
