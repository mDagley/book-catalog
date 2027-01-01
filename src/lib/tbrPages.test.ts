import { describe, it, expect } from "vitest";
import { parseTbrPage, sliceTbrPage } from "@/lib/tbrPages";
import type { TbrGapGroup, TbrGapItem } from "@/lib/tbrGap";

function group(letter: string, count: number): TbrGapGroup {
  return {
    letter,
    items: Array.from({ length: count }, (_, i) => ({ id: `${letter}${i}`, title: `${letter} ${i}` }) as TbrGapItem),
  };
}

describe("parseTbrPage", () => {
  it("reads whole numbers from 1 and falls back to 1", () => {
    expect(parseTbrPage("3")).toBe(3);
    expect(parseTbrPage(["2", "5"])).toBe(2);
    for (const bad of [undefined, "", "0", "-1", "2.5", "abc"]) expect(parseTbrPage(bad)).toBe(1);
  });
});

describe("sliceTbrPage", () => {
  const groups = [group("A", 3), group("B", 4), group("C", 2)];

  it("shows one page of books in display order, with counts", () => {
    const slice = sliceTbrPage(groups, 1, 4);
    expect(slice).toMatchObject({ page: 1, pageCount: 3, total: 9, first: 1, last: 4 });
    expect(slice.groups.map((g) => [g.letter, g.items.map((i) => i.id), g.continued])).toEqual([
      ["A", ["A0", "A1", "A2"], false],
      ["B", ["B0"], false],
    ]);
  });

  it("marks a group carried over from the page before and keeps its index", () => {
    const slice = sliceTbrPage(groups, 2, 4);
    expect(slice.groups.map((g) => [g.letter, g.index, g.items.map((i) => i.id), g.continued])).toEqual([
      ["B", 1, ["B1", "B2", "B3"], true],
      ["C", 2, ["C0"], false],
    ]);
    expect(slice).toMatchObject({ first: 5, last: 8 });
  });

  it("says which page each group starts on, for the jump links", () => {
    expect(sliceTbrPage(groups, 1, 4).groupPages).toEqual([1, 1, 2]);
  });

  it("shows the last page for a page past the end", () => {
    expect(sliceTbrPage(groups, 99, 4)).toMatchObject({ page: 3, first: 9, last: 9 });
  });

  it("has one empty page for an empty list", () => {
    expect(sliceTbrPage([], 2, 4)).toMatchObject({ page: 1, pageCount: 1, total: 0, first: 0, last: 0, groups: [] });
  });
});
