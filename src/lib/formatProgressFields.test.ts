import { describe, it, expect } from "vitest";
import {
  describeFormatProgress,
  describeProgress,
  durationInputValue,
  formatDuration,
  parseDuration,
  parseProgressInput,
  progressInputValues,
  progressPercent,
  statusShowsProgress,
  type ProgressInput,
} from "@/lib/formatProgressFields";

function input(overrides: Partial<ProgressInput>): ProgressInput {
  return { format: "PRINT", unit: "PAGES", position: "", total: "", ...overrides };
}

describe("parseDuration", () => {
  it.each([
    ["5:30", 330],
    ["0:45", 45],
    ["11:15:40", 676],
    ["5h 30m", 330],
    ["5h30m", 330],
    ["5 hours 30 minutes", 330],
    ["5h", 300],
    ["45m", 45],
    ["45 min", 45],
    ["5.5", 330],
    ["2", 120],
    ["1.25h", 75],
  ])("reads %s as %i minutes", (raw, minutes) => {
    expect(parseDuration(raw)).toBe(minutes);
  });

  it.each(["", "abc", "5:75", "-1", "5h 30", "h", "5 days"])("rejects %j", (raw) => {
    expect(parseDuration(raw)).toBeNull();
  });
});

describe("formatDuration and durationInputValue", () => {
  it("shows hours and minutes", () => {
    expect(formatDuration(330)).toBe("5h 30m");
    expect(formatDuration(300)).toBe("5h");
    expect(formatDuration(45)).toBe("45m");
    expect(formatDuration(0)).toBe("0m");
    expect(durationInputValue(330)).toBe("5:30");
    expect(durationInputValue(5)).toBe("0:05");
  });
});

describe("parseProgressInput", () => {
  it("takes pages with and without a page count", () => {
    expect(parseProgressInput(input({ position: "120", total: "350" }))).toEqual({
      format: "PRINT",
      unit: "PAGES",
      position: 120,
      total: 350,
    });
    expect(parseProgressInput(input({ format: "EBOOK", position: "1,024", total: "" }))).toEqual({
      format: "EBOOK",
      unit: "PAGES",
      position: 1024,
      total: null,
    });
  });

  it("takes a percent and drops any total sent with it", () => {
    expect(
      parseProgressInput(input({ format: "EBOOK", unit: "PERCENT", position: "45.25%", total: "300" })),
    ).toEqual({ format: "EBOOK", unit: "PERCENT", position: 45.3, total: null });
  });

  it("takes audiobook time listened and length", () => {
    expect(
      parseProgressInput(
        input({ format: "AUDIOBOOK", unit: "MINUTES", position: "5h 30m", total: "11:15" }),
      ),
    ).toEqual({ format: "AUDIOBOOK", unit: "MINUTES", position: 330, total: 675 });
  });

  it("refuses a unit the format doesn't take", () => {
    expect(parseProgressInput(input({ format: "AUDIOBOOK", unit: "PAGES", position: "10" }))).toEqual({
      error: "Audiobook progress is counted in hours and minutes or percent",
    });
    expect(parseProgressInput(input({ format: "PRINT", unit: "MINUTES", position: "5:00" }))).toEqual({
      error: "Print progress is counted in pages or percent",
    });
  });

  it("refuses bad values", () => {
    expect(parseProgressInput(input({ format: "COMIC", position: "1" }))).toEqual({
      error: "Choose a format",
    });
    expect(parseProgressInput(input({ position: "" }))).toEqual({ error: "Enter how far you are" });
    expect(parseProgressInput(input({ position: "12.5" }))).toEqual({
      error: "Page must be a whole number",
    });
    expect(parseProgressInput(input({ position: "400", total: "350" }))).toEqual({
      error: "Page can't be past the page count",
    });
    expect(parseProgressInput(input({ position: "10", total: "0" }))).toEqual({
      error: "Page count must be a whole number, 1 or more",
    });
    expect(parseProgressInput(input({ unit: "PERCENT", position: "101" }))).toEqual({
      error: "Percent must be a number from 0 to 100",
    });
    expect(
      parseProgressInput(input({ format: "AUDIOBOOK", unit: "MINUTES", position: "12:00", total: "11:00" })),
    ).toEqual({ error: "Time listened can't be past the length" });
    expect(
      parseProgressInput(input({ format: "AUDIOBOOK", unit: "MINUTES", position: "soon" })),
    ).toEqual({ error: "Time listened must be a time, such as 5:30 or 5h 30m" });
  });
});

describe("progress in words", () => {
  it("works out the percent only when it can", () => {
    expect(progressPercent({ format: "PRINT", unit: "PAGES", position: 120, total: 360 })).toBeCloseTo(
      33.33,
    );
    expect(progressPercent({ format: "PRINT", unit: "PAGES", position: 120, total: null })).toBeNull();
    expect(progressPercent({ format: "EBOOK", unit: "PERCENT", position: 45, total: null })).toBe(45);
  });

  it("describes each unit", () => {
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 120, total: 350 })).toBe(
      "Page 120 of 350 (34%)",
    );
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 120, total: null })).toBe(
      "Page 120",
    );
    expect(describeProgress({ format: "EBOOK", unit: "PERCENT", position: 45.5, total: null })).toBe(
      "45.5%",
    );
    expect(
      describeFormatProgress({ format: "AUDIOBOOK", unit: "MINUTES", position: 330, total: 675 }),
    ).toBe("Audiobook: 5h 30m of 11h 15m (48%)");
    expect(describeProgress({ format: "AUDIOBOOK", unit: "MINUTES", position: 330, total: null })).toBe(
      "5h 30m listened",
    );
  });

  it("never rounds a nearly finished book up to 100%", () => {
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 349, total: 350 })).toBe(
      "Page 349 of 350 (99%)",
    );
    // 29 / 100 * 100 is 28.999... in floating point.
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 29, total: 100 })).toBe(
      "Page 29 of 100 (29%)",
    );
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 57, total: 100 })).toBe(
      "Page 57 of 100 (57%)",
    );
    expect(describeProgress({ format: "PRINT", unit: "PAGES", position: 1, total: 500 })).toBe(
      "Page 1 of 500 (under 1%)",
    );
  });

  it("turns a saved record back into form values", () => {
    expect(
      progressInputValues({ format: "AUDIOBOOK", unit: "MINUTES", position: 330, total: 675 }),
    ).toEqual({ format: "AUDIOBOOK", unit: "MINUTES", position: "5:30", total: "11:15" });
    expect(progressInputValues({ format: "EBOOK", unit: "PERCENT", position: 45, total: null })).toEqual(
      { format: "EBOOK", unit: "PERCENT", position: "45", total: "" },
    );
  });

  it("hides progress on Read books only", () => {
    expect(statusShowsProgress("READ")).toBe(false);
    expect(statusShowsProgress("READING")).toBe(true);
    expect(statusShowsProgress("DID_NOT_FINISH")).toBe(true);
  });
});
