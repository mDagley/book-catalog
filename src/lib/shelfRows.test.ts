import { describe, it, expect } from "vitest";
import { centeredRunEnd, loneBookends, MIN_FILL_GAP, pickFiller, shouldSplitRun, SPLIT_GAP_SHARE } from "@/lib/shelfRows";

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

describe("loneBookends", () => {
  it("marks a bookend whose partner is on another row, or has none", () => {
    // Row 1: a whole run; row 2: a run's left bookend whose books carry on;
    // row 3: that run's right bookend; row 4: a left-only set.
    expect(
      loneBookends([
        { side: "left", row: 1 },
        { side: "right", row: 1 },
        { side: "left", row: 2 },
        { side: "right", row: 3 },
        { side: "left", row: 4 },
      ]),
    ).toEqual([false, false, true, true, true]);
  });
});

describe("pickFiller", () => {
  const general = { look: "plant", width: 60, sections: [], general: true, books: null };
  const themed = { look: "rocket", width: 70, sections: [2], general: false, books: null };
  const tied = { look: "ship", width: 80, sections: [], general: false, books: ["skyward-1"] };
  const row = (gap: number, extra: Partial<{ sections: number[]; books: string[]; looks: string[] }> = {}) => ({
    gap,
    sections: new Set(extra.sections ?? [1]),
    books: new Set(extra.books ?? ["other"]),
    nearbyLooks: new Set(extra.looks ?? []),
  });

  it("leaves a gap smaller than MIN_FILL_GAP alone", () => {
    expect(pickFiller([general], new Set(), row(MIN_FILL_GAP - 1))).toBe(-1);
  });

  it("puts a piece tied to the row's books first, then a themed one, then a general one", () => {
    const fillers = [general, themed, tied];
    expect(pickFiller(fillers, new Set(), row(100, { sections: [2], books: ["skyward-1"] }))).toBe(2);
    expect(pickFiller(fillers, new Set(), row(100, { sections: [2] }))).toBe(1);
    expect(pickFiller(fillers, new Set(), row(100))).toBe(0);
  });

  it("uses a themed piece that also suits any section for its theme first", () => {
    const lantern = { look: "lantern", width: 60, sections: [2], general: true, books: null };
    expect(pickFiller([general, lantern], new Set(), row(100, { sections: [2] }))).toBe(1);
    expect(pickFiller([lantern], new Set(), row(100))).toBe(0);
  });

  it("never uses a piece tied to other books or themed for another section", () => {
    expect(pickFiller([themed, tied], new Set(), row(100))).toBe(-1);
  });

  it("never stretches: a piece wider than the gap isn't used", () => {
    expect(pickFiller([tied, general], new Set(), row(70, { books: ["skyward-1"] }))).toBe(1);
    expect(pickFiller([tied], new Set(), row(70, { books: ["skyward-1"] }))).toBe(-1);
  });

  it("skips a piece already used or standing on a nearby row", () => {
    const other = { look: "lamp", width: 50, sections: [], general: true, books: null };
    expect(pickFiller([general, other], new Set([0]), row(100))).toBe(1);
    expect(pickFiller([general, other], new Set(), row(100, { looks: ["plant"] }))).toBe(1);
    expect(pickFiller([general], new Set(), row(100, { looks: ["plant"] }))).toBe(-1);
  });
});

describe("centeredRunEnd", () => {
  const set = [
    { kind: "left" as const, run: "a" },
    { kind: "book" as const },
    { kind: "book" as const },
    { kind: "right" as const, run: "a" },
  ];

  it("finds a set that starts its row with one book after it", () => {
    expect(centeredRunEnd([...set, { kind: "book" }])).toBe(3);
  });

  it("leaves other rows alone", () => {
    // Two books after the set, a piece of decor after it, nothing after it.
    expect(centeredRunEnd([...set, { kind: "book" }, { kind: "book" }])).toBe(-1);
    expect(centeredRunEnd([...set, { kind: "other" }])).toBe(-1);
    expect(centeredRunEnd(set)).toBe(-1);
    // The set doesn't start the row, or its right bookend is on the next row.
    expect(centeredRunEnd([{ kind: "book" }, ...set, { kind: "book" }])).toBe(-1);
    expect(centeredRunEnd([set[0], set[1], set[2], { kind: "book" }])).toBe(-1);
    // Another run's right bookend.
    expect(centeredRunEnd([set[0], set[1], { kind: "right", run: "b" }, { kind: "book" }])).toBe(-1);
  });
});
