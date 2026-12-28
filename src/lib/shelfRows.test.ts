import { describe, it, expect } from "vitest";
import { shouldSplitRun, SPLIT_GAP_SHARE } from "@/lib/shelfRows";

describe("shouldSplitRun", () => {
  // A phone shelf about 300px wide, as in Melissa's Dec 28 screenshot: the
  // amethyst and The Devils fill about 130px of a row, so moving the First
  // Law run (left bookend, three books, right bookend) whole to the next
  // row left about 170px empty.
  const phone = { rowWidth: 300, firstPieceWidth: 95 };

  it("splits a run that would leave a big gap and whose first piece fits it", () => {
    expect(shouldSplitRun({ ...phone, startsNewRow: true, roomBefore: 170 })).toBe(true);
  });

  it("keeps a run whole when the gap it leaves is small", () => {
    // Less than a quarter of the row.
    expect(shouldSplitRun({ ...phone, startsNewRow: true, roomBefore: 300 * SPLIT_GAP_SHARE - 1 })).toBe(false);
    // A quarter of the row, but the bookend and its book don't fit there.
    expect(shouldSplitRun({ ...phone, firstPieceWidth: 120, startsNewRow: true, roomBefore: 110 })).toBe(false);
  });

  it("leaves a run alone when it already shares a row with what comes before it", () => {
    expect(shouldSplitRun({ ...phone, startsNewRow: false, roomBefore: 200 })).toBe(false);
  });

  it("uses the same rule on a wide shelf", () => {
    const desktop = { rowWidth: 1100, firstPieceWidth: 150 };
    expect(shouldSplitRun({ ...desktop, startsNewRow: true, roomBefore: 400 })).toBe(true);
    expect(shouldSplitRun({ ...desktop, startsNewRow: true, roomBefore: 200 })).toBe(false);
  });

  it("does nothing before the shelf has a width", () => {
    expect(shouldSplitRun({ rowWidth: 0, firstPieceWidth: 0, startsNewRow: true, roomBefore: 0 })).toBe(false);
  });
});
