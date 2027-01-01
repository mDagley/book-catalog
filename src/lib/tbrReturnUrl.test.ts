import { describe, expect, it } from "vitest";
import { tbrReturnUrl, tbrViewFromForm } from "@/lib/tbrReturnUrl";

describe("tbrReturnUrl", () => {
  it("keeps the search and pending filter and adds the saved code", () => {
    expect(tbrReturnUrl({ q: "Dune", pending: "1", saved: "tbr-removed" })).toBe(
      "/tbr?q=Dune&pending=1&saved=tbr-removed",
    );
  });

  it("drops empty or unknown filter values", () => {
    expect(tbrReturnUrl({ q: "  ", pending: "yes", saved: "tbr-removed" })).toBe(
      "/tbr?saved=tbr-removed",
    );
    expect(tbrReturnUrl({ saved: "tbr-added" })).toBe("/tbr?saved=tbr-added");
  });

  it("encodes search text", () => {
    expect(tbrReturnUrl({ q: "A & B", saved: "tbr-removed" })).toBe("/tbr?q=A+%26+B&saved=tbr-removed");
  });
});

describe("tbrReturnUrl with genre and theme filters (issue #112)", () => {
  it("keeps the genre and theme filters and genre grouping", () => {
    expect(
      tbrReturnUrl({ viewGenre: "Fantasy", viewTheme: "found family", viewGroup: "genre", saved: "tbr-tags" }),
    ).toBe("/tbr?genre=Fantasy&theme=found+family&group=genre&saved=tbr-tags");
  });

  it("reads them back from a row's form", () => {
    const form = new FormData();
    form.set("q", "Dune");
    form.set("viewGenre", "Science Fiction");
    form.set("genre", "Space Opera");
    expect(tbrReturnUrl({ ...tbrViewFromForm(form), saved: "tbr-tags" })).toBe(
      "/tbr?q=Dune&genre=Science+Fiction&saved=tbr-tags",
    );
  });
});

describe("tbrReturnUrl with hand-set tag filters (issue #116)", () => {
  it("keeps the tag filters, read from a row's form", () => {
    const form = new FormData();
    form.set("viewTag", "Shared");
    form.set("viewNotTag", "Jonathan's");
    form.set("shelfTags", "Mine");
    expect(tbrReturnUrl({ ...tbrViewFromForm(form), saved: "tbr-shelf-tags" })).toBe(
      "/tbr?tag=Shared&notTag=Jonathan%27s&saved=tbr-shelf-tags",
    );
  });
});

describe("tbrReturnUrl with pages (issue #178 follow-up)", () => {
  it("returns to the page the row was on, and drops page 1 or a bad page", () => {
    expect(tbrReturnUrl({ q: "Dune", page: "3", saved: "tbr-priority" })).toBe(
      "/tbr?q=Dune&page=3&saved=tbr-priority",
    );
    for (const page of ["1", "0", "x", ""]) {
      expect(tbrReturnUrl({ page, saved: "tbr-priority" })).toBe("/tbr?saved=tbr-priority");
    }
  });

  it("reads the page back from a row's form", () => {
    const form = new FormData();
    form.set("page", "2");
    expect(tbrViewFromForm(form).page).toBe("2");
  });
});
