import { describe, it, expect } from "vitest";
import {
  CATEGORIES,
  categoryForLabel,
  categoryOrder,
  NO_CATEGORY,
  parseCategory,
  parseCategoryFilterParam,
  categoryLabel,
  resolveCategories,
  resolveCategory,
  settleSeriesCategories,
  suggestCategory,
  type SeriesCategoryBook,
  type Category,
} from "@/lib/categoryRules";

const none = new Map<string, Category | null>();

describe("the owner's categories", () => {
  it("are her 19 plus the 6 from issue #152 and Memoir from #162, in her order", () => {
    expect(CATEGORIES).toEqual([
      "Fantasy",
      "Sci-fi",
      "Romance",
      "Mystery",
      "Horror",
      "Translated Fiction",
      "Literary Fiction",
      "Historical Fiction",
      "Manga",
      "Light Novels",
      "Young Adult",
      "Children's",
      "Graphic Novels",
      "Comics",
      "Classics",
      "Business",
      "Philosophy",
      "Non Fiction",
      "Memoir",
      "Art",
      "Cooking",
      "Coloring Books",
      "Social Science",
      "Humor",
      "Poetry",
      "Religion & Spirituality",
    ]);
    expect(categoryOrder("Fantasy")).toBe(0);
    expect(categoryOrder("Memoir")).toBe(18);
    expect(categoryOrder("Religion & Spirituality")).toBe(25);
    expect(categoryOrder(null)).toBe(26);
    expect(categoryOrder("Westerns")).toBe(26);
  });

  it("reads a category in any casing and a few other spellings", () => {
    expect(parseCategory("sci-fi")).toBe("Sci-fi");
    expect(parseCategory(" Science  Fiction ")).toBe("Sci-fi");
    expect(parseCategory("non-fiction")).toBe("Non Fiction");
    expect(parseCategory("Graphic novel")).toBe("Graphic Novels");
    expect(parseCategory("Westerns")).toBeNull();
    expect(parseCategory("")).toBeNull();
    expect(parseCategoryFilterParam(NO_CATEGORY)).toBe(NO_CATEGORY);
    expect(parseCategoryFilterParam(["manga"])).toBe("Manga");
    expect(parseCategoryFilterParam("nope")).toBeUndefined();
  });
});

describe("suggestions from a genre or theme's words", () => {
  it.each([
    ["Fantasy", "Fantasy"],
    ["Epic Fantasy", "Fantasy"],
    ["Romantasy", "Fantasy"],
    ["Science Fantasy", "Fantasy"],
    ["Dragons", "Fantasy"],
    ["LitRPG", "Fantasy"],
    ["Science Fiction", "Sci-fi"],
    ["Space Opera", "Sci-fi"],
    ["Warhammer 40,000", "Sci-fi"],
    ["Dystopian", "Sci-fi"],
    ["Contemporary Romance", "Romance"],
    ["Paranormal Romance", "Romance"],
    ["Sports Romance", "Romance"],
    ["Mystery / Thriller & Suspense", "Mystery"],
    ["Cozy Mystery", "Mystery"],
    ["Horror", "Horror"],
    ["Gothic", "Horror"],
    ["True Crime", "Non Fiction"],
    ["Translated Fiction", "Translated Fiction"],
    ["Literature in Translation", "Translated Fiction"],
    ["Literary Fiction", "Literary Fiction"],
    ["Fiction", "Literary Fiction"],
    ["Historical Fiction", "Historical Fiction"],
    ["Historical Romance", "Romance"],
    ["Historical Mystery", "Mystery"],
    ["Historical Nonfiction", "Non Fiction"],
    ["Young Adult", "Young Adult"],
    ["Teen & Young Adult", "Young Adult"],
    ["Young Adult Fiction", "Young Adult"],
    ["Juvenile Fiction", "Children's"],
    ["Kids & Young Adults", "Children's"],
    ["Children's Audiobooks", "Children's"],
    ["Middle Grade", "Children's"],
    ["Comedy & Humor", "Humor"],
    ["Humorous Fantasy", "Fantasy"],
    ["Romantic Comedy", "Romance"],
    ["Poetry", "Poetry"],
    ["Religion & Spirituality", "Religion & Spirituality"],
    ["Christianity", "Religion & Spirituality"],
    ["Christian Living", "Religion & Spirituality"],
    ["Spiritual Growth", "Religion & Spirituality"],
    ["Christian Romance", "Romance"],
    ["Translated Science Fiction", "Sci-fi"],
    ["Translated Fantasy", "Fantasy"],
    ["Manga", "Manga"],
    ["Shojo", "Manga"],
    ["Light Novel", "Light Novels"],
    ["Graphic Novels", "Graphic Novels"],
    ["Comics & Graphic Novels", "Graphic Novels"],
    ["Graphic Memoir", "Graphic Novels"],
    ["Comics", "Comics"],
    ["Superheroes", "Comics"],
    ["Classics", "Classics"],
    ["Classic Literature", "Classics"],
    ["Business & Money", "Business"],
    ["Leadership", "Business"],
    ["Philosophy", "Philosophy"],
    ["Stoicism", "Philosophy"],
    ["Nonfiction", "Non Fiction"],
    ["Memoir", "Memoir"],
    ["History", "Non Fiction"],
    ["Self-Help", "Non Fiction"],
    ["Art", "Art"],
    ["Arts & Photography", "Art"],
    ["Cookbooks", "Cooking"],
    ["Baking", "Cooking"],
    ["Coloring Books for Adults", "Coloring Books"],
    ["Colouring", "Coloring Books"],
    ["Psychology", "Social Science"],
    ["Alternate History", "Sci-fi"],
    ["Romantic Suspense", "Romance"],
    ["Sociology", "Social Science"],
  ])("%s -> %s", (label, category) => {
    expect(suggestCategory(label)).toBe(category);
  });

  it("suggests nothing for words that name no category", () => {
    expect(suggestCategory("Adult")).toBeNull();
    expect(suggestCategory("Audiobook")).toBeNull();
    expect(suggestCategory("found family")).toBeNull();
    expect(suggestCategory("Martial Arts")).toBeNull();
  });

  it("leaves an umbrella label that names both sci-fi and fantasy to the book's other labels", () => {
    expect(suggestCategory("Science Fiction & Fantasy")).toBeNull();
    expect(suggestCategory("Sci-Fi & Fantasy")).toBeNull();
  });

  it("ranks a path's parts like a book's genre and themes, a format first", () => {
    expect(suggestCategory("Juvenile Fiction / Comics & Graphic Novels / Fantasy")).toBe("Graphic Novels");
    expect(suggestCategory("Comics & Graphic Novels / Manga / Fantasy")).toBe("Manga");
    expect(suggestCategory("Fiction / Fantasy / Epic")).toBe("Fantasy");
    expect(suggestCategory("Nonfiction / History / Psychology")).toBe("Social Science");
  });

  it("goes by the most specific part of a path", () => {
    expect(suggestCategory("Science Fiction & Fantasy / Science Fiction / Space Opera")).toBe("Sci-fi");
    expect(suggestCategory("Action & Adventure / Epic / Dragons")).toBe("Fantasy");
    expect(suggestCategory("Comics & Graphic Novels / Manga")).toBe("Manga");
    expect(suggestCategory("Science Fiction & Fantasy / Audiobook")).toBeNull();
  });
});

describe("a genre or theme with the owner's pick", () => {
  it("uses her pick over the suggestion, and 'no category' counts as a pick", () => {
    const rules = new Map<string, Category | null>([
      ["action & adventure", "Fantasy"],
      ["fiction", null],
    ]);
    expect(categoryForLabel("Action & Adventure", rules)).toBe("Fantasy");
    expect(categoryForLabel("ACTION  & Adventure", rules)).toBe("Fantasy");
    expect(categoryForLabel("Fiction", rules)).toBeNull();
    expect(categoryForLabel("Horror", rules)).toBe("Horror");
  });

  it("uses her pick for part of a path when the whole path has none", () => {
    const rules = new Map<string, Category | null>([["action & adventure", "Sci-fi"]]);
    expect(categoryForLabel("Fiction / Action & Adventure", rules)).toBe("Sci-fi");
  });

  it("lets a part she set to no category count for nothing in a path", () => {
    const rules = new Map<string, Category | null>([["paranormal", null]]);
    expect(categoryForLabel("Fiction / Paranormal", rules)).toBe("Literary Fiction");
    expect(categoryForLabel("Paranormal", rules)).toBeNull();
  });
});

describe("a book's category when it fits two", () => {
  const cat = (genre: string | null, themes: string[] = [], rules = none) => resolveCategory({ genre, themes }, rules);

  it("puts a format first", () => {
    expect(cat("Fantasy", ["Manga"])).toBe("Manga");
    expect(cat("Manga", ["Fantasy", "Romance"])).toBe("Manga");
    expect(cat("Art", ["Coloring Books"])).toBe("Coloring Books");
    expect(cat("Horror", ["Comics"])).toBe("Comics");
  });

  it("puts Classics before genre fiction", () => {
    expect(cat("Horror", ["Classics"])).toBe("Classics");
    expect(cat("Classics", ["Gothic", "Horror"])).toBe("Classics");
  });

  it("puts Fantasy, Sci-fi, Romance, Mystery and Horror before Translated Fiction (her change)", () => {
    expect(cat("Science Fiction", ["Translated Fiction"])).toBe("Sci-fi");
    expect(cat("Translated Fiction", ["Science Fiction"])).toBe("Sci-fi");
    expect(cat("Translated Fiction", ["Mystery"])).toBe("Mystery");
    expect(cat("Translated Fiction", ["Horror"])).toBe("Horror");
    expect(cat("Literary Fiction", ["Translated"])).toBe("Translated Fiction");
    expect(cat("Translated Fiction")).toBe("Translated Fiction");
  });

  it("lets Fantasy win over Romance wherever the two meet (Melissa, Dec 28)", () => {
    expect(suggestCategory("Fantasy / Romance")).toBe("Fantasy");
    expect(suggestCategory("Romance / Fantasy")).toBe("Fantasy");
    expect(suggestCategory("Romance / Paranormal / Fantasy")).toBe("Fantasy");
    expect(cat("Fantasy / Romance", ["Romance"])).toBe("Fantasy");
    expect(cat("Contemporary Romance", ["Fae"])).toBe("Fantasy");
    expect(resolveCategories({ genre: "Young Adult", themes: ["Romance / Fantasy"] }, none)).toEqual({
      category: "Young Adult",
      subcategory: "Fantasy",
    });
    expect(resolveCategories({ genre: "Teen & Young Adult / Romance", themes: ["Fantasy"] }, none)).toEqual({
      category: "Young Adult",
      subcategory: "Fantasy",
    });
  });

  it("sends romantasy to Fantasy, whichever is the genre", () => {
    expect(cat("Romance", ["Fantasy"])).toBe("Fantasy");
    expect(cat("Fantasy", ["Romance"])).toBe("Fantasy");
    expect(cat("Fiction", ["Romance", "Fantasy"])).toBe("Fantasy");
    expect(cat("Romantasy")).toBe("Fantasy");
  });

  it("otherwise goes by the genre first among genre fiction", () => {
    expect(cat("Science Fiction", ["Romance"])).toBe("Sci-fi");
    expect(cat("Mystery", ["Horror"])).toBe("Mystery");
    expect(cat("Horror", ["Mystery"])).toBe("Horror");
    expect(cat("Science Fiction", ["Magic"])).toBe("Sci-fi");
  });

  it("lets a genre-fiction theme win over a literary or empty genre", () => {
    expect(cat("Fiction", ["Thriller"])).toBe("Mystery");
    expect(cat("Adult", ["Dystopian"])).toBe("Sci-fi");
    expect(cat(null, ["Space Opera"])).toBe("Sci-fi");
    expect(cat("Science Fiction & Fantasy", ["Science Fiction", "Space Opera"])).toBe("Sci-fi");
  });

  it("keeps a non-fiction genre unless a theme names a format", () => {
    expect(cat("Nonfiction", ["Fantasy", "Writing"])).toBe("Non Fiction");
    expect(cat("Business", ["Classics"])).toBe("Business");
    expect(cat("Philosophy", ["Translated"])).toBe("Philosophy");
    expect(cat("Memoir", ["Graphic Novels"])).toBe("Graphic Novels");
    expect(cat("Nonfiction", ["Cookbooks"])).toBe("Cooking");
    expect(cat("Nonfiction", ["History", "Psychology"])).toBe("Social Science");
    expect(cat("Psychology", ["Business"])).toBe("Social Science");
  });

  it("takes the genre first among the rest, then the first theme", () => {
    expect(cat("Psychology", ["History"])).toBe("Social Science");
    expect(cat("Adult", ["Cookbooks", "Art"])).toBe("Cooking");
    expect(cat("Literary Fiction", ["History"])).toBe("Literary Fiction");
  });

  it("has none when nothing points to one", () => {
    expect(cat(null)).toBeNull();
    expect(cat("Adult", ["found family"])).toBeNull();
    expect(cat("  ", [" "])).toBeNull();
  });

  it("follows the owner's picks", () => {
    const rules = new Map<string, Category | null>([
      ["adult", "Literary Fiction"],
      ["fantasy", null],
    ]);
    expect(cat("Adult", ["found family"], rules)).toBe("Literary Fiction");
    expect(cat("Fantasy", [], rules)).toBeNull();
    expect(cat("Fantasy", ["Adult"], rules)).toBe("Literary Fiction");
  });
});

describe("Children's and Young Adult (issue #152)", () => {
  const both = (genre: string | null, themes: string[] = [], youngAdult = true) =>
    resolveCategories({ genre, themes }, none, { youngAdult });

  it("puts a children's book on Children's, after formats", () => {
    expect(both("Juvenile Fiction", ["Fantasy"])).toEqual({ category: "Children's", subcategory: null });
    expect(both("Fantasy", ["Middle Grade"]).category).toBe("Children's");
    expect(both("Juvenile Fiction / Comics & Graphic Novels / Fantasy").category).toBe("Graphic Novels");
    // A non-fiction genre keeps its place against an age theme.
    expect(both("Nonfiction", ["Children's Books"]).category).toBe("Non Fiction");
    expect(both("Parenting", ["Teens"]).category).toBe("Non Fiction");
    expect(suggestCategory("Parenting / Teens")).toBe("Non Fiction");
  });

  it("puts a YA book on Young Adult, with its own category inside", () => {
    expect(both("Young Adult", ["Fantasy"])).toEqual({ category: "Young Adult", subcategory: "Fantasy" });
    expect(both("Fantasy", ["Teen & Young Adult"])).toEqual({ category: "Young Adult", subcategory: "Fantasy" });
    expect(both("Teen & Young Adult / Science Fiction")).toEqual({ category: "Young Adult", subcategory: "Sci-fi" });
    expect(both("Young Adult", ["Romance", "Fantasy"])).toEqual({ category: "Young Adult", subcategory: "Fantasy" });
    expect(both("Young Adult")).toEqual({ category: "Young Adult", subcategory: null });
    expect(both("Young Adult", ["Manga"])).toEqual({ category: "Manga", subcategory: null });
    expect(both("Classics", ["Young Adult"])).toEqual({ category: "Young Adult", subcategory: "Classics" });
  });

  it("reads a one-phrase YA genre like Young Adult Fantasy", () => {
    expect(both("Young Adult Fantasy")).toEqual({ category: "Young Adult", subcategory: "Fantasy" });
    expect(both("YA Science Fiction")).toEqual({ category: "Young Adult", subcategory: "Sci-fi" });
    expect(both("Young Adult Fantasy", [], false)).toEqual({ category: "Fantasy", subcategory: null });
    expect(both("Fiction / Young Adult Romance", [], false)).toEqual({ category: "Romance", subcategory: null });
  });

  it("sends YA books to their own categories when Young Adult is switched off", () => {
    expect(both("Young Adult", ["Fantasy"], false)).toEqual({ category: "Fantasy", subcategory: null });
    expect(both("Teen & Young Adult / Science Fiction", [], false)).toEqual({ category: "Sci-fi", subcategory: null });
    expect(both("Young Adult", [], false)).toEqual({ category: null, subcategory: null });
    expect(both("Juvenile Fiction", [], false).category).toBe("Children's");
  });

  it("lets a bare Historical under another part keep that part", () => {
    expect(suggestCategory("Romance / Historical")).toBe("Romance");
    expect(suggestCategory("Biographies & Memoirs / Historical")).toBe("Memoir");
    expect(suggestCategory("Fiction / Historical")).toBe("Historical Fiction");
    expect(suggestCategory("Historical")).toBe("Historical Fiction");
    expect(suggestCategory("Historical Biography")).toBe("Non Fiction");
    expect(suggestCategory("Historical Literary Fiction")).toBe("Historical Fiction");
  });

  it("never puts Children's inside Young Adult", () => {
    // The genre comes first among the ages; the one inside Young Adult is
    // never an age.
    // ("Juvenile Fiction" with the ages left out reads as plain fiction.)
    expect(both("Young Adult", ["Juvenile Fiction"])).toEqual({ category: "Young Adult", subcategory: "Literary Fiction" });
    expect(both("Young Adult", ["Middle Grade", "Fantasy"])).toEqual({ category: "Young Adult", subcategory: "Fantasy" });
    expect(both("Fantasy", ["Middle Grade", "Young Adult"]).category).toBe("Children's");
  });

  it("reads Historical Fiction with the genre fiction, Classics first", () => {
    expect(both("Historical Fiction", ["Romance"]).category).toBe("Historical Fiction");
    expect(both("Romance", ["Historical"]).category).toBe("Romance");
    expect(both("Fiction", ["Historical"]).category).toBe("Historical Fiction");
    expect(both("Historical Fiction", ["Classics"]).category).toBe("Classics");
    expect(both("Historical Fiction", ["Translated"]).category).toBe("Historical Fiction");
  });

  it("puts Humor and Poetry with the rest, genre first", () => {
    expect(both("Comedy & Humor").category).toBe("Humor");
    expect(both("Humor", ["Fantasy"]).category).toBe("Fantasy");
    expect(both("Poetry", ["Literary Fiction"]).category).toBe("Poetry");
    expect(both("Christian Living").category).toBe("Religion & Spirituality");
    expect(both("Christian Fiction", ["Romance"]).category).toBe("Romance");
    expect(both("Christian Fiction").category).toBe("Religion & Spirituality");
  });

  it("writes a Young Adult book's category with the one inside", () => {
    expect(categoryLabel("Young Adult", "Fantasy")).toBe("Young Adult · Fantasy");
    expect(categoryLabel("Fantasy", null)).toBe("Fantasy");
    expect(categoryLabel(null)).toBeNull();
  });

  it("rejects names that are only Object's own properties", () => {
    expect(parseCategory("constructor")).toBeNull();
    expect(parseCategory("__proto__")).toBeNull();
    expect(parseCategoryFilterParam("toString")).toBeUndefined();
  });
});

describe("Memoir (issue #162)", () => {
  const cat = (genre: string | null, themes: string[] = [], rules = none) => resolveCategory({ genre, themes }, rules);

  it("comes right after Non Fiction on the shelf", () => {
    expect(CATEGORIES.indexOf("Memoir")).toBe(CATEGORIES.indexOf("Non Fiction") + 1);
  });

  it("reads back from a spreadsheet in a few spellings", () => {
    expect(parseCategory("memoir")).toBe("Memoir");
    expect(parseCategory("Memoirs")).toBe("Memoir");
    expect(parseCategory("Autobiography")).toBe("Memoir");
    expect(parseCategory("Biography & Memoir")).toBe("Memoir");
  });

  it.each([
    ["Memoir", "Memoir"],
    ["Memoirs", "Memoir"],
    ["Biography & Memoir", "Memoir"],
    ["Biographies & Memoirs", "Memoir"],
    ["Biography & Autobiography", "Memoir"],
    ["Autobiography", "Memoir"],
    ["Autobiographical Essays", "Memoir"],
    ["Personal Memoirs", "Memoir"],
    ["Celebrity Memoir", "Memoir"],
    ["Political Memoir", "Memoir"],
    ["Humorous Memoir", "Memoir"],
    ["Historical Memoir", "Memoir"],
    ["Food Memoir", "Memoir"],
    ["Historical Autobiography", "Memoir"],
    ["True Crime Memoir", "Memoir"],
    ["Memoir / True Crime", "Memoir"],
    ["Translated Memoir", "Memoir"],
    ["Translated / Memoir", "Memoir"],
    ["True Crime", "Non Fiction"],
    ["True-Crime Memoir", "Memoir"],
    ["True-Crime Autobiography", "Memoir"],
    ["True-Crime", "Non Fiction"],
    ["Historical Autobiographies", "Memoir"],
    ["Biography & Autobiography / Personal Memoirs", "Memoir"],
    ["Biographies & Memoirs / Politics & Activism", "Memoir"],
    ["Nonfiction / Memoir", "Memoir"],
    // Not memoirs: someone else's life, a graphic memoir, a children's one.
    ["Biography", "Non Fiction"],
    ["Biographies", "Non Fiction"],
    ["Historical Biography", "Non Fiction"],
    ["Graphic Memoir", "Graphic Novels"],
    ["Juvenile Nonfiction / Biography & Autobiography", "Children's"],
  ])("suggests %s -> %s", (label, expected) => {
    expect(suggestCategory(label)).toBe(expected);
  });

  it("keeps translated memoirs out of Translated Fiction", () => {
    expect(cat("Translated Fiction", ["Autobiography"])).toBe("Memoir");
    expect(cat("Autobiography", ["Literature in Translation"])).toBe("Memoir");
    expect(cat("Translated Fiction", ["Literary Fiction"])).toBe("Translated Fiction");
  });

  it("keeps memoirs out of Literary Fiction", () => {
    expect(cat("Literary Fiction", ["Memoir"])).toBe("Memoir");
    expect(cat("Fiction", ["Memoir"])).toBe("Memoir");
    expect(cat("Memoir", ["Literary Fiction"])).toBe("Memoir");
    expect(cat("Memoir", ["Humor", "Essays"])).toBe("Memoir");
  });

  it("takes a memoir filed under plain Non Fiction", () => {
    expect(cat("Nonfiction", ["Memoir"])).toBe("Memoir");
    expect(cat("Non-Fiction", ["Biography & Memoir", "Food"])).toBe("Memoir");
    // Whichever theme comes first.
    expect(cat("Nonfiction", ["Politics", "Memoir"])).toBe("Memoir");
    expect(cat("Nonfiction", ["Cooking", "Autobiography"])).toBe("Memoir");
    expect(cat("Nonfiction", ["Memoir", "Graphic Novels"])).toBe("Graphic Novels");
    // Only the general Non Fiction gives way; a specific one keeps its place.
    expect(cat("Social Science", ["Memoir"])).toBe("Social Science");
    expect(cat("Cooking", ["Memoir"])).toBe("Cooking");
  });

  it("is a non-fiction genre that a stray fiction theme doesn't move", () => {
    expect(cat("Memoir", ["Fantasy"])).toBe("Memoir");
    expect(cat("Memoir", ["Romance", "Horror"])).toBe("Memoir");
    expect(cat("Memoir", ["Social Science"])).toBe("Memoir");
  });

  it("still gives way to a format, and genre fiction still wins over a memoir theme", () => {
    expect(cat("Memoir", ["Graphic Novels"])).toBe("Graphic Novels");
    expect(cat("Fantasy", ["Memoir"])).toBe("Fantasy");
    expect(cat("Classics", ["Autobiography"])).toBe("Classics");
  });

  it("goes inside Young Adult for a YA memoir, and leaves plain biographies in Non Fiction", () => {
    expect(resolveCategories({ genre: "Young Adult Nonfiction", themes: ["Memoir"] }, none)).toEqual({
      category: "Young Adult",
      subcategory: "Memoir",
    });
    expect(cat("Young Adult Nonfiction", ["Memoir"], none)).toBe("Young Adult");
    expect(resolveCategory({ genre: "Young Adult Nonfiction", themes: ["Memoir"] }, none, { youngAdult: false })).toBe(
      "Memoir",
    );
    expect(cat("Biography")).toBe("Non Fiction");
  });

  it("follows the owner's pick on the Categories page", () => {
    const rules = new Map<string, Category | null>([["biography", "Memoir"], ["memoir", "Non Fiction"]]);
    expect(cat("Biography", [], rules)).toBe("Memoir");
    expect(cat("Memoir", [], rules)).toBe("Non Fiction");
  });
});

describe("the bulk tag page keeps the category filter", () => {
  it("carries category= through the list view", async () => {
    const { listViewQuery } = await import("@/lib/shelfTagFields");
    expect(listViewQuery("catalog", { category: "Manga", q: "x", other: "y" })).toBe("q=x&category=Manga");
  });
});

describe("settleSeriesCategories", () => {
  const b = (seriesName: string | null, category: Category | null, extra: Partial<SeriesCategoryBook> = {}) => ({
    seriesName,
    manual: false,
    category,
    subcategory: null,
    ...extra,
  });

  it("moves a series to the category most of its books get, a tie to her first", () => {
    const out = settleSeriesCategories([
      b("Dungeon Crawler Carl", "Fantasy"),
      b("Dungeon Crawler Carl", "Sci-fi"),
      b("dungeon  crawler carl", "Fantasy"),
      b("Dungeon Crawler Carl", "Humor"),
      b("Dungeon Crawler Carl", null),
      b("Legends & Lattes", "Romance"),
      b("Legends & Lattes", "Fantasy"),
      b(null, "Horror"),
    ]);
    expect(out.map((o) => o.category)).toEqual([
      "Fantasy", "Fantasy", "Fantasy", "Fantasy", "Fantasy", "Fantasy", "Fantasy", "Horror",
    ]);
  });

  it("keeps a book set by hand, but counts it", () => {
    const out = settleSeriesCategories([
      b("S", "Sci-fi"),
      b("S", "Fantasy", { manual: true }),
      b("S", "Fantasy"),
    ]);
    expect(out.map((o) => o.category)).toEqual(["Fantasy", "Fantasy", "Fantasy"]);
    const kept = settleSeriesCategories([b("T", "Sci-fi"), b("T", "Sci-fi"), b("T", "Cooking", { manual: true })]);
    expect(kept.map((o) => o.category)).toEqual(["Sci-fi", "Sci-fi", "Cooking"]);
  });

  it("keeps Young Adult and the category inside it together", () => {
    const out = settleSeriesCategories([
      b("Orisha", "Fantasy"),
      b("Orïsha", "Young Adult", { subcategory: "Fantasy" }),
      b("Orisha", "Fantasy"),
    ]);
    expect(out).toEqual([
      { category: "Fantasy", subcategory: null },
      { category: "Fantasy", subcategory: null },
      { category: "Fantasy", subcategory: null },
    ]);
  });

  it("leaves formats apart, so a manga edition stays Manga and the novels don't follow it", () => {
    const out = settleSeriesCategories([
      b("Overlord", "Manga"),
      b("Overlord", "Manga"),
      b("Overlord", "Fantasy"),
      b("Overlord", "Sci-fi"),
    ]);
    expect(out.map((o) => o.category)).toEqual(["Manga", "Manga", "Fantasy", "Fantasy"]);
  });
});
