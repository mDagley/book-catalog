import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { DEFAULT_DECOR, getBookshelfDecor, saveBookshelfDecor, shelfHref } from "@/lib/bookshelf";
import {
  BUILT_IN_SHELF_VIEW,
  getShelfDefaultView,
  normalizeShelfDefaultView,
  resolveShelfView,
  saveShelfDefaultView,
  shelfDefaultViewLabel,
} from "@/lib/shelfDefaultView";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { redirect } from "next/navigation";
import { clearShelfDefault, saveDecor, saveShelfDefault } from "@/lib/actions/bookshelf";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function lastRedirect(): string {
  const calls = vi.mocked(redirect).mock.calls;
  return calls[calls.length - 1][0] as string;
}

describe("bookshelf default view helpers", () => {
  it("cleans what was stored, falling back to the built-in choice", () => {
    expect(normalizeShelfDefaultView({})).toEqual({ view: BUILT_IN_SHELF_VIEW, saved: false });
    expect(normalizeShelfDefaultView({ defaultShow: null, defaultFormat: null, defaultSort: null })).toEqual({
      view: BUILT_IN_SHELF_VIEW,
      saved: false,
    });
    expect(normalizeShelfDefaultView({ defaultShow: "read", defaultFormat: "ebook", defaultSort: "genre" })).toEqual(
      { view: { show: "read", format: "ebook", sort: "genre" }, saved: true },
    );
    expect(normalizeShelfDefaultView({ defaultShow: "gone", defaultFormat: "any", defaultSort: "nope" })).toEqual({
      view: BUILT_IN_SHELF_VIEW,
      saved: true,
    });
  });

  it("lets each filter in the address win and fills the rest from the default", () => {
    const saved = { show: "read", format: "ebook", sort: "genre" } as const;
    expect(resolveShelfView({}, saved)).toEqual(saved);
    expect(resolveShelfView({ sort: "category" }, saved)).toEqual({ show: "read", format: "ebook", sort: "category" });
    // The built-in choices named in the address still win over the default.
    expect(resolveShelfView({ show: "all", format: "any", sort: "author" }, saved)).toEqual(BUILT_IN_SHELF_VIEW);
    // A value that isn't a choice falls back to the default, not the built-in.
    expect(resolveShelfView({ show: "typo", format: ["audiobook", "ebook"] }, saved)).toEqual({
      show: "read",
      format: "audiobook",
      sort: "genre",
    });
  });

  it("says the default in words", () => {
    expect(shelfDefaultViewLabel(BUILT_IN_SHELF_VIEW)).toBe("All books, any format, arranged by author");
    expect(shelfDefaultViewLabel({ show: "unread", format: "audiobook", sort: "added" })).toBe(
      "Not read yet, audiobook, newest added first",
    );
  });

  it("keeps filters that differ from the saved default in shelf links", () => {
    const base = { show: "read", format: "ebook", sort: "genre" } as const;
    expect(shelfHref({ ...base, page: 1, base })).toBe("/bookshelf");
    expect(shelfHref({ show: "all", format: "ebook", sort: "author", page: 2, base })).toBe(
      "/bookshelf?show=all&sort=author&page=2",
    );
  });
});

describe("bookshelf default view (database)", () => {
  beforeEach(async () => {
    vi.mocked(redirect).mockClear();
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
  });

  afterEach(async () => {
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
  });

  it("is the built-in view until one is saved", async () => {
    expect(await getShelfDefaultView()).toEqual({ view: BUILT_IN_SHELF_VIEW, saved: false });
  });

  it("saves the view from the form without touching the shelf's look, and goes back to built-in", async () => {
    await saveBookshelfDecor({ ...DEFAULT_DECOR, finish: "walnut", hiddenPieces: ["cat"], seed: 42 });

    await saveShelfDefault(form({ show: "read", format: "ebook", sort: "genre", page: "3" }));
    expect(await getShelfDefaultView()).toEqual({ view: { show: "read", format: "ebook", sort: "genre" }, saved: true });
    expect(lastRedirect()).toBe("/bookshelf?saved=bookshelf-default");
    const look = await getBookshelfDecor();
    expect(look.finish).toBe("walnut");
    expect(look.hiddenPieces).toEqual(["cat"]);
    expect(look.seed).toBe(42);

    await clearShelfDefault(form({ show: "read", format: "ebook", sort: "genre", page: "2" }));
    expect(await getShelfDefaultView()).toEqual({ view: BUILT_IN_SHELF_VIEW, saved: false });
    // Stays on the same books, now named in the address.
    expect(lastRedirect()).toBe("/bookshelf?show=read&format=ebook&sort=genre&page=2&saved=bookshelf-default-cleared");
    expect((await getBookshelfDecor()).finish).toBe("walnut");
  });

  it("makes the settings row when saving the first default", async () => {
    await saveShelfDefaultView({ show: "favorites", format: "any", sort: "title" });
    expect((await getShelfDefaultView()).view).toEqual({ show: "favorites", format: "any", sort: "title" });
    expect(await getBookshelfDecor()).toEqual({ ...DEFAULT_DECOR, hiddenPieces: [] });
  });

  it("keeps the shown view after Save the look when it differs from the default", async () => {
    await saveShelfDefaultView({ show: "read", format: "any", sort: "genre" });
    await saveDecor(form({ finish: "birch", show: "all", format: "any", sort: "genre", page: "1" }));
    expect(lastRedirect()).toBe("/bookshelf?show=all&saved=bookshelf-decor");
    expect((await getShelfDefaultView()).view.show).toBe("read");
  });
});
