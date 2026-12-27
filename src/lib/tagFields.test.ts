import { describe, expect, it } from "vitest";
import {
  formatThemes,
  matchesTagFilter,
  NO_TAG,
  parseTagFilterParam,
  parseTagInput,
  splitThemes,
  suggestGenre,
  tagFilterLabel,
  tagsFromLabels,
} from "@/lib/tagFields";

describe("splitThemes", () => {
  it("splits on commas, semicolons and new lines, dropping blanks and repeats", () => {
    expect(splitThemes(" found  family, Enemies to Lovers;; found family\nheist ,")).toEqual([
      "found family",
      "Enemies to Lovers",
      "heist",
    ]);
  });

  it("gives nothing for an empty field", () => {
    expect(splitThemes("   ")).toEqual([]);
  });
});

describe("parseTagInput", () => {
  it("trims the genre and clears it when blank", () => {
    expect(parseTagInput("  Science   Fiction ", "")).toEqual({ genre: "Science Fiction", themes: [] });
    expect(parseTagInput("   ", "a, b")).toEqual({ genre: null, themes: ["a", "b"] });
  });

  it("refuses an over-long genre, too many themes or an over-long theme", () => {
    expect(parseTagInput("x".repeat(101), "")).toHaveProperty("error");
    expect(parseTagInput("", Array.from({ length: 21 }, (_, i) => `t${i}`).join(","))).toHaveProperty("error");
    expect(parseTagInput("", "y".repeat(51))).toHaveProperty("error");
  });
});

describe("tagsFromLabels", () => {
  it("keeps each label whole, the first as the genre, with separators written as slashes", () => {
    const tags = tagsFromLabels([" Fiction ", "Mystery, Thriller & Suspense", "fiction", "", "A;B"]);
    expect(tags).toEqual({ genre: "Fiction", themes: ["Mystery / Thriller & Suspense", "A / B"] });
    // A theme reads back as itself through a form field.
    expect(splitThemes(formatThemes(tags.themes))).toEqual(tags.themes);
  });

  it("drops labels too long for a tag and caps the themes", () => {
    const labels = ["x".repeat(101), "Horror", "y".repeat(51), ...Array.from({ length: 25 }, (_, i) => `t${i}`)];
    const tags = tagsFromLabels(labels);
    expect(tags.genre).toBe("Horror");
    expect(tags.themes).toHaveLength(20);
    expect(tags.themes[0]).toBe("t0");
  });
});

describe("formatThemes", () => {
  it("joins themes for a form field", () => {
    expect(formatThemes(["a", "b c"])).toBe("a, b c");
  });
});

describe("parseTagFilterParam", () => {
  it("keeps a tag, the no-tag value, or nothing", () => {
    expect(parseTagFilterParam(" Fantasy ")).toBe("Fantasy");
    expect(parseTagFilterParam(NO_TAG)).toBe(NO_TAG);
    expect(parseTagFilterParam("")).toBeUndefined();
    expect(parseTagFilterParam(undefined)).toBeUndefined();
    expect(parseTagFilterParam(["Romance", "Horror"])).toBe("Romance");
    expect(parseTagFilterParam("z".repeat(101))).toBeUndefined();
    // Inner spacing stays, to match a genre stored that way.
    expect(parseTagFilterParam("Science  Fiction")).toBe("Science  Fiction");
  });
});

describe("matchesTagFilter", () => {
  const tagged = { genre: "Fantasy", themes: ["Found family", "heist"] };
  const untagged = { genre: null, themes: [] };

  it("matches genre and themes ignoring case", () => {
    expect(matchesTagFilter(tagged, { genre: "fantasy" })).toBe(true);
    expect(matchesTagFilter(tagged, { theme: "found family" })).toBe(true);
    expect(matchesTagFilter(tagged, { genre: "Fantasy", theme: "heist" })).toBe(true);
    expect(matchesTagFilter(tagged, { genre: "Romance" })).toBe(false);
    expect(matchesTagFilter(tagged, { theme: "dragons" })).toBe(false);
    expect(matchesTagFilter(untagged, { genre: "Fantasy" })).toBe(false);
  });

  it("finds books with no genre or no themes yet", () => {
    expect(matchesTagFilter(untagged, { genre: NO_TAG, theme: NO_TAG })).toBe(true);
    expect(matchesTagFilter(tagged, { genre: NO_TAG })).toBe(false);
    expect(matchesTagFilter(tagged, { theme: NO_TAG })).toBe(false);
  });

  it("matches everything with no filter", () => {
    expect(matchesTagFilter(untagged, {})).toBe(true);
  });
});

describe("tagFilterLabel", () => {
  it("names the no-tag choices", () => {
    expect(tagFilterLabel(NO_TAG, "genre")).toBe("No genre yet");
    expect(tagFilterLabel(NO_TAG, "theme")).toBe("No themes yet");
    expect(tagFilterLabel("Horror", "genre")).toBe("Horror");
  });
});

describe("suggestGenre", () => {
  it("picks the most specific genre the subjects point to", () => {
    expect(suggestGenre(["Fiction", "Fantasy fiction", "Dragons"])).toBe("Fantasy");
    expect(suggestGenre(["Comics & Graphic Novels / Fantasy"])).toBe("Graphic Novel");
    expect(suggestGenre(["Juvenile Fiction / Romance"])).toBe("Young Adult");
    expect(suggestGenre(["Fiction / Science Fiction / Space Opera"])).toBe("Science Fiction");
    expect(suggestGenre(["Large type books", "nyt:hardcover-fiction=2020-01-01"])).toBeNull();
    expect(suggestGenre([])).toBeNull();
  });
});
