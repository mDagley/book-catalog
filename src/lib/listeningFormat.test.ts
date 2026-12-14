import { describe, it, expect } from "vitest";
import {
  describeAbsProgress,
  formatDay,
  formatListeningTime,
  formatPosition,
  formatProgress,
} from "@/lib/listeningFormat";

describe("formatListeningTime", () => {
  it("shows hours and minutes", () => {
    expect(formatListeningTime(30)).toBe("under a minute");
    expect(formatListeningTime(12 * 60 + 40)).toBe("12m");
    expect(formatListeningTime(3600)).toBe("1h");
    expect(formatListeningTime(3600 + 5 * 60)).toBe("1h 5m");
  });
});

describe("formatPosition", () => {
  it("formats like a player clock", () => {
    expect(formatPosition(245)).toBe("4:05");
    expect(formatPosition(3723)).toBe("1:02:03");
    expect(formatPosition(-3)).toBe("0:00");
  });
});

describe("formatProgress", () => {
  it("rounds down and stops at 99% until finished", () => {
    expect(formatProgress(0.426)).toBe("42%");
    expect(formatProgress(0.999)).toBe("99%");
    expect(formatProgress(1)).toBe("99%");
  });
});

describe("formatDay", () => {
  it("reads a YYYY-MM-DD day as that calendar day", () => {
    expect(formatDay("2026-12-01")).toBe("Dec 1, 2026");
  });
});

describe("describeAbsProgress", () => {
  const none = { absProgress: null, absFinished: false, absStartedAt: null, absFinishedAt: null };

  it("says nothing without progress", () => {
    expect(describeAbsProgress(none)).toBeNull();
    expect(describeAbsProgress({ ...none, absProgress: 0 })).toBeNull();
  });

  it("describes finished and in-progress copies", () => {
    expect(describeAbsProgress({ ...none, absFinished: true, absProgress: 1 })).toBe("Finished");
    expect(describeAbsProgress({ ...none, absProgress: 0.42 })).toBe("42% done");
    expect(
      describeAbsProgress({
        ...none,
        absFinished: true,
        absFinishedAt: new Date("2026-11-20T12:00:00Z"),
      }),
    ).toMatch(/^Finished Nov 2[01], 2026$/);
  });
});
