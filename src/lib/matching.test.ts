import { describe, it, expect } from "vitest";
import {
  isSameLinkedTitle,
  isSameListTitle,
  listTitleKey,
  normalizeTitle,
  stripSeriesSuffix,
  titleForms,
  sequenceMatcherRatio,
  titleMatchScore,
  isTitleMatch,
  findBestTitleMatch,
  charCounts,
  scoreUpperBound,
  createTitleIndex,
  volumeNumber,
  haveDifferentVolumes,
  isAdaptation,
  areFormsComparable,
} from "@/lib/matching";

describe("normalizeTitle", () => {
  it("lowercases and strips punctuation", () => {
    expect(normalizeTitle("The Way of Kings!")).toBe("the way of kings");
  });

  it("decomposes accented characters", () => {
    expect(normalizeTitle("Café")).toBe("cafe");
  });

  it("maps characters with no ASCII NFKD decomposition", () => {
    expect(normalizeTitle("Røverne")).toBe("roverne");
    expect(normalizeTitle("Straße")).toBe("strasse");
  });

  it("collapses underscores and repeated whitespace", () => {
    expect(normalizeTitle("some_title   with  spaces")).toBe("some title with spaces");
  });
});

describe("stripSeriesSuffix", () => {
  it("removes a trailing parenthetical", () => {
    expect(stripSeriesSuffix("Mistborn (The Mistborn Saga, #1)")).toBe("Mistborn");
  });

  it("removes ': Subtitle, Book N'", () => {
    expect(stripSeriesSuffix("The Farseer: Assassin's Apprentice, Book 1")).toBe(
      "The Farseer",
    );
  });

  it("removes ', Book N' without a colon", () => {
    expect(stripSeriesSuffix("Assassin's Apprentice, Book 1")).toBe("Assassin's Apprentice");
  });

  it("leaves a plain title unchanged", () => {
    expect(stripSeriesSuffix("The Way of Kings")).toBe("The Way of Kings");
  });
});

describe("titleForms", () => {
  it("includes both sides of a colon-split title", () => {
    const forms = titleForms("Mistborn: The Final Empire");
    expect(forms).toContain(normalizeTitle("Mistborn"));
    expect(forms).toContain(normalizeTitle("The Final Empire"));
  });

  it("includes article-stripped variants", () => {
    const forms = titleForms("The Mad Ship");
    expect(forms).toContain("mad ship");
    expect(forms).toContain("the mad ship");
  });
});

describe("sequenceMatcherRatio", () => {
  it("returns 1 for identical strings", () => {
    expect(sequenceMatcherRatio("abc", "abc")).toBe(1);
  });

  it("returns 1 for two empty strings", () => {
    expect(sequenceMatcherRatio("", "")).toBe(1);
  });

  it("returns 0 for a string against empty", () => {
    expect(sequenceMatcherRatio("abc", "")).toBe(0);
  });

  it("matches Python difflib.SequenceMatcher(None, 'abc', 'axc').ratio() == 0.6667", () => {
    expect(sequenceMatcherRatio("abc", "axc")).toBeCloseTo(2 / 3, 4);
  });

  it("matches Python difflib.SequenceMatcher(None, 'hello world', 'hello there').ratio() == 0.6364", () => {
    expect(sequenceMatcherRatio("hello world", "hello there")).toBeCloseTo(0.636363636, 4);
  });
});

describe("titleMatchScore / isTitleMatch", () => {
  it("scores an exact title match at 100", () => {
    expect(titleMatchScore("The Way of Kings", "The Way of Kings")).toBe(100);
  });

  it("matches across a series-annotation difference", () => {
    const score = titleMatchScore("Mistborn: The Final Empire", "The Final Empire (Mistborn, #1)");
    expect(score).toBeGreaterThanOrEqual(85);
    expect(isTitleMatch("Mistborn: The Final Empire", "The Final Empire (Mistborn, #1)")).toBe(true);
  });

  it("matches across an article difference", () => {
    expect(isTitleMatch("The Mad Ship", "Mad Ship")).toBe(true);
  });

  it("does not match two unrelated titles", () => {
    expect(isTitleMatch("The Way of Kings", "Pride and Prejudice")).toBe(false);
  });

  // Issue #103: "The Seep" was taken for "The Deep", because the shared
  // "the " lifted a one-letter difference over the threshold.
  it("does not match two short titles one letter apart behind the same article", () => {
    expect(isTitleMatch("The Seep", "The Deep")).toBe(false);
    expect(isTitleMatch("The Seep", "The Deep: A Novel")).toBe(false);
    expect(isTitleMatch("A Seep", "A Deep")).toBe(false);
    expect(isTitleMatch("The Stand", "The Hand")).toBe(false);
  });

  it("still matches titles with an article on one side, both sides, or neither", () => {
    expect(isTitleMatch("The Deep", "The Deep")).toBe(true);
    expect(isTitleMatch("The Deep", "Deep")).toBe(true);
    expect(isTitleMatch("The Deep", "The Deep (Rifter, #1)")).toBe(true);
    expect(isTitleMatch("The Martian", "The Martian: A Novel")).toBe(true);
    expect(isTitleMatch("The Name of the Wind", "The Name of the Wind (The Kingkiller Chronicle, #1)")).toBe(true);
  });

  it("still forgives a small spelling difference in a longer title behind an article", () => {
    expect(isTitleMatch("The Color Purple", "The Colour Purple")).toBe(true);
    expect(isTitleMatch("The Girl with the Dragon Tattoo", "The Girl With The Dragon Tatoo")).toBe(true);
    expect(isTitleMatch("The Hobbit", "The Hobit")).toBe(true);
  });

  it("respects a custom threshold", () => {
    const score = titleMatchScore("The Hobbit", "The Hobbitt");
    expect(isTitleMatch("The Hobbit", "The Hobbitt", 100)).toBe(false);
    expect(isTitleMatch("The Hobbit", "The Hobbitt", Math.floor(score))).toBe(true);
  });
});

describe("areFormsComparable", () => {
  it("skips a pair only when both forms open with an article", () => {
    expect(areFormsComparable("the seep", "the deep")).toBe(false);
    expect(areFormsComparable("the seep", "a deep")).toBe(false);
    expect(areFormsComparable("the seep", "deep")).toBe(true);
    expect(areFormsComparable("seep", "deep")).toBe(true);
    expect(areFormsComparable("theseus", "the deep")).toBe(true);
    expect(areFormsComparable("a list", "a list")).toBe(true);
  });

  it("still matches a title that keeps an article after the first is stripped", () => {
    expect(titleMatchScore("The A List", "The A List")).toBe(100);
    expect(isTitleMatch("The A List", "A List")).toBe(true);
    expect(isTitleMatch("The A List", "The A List (Series, #1)")).toBe(true);
    expect(createTitleIndex([{ title: "The A List" }]).findBest("The A List")).not.toBeNull();
  });

  it("still forgives a typo in a longer title that opens with two articles", () => {
    expect(titleForms("The A to Z of Everything")).toContain("to z of everything");
    expect(isTitleMatch("The A to Z of Everything", "The A to Z of Everythng")).toBe(true);
    expect(
      createTitleIndex([{ title: "The A to Z of Everything" }]).findBest("The A to Z of Everythng"),
    ).not.toBeNull();
  });

  it("always leaves the article-free forms of both titles to compare", () => {
    const formsA = titleForms("The Seep");
    const formsB = titleForms("The Deep: A Novel");
    expect(formsA).toContain("seep");
    expect(formsB).toContain("deep");
    expect(areFormsComparable("seep", "deep")).toBe(true);
  });
});

describe("findBestTitleMatch", () => {
  interface Candidate {
    id: string;
    title: string;
  }

  it("returns the candidate whose title best matches, above threshold", () => {
    const candidates: Candidate[] = [
      { id: "1", title: "The Way of Kings" },
      { id: "2", title: "Mistborn" },
    ];

    const match = findBestTitleMatch(candidates, "the way of kings");

    expect(match?.id).toBe("1");
  });

  it("returns null when no candidate is above threshold", () => {
    const candidates: Candidate[] = [{ id: "1", title: "The Way of Kings" }];

    const match = findBestTitleMatch(candidates, "Completely Unrelated Title Zzz");

    expect(match).toBeNull();
  });

  it("returns null for an empty candidate list", () => {
    expect(findBestTitleMatch([], "Anything")).toBeNull();
  });

  it("picks the highest-scoring candidate when more than one is above threshold", () => {
    const candidates: Candidate[] = [
      { id: "close", title: "The Way of Kingz" },
      { id: "exact", title: "The Way of Kings" },
    ];

    const match = findBestTitleMatch(candidates, "The Way of Kings");

    expect(match?.id).toBe("exact");
  });

  it("respects a custom threshold argument", () => {
    const candidates: Candidate[] = [{ id: "1", title: "Somewhat Similar Title" }];

    expect(findBestTitleMatch(candidates, "Somewhat Similar Titlee", 99)).toBeNull();
    expect(findBestTitleMatch(candidates, "Somewhat Similar Titlee", 50)).not.toBeNull();
  });
});

describe("scoreUpperBound", () => {
  it("never underestimates the real similarity score", () => {
    // The load-bearing invariant of the whole prefilter design: if the bound
    // is ever BELOW the real score, a true match gets skipped and the sync
    // silently loses data. Exercised over deliberately adversarial pairs --
    // anagrams (identical character multisets, different order) are the
    // worst case for a multiset-based bound.
    const titles = [
      "Mistborn: The Final Empire",
      "Mistborn: The Well of Ascension",
      "The Way of Kings",
      "Way of Kings",
      "Kings of the Way",
      "Café",
      "Cafe",
      "Røverne",
      "A",
      "",
      "The Hitchhiker's Guide to the Galaxy",
      "Hitchhikers Guide to the Galaxy",
      "Piranesi",
      "Parisine",
      "The Empire of Shadow (Shadow Cycle, #1)",
      "The Empire of Shadow",
    ];
    for (const a of titles) {
      for (const b of titles) {
        const bound = scoreUpperBound(a, charCounts(a), b, charCounts(b));
        const actual = sequenceMatcherRatio(a, b) * 100;
        expect(bound).toBeGreaterThanOrEqual(actual - 1e-9);
      }
    }
  });

  it("is tight for identical strings", () => {
    const s = "the way of kings";
    expect(scoreUpperBound(s, charCounts(s), s, charCounts(s))).toBeCloseTo(100, 9);
  });

  it("rejects pairs that differ too much in length to possibly match", () => {
    const a = "dune";
    const b = "the wheel of time book eleven";
    expect(scoreUpperBound(a, charCounts(a), b, charCounts(b))).toBeLessThan(85);
  });

  it("treats two empty strings as a perfect score, matching sequenceMatcherRatio", () => {
    expect(scoreUpperBound("", charCounts(""), "", charCounts(""))).toBe(100);
    expect(sequenceMatcherRatio("", "") * 100).toBe(100);
  });

  it("does not underestimate for strings containing astral (surrogate-pair) characters", () => {
    // sequenceMatcherRatio/getMatchingBlocks index by UTF-16 CODE UNIT
    // (a[i], a.length), but charCounts previously iterated with `for...of`,
    // which walks Unicode CODE POINTS -- a surrogate pair (one emoji, two
    // UTF-16 units) counts as a single entry there but as two units in
    // a.length. That mismatch made the bound's denominator (UTF-16 units)
    // and numerator (code-point multiset overlap) disagree, producing a
    // real underestimate: two identical single-emoji strings score 100 via
    // sequenceMatcherRatio but bounded at 50 before this fix (confirmed
    // empirically before writing this test). Every real caller normalizes
    // through titleForms() first, which strips non-ASCII entirely, so this
    // was unreachable via createTitleIndex/findBestTitleMatch in practice --
    // but charCounts/scoreUpperBound are exported with an unconditional
    // "never underestimates" guarantee, so it must hold for direct callers
    // and future ones too.
    const a = "\u{1F389} Party Book"; // leading emoji, surrogate pair
    const b = "\u{1F389} Party Book";
    const bound = scoreUpperBound(a, charCounts(a), b, charCounts(b));
    const actual = sequenceMatcherRatio(a, b) * 100;
    expect(bound).toBeGreaterThanOrEqual(actual - 1e-9);
  });
});

describe("createTitleIndex", () => {
  // Deliberately includes near-duplicates, a colon-prefix collision, an
  // accent, and a length outlier -- the shapes most likely to expose a
  // prefilter that drops real matches.
  const candidates = [
    { id: "1", title: "Mistborn: The Final Empire" },
    { id: "2", title: "Mistborn: The Well of Ascension" },
    { id: "3", title: "The Way of Kings" },
    { id: "4", title: "Words of Radiance" },
    { id: "5", title: "Café Society" },
    { id: "6", title: "Dune" },
    { id: "7", title: "The Empire of Shadow (Shadow Cycle, #1)" },
    { id: "8", title: "The Deep" },
  ];

  const probes = [
    "Mistborn: The Final Empire",
    "Mistborn The Final Empire",
    "The Well of Ascension",
    "Way of Kings",
    "The Way of Kings (The Stormlight Archive, #1)",
    "Words of Radiance",
    "Cafe Society",
    "Dune",
    "Dune Messiah",
    "The Empire of Shadow",
    "Something Entirely Unrelated",
    "The Seep",
    "Deep",
    "",
  ];

  // An INDEPENDENT reference implementation: the original unprefiltered
  // findBestTitleMatch, verbatim. It must stay independent -- comparing the
  // index against the real findBestTitleMatch would be circular, since that
  // is now a wrapper around createTitleIndex, and the comparison would hold
  // even with the prefilter completely broken (both sides would return null
  // together). This reference goes through titleMatchScore instead, which
  // the prefilter never touches.
  function naiveFindBest<T extends { title: string }>(
    pool: T[],
    title: string,
    threshold = 85,
  ): T | null {
    let best: T | null = null;
    let bestScore = -1;
    for (const candidate of pool) {
      const score = titleMatchScore(candidate.title, title);
      if (score >= threshold && score > bestScore) {
        best = candidate;
        bestScore = score;
      }
    }
    return best;
  }

  it("returns exactly what an unprefiltered scan returns, for every probe", () => {
    // THE test that protects this design. The index must be a pure
    // performance optimisation -- identical results, same object identity,
    // no exceptions. If this cannot be made to pass, the prefilter is
    // unsound and must not ship.
    const index = createTitleIndex(candidates);
    for (const probe of probes) {
      expect(index.findBest(probe)).toBe(naiveFindBest(candidates, probe));
    }
  });

  it("agrees with an unprefiltered scan at non-default thresholds too", () => {
    const index = createTitleIndex(candidates);
    for (const threshold of [50, 70, 85, 95, 100]) {
      for (const probe of probes) {
        expect(index.findBest(probe, threshold)).toBe(
          naiveFindBest(candidates, probe, threshold),
        );
      }
    }
  });

  it("keeps findBestTitleMatch's public behaviour identical as a wrapper", () => {
    for (const probe of probes) {
      expect(findBestTitleMatch(candidates, probe)).toBe(naiveFindBest(candidates, probe));
    }
  });

  it("is reusable across many lookups without mutating its candidates", () => {
    const snapshot = JSON.stringify(candidates);
    const index = createTitleIndex(candidates);
    for (const probe of probes) index.findBest(probe);
    expect(JSON.stringify(candidates)).toBe(snapshot);
  });

  it("does not offer The Deep for The Seep (issue #103)", () => {
    const index = createTitleIndex(candidates);
    expect(index.findBest("The Seep")).toBeNull();
    expect(index.findAll("The Seep")).toEqual([]);
    expect(index.findBest("The Deep")?.id).toBe("8");
  });

  it("handles an empty candidate list", () => {
    expect(createTitleIndex([]).findBest("anything")).toBeNull();
  });
});

describe("volumeNumber / haveDifferentVolumes", () => {
  it("reads common volume markers", () => {
    expect(volumeNumber("Dungeon Crawler Carl: The Graphic Novel Vol. 1")).toBe("1");
    expect(volumeNumber("Saga, Volume 02")).toBe("2");
    expect(volumeNumber("Mistborn: The Well of Ascension, Book 2")).toBe("2");
    expect(volumeNumber("The Way of Kings (The Stormlight Archive, #1)")).toBe("1");
    expect(volumeNumber("The Way of Kings")).toBeNull();
  });

  it("reads a volume written as a word or a Roman numeral", () => {
    expect(volumeNumber("Dungeon Crawler Carl: The Graphic Novel Volume Two")).toBe("2");
    expect(volumeNumber("Dungeon Crawler Carl: The Graphic Novel Vol.1")).toBe("1");
    expect(volumeNumber("Dungeon Crawler Carl: The Graphic Novel, Volume Two")).toBe("2");
    expect(volumeNumber("The Wheel, Book Three")).toBe("3");
    expect(volumeNumber("Dune Part II")).toBe("2");
  });

  it("does not read a number word that is ordinary English", () => {
    expect(volumeNumber("No One Lives Forever")).toBeNull();
    expect(volumeNumber("The Book of One Thousand Days")).toBeNull();
    expect(volumeNumber("Issue One of Many")).toBeNull();
  });

  it("does not read a number that is part of the title itself", () => {
    expect(volumeNumber("Fahrenheit 451")).toBeNull();
    expect(volumeNumber("1984")).toBeNull();
  });

  it("flags only two titles that both carry different numbers", () => {
    expect(
      haveDifferentVolumes(
        "Dungeon Crawler Carl: The Graphic Novel Vol. 1",
        "Dungeon Crawler Carl: The Graphic Novel Vol. 2",
      ),
    ).toBe(true);
    expect(haveDifferentVolumes("Mistborn: The Final Empire, Book 1", "The Final Empire (Mistborn #1)")).toBe(false);
    expect(haveDifferentVolumes("The Way of Kings", "The Way of Kings: Stormlight Archive, Book 1")).toBe(false);
  });
});

describe("isAdaptation", () => {
  it("spots a graphic novel or manga adaptation", () => {
    expect(isAdaptation("Dungeon Crawler Carl: The Graphic Novel Vol. 1")).toBe(true);
    expect(isAdaptation("Fullmetal Alchemist (The Manga)")).toBe(true);
    expect(isAdaptation("Dungeon Crawler Carl")).toBe(false);
  });
});

describe("isSameLinkedTitle", () => {
  it("matches a title with or without its subtitle or series note", () => {
    expect(isSameLinkedTitle("Exhalation: Stories", "Exhalation")).toBe(true);
    expect(isSameLinkedTitle("The Final Empire", "Mistborn: The Final Empire")).toBe(true);
    expect(isSameLinkedTitle("Saga (Saga, #1)", "Saga")).toBe(true);
  });

  it("rejects different volumes and different books of one series", () => {
    expect(isSameLinkedTitle("Saga (Saga, #2)", "Saga (Saga, #1)")).toBe(false);
    expect(isSameLinkedTitle("Saga, Vol. 2", "Saga (Saga, #1)")).toBe(false);
    expect(isSameLinkedTitle("Mistborn: The Well of Ascension", "Mistborn: The Final Empire")).toBe(false);
    expect(isSameLinkedTitle("Daisy Jones & The Six", "Where the Crawdads Sing")).toBe(false);
    expect(isSameLinkedTitle("Daisy Jones & The Six: A Novel", "Where the Crawdads Sing: A Novel")).toBe(false);
    expect(isSameLinkedTitle("Where the Crawdads Sing: A Novel", "Where the Crawdads Sing: Novel")).toBe(true);
  });
});

describe("listTitleKey and isSameListTitle", () => {
  it("compares titles with no Latin letters exactly", () => {
    expect(isSameListTitle("三体", "三体")).toBe(true);
    expect(isSameListTitle("三体", " 三体 ")).toBe(true);
    expect(isSameListTitle("三体", "黑暗森林")).toBe(false);
    expect(isSameListTitle("", "")).toBe(false);
  });

  it("drops a Goodreads series note and keeps its number", () => {
    expect(listTitleKey("Moss'd in Space (Moss'd in Space, #1)")).toEqual({ base: "mossd in space", volume: "1" });
    expect(listTitleKey("Moss'd in Space")).toEqual({ base: "mossd in space", volume: null });
  });

  it("leaves other parentheses alone", () => {
    expect(listTitleKey("Dune (Deluxe Edition)").base).toBe("dune deluxe edition");
  });

  it("matches with or without the note, but not two different volumes", () => {
    expect(isSameListTitle("Moss'd in Space (Moss'd in Space, #1)", "Moss'd in Space")).toBe(true);
    expect(isSameListTitle("Saga (Saga, #1)", "Saga (Saga, #2)")).toBe(false);
    expect(isSameListTitle("Saga (Saga, #1.5)", "Saga (Saga, #1.5)")).toBe(true);
    expect(isSameListTitle("Mistborn: The Final Empire", "Mistborn: The Well of Ascension")).toBe(false);
  });
});
