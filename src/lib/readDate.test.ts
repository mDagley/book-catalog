import { describe, expect, it } from "vitest";
import { bookReadDate } from "./readDate";

describe("bookReadDate", () => {
  it("uses the typed read date first", () => {
    const finishedOn = new Date("2026-03-01T00:00:00Z");
    expect(
      bookReadDate({
        finishedOn,
        audiobookCopies: [{ absFinishedAt: new Date("2026-05-01T10:00:00Z") }],
      }),
    ).toEqual({ date: finishedOn, source: "manual" });
  });

  it("falls back to the latest Audiobookshelf finish date", () => {
    const later = new Date("2026-05-01T10:00:00Z");
    expect(
      bookReadDate({
        finishedOn: null,
        ebookCopies: [{ absFinishedAt: new Date("2026-01-01T10:00:00Z") }],
        audiobookCopies: [{ absFinishedAt: later }, { absFinishedAt: null }],
      }),
    ).toEqual({ date: later, source: "abs" });
  });

  it("is null with no date anywhere", () => {
    expect(bookReadDate({ finishedOn: null, ebookCopies: [], audiobookCopies: [] })).toBeNull();
  });
});
