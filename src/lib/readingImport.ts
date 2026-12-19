import { prisma } from "@/lib/prisma";
import {
  createTitleIndex,
  haveDifferentVolumes,
  isAdaptation,
  isSameLinkedTitle,
  isTitleMatch,
  normalizeTitle,
  stripSeriesSuffix,
  titleForms,
} from "@/lib/matching";
import { IMPORT_MAX_ROWS } from "@/lib/readingTrackerFields";
import {
  authorNames,
  authorsAgree,
  parseReadingEntryInput,
  type ReadingEntryInput,
} from "@/lib/readingTracker";

// Bulk import for the reading tracker: many rows of title, author, status,
// rating, source, finished date and notes at once, pasted or uploaded as CSV
// or JSON (for example a Fable export turned into a sheet).
//
// A row is skipped when the book is already in the reading tracker, and a
// row that only might be is skipped too and listed for a person to decide,
// never guessed. Being in the catalog is no reason to skip: the catalog
// holds what the owner owns, the tracker what they read, so a row for a
// catalog book is added and linked to that book (issue #92). A row that only
// might be a catalog book is skipped and listed, so a link is never guessed.
// Nothing here creates, changes or deletes a catalog Book, copy or purchase.
// The only write is new ReadingEntry rows.


type ImportField = keyof ReadingEntryInput;

// Column names the import understands, compared lowercased with spaces and
// punctuation dropped ("Date Finished" -> "datefinished").
const COLUMN_ALIASES: Record<string, ImportField> = {
  title: "title",
  booktitle: "title",
  author: "author",
  authors: "author",
  authorname: "author",
  status: "status",
  shelf: "status",
  readstatus: "status",
  readingstatus: "status",
  rating: "rating",
  stars: "rating",
  myrating: "rating",
  source: "source",
  finishedon: "finishedOn",
  finished: "finishedOn",
  datefinished: "finishedOn",
  finisheddate: "finishedOn",
  dateread: "finishedOn",
  finishdate: "finishedOn",
  notes: "notes",
  note: "notes",
};

function columnKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, "");
}

export interface ImportRow {
  // The row's place in what was pasted: the line number for CSV (the header
  // is line 1), the item number for JSON (counting from 1).
  line: number;
  values: Partial<Record<ImportField, string>>;
}

export interface ParsedImport {
  rows: ImportRow[];
  ignoredColumns: string[];
}

// Strict CSV: commas (or tabs, when the header row has tabs and no commas),
// double quotes around fields that hold commas, quotes or line breaks, and
// "" for a quote inside a quoted field.
export function parseCsv(text: string): string[][] {
  const firstLine = text.split(/\r?\n/, 1)[0] ?? "";
  const delimiter = firstLine.includes("\t") && !firstLine.includes(",") ? "\t" : ",";
  const records: string[][] = [];
  let record: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          quoted = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"' && field === "") {
      quoted = true;
    } else if (ch === delimiter) {
      record.push(field);
      field = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      record.push(field);
      records.push(record);
      record = [];
      field = "";
    } else {
      field += ch;
    }
  }
  if (field !== "" || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  return records;
}

function mapColumns(names: string[]): {
  fields: (ImportField | null)[];
  ignored: string[];
} {
  const fields: (ImportField | null)[] = [];
  const ignored: string[] = [];
  const seen = new Set<ImportField>();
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

// Pasted or uploaded text -> rows. JSON when it starts with "[" or "{" (an
// array of objects, or an object holding one under "books" or "entries"),
// otherwise CSV with a header row.
export function parseImportText(text: string): ParsedImport | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Paste some rows or choose a file first" };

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
    if (!Array.isArray(data)) {
      return { error: "JSON must be a list of books, like [{\"title\": \"...\"}]" };
    }
    if (data.length > IMPORT_MAX_ROWS) {
      return { error: `That's ${data.length} books. Import ${IMPORT_MAX_ROWS} or fewer at a time.` };
    }
    const rows: ImportRow[] = [];
    const ignored = new Set<string>();
    data.forEach((item, index) => {
      const values: ImportRow["values"] = {};
      if (item && typeof item === "object" && !Array.isArray(item)) {
        const { fields } = mapColumns(Object.keys(item));
        Object.entries(item as Record<string, unknown>).forEach(([key, raw], i) => {
          const field = fields[i];
          if (!field) {
            ignored.add(key);
            return;
          }
          if (raw === null || raw === undefined) return;
          values[field] = typeof raw === "string" ? raw : String(raw);
        });
      }
      rows.push({ line: index + 1, values });
    });
    return { rows, ignoredColumns: [...ignored] };
  }

  const records = parseCsv(trimmed);
  const [header, ...body] = records;
  const { fields, ignored } = mapColumns(header);
  if (!fields.includes("title")) {
    return {
      error:
        "The first row must name the columns, including a title column (title, author, status, rating, source, finishedOn, notes).",
    };
  }
  const rows: ImportRow[] = [];
  body.forEach((record, index) => {
    if (record.every((cell) => cell.trim() === "")) return;
    const values: ImportRow["values"] = {};
    record.forEach((cell, i) => {
      const field = fields[i];
      if (field) values[field] = cell;
    });
    rows.push({ line: index + 2, values });
  });
  if (rows.length > IMPORT_MAX_ROWS) {
    return { error: `That's ${rows.length} books. Import ${IMPORT_MAX_ROWS} or fewer at a time.` };
  }
  return { rows, ignoredColumns: ignored };
}

function wordKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z]/g, "");
}

// Status words from other apps -> tracker statuses.
const STATUS_ALIASES: Record<string, string> = {
  read: "READ",
  finished: "READ",
  done: "READ",
  completed: "READ",
  toread: "TO_READ",
  wanttoread: "TO_READ",
  tbr: "TO_READ",
  reading: "READING",
  currentlyreading: "READING",
  inprogress: "READING",
  didnotfinish: "DID_NOT_FINISH",
  dnf: "DID_NOT_FINISH",
  abandoned: "DID_NOT_FINISH",
};

const SOURCE_ALIASES: Record<string, string> = {
  library: "LIBRARY",
  borrowed: "BORROWED",
  owned: "OWNED",
  other: "OTHER",
  notset: "",
  none: "",
};

function importStatus(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  return STATUS_ALIASES[wordKey(value)] ?? value;
}

function importSource(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  return SOURCE_ALIASES[wordKey(value)] ?? value;
}

// "4.5", "4.5 stars", "4.5/5", "4,5" -> "4.5". A 0 or "unrated" is no rating.
function importRating(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value || /^unrated$/i.test(value)) return "";
  const match = /^(\d+(?:[.,]\d+)?)/.exec(value);
  if (!match) return value;
  const number = match[1].replace(",", ".");
  return Number(number) === 0 ? "" : number;
}

// YYYY-MM-DD as is; YYYY/MM/DD, M/D/YYYY and ISO date-times turned into it.
function importDate(raw: string | undefined): string {
  const value = (raw ?? "").trim();
  if (!value) return "";
  let match = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[T\s].*)?$/.exec(value);
  if (match) return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}`;
  match = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(value);
  if (match) return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
  return value;
}

// One row -> the tracker's own form input, with other apps' words for status,
// rating, source and dates turned into the tracker's. A row with no status
// is To Read, the same default as a new entry.
export function importRowInput(row: ImportRow): ReadingEntryInput {
  const v = row.values;
  return {
    title: v.title ?? "",
    author: v.author ?? "",
    status: importStatus(v.status) || "TO_READ",
    rating: importRating(v.rating),
    source: importSource(v.source),
    finishedOn: importDate(v.finishedOn),
    notes: v.notes ?? "",
  };
}

export interface ImportRowSummary {
  line: number;
  title: string;
  author: string | null;
  status: string;
  // The catalog book the added entry is linked to, when the row is one.
  book?: { id: string; title: string; author: string | null };
}

export interface ImportMatch {
  row: ImportRowSummary;
  // The catalog book or tracker entry the row matched.
  match: { id: string; title: string; author: string | null };
}

export interface ImportUnclear extends ImportMatch {
  where: "catalog" | "tracker" | "file";
  reason: string;
}

export interface ImportReport {
  // Rows added (or, in a preview, that would be). Those for a catalog book
  // carry it in `book`.
  added: ImportRowSummary[];
  inTracker: ImportMatch[];
  repeated: ImportMatch[];
  unclear: ImportUnclear[];
  errors: { line: number; title: string; error: string }[];
  ignoredColumns: string[];
}

export interface PoolItem {
  id: string;
  title: string;
  author: string | null;
}

export type Verdict<T extends PoolItem = PoolItem> =
  | { kind: "same"; match: T }
  | { kind: "unclear"; match: T; reason: string }
  | null;

// A title split into its main part and its subtitle (after the first
// colon), each normalized with a leading "The", "A" or "An" set aside, and
// with any series note in brackets dropped first.
function titleParts(title: string): { main: string; sub: string | null } {
  const norm = (t: string) => normalizeTitle(t).replace(/^(the|a|an)\s+/, "");
  const stripped = stripSeriesSuffix(title);
  const colon = stripped.indexOf(":");
  if (colon < 0) return { main: norm(stripped), sub: null };
  return { main: norm(stripped.slice(0, colon)), sub: norm(stripped.slice(colon + 1)) };
}

// How two titles relate, for deciding whether they're the same book:
// - "same": the same main title, and the same subtitle when both have one
//   ("Beach Read" and "Beach Read: A Novel" are the same).
// - "adaptation": one is a graphic novel or manga of the other.
// - "similar": close but not exactly equal ("The Long Summer Night: A Novel"
//   and "The Long Summer Nights: A Novel"), for a person to check.
// - "different": anything else, including two books that only share a
//   subtitle or series name ("Beach Read: A Novel" and "Happy Place: A
//   Novel", "Mistborn: The Final Empire" and "Mistborn: The Well of
//   Ascension").
export function compareTitles(a: string, b: string): "same" | "adaptation" | "similar" | "different" {
  const pa = titleParts(a);
  const pb = titleParts(b);
  // Normalizing keeps only Latin letters and digits, so a title in another
  // script ("三体") can normalize to nothing. Two such titles are the same
  // only when they're written the same.
  if (pa.main === "" || pb.main === "") {
    const plain = (t: string) => t.trim().toLowerCase().replace(/\s+/g, " ");
    return plain(a) !== "" && plain(a) === plain(b) ? "same" : "different";
  }
  const mainsEqual = pa.main !== "" && pa.main === pb.main;
  if (isAdaptation(a) !== isAdaptation(b)) {
    return mainsEqual || isSameLinkedTitle(a, b) ? "adaptation" : "different";
  }
  if (mainsEqual) {
    if (pa.sub === null || pb.sub === null || pa.sub === pb.sub) return "same";
    return isTitleMatch(pa.sub, pb.sub) ? "similar" : "different";
  }
  return isSameLinkedTitle(a, b) ? "similar" : "different";
}

// A pool of known books (the catalog, the tracker, or rows already taken
// from this import) and the rules for whether a new row is one of them.
// Titles index by every form titleForms gives, so finding candidates that
// share a title form is a lookup; compareTitles then decides how close they
// are. Near titles that share no form go through the fuzzy index.
export function createPool<T extends PoolItem>(items: T[], fuzzy: boolean) {
  const byForm = new Map<string, T[]>();
  const index = fuzzy ? createTitleIndex<T>([]) : null;
  const add = (item: T) => {
    for (const form of titleForms(item.title)) {
      if (!form) continue;
      const list = byForm.get(form);
      if (list) list.push(item);
      else byForm.set(form, [item]);
    }
    index?.add(item);
  };
  items.forEach(add);

  function exactMatches(title: string): Set<T> {
    const exact = new Set<T>();
    for (const form of titleForms(title)) {
      for (const item of byForm.get(form) ?? []) exact.add(item);
    }
    return exact;
  }

  // True when the two are surely the same book: compareTitles says "same",
  // not different volumes, and authors that are both given and agree.
  function surelySame(title: string, author: string | null, item: PoolItem): boolean {
    return (
      compareTitles(title, item.title) === "same" &&
      !haveDifferentVolumes(title, item.title) &&
      authorsAgree(author, item.author) &&
      authorNames(author).length > 0 &&
      authorNames(item.author).length > 0
    );
  }

  // Every item that is surely the same book, not just the first.
  function allSame(title: string, author: string | null): T[] {
    return [...exactMatches(title)].filter((item) => surelySame(title, author, item));
  }

  // Every item with the same title (as compareTitles judges it, not a
  // different volume) whose author doesn't rule it out: `sure` when both
  // authors are given and agree, otherwise only possibly the same book
  // because an author is missing.
  function sameTitle(title: string, author: string | null): { item: T; sure: boolean }[] {
    return [...exactMatches(title)]
      .filter(
        (item) =>
          compareTitles(title, item.title) === "same" &&
          !haveDifferentVolumes(title, item.title) &&
          authorsAgree(author, item.author),
      )
      .map((item) => ({ item, sure: surelySame(title, author, item) }));
  }

  // Every item with a near title (fuzzy) whose author doesn't rule it out,
  // not a different volume, both or neither an adaptation, and not just
  // sharing a subtitle. Needs a fuzzy pool; an exact title match is
  // included too.
  function nearTitle(title: string, author: string | null): T[] {
    return (index?.findAll(title) ?? []).filter(
      (item) =>
        !haveDifferentVolumes(title, item.title) &&
        isAdaptation(title) === isAdaptation(item.title) &&
        // Not on a shared subtitle or series name alone.
        compareTitles(title, item.title) !== "different" &&
        authorsAgree(author, item.author),
    );
  }

  function judge(title: string, author: string | null): Verdict<T> {
    const exact = exactMatches(title);
    let unclear: Verdict<T> = null;
    for (const item of exact) {
      if (haveDifferentVolumes(title, item.title)) continue;
      if (!authorsAgree(author, item.author)) continue;
      const relation = compareTitles(title, item.title);
      if (relation === "different") continue;
      if (relation === "adaptation") {
        unclear ??= { kind: "unclear", match: item, reason: "One is an adaptation (graphic novel or manga) of the other" };
        continue;
      }
      if (relation === "similar") {
        unclear ??= { kind: "unclear", match: item, reason: "Similar title by the same author" };
        continue;
      }
      if (authorNames(author).length === 0 || authorNames(item.author).length === 0) {
        unclear ??= { kind: "unclear", match: item, reason: "Same title, but an author is missing, so it can't be checked" };
        continue;
      }
      return { kind: "same", match: item };
    }
    if (unclear) return unclear;
    const near = index?.findBest(title) ?? null;
    if (
      near &&
      !exact.has(near) &&
      !haveDifferentVolumes(title, near.title) &&
      authorsAgree(author, near.author)
    ) {
      return { kind: "unclear", match: near, reason: "Similar title by the same author" };
    }
    return null;
  }

  return { judge, add, allSame, sameTitle, nearTitle };
}

function summary(line: number, input: { title: string; author: string | null; status: string }): ImportRowSummary {
  return { line, title: input.title, author: input.author, status: input.status };
}

// Bulk writes to the tracker (an import, the catalog copy) run one at a
// time in this server process. Each one decides what to add from what the
// tracker holds when it starts, so two overlapping runs (a double press, two
// tabs) could otherwise both add the same books.
let trackerWriteQueue: Promise<unknown> = Promise.resolve();

export function serializeTrackerWrites<T>(work: () => Promise<T>): Promise<T> {
  const run = trackerWriteQueue.then(work, work);
  trackerWriteQueue = run.catch(() => undefined);
  return run;
}

// Sorts every row into added, skipped (already in the tracker, repeated in
// the file), unclear or error, and with commit true writes the added rows.
// With commit false nothing is written: a preview of exactly what an import
// would do.
export async function runReadingImport(
  parsed: ParsedImport,
  { commit }: { commit: boolean },
): Promise<ImportReport> {
  return commit ? serializeTrackerWrites(() => sortImport(parsed, true)) : sortImport(parsed, false);
}

async function sortImport(parsed: ParsedImport, commit: boolean): Promise<ImportReport> {
  const [books, entries] = await Promise.all([
    prisma.book.findMany({ select: { id: true, title: true, author: true } }),
    prisma.readingEntry.findMany({ select: { id: true, title: true, author: true, bookId: true } }),
  ]);
  const catalog = createPool(books, true);
  const tracker = createPool(entries, true);
  const batch = createPool<PoolItem>([], false);
  // A tracker entry linked to a catalog book stands for that book, whatever
  // title it was saved under.
  const entryByBook = new Map<string, PoolItem>();
  for (const entry of entries) {
    if (entry.bookId && !entryByBook.has(entry.bookId)) entryByBook.set(entry.bookId, entry);
  }
  const bookTaken = new Map<string, PoolItem>();

  const report: ImportReport = {
    added: [],
    inTracker: [],
    repeated: [],
    unclear: [],
    errors: [],
    ignoredColumns: parsed.ignoredColumns,
  };
  const toCreate: (Exclude<ReturnType<typeof parseReadingEntryInput>, { error: string }> & {
    bookId: string | null;
  })[] = [];

  for (const row of parsed.rows) {
    const input = importRowInput(row);
    const entry = parseReadingEntryInput(input);
    if ("error" in entry) {
      report.errors.push({ line: row.line, title: input.title.trim(), error: entry.error });
      continue;
    }
    const rowSummary = summary(row.line, entry);

    const inTracker = tracker.judge(entry.title, entry.author);
    if (inTracker?.kind === "same") {
      report.inTracker.push({ row: rowSummary, match: inTracker.match });
      continue;
    }
    const inCatalog = catalog.judge(entry.title, entry.author);
    const book = inCatalog?.kind === "same" ? inCatalog.match : null;
    // The catalog can hold one book more than once; a tracker entry linked
    // to any of those records stands for the book.
    const linkedEntry = book
      ? catalog
          .allSame(entry.title, entry.author)
          .map((twin) => entryByBook.get(twin.id))
          .find((e) => e !== undefined)
      : undefined;
    if (linkedEntry) {
      report.inTracker.push({ row: rowSummary, match: linkedEntry });
      continue;
    }
    const inBatch = batch.judge(entry.title, entry.author);
    const sameBookInBatch = book ? bookTaken.get(book.id) : undefined;
    if (inBatch?.kind === "same" || sameBookInBatch) {
      report.repeated.push({
        row: rowSummary,
        match: inBatch?.kind === "same" ? inBatch.match : sameBookInBatch!,
      });
      continue;
    }
    const unclear =
      (inTracker && { ...inTracker, where: "tracker" as const }) ||
      (inCatalog?.kind === "unclear" && { ...inCatalog, where: "catalog" as const }) ||
      (inBatch && { ...inBatch, where: "file" as const });
    if (unclear) {
      report.unclear.push({
        row: rowSummary,
        match: unclear.match,
        where: unclear.where,
        reason: unclear.reason,
      });
      continue;
    }

    const taken = { id: `line ${row.line}`, title: entry.title, author: entry.author };
    batch.add(taken);
    if (book) bookTaken.set(book.id, taken);
    report.added.push(
      book ? { ...rowSummary, book: { id: book.id, title: book.title, author: book.author } } : rowSummary,
    );
    toCreate.push({ ...entry, bookId: book?.id ?? null });
  }

  if (commit && toCreate.length > 0) {
    await prisma.readingEntry.createMany({ data: toCreate });
  }
  return report;
}
