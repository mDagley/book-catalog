// The category upload: sets many catalog books' categories at once from a
// CSV with an id column and a category column, like the downloads at
// /export (which carry both). Rows are matched by id, never by title, so a
// row can only ever change the one book it came from.
//
// A category cell different from the book's current one sets that book's
// category by hand (it then stays put whatever its genre says); a cell that
// matches it changes nothing, so the download can be brought back as is. "auto" hands the book back to its genre and
// themes; "none" keeps it off every category shelf. A blank cell changes
// nothing. Nothing is added or removed.

import { prisma } from "@/lib/prisma";
import { parseCsv } from "@/lib/readingImport";
import { parseCategoryChoice, refreshBookCategories, type CategoryChoice } from "@/lib/categories";
import { CATEGORIES } from "@/lib/categoryRules";

export const MAX_CATEGORY_IMPORT_ROWS = 5000;

export interface CategoryImportRow {
  line: number;
  id: string;
  category: string;
}

export interface ParsedCategoryImport {
  rows: CategoryImportRow[];
  ignoredColumns: string[];
}

export function parseCategoryImportText(text: string): ParsedCategoryImport | { error: string } {
  const trimmed = text.replace(/^\uFEFF/, "").trim();
  if (!trimmed) return { error: "Paste the rows or choose a file first." };
  const [header, ...body] = parseCsv(trimmed);
  const needs = "The first row needs an id column and a category column, as in the downloads from the Download lists page.";
  if (!header) return { error: needs };
  const names = header.map((name) => name.trim().toLowerCase());
  const idIndex = names.indexOf("id");
  const categoryIndex = names.indexOf("category");
  if (idIndex === -1 || categoryIndex === -1) return { error: needs };
  const rows: CategoryImportRow[] = [];
  body.forEach((cells, i) => {
    const line = i + 2;
    if (cells.every((cell) => cell.trim() === "")) return;
    rows.push({ line, id: (cells[idIndex] ?? "").trim(), category: (cells[categoryIndex] ?? "").trim() });
  });
  if (rows.length === 0) return { error: "There are no rows under the first row." };
  if (rows.length > MAX_CATEGORY_IMPORT_ROWS) {
    return { error: `That's more than ${MAX_CATEGORY_IMPORT_ROWS} rows. Split it into smaller batches.` };
  }
  const ignoredColumns = header
    .map((name) => name.trim())
    .filter((_, index) => index !== idIndex && index !== categoryIndex && names[index] !== "");
  return { rows, ignoredColumns };
}

export interface CategoryImportChange {
  line: number;
  id: string;
  title: string;
  // What the row asks for: a category, "auto" or "none".
  choice: CategoryChoice;
}

export interface CategoryImportReport {
  changed: CategoryImportChange[];
  unchanged: number;
  // Rows with a blank category cell.
  blank: number;
  notFound: { line: number; id: string }[];
  errors: { line: number; id: string; error: string }[];
  repeated: { line: number; id: string; firstLine: number }[];
  // Books whose category changed while the upload ran; left as they are.
  changedMeanwhile: { line: number; id: string }[];
  ignoredColumns: string[];
}

// Checks every row; with commit, saves the ones that change something.
export async function runCategoryImport(
  parsed: ParsedCategoryImport,
  options: { commit: boolean },
): Promise<CategoryImportReport> {
  const report: CategoryImportReport = {
    changed: [],
    unchanged: 0,
    blank: 0,
    notFound: [],
    errors: [],
    repeated: [],
    changedMeanwhile: [],
    ignoredColumns: parsed.ignoredColumns,
  };
  const firstLineById = new Map<string, number>();
  const candidates: (CategoryImportRow & { choice: CategoryChoice })[] = [];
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
    if (!row.category) {
      report.blank++;
      continue;
    }
    const choice = parseCategoryChoice(row.category);
    if (!choice) {
      report.errors.push({
        line: row.line,
        id: row.id,
        error: `"${row.category}" isn't one of the categories (${CATEGORIES.join(", ")}), auto or none`,
      });
      continue;
    }
    candidates.push({ ...row, choice });
  }

  const books = await prisma.book.findMany({
    where: { id: { in: candidates.map((row) => row.id) } },
    select: { id: true, title: true, category: true, categoryManual: true, subcategory: true },
  });
  const byId = new Map(books.map((book) => [book.id, book]));
  const toRefresh: string[] = [];

  for (const row of candidates) {
    const book = byId.get(row.id);
    if (!book) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    const wanted = row.choice === "none" ? null : row.choice;
    // A book that follows its genre and already has the category the row
    // names is left following it, so a download brought back unchanged
    // (its category column filled in from each book's genre) sets nothing
    // by hand.
    const same =
      row.choice === "auto"
        ? !book.categoryManual
        : book.category === wanted && (book.categoryManual || wanted !== null);
    if (same) {
      report.unchanged++;
      continue;
    }
    if (options.commit) {
      const data =
        row.choice === "auto" ? { categoryManual: false } : { category: wanted, categoryManual: true };
      // Only while the book still has the category the import read, so a
      // change made meanwhile (on its page, or a genre pick) is never undone.
      const { count } = await prisma.book.updateMany({
        where: {
          id: book.id,
          category: book.category,
          categoryManual: book.categoryManual,
          subcategory: book.subcategory,
        },
        data,
      });
      if (count === 0) {
        const stillThere = await prisma.book.count({ where: { id: book.id } });
        if (stillThere > 0) report.changedMeanwhile.push({ line: row.line, id: row.id });
        else report.notFound.push({ line: row.line, id: row.id });
        continue;
      }
      toRefresh.push(book.id);
    }
    report.changed.push({ line: row.line, id: book.id, title: book.title, choice: row.choice });
  }
  if (toRefresh.length > 0) await refreshBookCategories(toRefresh);
  return report;
}
