import { describe, expect, it } from "vitest";
import {
  NO_TAG,
  applyShelfTagChange,
  listViewQuery,
  matchesShelfTagFilter,
  mergeShelfTagLists,
  parseShelfTagFilterParam,
  parseShelfTagInput,
  parseSingleShelfTag,
  resolveShelfTagFilter,
  shelfTagChoices,
  shelfTagKey,
  splitShelfTags,
} from "@/lib/shelfTagFields";

describe("shelfTagKey (issue #116)", () => {
  it("ignores case, apostrophes and extra spaces", () => {
    expect(shelfTagKey("Jonathan's")).toBe("jonathans");
    expect(shelfTagKey("jonathans")).toBe("jonathans");
    expect(shelfTagKey("  Jonathan’s ")).toBe("jonathans");
    expect(shelfTagKey("Star   Wars")).toBe("star wars");
  });
});

describe("splitShelfTags and parseShelfTagInput", () => {
  it("splits on commas, semicolons and new lines, keeping the first spelling of a repeat", () => {
    expect(splitShelfTags("Mine, jonathans; Jonathan's\nShared, , ")).toEqual(["Mine", "jonathans", "Shared"]);
  });

  it("clears with an empty box and refuses too many or too long tags", () => {
    expect(parseShelfTagInput("  ")).toEqual({ tags: [] });
    expect(parseShelfTagInput(Array.from({ length: 21 }, (_, i) => `t${i}`).join(","))).toEqual({
      error: "Use 20 tags or fewer",
    });
    expect(parseShelfTagInput("x".repeat(51))).toEqual({ error: "Each tag must be 50 characters or fewer" });
  });
});

describe("the reserved 'no tags yet' value", () => {
  it("can't be saved as a tag", () => {
    expect(parseShelfTagInput(`Mine, ${NO_TAG}`)).toEqual({ error: `"${NO_TAG}" can't be used as a tag` });
    expect(parseSingleShelfTag(` ${NO_TAG.toUpperCase()} `)).toEqual({ error: `"${NO_TAG}" can't be used as a tag` });
  });
});

describe("parseSingleShelfTag", () => {
  it("takes one tag and refuses blanks and lists", () => {
    expect(parseSingleShelfTag("  Jonathan's ")).toEqual({ tag: "Jonathan's" });
    expect(parseSingleShelfTag(" ' ")).toEqual({ error: "Type or pick a tag" });
    expect(parseSingleShelfTag("Mine, Shared")).toEqual({ error: "Add or remove one tag at a time" });
  });
});

describe("tag filters", () => {
  it("reads the URL, allowing 'no tags yet' only where asked", () => {
    expect(parseShelfTagFilterParam(" Shared ")).toBe("Shared");
    expect(parseShelfTagFilterParam(NO_TAG)).toBe(NO_TAG);
    expect(parseShelfTagFilterParam(NO_TAG, { allowNone: false })).toBeUndefined();
    expect(parseShelfTagFilterParam("x".repeat(51))).toBeUndefined();
    expect(parseShelfTagFilterParam(undefined)).toBeUndefined();
  });

  it("matches a typed filter to the stored spelling", () => {
    expect(resolveShelfTagFilter("jonathans", ["Jonathan's", "Mine"])).toBe("Jonathan's");
    expect(resolveShelfTagFilter("Unused", ["Mine"])).toBe("Unused");
    expect(resolveShelfTagFilter(NO_TAG, ["Mine"])).toBe(NO_TAG);
  });

  it("shows only books with the tag and leaves out books with the other", () => {
    const his = { shelfTags: ["Jonathan's"] };
    const shared = { shelfTags: ["Shared"] };
    const both = { shelfTags: ["Shared", "Jonathan's"] };
    const none = { shelfTags: [] };
    const all = [his, shared, both, none];
    expect(all.filter((row) => matchesShelfTagFilter(row, { tag: "shared" }))).toEqual([shared, both]);
    expect(all.filter((row) => matchesShelfTagFilter(row, { notTag: "jonathans" }))).toEqual([shared, none]);
    expect(all.filter((row) => matchesShelfTagFilter(row, { tag: NO_TAG }))).toEqual([none]);
    expect(all.filter((row) => matchesShelfTagFilter(row, { tag: "Shared", notTag: "Jonathan's" }))).toEqual([
      shared,
    ]);
  });
});

describe("bulk changes and merges", () => {
  it("adds a tag once and removes every spelling of it", () => {
    expect(applyShelfTagChange(["Mine"], "Shared", "add")).toEqual(["Mine", "Shared"]);
    expect(applyShelfTagChange(["jonathans"], "Jonathan's", "add")).toEqual(["jonathans"]);
    expect(applyShelfTagChange(["Mine", "jonathans", "Jonathan's"], "Jonathan's", "remove")).toEqual(["Mine"]);
  });

  it("merges tag lists keeping the first spelling", () => {
    expect(mergeShelfTagLists(["Mine"], ["mine", "Shared"], [])).toEqual(["Mine", "Shared"]);
  });

  it("offers tags in use first, then the suggestions not already among them", () => {
    expect(shelfTagChoices(["Jonathan's", "Signed"])).toEqual(["Jonathan's", "Signed", "Mine", "Shared"]);
  });
});

describe("listViewQuery", () => {
  it("keeps only the list's own params", () => {
    expect(
      listViewQuery("catalog", { q: "Star Wars", tag: "Mine", saved: "x", pending: "1", types: ["ebook", "audiobook"] }),
    ).toBe("q=Star+Wars&types=ebook%2Caudiobook&tag=Mine");
    expect(listViewQuery("catalog", { q: "Dune", limit: "200" })).toBe("q=Dune&limit=200");
    expect(listViewQuery("tbr", { q: "Dune", pending: "1", sort: "author", notTag: "Jonathan's" })).toBe(
      "q=Dune&pending=1&notTag=Jonathan%27s",
    );
  });
});
