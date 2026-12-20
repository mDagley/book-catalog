import { prisma } from "@/lib/prisma";
import { parseCsv, createPool, serializeTrackerWrites } from "@/lib/readingImport";
import { IMPORT_MAX_ROWS } from "@/lib/readingTrackerFields";
import { authorPeople } from "@/lib/readingTracker";
import { parseDateOnly } from "@/lib/preorderFields";
import {
  authorKey,
  parseAuthorProfileInput,
  parseEntryDiversityInput,
  type ParsedAuthorProfile,
  type ParsedEntryDiversity,
} from "@/lib/readingDiversity";

// Bulk fill-in of the reading diversity details (issue #99): one row per
// book already in the reading tracker, with its details and its author's.
// Pasted or uploaded as CSV or JSON, for example Muse's research for a year.
//
// A row only ever fills in an entry that is surely the same book (the same
// title and author rules as the tracker import); a row that only might be
// one, or matches none, is listed and changes nothing. It never adds or
// deletes an entry and never touches the catalog. Columns left out of the
// file leave those details as they are; a column that's there but empty
// clears that detail. A finished date in the row replaces the entry's, so
// a year's real dates can replace import dates.

type DiversityColumn =
  | "title"
  | "author"
  | "finishedOn"
  | "workForm"
  | "setting"
  | "translatedFrom"
  | "leadPoc"
  | "leadLgbtq"
  | "leadDisability"
  | "lead"
  | "diversityNote"
  | "authorCountry"
  | "authorGender"
  | "authorPoc"
  | "authorNote";

const COLUMN_ALIASES: Record<string, DiversityColumn> = {
  title: "title",
  booktitle: "title",
  author: "author",
  authors: "author",
  finishedon: "finishedOn",
  finished: "finishedOn",
  datefinished: "finishedOn",
  dateread: "finishedOn",
  format: "workForm",
  form: "workForm",
  workform: "workForm",
  setting: "setting",
  booksetting: "setting",
  translatedfrom: "translatedFrom",
  translated: "translatedFrom",
  originallanguage: "translatedFrom",
  leadpoc: "leadPoc",
  poclead: "leadPoc",
  leadlgbtq: "leadLgbtq",
  lgbtqlead: "leadLgbtq",
  leaddisability: "leadDisability",
  disabilitylead: "leadDisability",
  leaddiversity: "lead",
  lead: "lead",
  diversitynote: "diversityNote",
  booknote: "diversityNote",
  authorcountry: "authorCountry",
  country: "authorCountry",
  authorgender: "authorGender",
  gender: "authorGender",
  authorpoc: "authorPoc",
  poc: "authorPoc",
  authornote: "authorNote",
  source: "authorNote",
};

const ENTRY_COLUMNS: DiversityColumn[] = [
  "workForm",
  "setting",
  "translatedFrom",
  "leadPoc",
  "leadLgbtq",
  "leadDisability",
  "lead",
  "diversityNote",
];
const AUTHOR_COLUMNS: DiversityColumn[] = ["authorCountry", "authorGender", "authorPoc", "authorNote"];

function columnKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface DiversityRow {
  line: number;
  values: Partial<Record<DiversityColumn, string>>;
  // The columns this row has: every header column for CSV, the object's own
  // keys for JSON (so a key left out of one object leaves that detail alone).
  present: Set<DiversityColumn>;
}

export interface ParsedDiversityImport {
  rows: DiversityRow[];
  columns: DiversityColumn[];
  ignoredColumns: string[];
}

function mapColumns(names: string[]) {
  const fields: (DiversityColumn | null)[] = [];
  const ignored: string[] = [];
  const seen = new Set<DiversityColumn>();
  for (const name of names) {
    const field = COLUMN_ALIASES[columnKey(name)] ?? null;
    if (field && !seen.has(field)) {
      seen.add(field);
      fields.push(field);
    } else {
      fields.push(null);
      if (name.trim()) ignored.push(name.trim());
    }
  }
  return { fields, ignored };
}

function cell(raw: unknown): string {
  if (raw === null || raw === undefined) return "";
  if (Array.isArray(raw)) return raw.map(String).join(", ");
  return typeof raw === "string" ? raw : String(raw);
}

// Pasted or uploaded text -> rows: a JSON list of objects (or an object
// holding one under "books" or "entries"), or CSV with a header row.
export function parseDiversityImportText(text: string): ParsedDiversityImport | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Paste some rows or choose a file first" };
  const rows: DiversityRow[] = [];
  const columns = new Set<DiversityColumn>();
  const ignored = new Set<string>();

  if (trimmed.startsWith("[") || trimmed.startsWith("{")) {
    let data: unknown;
    try {
      data = JSON.parse(trimmed);
    } catch {
      return { error: "That looks like JSON, but it couldn't be read. Check for a missing comma or quote." };
    }
    if (!Array.isArray(data) && data && typeof data === "object") {
      const holder = data as Record<string, unknown>;
      data = holder.books ?? holder.entries;
    }
    if (!Array.isArray(data)) return { error: 'JSON must be a list of books, like [{"title": "..."}]' };
    if (data.length > IMPORT_MAX_ROWS) {
      return { error: `That's ${data.length} books. Send ${IMPORT_MAX_ROWS} or fewer at a time.` };
    }
    data.forEach((item, index) => {
      const values: DiversityRow["values"] = {};
      const present = new Set<DiversityColumn>();
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const keys = Object.keys(item);
        const { fields, ignored: skipped } = mapColumns(keys);
        skipped.forEach((k) => ignored.add(k));
        keys.forEach((key, i) => {
          const field = fields[i];
          if (!field) return;
          columns.add(field);
          present.add(field);
          values[field] = cell((item as Record<string, unknown>)[key]);
        });
      }
      rows.push({ line: index + 1, values, present });
    });
    if (!columns.has("title")) return { error: "Each book needs a title" };
    return { rows, columns: [...columns], ignoredColumns: [...ignored] };
  }

  const [header, ...body] = parseCsv(trimmed);
  const { fields, ignored: skipped } = mapColumns(header);
  if (!fields.includes("title")) {
    return { error: "The first row must name the columns, including a title column." };
  }
  fields.forEach((f) => f && columns.add(f));
  const headerColumns = new Set(columns);
  body.forEach((record, index) => {
    if (record.every((c) => c.trim() === "")) return;
    const values: DiversityRow["values"] = {};
    record.forEach((c, i) => {
      const field = fields[i];
      if (field) values[field] = c;
    });
    rows.push({ line: index + 2, values, present: headerColumns });
  });
  if (rows.length > IMPORT_MAX_ROWS) {
    return { error: `That's ${rows.length} books. Send ${IMPORT_MAX_ROWS} or fewer at a time.` };
  }
  return { rows, columns: [...columns], ignoredColumns: skipped };
}

function words(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z+]/g, "");
}

// "yes", "true", "x", "1" -> true; "", "no", "false", "0" -> false.
function yesNo(raw: string | undefined, label: string): boolean | { error: string } {
  const trimmed = (raw ?? "").trim();
  if (trimmed === "0") return false;
  if (trimmed === "1") return true;
  const value = words(trimmed);
  if (["", "no", "n", "false", "none"].includes(value)) return false;
  if (["yes", "y", "true", "x", "documented"].includes(value)) return true;
  return { error: `${label} must be yes or no` };
}

const FORM_WORDS: [RegExp, string][] = [
  [/graphic|manga|comic|manhwa/, "GRAPHIC"],
  [/^non-?fiction|memoir|essay/, "NONFICTION"],
  [/short|novella|anthology|collection|stories/, "SHORT_FICTION"],
  [/^novel$|^fiction$/, "NOVEL"],
];

function importForm(raw: string | undefined): string {
  const value = (raw ?? "").trim().toLowerCase();
  if (!value) return "";
  for (const [pattern, form] of FORM_WORDS) if (pattern.test(value)) return form;
  return value.toUpperCase();
}

function importGender(raw: string | undefined): string {
  const value = words(raw ?? "");
  if (!value) return "";
  if (["woman", "female", "f", "women"].includes(value)) return "WOMAN";
  if (["man", "male", "m", "men"].includes(value)) return "MAN";
  if (["nonbinary", "nb", "enby"].includes(value)) return "NONBINARY";
  if (["unknown", "notdocumented"].includes(value)) return "UNKNOWN";
  return (raw ?? "").trim();
}

function importPoc(raw: string | undefined): string {
  const value = words(raw ?? "");
  if (!value) return "";
  if (["yes", "y", "true", "documented", "selfidentified"].includes(value)) return "YES";
  if (["no", "n", "false", "notdocumented", "unknown", "nounknown"].includes(value)) return "NOT_DOCUMENTED";
  return (raw ?? "").trim();
}

// A "lead" column of tags ("POC, LGBTQ+"), for files that keep the three
// kinds together. Each comma- or semicolon-separated tag must name one kind
// plainly; a tag with a "no", "not" or "without" in it, or one that names
// none of the kinds, is a problem for the row rather than a guess. Empty or
// "none" means none documented.
// The words each kind of tag takes, whole tag only, so "neurotypical" or
// "translated" never counts as one.
const POC_TERMS = new Set(["poc", "bipoc", "person of color", "person of colour", "people of color", "people of colour"]);
const LGBTQ_TERMS = new Set([
  "lgbt",
  "lgbtq",
  "lgbtq+",
  "lgbtqia+",
  "lgbtqia",
  "queer",
  "gay",
  "lesbian",
  "bisexual",
  "bi",
  "trans",
  "transgender",
  "nb",
  "asexual",
  "ace",
  "aromantic",
]);
const DISABILITY_TERMS = new Set([
  "disability",
  "disabled",
  "disabilities",
  "neurodivergent",
  "neurodivergence",
  "neurodiverse",
  "autism",
  "autistic",
  "adhd",
  "deaf",
  "blind",
  "chronic illness",
  "mental illness",
]);

const NEGATION = /\b(no|not|non|without|none|never|un\w*)\b/;

function leadTagsFromWords(
  raw: string,
): { leadPoc: boolean; leadLgbtq: boolean; leadDisability: boolean } | { error: string } {
  const out = { leadPoc: false, leadLgbtq: false, leadDisability: false };
  const value = raw.trim().toLowerCase();
  if (!value || /^(none|no|n\/?a|-)$/.test(value)) return out;
  for (const tag of value.split(/[,;|]/).map((t) => t.trim()).filter(Boolean)) {
    // "non-binary" and "neurodivergent" carry no negation.
    const bare = tag.replace(/non-?binary/g, "nb");
    if (NEGATION.test(bare)) {
      return { error: `leadDiversity tag "${tag}" says what isn't there; list only the kinds that are` };
    }
    const poc = POC_TERMS.has(bare);
    const lgbtq = LGBTQ_TERMS.has(bare);
    const disability = DISABILITY_TERMS.has(bare);
    if (!poc && !lgbtq && !disability) {
      return { error: `leadDiversity tag "${tag}" isn't one of POC, LGBTQ+ or disability` };
    }
    if (poc) out.leadPoc = true;
    if (lgbtq) out.leadLgbtq = true;
    if (disability) out.leadDisability = true;
  }
  return out;
}

type EntryChange = Partial<ParsedEntryDiversity> & { finishedOn?: Date | null };

export interface DiversityRowSummary {
  line: number;
  title: string;
  author: string | null;
}

export interface DiversityImportReport {
  // Entries filled in (or, in a preview, that would be).
  filled: (DiversityRowSummary & { entry: { id: string; title: string }; notRead: boolean; dateChanged: boolean })[];
  authorsSaved: string[];
  notInTracker: DiversityRowSummary[];
  unclear: (DiversityRowSummary & { match: { id: string; title: string; author: string | null }; reason: string })[];
  repeated: (DiversityRowSummary & { firstLine: number })[];
  warnings: { line: number; title: string; warning: string }[];
  errors: { line: number; title: string; error: string }[];
  ignoredColumns: string[];
}

function rowEntryChange(row: DiversityRow): EntryChange | { error: string } {
  const columns = row.present;
  const v = row.values;
  const change: EntryChange = {};
  if (ENTRY_COLUMNS.some((c) => columns.has(c))) {
    const tagged = columns.has("lead") ? leadTagsFromWords(v.lead ?? "") : null;
    if (tagged && "error" in tagged) return tagged;
    const flag = (field: "leadPoc" | "leadLgbtq" | "leadDisability", label: string) => {
      const own = columns.has(field) ? yesNo(v[field], label) : false;
      if (typeof own === "object") return own;
      return own || (tagged?.[field] ?? false);
    };
    const leadPoc = flag("leadPoc", "leadPoc");
    const leadLgbtq = flag("leadLgbtq", "leadLgbtq");
    const leadDisability = flag("leadDisability", "leadDisability");
    for (const f of [leadPoc, leadLgbtq, leadDisability]) if (typeof f === "object") return f;
    const parsed = parseEntryDiversityInput({
      workForm: importForm(v.workForm),
      setting: v.setting ?? "",
      translatedFrom: v.translatedFrom ?? "",
      leadPoc: leadPoc as boolean,
      leadLgbtq: leadLgbtq as boolean,
      leadDisability: leadDisability as boolean,
      diversityNote: v.diversityNote ?? "",
    });
    if ("error" in parsed) return parsed;
    // Only the columns the file has; the rest stay as they are.
    if (columns.has("workForm")) change.workForm = parsed.workForm;
    if (columns.has("setting")) change.setting = parsed.setting;
    if (columns.has("translatedFrom")) change.translatedFrom = parsed.translatedFrom;
    if (columns.has("leadPoc") || columns.has("lead")) change.leadPoc = parsed.leadPoc;
    if (columns.has("leadLgbtq") || columns.has("lead")) change.leadLgbtq = parsed.leadLgbtq;
    if (columns.has("leadDisability") || columns.has("lead")) change.leadDisability = parsed.leadDisability;
    if (columns.has("diversityNote")) change.diversityNote = parsed.diversityNote;
  }
  if (columns.has("finishedOn") && (v.finishedOn ?? "").trim()) {
    const raw = (v.finishedOn ?? "").trim();
    const iso = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(raw);
    const us = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(raw);
    const day = iso
      ? `${iso[1]}-${iso[2].padStart(2, "0")}-${iso[3].padStart(2, "0")}`
      : us
        ? `${us[3]}-${us[1].padStart(2, "0")}-${us[2].padStart(2, "0")}`
        : raw;
    const date = parseDateOnly(day, "Finished date");
    if (date !== null && !(date instanceof Date)) return date;
    change.finishedOn = date;
  }
  return change;
}

function hasAuthorColumns(row: DiversityRow): boolean {
  return AUTHOR_COLUMNS.some((c) => row.present.has(c));
}

function rowAuthorProfile(row: DiversityRow): Partial<ParsedAuthorProfile> | { error: string } {
  const columns = row.present;
  const v = row.values;
  const parsed = parseAuthorProfileInput({
    country: v.authorCountry ?? "",
    gender: importGender(v.authorGender),
    poc: importPoc(v.authorPoc),
    note: v.authorNote ?? "",
  });
  if ("error" in parsed) return parsed;
  const out: Partial<ParsedAuthorProfile> = {};
  if (columns.has("authorCountry")) out.country = parsed.country;
  if (columns.has("authorGender")) out.gender = parsed.gender;
  if (columns.has("authorPoc")) out.poc = parsed.poc;
  if (columns.has("authorNote")) out.note = parsed.note;
  return out;
}

export async function runDiversityImport(
  parsed: ParsedDiversityImport,
  { commit }: { commit: boolean },
): Promise<DiversityImportReport> {
  return commit ? serializeTrackerWrites(() => sortRows(parsed, true)) : sortRows(parsed, false);
}

async function sortRows(parsed: ParsedDiversityImport, commit: boolean): Promise<DiversityImportReport> {
  const entries = await prisma.readingEntry.findMany({
    select: { id: true, title: true, author: true, status: true, finishedOn: true },
  });
  const tracker = createPool(entries, true);
  const report: DiversityImportReport = {
    filled: [],
    authorsSaved: [],
    notInTracker: [],
    unclear: [],
    repeated: [],
    warnings: [],
    errors: [],
    ignoredColumns: parsed.ignoredColumns,
  };
  const lineForEntry = new Map<string, number>();
  const entryWrites: { id: string; data: EntryChange }[] = [];
  const authorWrites = new Map<string, { name: string; data: Partial<ParsedAuthorProfile>; line: number }>();

  for (const row of parsed.rows) {
    const title = (row.values.title ?? "").trim();
    const rowAuthor = (row.values.author ?? "").trim() || null;
    const summary = { line: row.line, title, author: rowAuthor };
    if (!title) {
      report.errors.push({ line: row.line, title, error: "Title is required" });
      continue;
    }
    const change = rowEntryChange(row);
    if ("error" in change) {
      report.errors.push({ line: row.line, title, error: change.error });
      continue;
    }

    const verdict = tracker.judge(title, rowAuthor);
    if (!verdict) {
      report.notInTracker.push(summary);
      continue;
    }
    if (verdict.kind === "unclear") {
      report.unclear.push({ ...summary, match: verdict.match, reason: verdict.reason });
      continue;
    }
    const entry = verdict.match;
    const firstLine = lineForEntry.get(entry.id);
    if (firstLine !== undefined) {
      report.repeated.push({ ...summary, firstLine });
      continue;
    }
    lineForEntry.set(entry.id, row.line);

    const dateChanged =
      change.finishedOn !== undefined &&
      (change.finishedOn?.getTime() ?? null) !== (entry.finishedOn?.getTime() ?? null);
    entryWrites.push({ id: entry.id, data: change });
    report.filled.push({
      ...summary,
      entry: { id: entry.id, title: entry.title },
      notRead: entry.status !== "READ",
      dateChanged,
    });

    if (hasAuthorColumns(row)) {
      // The tracker entry's own author field, which is what the stats look
      // profiles up by, not the row's spelling of it.
      const people = authorPeople(entry.author ?? rowAuthor);
      if (people.length !== 1) {
        report.warnings.push({
          line: row.line,
          title,
          warning:
            people.length === 0
              ? "Author details skipped: the book has no author"
              : "Author details skipped: co-authored, so set each author on the Authors page",
        });
      } else {
        const data = rowAuthorProfile(row);
        if ("error" in data) {
          report.warnings.push({ line: row.line, title, warning: `Author details skipped: ${data.error}` });
        } else {
          const key = authorKey(people[0]);
          const earlier = authorWrites.get(key);
          if (earlier) {
            // Rows for different books by one author add up, and an empty
            // cell never undoes another row's detail; where two rows give
            // the same detail differently, the first row's is kept.
            const clashes: string[] = [];
            for (const [field, value] of Object.entries(data) as [keyof ParsedAuthorProfile, string | null][]) {
              const before = earlier.data[field];
              if (!(field in earlier.data) || (before === null && value !== null)) {
                (earlier.data as Record<string, string | null>)[field] = value;
              } else if (value !== null && before !== value) {
                clashes.push(field);
              }
            }
            if (clashes.length > 0) {
              report.warnings.push({
                line: row.line,
                title,
                warning: `Author ${clashes.join(", ")} for ${people[0]} differs from line ${earlier.line}, so line ${earlier.line}'s was kept`,
              });
            }
          } else {
            authorWrites.set(key, { name: people[0], data, line: row.line });
          }
        }
      }
    }
  }
  report.authorsSaved = [...authorWrites.values()].map((a) => a.name).sort((a, b) => a.localeCompare(b));

  if (commit) {
    const now = new Date();
    await prisma.$transaction([
      ...entryWrites.map(({ id, data }) => {
        const hasDetails = Object.keys(data).some((k) => k !== "finishedOn");
        return prisma.readingEntry.update({
          where: { id },
          data: { ...data, ...(hasDetails ? { diversityFilledAt: now } : {}) },
        });
      }),
      ...[...authorWrites].map(([key, { name, data }]) =>
        prisma.authorProfile.upsert({
          where: { nameKey: key },
          create: { name, nameKey: key, ...data },
          update: data,
        }),
      ),
    ]);
  }
  return report;
}
