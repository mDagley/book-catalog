import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { DECOR_PIECES, DEFAULT_DECOR, getBookshelfDecor, saveBookshelfDecor } from "@/lib/bookshelf";

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("next/navigation", () => ({ redirect: vi.fn() }));

import { redirect } from "next/navigation";
import {
  clearDecor,
  deleteDecorAsset,
  saveDecor,
  setAllOnShelf,
  setBuiltInOnShelf,
  shuffleDecor,
  updateDecorAsset,
} from "@/lib/actions/bookshelf";

function form(fields: Record<string, string>): FormData {
  const data = new FormData();
  for (const [key, value] of Object.entries(fields)) data.set(key, value);
  return data;
}

function lastRedirect(): string {
  const calls = vi.mocked(redirect).mock.calls;
  return calls[calls.length - 1][0] as string;
}

describe("bookshelf decor actions (database)", () => {
  beforeEach(async () => {
    vi.mocked(redirect).mockClear();
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
    await prisma.decorAsset.deleteMany({});
  });

  afterEach(async () => {
    await prisma.bookshelfDecor.deleteMany({ where: { id: "main" } });
    await prisma.decorAsset.deleteMany({});
  });

  it("saves the look and goes back to the same shelf view", async () => {
    await saveBookshelfDecor({ ...DEFAULT_DECOR, hiddenPieces: ["cat"], seed: 77 });
    await saveDecor(
      form({
        finish: "walnut",
        backdrop: "dark",
        density: "lots",
        stacks: "on",
        show: "read",
        format: "audiobook",
        sort: "genre",
        page: "2",
      }),
    );
    expect(await getBookshelfDecor()).toEqual({
      finish: "walnut",
      backdrop: "dark",
      density: "lots",
      labels: false,
      stacks: true,
      hiddenPieces: ["cat"],
      seed: 77,
    });
    expect(lastRedirect()).toBe("/bookshelf?show=read&format=audiobook&sort=genre&page=2&saved=bookshelf-decor");
  });

  it("shuffles to a new seed, bringing decor back after Take all decor off", async () => {
    await saveBookshelfDecor({ ...DEFAULT_DECOR, finish: "birch", seed: 5 });
    await clearDecor(form({}));
    expect((await getBookshelfDecor()).density).toBe("none");
    expect(lastRedirect()).toBe("/bookshelf?saved=bookshelf-cleared");

    await shuffleDecor(form({}));
    const shuffled = await getBookshelfDecor();
    expect(shuffled.seed).not.toBe(5);
    expect(shuffled.density).toBe("some");
    expect(shuffled.finish).toBe("birch");
    expect(lastRedirect()).toBe("/bookshelf?saved=bookshelf-shuffled");
  });

  it("puts a built-in piece on the shelf and takes it off", async () => {
    await setBuiltInOnShelf(form({ piece: "fern", tag: "botanical" }));
    expect((await getBookshelfDecor()).hiddenPieces).toEqual(["fern"]);
    expect(lastRedirect()).toBe("/bookshelf/decor?tag=botanical&saved=decor-saved");

    await setBuiltInOnShelf(form({ piece: "fern", onShelf: "on" }));
    expect((await getBookshelfDecor()).hiddenPieces).toEqual([]);

    await setBuiltInOnShelf(form({ piece: "dragon" }));
    expect(lastRedirect()).toBe("/bookshelf/decor?saved=decor-gone");
  });

  it("renames, retags, takes off and deletes the owner's own piece", async () => {
    const asset = await prisma.decorAsset.create({
      data: { label: "Lotus", filename: "00000000-0000-0000-0000-000000000000.png", tags: ["cozy"] },
    });
    await updateDecorAsset(form({ asset: asset.id, label: "  Lotus   candle ", tags: "Botanical, spring" }));
    let saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.label).toBe("Lotus candle");
    expect(saved.tags).toEqual(["botanical", "spring"]);
    expect(saved.onShelf).toBe(false);

    await updateDecorAsset(form({ asset: asset.id, label: "", tags: "", onShelf: "on" }));
    saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.label).toBe("Lotus candle");
    expect(saved.onShelf).toBe(true);
    // No size field (a form from before sizes) keeps the size.
    expect(saved.size).toBe("medium");

    await updateDecorAsset(form({ asset: asset.id, label: "", tags: "", onShelf: "on", size: "large" }));
    saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.size).toBe("large");
    await updateDecorAsset(form({ asset: asset.id, label: "", tags: "", onShelf: "on", size: "enormous" }));
    saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.size).toBe("medium");

    // Goes with: ticked categories and one tie per line, kept with the tags.
    const goes = form({ asset: asset.id, label: "Ship", tags: "space", goesAuthors: "Sanderson, Brandon", goesSeries: "Skyward\nSkyward Flight" });
    goes.append("goesCategory", "Sci-fi");
    await updateDecorAsset(goes);
    saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.tags).toEqual(["space", "category: Sci-fi", "author: Sanderson, Brandon", "series: Skyward", "series: Skyward Flight"]);
    await updateDecorAsset(form({ asset: asset.id, label: "Ship", tags: "space" }));
    saved = await prisma.decorAsset.findUniqueOrThrow({ where: { id: asset.id } });
    expect(saved.tags).toEqual(["space"]);

    await deleteDecorAsset(form({ asset: asset.id, source: "mine" }));
    expect(await prisma.decorAsset.count()).toBe(0);
    expect(lastRedirect()).toBe("/bookshelf/decor?source=mine&saved=decor-deleted");

    await deleteDecorAsset(form({ asset: asset.id }));
    expect(lastRedirect()).toBe("/bookshelf/decor?saved=decor-gone");
  });

  it("keeps every piece taken off at the same moment, and a save of the look can't put one back", async () => {
    await Promise.all(
      ["fern", "cat", "panda", "crystal"].map((piece) => setBuiltInOnShelf(form({ piece }))),
    );
    expect(new Set((await getBookshelfDecor()).hiddenPieces)).toEqual(new Set(["fern", "cat", "panda", "crystal"]));

    await Promise.all([
      saveDecor(form({ finish: "birch", density: "few" })),
      shuffleDecor(form({})),
      setBuiltInOnShelf(form({ piece: "teacup" })),
      setBuiltInOnShelf(form({ piece: "fern", onShelf: "on" })),
    ]);
    const saved = await getBookshelfDecor();
    expect(new Set(saved.hiddenPieces)).toEqual(new Set(["cat", "panda", "crystal", "teacup"]));
    expect(saved.finish).toBe("birch");
    // Shuffle never writes back the amount it read, so the saved "few" stays.
    expect(saved.density).toBe("few");
  });

  it("puts every piece on the shelf or takes every one off", async () => {
    await prisma.decorAsset.create({
      data: { label: "Skull", filename: "11111111-1111-1111-1111-111111111111.png", tags: ["spooky"] },
    });
    await setAllOnShelf(form({}));
    expect((await getBookshelfDecor()).hiddenPieces).toHaveLength(DECOR_PIECES.length);
    expect(await prisma.decorAsset.count({ where: { onShelf: true } })).toBe(0);

    await setAllOnShelf(form({ onShelf: "on" }));
    expect((await getBookshelfDecor()).hiddenPieces).toEqual([]);
    expect(await prisma.decorAsset.count({ where: { onShelf: false } })).toBe(0);
  });
});
