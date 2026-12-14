import { describe, expect, it } from "vitest";
import { bucketFreeText, countNarrators, monthBuckets, summarizeSeries } from "./statsMore";

describe("summarizeSeries", () => {
  it("counts started, complete and waiting series", () => {
    const summary = summarizeSeries([
      { name: "Done", books: 2, read: 2, reading: 0 },
      { name: "Halfway", books: 3, read: 1, reading: 1 },
      { name: "Untouched", books: 4, read: 0, reading: 0 },
    ]);
    expect(summary).toMatchObject({ started: 2, complete: 1, waiting: 1 });
    expect(summary.list.map((s) => s.name)).toEqual(["Untouched", "Halfway", "Done"]);
  });
});

describe("countNarrators", () => {
  it("splits comma-separated narrators and counts each once per recording", () => {
    expect(countNarrators(["Kate Reading, Michael Kramer", "Kate Reading", null, "Ray Porter, Ray Porter"])).toEqual([
      { label: "Kate Reading", count: 2 },
      { label: "Michael Kramer", count: 1 },
      { label: "Ray Porter", count: 1 },
    ]);
  });
});

describe("bucketFreeText", () => {
  it("merges spellings that differ only in case and puts Not set last", () => {
    expect(
      bucketFreeText([
        { value: "Fantasy", count: 3 },
        { value: "fantasy", count: 1 },
        { value: " ", count: 2 },
        { value: null, count: 1 },
      ]),
    ).toEqual([
      { label: "Fantasy", count: 4 },
      { label: "Not set", count: 3 },
    ]);
  });
});

describe("monthBuckets", () => {
  it("always lists twelve months", () => {
    const buckets = monthBuckets([{ month: 3, count: 5 }]);
    expect(buckets).toHaveLength(12);
    expect(buckets[2]).toEqual({ label: "Mar", count: 5 });
    expect(buckets[0].count).toBe(0);
  });
});
