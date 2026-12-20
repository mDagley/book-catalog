import { describe, it, expect, afterEach } from "vitest";
import { prisma } from "@/lib/prisma";
import {
  authorKey,
  computeDiversityStats,
  findBulkDates,
  loadDiversityYear,
  normalizeCountry,
  parseAuthorProfileInput,
  parseEntryDiversityInput,
  saveAuthorProfile,
  saveEntryDiversity,
  type DiversityEntry,
  type DiversityProfile,
} from "@/lib/readingDiversity";
import { authorPeople } from "@/lib/readingTracker";
import { parseDiversityImportText, runDiversityImport } from "@/lib/diversityImport";

// Titles and author names unique to this file.
const PREFIX = "Diversity Fixture";
const AUTHOR = "Zqx";

afterEach(async () => {
  await prisma.readingEntry.deleteMany({ where: { title: { startsWith: PREFIX } } });
  await prisma.authorProfile.deleteMany({ where: { name: { contains: AUTHOR } } });
});

function day(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

let n = 0;
function entry(over: Partial<DiversityEntry> = {}): DiversityEntry {
  n++;
  return {
    id: `e${n}`,
    title: `Book ${n}`,
    author: null,
    finishedOn: day("2026-03-01"),
    diversityFilledAt: null,
    workForm: null,
    setting: null,
    translatedFrom: null,
    leadPoc: false,
    leadLgbtq: false,
    leadDisability: false,
    ...over,
  };
}

function profile(name: string, over: Partial<DiversityProfile> = {}): DiversityProfile {
  return { name, nameKey: authorKey(name), country: null, gender: null, poc: null, ...over };
}

function facet(stats: ReturnType<typeof computeDiversityStats>, id: string) {
  const f = stats.facets.find((x) => x.id === id)!;
  return Object.fromEntries(f.buckets.map((b) => [b.label, b.count]));
}

describe("authors", () => {
  it("files an author under one key whatever the order, accents or punctuation", () => {
    expect(authorKey("Jiménez, Abby")).toBe(authorKey("Abby Jimenez"));
    expect(authorKey("Junji Ito")).not.toBe(authorKey("Junji Itoh"));
    expect(authorKey("村上春樹")).toBe("村上春樹");
    expect(authorKey("Лев Толстой")).not.toBe("");
    expect(authorPeople("村上春樹")).toEqual(["村上春樹"]);
  });

  it("splits co-authors and turns a surname-first name round", () => {
    expect(authorPeople("Jimenez, Abby")).toEqual(["Abby Jimenez"]);
    expect(authorPeople("Neil Gaiman & Terry Pratchett")).toEqual(["Neil Gaiman", "Terry Pratchett"]);
    expect(authorPeople(null)).toEqual([]);
    expect(authorPeople("Neil Gaiman, Terry Pratchett")).toEqual(["Neil Gaiman", "Terry Pratchett"]);
    expect(authorPeople("Le Guin, Ursula K.")).toEqual(["Ursula K. Le Guin"]);
  });

  it("treats spellings of the same country as one", () => {
    expect(normalizeCountry(" United States ")).toBe("USA");
    expect(normalizeCountry("U.K.")).toBe("UK");
    expect(normalizeCountry("Japan")).toBe("Japan");
  });

  it("checks the author fields", () => {
    expect(parseAuthorProfileInput({ country: "", gender: "ROBOT", poc: "", note: "" })).toEqual({
      error: "Choose a gender from the list",
    });
    expect(parseAuthorProfileInput({ country: "usa", gender: "WOMAN", poc: "YES", note: " src " })).toEqual({
      country: "USA",
      gender: "WOMAN",
      poc: "YES",
      note: "src",
    });
  });
});

describe("computeDiversityStats", () => {
  const profiles = [
    profile("Ana One", { country: "USA", gender: "WOMAN", poc: "YES" }),
    profile("Ben Two", { country: "Canada", gender: "MAN", poc: "NOT_DOCUMENTED" }),
    profile("Cy Three", { country: "Japan", gender: "MAN", poc: "NOT_DOCUMENTED" }),
    profile("Dee Four", { country: "japan", gender: "MAN", poc: "NOT_DOCUMENTED" }),
  ];

  it("counts author facets by book, joining co-authors and never guessing", () => {
    const entries = [
      entry({ author: "Ana One" }),
      entry({ author: "Ana One & Ben Two" }),
      entry({ author: "Cy Three & Dee Four" }),
      entry({ author: "Cy Three" }),
      entry({ author: "Cy Three" }),
      entry({ author: "Nobody Known" }),
      entry({ author: null }),
    ];
    const stats = computeDiversityStats(entries, profiles, "book");
    expect(facet(stats, "country")).toEqual({
      Japan: 3,
      USA: 1,
      "Canada / USA": 1,
      "No details yet": 1,
      "Not recorded": 1,
    });
    expect(facet(stats, "gender")).toEqual({
      Man: 3,
      Woman: 1,
      "Mixed (co-authors)": 1,
      "No details yet": 1,
      "Not recorded": 1,
    });
    // A co-authored book with one documented author of color counts.
    expect(facet(stats, "poc")).toEqual({
      "Documented author of color": 2,
      "Not documented": 3,
      "No details yet": 1,
      "Not recorded": 1,
    });
    // Missing details sort last, whatever their size.
    const labels = stats.facets.find((f) => f.id === "country")!.buckets.map((b) => b.label);
    expect(labels.slice(-2)).toEqual(["No details yet", "Not recorded"]);
    expect(stats.authors.map((a) => a.name)).toEqual(["Ana One", "Ben Two", "Cy Three", "Dee Four", "Nobody Known"]);
    expect(stats.authorsWithDetails).toBe(4);
  });

  it("counts each author once by unique author", () => {
    const entries = [entry({ author: "Cy Three" }), entry({ author: "Cy Three" }), entry({ author: "Ana One" })];
    const stats = computeDiversityStats(entries, profiles, "author");
    expect(facet(stats, "gender")).toEqual({ Man: 1, Woman: 1 });
    const country = stats.facets.find((f) => f.id === "country")!;
    expect(country.unit).toBe("authors");
    expect(country.total).toBe(2);
    expect(country.buckets.find((b) => b.label === "Japan")!.members).toEqual([authorKey("Cy Three")]);
  });

  it("counts book facets only for books with details filled in", () => {
    const filled = new Date();
    const entries = [
      entry({ diversityFilledAt: filled, translatedFrom: "Japanese", setting: "Japan", workForm: "GRAPHIC", leadPoc: true }),
      entry({ diversityFilledAt: filled, translatedFrom: "japanese", setting: "japan", workForm: "GRAPHIC", leadLgbtq: true, leadPoc: true }),
      entry({ diversityFilledAt: filled, setting: "Fictional world", workForm: "NOVEL", translatedFrom: "" }),
      entry({ diversityFilledAt: filled }),
      entry(),
    ];
    const stats = computeDiversityStats(entries, [], "book");
    expect(stats.booksWithDetails).toBe(4);
    expect(stats.translated).toBe(2);
    expect(stats.anyLeadDiversity).toBe(2);
    expect(facet(stats, "translated")).toEqual({ "From Japanese": 2, "Not translated": 1, "Not recorded": 1, "No details yet": 1 });
    expect(facet(stats, "setting")).toEqual({ Japan: 2, "Fictional world": 1, "Not recorded": 1, "No details yet": 1 });
    expect(facet(stats, "form")).toEqual({ "Graphic novel or manga": 2, Novel: 1, "Not recorded": 1, "No details yet": 1 });
    const lead = stats.facets.find((f) => f.id === "lead")!;
    expect(lead.buckets.map((b) => [b.label, b.count])).toEqual([
      ["Person of color as a lead", 2],
      ["LGBTQ+ lead or major character", 1],
      ["Any of these", 2],
      ["None documented", 2],
      ["No details yet", 1],
    ]);
  });
});

describe("findBulkDates", () => {
  it("finds days with ten or more finishes", () => {
    const dates = [...Array(10).fill(day("2026-07-12")), ...Array(9).fill(day("2026-03-08")), day("2026-01-02")];
    expect([...findBulkDates(dates)]).toEqual([["2026-07-12", 10]]);
  });
});

describe("one entry's details", () => {
  const blank = {
    workForm: "",
    setting: "",
    translatedFrom: "",
    leadPoc: false,
    leadLgbtq: false,
    leadDisability: false,
    diversityNote: "",
  };

  it("checks the fields", () => {
    expect(parseEntryDiversityInput({ ...blank, workForm: "POEM" })).toEqual({ error: "Choose a format from the list" });
    expect(parseEntryDiversityInput({ ...blank, setting: " united states ", leadPoc: true })).toMatchObject({
      setting: "USA",
      workForm: null,
      translatedFrom: "",
      leadPoc: true,
    });
  });

  it("saves the details and marks them filled in", async () => {
    const e = await prisma.readingEntry.create({ data: { title: `${PREFIX} Save`, status: "READ" } });
    expect(await saveEntryDiversity(e.id, { ...blank, workForm: "NOVEL", translatedFrom: "French" })).toEqual({ ok: true });
    const saved = await prisma.readingEntry.findUniqueOrThrow({ where: { id: e.id } });
    expect(saved).toMatchObject({ workForm: "NOVEL", translatedFrom: "French" });
    expect(saved.diversityFilledAt).not.toBeNull();
    expect(await saveEntryDiversity("missing", blank)).toEqual({
      error: "That book is no longer in your reading tracker",
    });
  });

  it("saves an author's details under one key for any spelling", async () => {
    await saveAuthorProfile(`Ana ${AUTHOR}`, { country: "Japan", gender: "WOMAN", poc: "", note: "" });
    await saveAuthorProfile(`${AUTHOR}, Ana`, { country: "Japan", gender: "WOMAN", poc: "YES", note: "" });
    const rows = await prisma.authorProfile.findMany({ where: { name: { contains: AUTHOR } } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ name: `Ana ${AUTHOR}`, poc: "YES" });
  });
});

describe("loadDiversityYear", () => {
  it("leaves out bulk import days unless asked, and picks this year by default", async () => {
    const data = [
      ...Array.from({ length: 10 }, (_, i) => ({ title: `${PREFIX} Bulk ${i}`, finishedOn: day("2031-07-12") })),
      { title: `${PREFIX} Real`, finishedOn: day("2031-02-03"), author: `Ana ${AUTHOR}` },
      { title: `${PREFIX} Older`, finishedOn: day("2030-05-05") },
    ].map((d) => ({ ...d, status: "READ" as const }));
    await prisma.readingEntry.createMany({ data });
    await prisma.readingEntry.create({
      data: { title: `${PREFIX} Not read`, status: "TO_READ", finishedOn: day("2031-02-03") },
    });
    await saveAuthorProfile(`Ana ${AUTHOR}`, { country: "Japan", gender: "", poc: "", note: "" });

    const now = new Date("2031-12-20T12:00:00Z");
    const out = await loadDiversityYear({ year: null, includeBulk: false, now });
    expect(out.year).toBe(2031);
    expect(out.years.slice(0, 2)).toEqual([2031, 2030]);
    expect(out.entries.map((e) => e.title)).toEqual([`${PREFIX} Real`]);
    expect(out.bulkDays).toHaveLength(1);
    expect(out.bulkDays[0].day).toBe("2031-07-12");
    expect(out.bulkDays[0].entries).toHaveLength(10);
    expect(out.profiles.map((p) => p.country)).toEqual(["Japan"]);

    const all = await loadDiversityYear({ year: 2031, includeBulk: true, now });
    expect(all.entries).toHaveLength(11);
    const older = await loadDiversityYear({ year: 2030, includeBulk: false, now });
    expect(older.entries.map((e) => e.title)).toEqual([`${PREFIX} Older`]);
  });
});

describe("bulk fill-in", () => {
  function parsed(text: string) {
    const result = parseDiversityImportText(text);
    if ("error" in result) throw new Error(result.error);
    return result;
  }

  it("needs a title column", () => {
    expect(parseDiversityImportText("author\nX")).toEqual({
      error: "The first row must name the columns, including a title column.",
    });
  });

  it("previews without saving, then fills in matched books and their authors", async () => {
    const a = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Alpha`, author: `Ana ${AUTHOR}`, status: "READ", finishedOn: day("2026-07-12") },
    });
    const b = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Beta`, author: `Ana ${AUTHOR} & Ben ${AUTHOR}`, status: "TO_READ" },
    });
    const csv = [
      "title,author,finishedOn,format,setting,translatedFrom,leadDiversity,authorCountry,authorGender,authorPoc,extra",
      `${PREFIX} Alpha,Ana ${AUTHOR},2026-04-09,Manga,Japan,Japanese,"POC, LGBTQ+",Japan,female,not documented,x`,
      `${PREFIX} Beta,Ana ${AUTHOR} & Ben ${AUTHOR},,novel,United States,,,USA,man,yes,`,
      `${PREFIX} Alpha,Ana ${AUTHOR},,novel,,,,,,,`,
      `Wholly Unrelated Gamma Story,Ana ${AUTHOR},,novel,,,,,,,`,
      `${PREFIX} Delta,,bad-date,,,,,,,,`,
    ].join("\n");

    const preview = await runDiversityImport(parsed(csv), { commit: false });
    expect(preview.filled.map((r) => r.entry.id)).toEqual([a.id, b.id]);
    expect(preview.filled[0].dateChanged).toBe(true);
    expect(preview.filled[1].notRead).toBe(true);
    expect(preview.repeated).toHaveLength(1);
    expect(preview.notInTracker.map((r) => r.title)).toEqual(["Wholly Unrelated Gamma Story"]);
    expect(preview.errors).toEqual([{ line: 6, title: `${PREFIX} Delta`, error: "Finished date must be a date" }]);
    expect(preview.warnings[0].warning).toMatch(/co-authored/);
    expect(preview.authorsSaved).toEqual([`Ana ${AUTHOR}`]);
    expect(preview.ignoredColumns).toEqual(["extra"]);
    expect((await prisma.readingEntry.findUniqueOrThrow({ where: { id: a.id } })).diversityFilledAt).toBeNull();

    await runDiversityImport(parsed(csv), { commit: true });
    const savedA = await prisma.readingEntry.findUniqueOrThrow({ where: { id: a.id } });
    expect(savedA).toMatchObject({
      workForm: "GRAPHIC",
      setting: "Japan",
      translatedFrom: "Japanese",
      leadPoc: true,
      leadLgbtq: true,
      leadDisability: false,
    });
    expect(savedA.finishedOn?.toISOString().slice(0, 10)).toBe("2026-04-09");
    expect(savedA.diversityFilledAt).not.toBeNull();
    const savedB = await prisma.readingEntry.findUniqueOrThrow({ where: { id: b.id } });
    expect(savedB).toMatchObject({ workForm: "NOVEL", setting: "USA", translatedFrom: "" });
    const authors = await prisma.authorProfile.findMany({ where: { name: { contains: AUTHOR } } });
    expect(authors).toHaveLength(1);
    expect(authors[0]).toMatchObject({ country: "Japan", gender: "WOMAN", poc: "NOT_DOCUMENTED" });
  });

  it("leaves details alone when their column is left out, and reads JSON", async () => {
    const a = await prisma.readingEntry.create({
      data: {
        title: `${PREFIX} Keep`,
        author: `Cy ${AUTHOR}`,
        status: "READ",
        setting: "Japan",
        leadPoc: true,
        diversityFilledAt: day("2026-01-01"),
      },
    });
    const json = JSON.stringify([{ title: `${PREFIX} Keep`, author: `Cy ${AUTHOR}`, format: "short stories", leadLgbtq: "yes" }]);
    const report = await runDiversityImport(parsed(json), { commit: true });
    expect(report.filled).toHaveLength(1);
    const saved = await prisma.readingEntry.findUniqueOrThrow({ where: { id: a.id } });
    expect(saved).toMatchObject({ setting: "Japan", leadPoc: true, leadLgbtq: true, workForm: "SHORT_FICTION" });
  });

  it("lists a row that only might be a tracker book and changes nothing", async () => {
    await prisma.readingEntry.create({ data: { title: `${PREFIX} Unsure`, author: null, status: "READ" } });
    const report = await runDiversityImport(
      parsed(`title,author,setting\n${PREFIX} Unsure,Ana ${AUTHOR},Japan`),
      { commit: true },
    );
    expect(report.unclear).toHaveLength(1);
    expect(report.filled).toHaveLength(0);
  });

  it("refuses lead tags that say what isn't there, or name no kind", async () => {
    await prisma.readingEntry.create({ data: { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, status: "READ" } });
    const report = await runDiversityImport(
      parsed(
        JSON.stringify([
          { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, leadDiversity: "No POC or LGBTQ+ lead; no disability" },
          { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, leadDiversity: "found family" },
          { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, leadDiversity: "non-binary; autistic" },
          { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, leadDiversity: "neurotypical" },
          { title: `${PREFIX} Tags`, author: `Cy ${AUTHOR}`, leadDiversity: "translated" },
        ]),
      ),
      { commit: false },
    );
    expect(report.errors.map((e) => e.line)).toEqual([1, 2, 4, 5]);
    expect(report.filled.map((r) => r.line)).toEqual([3]);
  });

  it("uses the tracker's spelling of the author and skips co-authored books' author columns", async () => {
    await prisma.readingEntry.create({
      data: { title: `${PREFIX} Middle`, author: `Ana L. ${AUTHOR}`, status: "READ" },
    });
    await prisma.readingEntry.create({
      data: { title: `${PREFIX} Pair`, author: `Ana ${AUTHOR} & Ben ${AUTHOR}`, status: "READ" },
    });
    const report = await runDiversityImport(
      parsed(
        [
          "title,author,format,authorCountry,authorGender",
          `${PREFIX} Middle,Ana ${AUTHOR},novel,Japan,woman`,
          `${PREFIX} Pair,Ana ${AUTHOR},novel,USA,mixed`,
        ].join("\n"),
      ),
      { commit: true },
    );
    expect(report.errors).toEqual([]);
    expect(report.filled).toHaveLength(2);
    expect(report.warnings.map((w) => w.line)).toEqual([3]);
    const profiles = await prisma.authorProfile.findMany({ where: { name: { contains: AUTHOR } } });
    expect(profiles.map((p) => p.nameKey)).toEqual([authorKey(`Ana L. ${AUTHOR}`)]);
  });

  it("leaves a JSON object's missing keys alone even when another object has them", async () => {
    const a = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Uno`, author: `Cy ${AUTHOR}`, status: "READ", workForm: "NOVEL" },
    });
    const b = await prisma.readingEntry.create({
      data: { title: `${PREFIX} Dos Volumes`, author: `Di ${AUTHOR}`, status: "READ", setting: "Japan" },
    });
    await runDiversityImport(
      parsed(
        JSON.stringify([
          { title: `${PREFIX} Uno`, author: `Cy ${AUTHOR}`, setting: "UK" },
          { title: `${PREFIX} Dos Volumes`, author: `Di ${AUTHOR}`, format: "manga" },
        ]),
      ),
      { commit: true },
    );
    expect(await prisma.readingEntry.findUniqueOrThrow({ where: { id: a.id } })).toMatchObject({
      workForm: "NOVEL",
      setting: "UK",
      translatedFrom: null,
    });
    expect(await prisma.readingEntry.findUniqueOrThrow({ where: { id: b.id } })).toMatchObject({
      workForm: "GRAPHIC",
      setting: "Japan",
    });
  });

  it("adds up one author's details from rows for different books", async () => {
    await prisma.readingEntry.create({ data: { title: `${PREFIX} First Tale`, author: `Eve ${AUTHOR}`, status: "READ" } });
    await prisma.readingEntry.create({ data: { title: `${PREFIX} Second Saga`, author: `Eve ${AUTHOR}`, status: "READ" } });
    const report = await runDiversityImport(
      parsed(
        JSON.stringify([
          { title: `${PREFIX} First Tale`, author: `Eve ${AUTHOR}`, authorCountry: "Japan" },
          { title: `${PREFIX} Second Saga`, author: `Eve ${AUTHOR}`, authorGender: "woman", authorCountry: "Korea" },
        ]),
      ),
      { commit: true },
    );
    expect(report.warnings.map((w) => w.warning)).toEqual([
      `Author country for Eve ${AUTHOR} differs from line 1, so line 1's was kept`,
    ]);
    const saved = await prisma.authorProfile.findUniqueOrThrow({ where: { nameKey: authorKey(`Eve ${AUTHOR}`) } });
    expect(saved).toMatchObject({ country: "Japan", gender: "WOMAN" });
  });
});
