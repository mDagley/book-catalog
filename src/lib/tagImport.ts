// The tag import (issue #112): fills in many books' genre and themes at
// once, for the catalog, the TBR or the reading tracker. It reads the same
// CSV the downloads at /export write, so the backfill can go: download a
// list, fill in its genre and themes columns, paste or upload it here. Rows
// are matched by the list's own id column, never by title, so a row can only
// ever change the one book it came from.
//
// A blank genre or themes cell leaves that field as it is; clearing is done on
// the book's own page. "Only fill blanks" leaves any book that already has a
// genre (or themes) alone. Tags take the spelling already used elsewhere (see
// src/lib/tags.ts), and catalog books are marked tagsManual so the
// Audiobookshelf sync never fills them again. Nothing is added or removed.

import { prisma } from "@/lib/prisma";
import { parseCsv } from "@/lib/readingImport";
import { canonicalizeTags, getTagVocabulary, parseTagInput, type TagList } from "@/lib/tags";

export const TAG_IMPORT_LISTS = ["catalog", "tbr", "reading"] as const satisfies readonly TagList[];

export const TAG_IMPORT_LIST_LABELS: Record<TagList, string> = {
  catalog: "Catalog",
  tbr: "TBR (not owned yet)",
  reading: "Reading tracker",
};

// Rows past this are refused rather than run, so one paste can't tie the
// server up; the catalog is about 1,400 books.
export const MAX_TAG_IMPORT_ROWS = 5000;

export interface TagImportRow {
  line: number;
  id: string;
  // Undefined when the file has no such column.
  genre?: string;
  themes?: string;
}

export interface ParsedTagImport {
  rows: TagImportRow[];
  ignoredColumns: string[];
}

export function parseTagImportList(value: string): TagList | null {
  return (TAG_IMPORT_LISTS as readonly string[]).includes(value) ? (value as TagList) : null;
}

export function parseTagImportText(text: string): ParsedTagImport | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Paste the rows or choose a file first." };
  const [header, ...body] = parseCsv(trimmed);
  const names = header.map((name) => name.trim().toLowerCase());
  const idIndex = names.indexOf("id");
  const genreIndex = names.indexOf("genre");
  const themesIndex = names.indexOf("themes");
  if (idIndex === -1) {
    return { error: "The first row needs an id column, as in the downloads from the Download lists page." };
  }
  if (genreIndex === -1 && themesIndex === -1) {
    return { error: "The first row needs a genre column, a themes column, or both." };
  }
  const rows: TagImportRow[] = [];
  body.forEach((cells, i) => {
    // Line numbers count the header as line 1.
    const line = i + 2;
    if (cells.every((cell) => cell.trim() === "")) return;
    rows.push({
      line,
      id: (cells[idIndex] ?? "").trim(),
      ...(genreIndex !== -1 ? { genre: cells[genreIndex] ?? "" } : {}),
      ...(themesIndex !== -1 ? { themes: cells[themesIndex] ?? "" } : {}),
    });
  });
  if (rows.length === 0) return { error: "There are no rows under the first row." };
  if (rows.length > MAX_TAG_IMPORT_ROWS) {
    return { error: `That's more than ${MAX_TAG_IMPORT_ROWS} rows. Split it into smaller batches.` };
  }
  const ignoredColumns = header
    .map((name) => name.trim())
    .filter((_, index) => index !== idIndex && index !== genreIndex && index !== themesIndex && names[index] !== "");
  return { rows, ignoredColumns };
}

export interface TagImportChange {
  line: number;
  id: string;
  title: string;
  genre: string | null;
  themes: string[];
}

export interface TagImportReport {
  changed: TagImportChange[];
  // Rows whose book already had exactly these tags, or (with onlyEmpty)
  // already had tags of its own.
  unchanged: number;
  notFound: { line: number; id: string }[];
  errors: { line: number; id: string; error: string }[];
  repeated: { line: number; id: string; firstLine: number }[];
  ignoredColumns: string[];
}

interface CurrentTags {
  id: string;
  title: string;
  genre: string | null;
  themes: string[];
}

async function loadCurrent(list: TagList, ids: string[]): Promise<Map<string, CurrentTags>> {
  const select = { id: true, title: true, genre: true, themes: true } as const;
  const rows: CurrentTags[] =
    list === "catalog"
      ? await prisma.book.findMany({ where: { id: { in: ids } }, select })
      : list === "tbr"
        ? await prisma.goodreadsTbrItem.findMany({ where: { id: { in: ids } }, select })
        : await prisma.readingEntry.findMany({ where: { id: { in: ids } }, select });
  return new Map(rows.map((row) => [row.id, row]));
}

async function saveTags(list: TagList, change: TagImportChange): Promise<boolean> {
  const data = { genre: change.genre, themes: change.themes };
  const { count } =
    list === "catalog"
      ? await prisma.book.updateMany({ where: { id: change.id }, data: { ...data, tagsManual: true } })
      : list === "tbr"
        ? await prisma.goodreadsTbrItem.updateMany({ where: { id: change.id }, data })
        : await prisma.readingEntry.updateMany({ where: { id: change.id }, data });
  return count > 0;
}

function sameThemes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((theme, i) => theme === b[i]);
}

// Checks every row; with commit, saves the ones that change something.
export async function runTagImport(
  list: TagList,
  parsed: ParsedTagImport,
  options: { commit: boolean; onlyEmpty: boolean },
): Promise<TagImportReport> {
  const report: TagImportReport = {
    changed: [],
    unchanged: 0,
    notFound: [],
    errors: [],
    repeated: [],
    ignoredColumns: parsed.ignoredColumns,
  };
  const firstLineById = new Map<string, number>();
  const candidates: TagImportRow[] = [];
  for (const row of parsed.rows) {
    if (!row.id) {
      report.errors.push({ line: row.line, id: "", error: "No id" });
      continue;
    }
    const first = firstLineById.get(row.id);
    if (first !== undefined) {
      report.repeated.push({ line: row.line, id: row.id, firstLine: first });
      continue;
    }
    firstLineById.set(row.id, row.line);
    candidates.push(row);
  }

  const current = await loadCurrent(
    list,
    candidates.map((row) => row.id),
  );
  const vocabulary = await getTagVocabulary();

  for (const row of candidates) {
    const book = current.get(row.id);
    if (!book) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    const genreCell = row.genre?.trim() ?? "";
    const themesCell = row.themes?.trim() ?? "";
    const parsedTags = parseTagInput(genreCell, themesCell);
    if ("error" in parsedTags) {
      report.errors.push({ line: row.line, id: row.id, error: parsedTags.error });
      continue;
    }
    const tags = canonicalizeTags(parsedTags, vocabulary);
    // A blank cell leaves the field as it is; with onlyEmpty, so does a
    // field the book already has.
    const genre =
      genreCell && !(options.onlyEmpty && book.genre) ? tags.genre : book.genre;
    const themes =
      themesCell && !(options.onlyEmpty && book.themes.length > 0) ? tags.themes : book.themes;
    if (genre === book.genre && sameThemes(themes, book.themes)) {
      report.unchanged++;
      continue;
    }
    const change = { line: row.line, id: row.id, title: book.title, genre, themes };
    if (options.commit && !(await saveTags(list, change))) {
      // Removed while the import ran.
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    report.changed.push(change);
  }
  return report;
}
