import { prisma } from "@/lib/prisma";
import { authorPeople, nameWords } from "@/lib/readingTracker";
import {
  AUTHOR_GENDER_LABELS,
  AUTHOR_GENDER_OPTIONS,
  AUTHOR_POC_OPTIONS,
  BULK_DATE_MIN,
  DIVERSITY_NOTE_MAX,
  DIVERSITY_TEXT_MAX,
  LEAD_TAGS,
  NO_DETAILS_LABEL,
  NOT_RECORDED_LABEL,
  WORK_FORM_LABELS,
  WORK_FORM_OPTIONS,
  type AuthorGenderValue,
  type AuthorPocValue,
  type WorkFormValue,
} from "@/lib/diversityFields";

// Reading diversity (issue #99): what is documented about each book in the
// reading tracker (its form, setting, translation and lead characters) and
// about each author (country, gender, whether they are a person of color),
// and yearly stats over the books marked Read in that year.
//
// Everything here is documented only. A book or author with nothing filled
// in is counted as "No details yet", never as a guess. The stats are worked
// out when the page is read: they cover a few hundred rows at most, and the
// details only change when someone saves them.

// ---------------------------------------------------------------------------
// Authors

// The key an author's profile is filed under: the name's words, lowercased,
// accents and punctuation dropped, sorted, so "Jimenez, Abby" and "Abby
// Jiménez" share a profile.
export function authorKey(name: string): string {
  return [...nameWords(name)].sort().join(" ");
}

// A few spellings of the same country, so a mix of them still counts as one.
const COUNTRY_ALIASES: Record<string, string> = {
  us: "USA",
  usa: "USA",
  "united states": "USA",
  "united states of america": "USA",
  america: "USA",
  uk: "UK",
  "united kingdom": "UK",
  "great britain": "UK",
};

function cleanText(raw: string): string {
  return raw.trim().replace(/\s+/g, " ");
}

export function normalizeCountry(raw: string): string {
  const value = cleanText(raw);
  return COUNTRY_ALIASES[value.toLowerCase().replace(/\./g, "")] ?? value;
}

export interface AuthorProfileInput {
  country: string;
  gender: string;
  poc: string;
  note: string;
}

export interface ParsedAuthorProfile {
  country: string | null;
  gender: AuthorGenderValue | null;
  poc: AuthorPocValue | null;
  note: string | null;
}

export function parseAuthorProfileInput(
  input: AuthorProfileInput,
): ParsedAuthorProfile | { error: string } {
  const country = normalizeCountry(input.country);
  if (country.length > DIVERSITY_TEXT_MAX) {
    return { error: `Country must be ${DIVERSITY_TEXT_MAX} characters or fewer` };
  }
  const gender = input.gender.trim();
  if (gender && !AUTHOR_GENDER_OPTIONS.some((opt) => opt.value === gender)) {
    return { error: "Choose a gender from the list" };
  }
  const poc = input.poc.trim();
  if (poc && !AUTHOR_POC_OPTIONS.some((opt) => opt.value === poc)) {
    return { error: "Choose an author of color answer from the list" };
  }
  const note = input.note.trim();
  if (note.length > DIVERSITY_NOTE_MAX) {
    return { error: `Note must be ${DIVERSITY_NOTE_MAX} characters or fewer` };
  }
  return {
    country: country || null,
    gender: (gender || null) as AuthorGenderValue | null,
    poc: (poc || null) as AuthorPocValue | null,
    note: note || null,
  };
}

// Saves one author's details under their key, keeping the name as given.
export async function saveAuthorProfile(
  name: string,
  input: AuthorProfileInput,
): Promise<{ key: string } | { error: string }> {
  const display = cleanText(name);
  const key = authorKey(display);
  if (!key) return { error: "Author name is required" };
  const parsed = parseAuthorProfileInput(input);
  if ("error" in parsed) return parsed;
  await prisma.authorProfile.upsert({
    where: { nameKey: key },
    create: { name: display, nameKey: key, ...parsed },
    update: parsed,
  });
  return { key };
}

// ---------------------------------------------------------------------------
// One book's details

export interface EntryDiversityInput {
  workForm: string;
  setting: string;
  translatedFrom: string;
  leadPoc: boolean;
  leadLgbtq: boolean;
  leadDisability: boolean;
  diversityNote: string;
}

export interface ParsedEntryDiversity {
  workForm: WorkFormValue | null;
  setting: string | null;
  translatedFrom: string | null;
  leadPoc: boolean;
  leadLgbtq: boolean;
  leadDisability: boolean;
  diversityNote: string | null;
}

export function parseEntryDiversityInput(
  input: EntryDiversityInput,
): ParsedEntryDiversity | { error: string } {
  const workForm = input.workForm.trim();
  if (workForm && !WORK_FORM_OPTIONS.some((opt) => opt.value === workForm)) {
    return { error: "Choose a format from the list" };
  }
  const setting = cleanText(input.setting);
  const translatedFrom = cleanText(input.translatedFrom);
  if (setting.length > DIVERSITY_TEXT_MAX || translatedFrom.length > DIVERSITY_TEXT_MAX) {
    return { error: `Setting and language must be ${DIVERSITY_TEXT_MAX} characters or fewer` };
  }
  const note = input.diversityNote.trim();
  if (note.length > DIVERSITY_NOTE_MAX) {
    return { error: `Note must be ${DIVERSITY_NOTE_MAX} characters or fewer` };
  }
  return {
    workForm: (workForm || null) as WorkFormValue | null,
    setting: setting ? normalizeCountry(setting) : null,
    // Empty means "not translated"; null (never filled in) means not recorded.
    translatedFrom: /^(no|none|n\/?a|not translated|-)$/i.test(translatedFrom) ? "" : translatedFrom,
    leadPoc: input.leadPoc,
    leadLgbtq: input.leadLgbtq,
    leadDisability: input.leadDisability,
    diversityNote: note || null,
  };
}

// Saves one entry's details and marks them filled in. False when the entry
// is gone.
export async function saveEntryDiversity(
  id: string,
  input: EntryDiversityInput,
): Promise<{ ok: true } | { error: string }> {
  const parsed = parseEntryDiversityInput(input);
  if ("error" in parsed) return parsed;
  const { count } = await prisma.readingEntry.updateMany({
    where: { id },
    data: { ...parsed, diversityFilledAt: new Date() },
  });
  if (count === 0) return { error: "That book is no longer in your reading tracker" };
  return { ok: true };
}

// ---------------------------------------------------------------------------
// Stats

export interface DiversityEntry {
  id: string;
  title: string;
  author: string | null;
  finishedOn: Date | null;
  diversityFilledAt: Date | null;
  workForm: string | null;
  setting: string | null;
  translatedFrom: string | null;
  leadPoc: boolean;
  leadLgbtq: boolean;
  leadDisability: boolean;
}

export interface DiversityProfile {
  nameKey: string;
  name: string;
  country: string | null;
  gender: string | null;
  poc: string | null;
}

export interface DiversityBucket {
  label: string;
  count: number;
  // Entry ids (by book) or author keys (by author) behind the number.
  members: string[];
}

export type FacetId = "country" | "gender" | "poc" | "translated" | "setting" | "lead" | "form";

export interface DiversityFacet {
  id: FacetId;
  unit: "books" | "authors";
  // What the percentages are of.
  total: number;
  buckets: DiversityBucket[];
}

export interface StatsAuthor {
  key: string;
  name: string;
  profile: DiversityProfile | null;
  bookIds: string[];
}

export interface DiversityStats {
  books: number;
  booksWithDetails: number;
  authors: StatsAuthor[];
  authorsWithDetails: number;
  translated: number;
  anyLeadDiversity: number;
  facets: DiversityFacet[];
}

const POC_YES_LABEL = "Documented author of color";
const POC_NO_LABEL = "Not documented";
const MIXED_GENDER_LABEL = "Mixed (co-authors)";
const NOT_TRANSLATED_LABEL = "Not translated";
const ANY_LEAD_LABEL = "Any of these";
const NO_LEAD_LABEL = "None documented";

// Labels that sort last however big they are: they say what's missing.
const TRAILING_LABELS = new Set([NO_DETAILS_LABEL, NOT_RECORDED_LABEL, NO_LEAD_LABEL]);

// Counts members into buckets, grouping labels case-insensitively under the
// first spelling seen.
class BucketCounter {
  private buckets = new Map<string, DiversityBucket>();
  add(label: string, member: string) {
    const key = label.toLowerCase();
    const bucket = this.buckets.get(key);
    if (bucket) {
      if (!bucket.members.includes(member)) {
        bucket.members.push(member);
        bucket.count++;
      }
    } else {
      this.buckets.set(key, { label, count: 1, members: [member] });
    }
  }
  list(order?: readonly string[]): DiversityBucket[] {
    const all = [...this.buckets.values()];
    if (order) {
      const rank = (b: DiversityBucket) => {
        const i = order.indexOf(b.label);
        return i < 0 ? order.length : i;
      };
      return all.sort((a, b) => rank(a) - rank(b));
    }
    return all.sort(
      (a, b) =>
        Number(TRAILING_LABELS.has(a.label)) - Number(TRAILING_LABELS.has(b.label)) ||
        b.count - a.count ||
        a.label.localeCompare(b.label),
    );
  }
}

// The distinct values, compared case-insensitively, each under the first
// spelling seen ("Japan", "japan" -> "Japan").
function uniqueIgnoringCase(values: string[]): string[] {
  const seen = new Map<string, string>();
  for (const v of values) if (!seen.has(v.toLowerCase())) seen.set(v.toLowerCase(), v);
  return [...seen.values()];
}

function genderLabel(value: string): string {
  return AUTHOR_GENDER_LABELS[value] ?? value;
}

function pocLabel(value: string): string {
  return value === "YES" ? POC_YES_LABEL : POC_NO_LABEL;
}

// Every person in the entries' author fields, with their profile and books.
export function authorsOf(
  entries: Pick<DiversityEntry, "id" | "author">[],
  profiles: DiversityProfile[],
): StatsAuthor[] {
  const byKey = new Map(profiles.map((p) => [p.nameKey, p]));
  const authors = new Map<string, StatsAuthor>();
  for (const entry of entries) {
    for (const person of authorPeople(entry.author)) {
      const key = authorKey(person);
      const author = authors.get(key);
      if (author) {
        if (!author.bookIds.includes(entry.id)) author.bookIds.push(entry.id);
      } else {
        const profile = byKey.get(key) ?? null;
        authors.set(key, { key, name: profile?.name ?? person, profile, bookIds: [entry.id] });
      }
    }
  }
  return [...authors.values()].sort((a, b) => a.name.localeCompare(b.name));
}

function authorHasDetails(author: StatsAuthor): boolean {
  const p = author.profile;
  return p !== null && (p.country !== null || p.gender !== null || p.poc !== null);
}

// The year's stats. `per` decides whether the author facets (country, gender,
// author of color) count books or unique authors; the book facets always
// count books.
export function computeDiversityStats(
  entries: DiversityEntry[],
  profiles: DiversityProfile[],
  per: "book" | "author",
): DiversityStats {
  const authors = authorsOf(entries, profiles);
  const authorByKey = new Map(authors.map((a) => [a.key, a]));
  const filled = entries.filter((e) => e.diversityFilledAt !== null);

  const country = new BucketCounter();
  const gender = new BucketCounter();
  const poc = new BucketCounter();

  if (per === "author") {
    for (const author of authors) {
      const p = author.profile;
      country.add(p?.country ?? NO_DETAILS_LABEL, author.key);
      gender.add(p?.gender ? genderLabel(p.gender) : NO_DETAILS_LABEL, author.key);
      poc.add(p?.poc ? pocLabel(p.poc) : NO_DETAILS_LABEL, author.key);
    }
  } else {
    for (const entry of entries) {
      const people = authorPeople(entry.author).map(
        (person) => authorByKey.get(authorKey(person))!.profile,
      );
      if (people.length === 0) {
        country.add(NOT_RECORDED_LABEL, entry.id);
        gender.add(NOT_RECORDED_LABEL, entry.id);
        poc.add(NOT_RECORDED_LABEL, entry.id);
        continue;
      }
      const countries = people.map((p) => p?.country ?? null);
      country.add(
        countries.includes(null)
          ? NO_DETAILS_LABEL
          : uniqueIgnoringCase(countries as string[]).sort().join(" / "),
        entry.id,
      );
      const genders = people.map((p) => p?.gender ?? null);
      gender.add(
        genders.includes(null)
          ? NO_DETAILS_LABEL
          : new Set(genders).size === 1
            ? genderLabel(genders[0]!)
            : MIXED_GENDER_LABEL,
        entry.id,
      );
      const pocs = people.map((p) => p?.poc ?? null);
      poc.add(
        pocs.includes("YES") ? POC_YES_LABEL : pocs.includes(null) ? NO_DETAILS_LABEL : POC_NO_LABEL,
        entry.id,
      );
    }
  }

  const translated = new BucketCounter();
  const setting = new BucketCounter();
  const form = new BucketCounter();
  const lead = new BucketCounter();
  let translatedCount = 0;
  let anyLead = 0;
  for (const entry of entries) {
    if (entry.diversityFilledAt === null) {
      translated.add(NO_DETAILS_LABEL, entry.id);
      setting.add(NO_DETAILS_LABEL, entry.id);
      form.add(NO_DETAILS_LABEL, entry.id);
      lead.add(NO_DETAILS_LABEL, entry.id);
      continue;
    }
    if (entry.translatedFrom) {
      translatedCount++;
      translated.add(`From ${entry.translatedFrom}`, entry.id);
    } else {
      translated.add(entry.translatedFrom === "" ? NOT_TRANSLATED_LABEL : NOT_RECORDED_LABEL, entry.id);
    }
    setting.add(entry.setting ?? NOT_RECORDED_LABEL, entry.id);
    form.add(entry.workForm ? (WORK_FORM_LABELS[entry.workForm] ?? entry.workForm) : NOT_RECORDED_LABEL, entry.id);
    const tags = LEAD_TAGS.filter((tag) => entry[tag.field]);
    for (const tag of tags) lead.add(tag.label, entry.id);
    if (tags.length > 0) {
      anyLead++;
      lead.add(ANY_LEAD_LABEL, entry.id);
    } else {
      lead.add(NO_LEAD_LABEL, entry.id);
    }
  }

  const authorUnit = per === "author" ? "authors" : "books";
  const authorTotal = per === "author" ? authors.length : entries.length;
  return {
    books: entries.length,
    booksWithDetails: filled.length,
    authors,
    authorsWithDetails: authors.filter(authorHasDetails).length,
    translated: translatedCount,
    anyLeadDiversity: anyLead,
    facets: [
      { id: "country", unit: authorUnit, total: authorTotal, buckets: country.list() },
      { id: "gender", unit: authorUnit, total: authorTotal, buckets: gender.list() },
      { id: "poc", unit: authorUnit, total: authorTotal, buckets: poc.list() },
      { id: "translated", unit: "books", total: entries.length, buckets: translated.list() },
      { id: "setting", unit: "books", total: entries.length, buckets: setting.list() },
      {
        id: "lead",
        unit: "books",
        total: entries.length,
        buckets: lead.list([
          ...LEAD_TAGS.map((tag) => tag.label),
          ANY_LEAD_LABEL,
          NO_LEAD_LABEL,
          NO_DETAILS_LABEL,
        ]),
      },
      { id: "form", unit: "books", total: entries.length, buckets: form.list() },
    ],
  };
}

// "2026-07-12" for a date-only value.
export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// Days with BULK_DATE_MIN or more finishes: import or backfill dates, not
// real finishes. Day -> how many books carry it.
export function findBulkDates(dates: Date[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const date of dates) counts.set(isoDay(date), (counts.get(isoDay(date)) ?? 0) + 1);
  return new Map([...counts].filter(([, n]) => n >= BULK_DATE_MIN).sort(([a], [b]) => a.localeCompare(b)));
}

export interface DiversityYear {
  // Years with books marked Read and finished in them, newest first.
  years: number[];
  year: number | null;
  includeBulk: boolean;
  // The year's books: Read, finished that year, and (unless includeBulk)
  // not on a bulk day.
  entries: DiversityEntry[];
  // The year's bulk days and their books, whether or not they're included.
  bulkDays: { day: string; entries: DiversityEntry[] }[];
  profiles: DiversityProfile[];
}

const ENTRY_SELECT = {
  id: true,
  title: true,
  author: true,
  finishedOn: true,
  diversityFilledAt: true,
  workForm: true,
  setting: true,
  translatedFrom: true,
  leadPoc: true,
  leadLgbtq: true,
  leadDisability: true,
} as const;

// Loads what the stats page needs for one year. With no year asked for (or
// one with no finished books), it takes this year if there are books in it,
// otherwise the latest year that has some.
export async function loadDiversityYear({
  year,
  includeBulk,
  now = new Date(),
}: {
  year: number | null;
  includeBulk: boolean;
  now?: Date;
}): Promise<DiversityYear> {
  const read = await prisma.readingEntry.findMany({
    where: { status: "READ", finishedOn: { not: null } },
    select: ENTRY_SELECT,
    orderBy: [{ finishedOn: "desc" }, { title: "asc" }],
  });
  const years = [...new Set(read.map((e) => e.finishedOn!.getUTCFullYear()))].sort((a, b) => b - a);
  const thisYear = now.getUTCFullYear();
  const chosen =
    year !== null && years.includes(year)
      ? year
      : years.includes(thisYear)
        ? thisYear
        : (years[0] ?? null);
  const bulk = findBulkDates(read.map((e) => e.finishedOn!));
  const inYear = read.filter((e) => e.finishedOn!.getUTCFullYear() === chosen);
  const bulkDays = [...bulk.keys()]
    .filter((day) => Number(day.slice(0, 4)) === chosen)
    .map((day) => ({ day, entries: inYear.filter((e) => isoDay(e.finishedOn!) === day) }));
  const entries = includeBulk ? inYear : inYear.filter((e) => !bulk.has(isoDay(e.finishedOn!)));
  const keys = [...new Set(entries.flatMap((e) => authorPeople(e.author).map(authorKey)))];
  const profiles = keys.length
    ? await prisma.authorProfile.findMany({
        where: { nameKey: { in: keys } },
        select: { nameKey: true, name: true, country: true, gender: true, poc: true },
      })
    : [];
  return { years, year: chosen, includeBulk, entries, bulkDays, profiles };
}

// Every author of a book marked Read (in one year, or ever), with their
// profile, for the authors page. Authors with no details come first.
export async function listReadAuthors(year: number | null): Promise<StatsAuthor[]> {
  const entries = await prisma.readingEntry.findMany({
    where: {
      status: "READ",
      ...(year !== null
        ? {
            finishedOn: {
              gte: new Date(Date.UTC(year, 0, 1)),
              lt: new Date(Date.UTC(year + 1, 0, 1)),
            },
          }
        : {}),
    },
    select: { id: true, author: true },
  });
  const profiles = await prisma.authorProfile.findMany({
    select: { nameKey: true, name: true, country: true, gender: true, poc: true },
  });
  return authorsOf(entries, profiles).sort(
    (a, b) => Number(authorHasDetails(a)) - Number(authorHasDetails(b)) || a.name.localeCompare(b.name),
  );
}

export { authorHasDetails, POC_YES_LABEL };
