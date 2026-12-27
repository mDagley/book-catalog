import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  buildComingSoon,
  daysAwayLabel,
  getComingSoon,
  groupByMonth,
  type ComingSoonPreorderRow,
  type ComingSoonTbrRow,
} from "@/lib/comingSoon";

const NOW = new Date("2026-12-27T15:00:00Z");
const day = (iso: string) => new Date(`${iso}T00:00:00Z`);

function tbr(id: string, title: string, releaseDate: string | null): ComingSoonTbrRow {
  return { id, title, author: null, coverImagePath: null, releaseDate: releaseDate ? day(releaseDate) : null };
}

function preorder(overrides: Partial<ComingSoonPreorderRow> & { id: string }): ComingSoonPreorderRow {
  return {
    title: `Preorder ${overrides.id}`,
    author: null,
    status: "ORDERED",
    releaseDate: day("2027-02-01"),
    tbrItemId: null,
    createdAt: new Date("2026-12-01T00:00:00Z"),
    ...overrides,
  };
}

describe("buildComingSoon", () => {
  it("lists TBR books from today on, earliest first, and leaves out past and undated ones", () => {
    const entries = buildComingSoon(
      [
        tbr("a", "March Book", "2027-03-02"),
        tbr("b", "Out Yesterday", "2026-12-26"),
        tbr("c", "No Date", null),
        tbr("d", "Out Today", "2026-12-27"),
        tbr("e", "January Book", "2027-01-06"),
      ],
      [],
      NOW,
    );
    expect(entries.map((e) => e.title)).toEqual(["Out Today", "January Book", "March Book"]);
    expect(entries.map((e) => e.daysAway)).toEqual([0, 10, 65]);
    expect(entries.every((e) => e.preorder === null)).toBe(true);
  });

  it("breaks a tie on the same day by title", () => {
    const entries = buildComingSoon(
      [tbr("a", "Zebra", "2027-01-06"), tbr("b", "apple", "2027-01-06")],
      [],
      NOW,
    );
    expect(entries.map((e) => e.title)).toEqual(["apple", "Zebra"]);
  });

  it("shows a TBR book with an open preorder once, by the TBR date, with the preorder's status", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Linked Book", "2027-01-10")],
      [
        preorder({ id: "p1", title: "Linked Book", tbrItemId: "t1", status: "SHIPPED", releaseDate: day("2027-01-12") }),
      ],
      NOW,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      key: "tbr-t1",
      tbrItemId: "t1",
      preorder: { id: "p1", status: "SHIPPED" },
    });
    expect(entries[0].releaseDate).toEqual(day("2027-01-10"));
  });

  it("uses the oldest open preorder when a TBR book has more than one", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Linked Book", "2027-01-10")],
      [
        preorder({ id: "newer", tbrItemId: "t1", status: "ORDERED", createdAt: new Date("2026-12-20T00:00:00Z") }),
        preorder({ id: "older", tbrItemId: "t1", status: "CANDIDATE", createdAt: new Date("2026-12-02T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].preorder).toEqual({ id: "older", status: "CANDIDATE" });
  });

  it("adds open preorders with a future date that aren't listed through a TBR book", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Undated TBR", null)],
      [
        preorder({ id: "loose", title: "Loose Preorder", releaseDate: day("2027-01-20") }),
        preorder({ id: "onUndated", title: "Preorder For Undated", tbrItemId: "t1", status: "CANDIDATE", releaseDate: day("2027-01-15") }),
        preorder({ id: "past", title: "Past Preorder", releaseDate: day("2026-12-20") }),
        preorder({ id: "nodate", title: "No Date Preorder", releaseDate: null }),
        preorder({ id: "received", title: "Received", status: "RECEIVED" }),
        preorder({ id: "cancelled", title: "Cancelled", status: "CANCELLED" }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["preorder-onUndated", "preorder-loose"]);
    expect(entries.every((e) => e.tbrItemId === null)).toBe(true);
    expect(entries[0].preorder).toEqual({ id: "onUndated", status: "CANDIDATE" });
  });

  it("lists a TBR book once when it has several open preorders but no date of its own", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Undated TBR", null)],
      [
        preorder({ id: "newer", tbrItemId: "t1", releaseDate: day("2027-01-20"), createdAt: new Date("2026-12-20T00:00:00Z") }),
        preorder({ id: "older", tbrItemId: "t1", releaseDate: day("2027-01-25"), createdAt: new Date("2026-12-02T00:00:00Z") }),
        preorder({ id: "pastOldest", tbrItemId: "t1", releaseDate: day("2026-11-01"), createdAt: new Date("2026-11-01T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["preorder-older"]);
  });

  it("matches a preorder with no TBR link to the TBR book with the same title", () => {
    const entries = buildComingSoon(
      [tbr("t1", "The Long Book", "2027-01-10"), tbr("t2", "Other Book", "2027-01-11")],
      [
        preorder({ id: "p1", title: "the long book!", tbrItemId: null, status: "ORDERED", releaseDate: day("2027-01-12") }),
        preorder({ id: "p2", title: "The Long Book", tbrItemId: null, status: "CANDIDATE", releaseDate: day("2027-01-14"), createdAt: new Date("2026-12-20T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["tbr-t1", "tbr-t2"]);
    expect(entries[0].preorder).toEqual({ id: "p1", status: "ORDERED" });
    expect(entries[1].preorder).toBeNull();
  });

  it("doesn't match titles written entirely outside plain ASCII to each other", () => {
    const entries = buildComingSoon(
      [tbr("t1", "三体", "2027-01-10")],
      [
        preorder({ id: "other", title: "黑暗森林", releaseDate: day("2027-01-12") }),
        preorder({ id: "same", title: "三体", releaseDate: day("2027-01-11"), createdAt: new Date("2026-12-20T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["tbr-t1", "preorder-other"]);
    expect(entries[0].preorder).toEqual({ id: "same", status: "ORDERED" });
  });

  it("prefers a TBR book's own linked preorder over a title match", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Same Title", "2027-01-10")],
      [
        preorder({ id: "unlinked", title: "Same Title", tbrItemId: null, createdAt: new Date("2026-11-01T00:00:00Z") }),
        preorder({ id: "linked", title: "Same Title", tbrItemId: "t1", status: "SHIPPED" }),
      ],
      NOW,
    );
    expect(entries).toHaveLength(1);
    expect(entries[0].preorder).toEqual({ id: "linked", status: "SHIPPED" });
  });

  it("lists a book once when a linked and a same-title unlinked preorder both fall back", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Gone Date", null)],
      [
        preorder({ id: "linked", title: "Gone Date", tbrItemId: "t1", status: "SHIPPED", createdAt: new Date("2026-12-02T00:00:00Z") }),
        preorder({ id: "unlinked", title: "gone date", tbrItemId: null, createdAt: new Date("2026-12-10T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["preorder-linked"]);
  });

  it("keeps same-title preorders apart when they link to different TBR books or name different authors", () => {
    const entries = buildComingSoon(
      [tbr("t1", "Echo", null), tbr("t2", "Echo", null)],
      [
        preorder({ id: "a", title: "Echo", tbrItemId: "t1", releaseDate: day("2027-01-10"), createdAt: new Date("2026-12-01T00:00:00Z") }),
        preorder({ id: "b", title: "Echo", tbrItemId: "t2", releaseDate: day("2027-01-11"), createdAt: new Date("2026-12-02T00:00:00Z") }),
        preorder({ id: "c", title: "Home", author: "Ann Lee", releaseDate: day("2027-01-12"), createdAt: new Date("2026-12-03T00:00:00Z") }),
        preorder({ id: "d", title: "Home", author: "Bo Park", releaseDate: day("2027-01-13"), createdAt: new Date("2026-12-04T00:00:00Z") }),
        preorder({ id: "e", title: "Home", author: "ann  lee", releaseDate: day("2027-01-14"), createdAt: new Date("2026-12-05T00:00:00Z") }),
      ],
      NOW,
    );
    expect(entries.map((e) => e.key)).toEqual(["preorder-a", "preorder-b", "preorder-c", "preorder-d"]);
  });

  it("doesn't count a same-title preorder by another author as a TBR book's", () => {
    const entries = buildComingSoon(
      [{ ...tbr("t1", "Home", "2027-01-10"), author: "Ann Lee" }],
      [preorder({ id: "p", title: "Home", author: "Bo Park", releaseDate: day("2027-01-12") })],
      NOW,
    );
    expect(entries.map((e) => [e.key, e.preorder?.id ?? null])).toEqual([
      ["tbr-t1", null],
      ["preorder-p", "p"],
    ]);
  });

  it("treats a surname-first author as the same author", () => {
    const entries = buildComingSoon(
      [{ ...tbr("t1", "Wind and Truth", "2027-01-10"), author: "Brandon Sanderson" }],
      [preorder({ id: "p", title: "Wind and Truth", author: "Sanderson, Brandon", releaseDate: day("2027-01-12") })],
      NOW,
    );
    expect(entries.map((e) => [e.key, e.preorder?.id ?? null])).toEqual([["tbr-t1", "p"]]);
  });

  it("counts today by the UTC calendar day, like the release date's DATE column", () => {
    const lateNight = new Date("2026-12-27T23:59:00Z");
    const entries = buildComingSoon([tbr("a", "Tomorrow", "2026-12-28")], [], lateNight);
    expect(entries[0].daysAway).toBe(1);
  });
});

describe("groupByMonth", () => {
  it("splits a sorted list into calendar months in order", () => {
    const entries = buildComingSoon(
      [
        tbr("a", "One", "2027-01-06"),
        tbr("b", "Two", "2027-01-31"),
        tbr("c", "Three", "2027-02-01"),
        tbr("d", "Four", "2028-01-15"),
      ],
      [],
      NOW,
    );
    const months = groupByMonth(entries);
    expect(months.map((m) => [m.key, m.label, m.entries.map((e) => e.title)])).toEqual([
      ["2027-01", "January 2027", ["One", "Two"]],
      ["2027-02", "February 2027", ["Three"]],
      ["2028-01", "January 2028", ["Four"]],
    ]);
  });

  it("returns no months for an empty list", () => {
    expect(groupByMonth([])).toEqual([]);
  });
});

describe("daysAwayLabel", () => {
  it("says today, tomorrow or how many days", () => {
    expect(daysAwayLabel(0)).toBe("Out today");
    expect(daysAwayLabel(1)).toBe("Out tomorrow");
    expect(daysAwayLabel(12)).toBe("In 12 days");
  });
});

// Titles unique to this file, so nothing here collides with other test
// files' fixtures or real rows.
const PREFIX = "Coming Soon Test Fixture";

describe("getComingSoon", () => {
  afterEach(async () => {
    await prisma.preorder.deleteMany({ where: { title: { startsWith: PREFIX } } });
    await prisma.goodreadsTbrItem.deleteMany({ where: { title: { startsWith: PREFIX } } });
  });

  it("reads unowned dated TBR books and open preorders from the database", async () => {
    const now = new Date("2099-06-01T12:00:00Z");
    const future = await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Future`, source: "MANUAL", releaseDate: day("2099-07-04") },
    });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Owned`, source: "MANUAL", owned: true, releaseDate: day("2099-07-05") },
    });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Past`, source: "MANUAL", releaseDate: day("2099-05-01") },
    });
    await prisma.goodreadsTbrItem.create({
      data: { title: `${PREFIX} Undated`, source: "MANUAL" },
    });
    const linked = await prisma.preorder.create({
      data: { title: `${PREFIX} Future`, status: "ORDERED", releaseDate: day("2099-07-04"), tbrItemId: future.id },
    });
    await prisma.preorder.create({
      data: { title: `${PREFIX} Loose`, status: "CANDIDATE", releaseDate: day("2099-06-15") },
    });
    await prisma.preorder.create({
      data: { title: `${PREFIX} Cancelled`, status: "CANCELLED", releaseDate: day("2099-06-20") },
    });

    const { entries, undatedTbrCount } = await getComingSoon(now);
    const mine = entries.filter((e) => e.title.startsWith(PREFIX));
    expect(mine.map((e) => e.title)).toEqual([`${PREFIX} Loose`, `${PREFIX} Future`]);
    expect(mine[1].preorder).toEqual({ id: linked.id, status: "ORDERED" });
    expect(undatedTbrCount).toBeGreaterThanOrEqual(1);
  });
});
