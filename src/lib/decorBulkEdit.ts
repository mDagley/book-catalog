// The decor bulk edit: change many of the owner's decor pictures at once by
// bringing back an edited Decor download (/export/decor), the same way as
// the catalog bulk edit (src/lib/bulkEdit.ts, whose cell rules this shares:
// rows matched by id, a cell as the piece already has it or a blank cell
// changes nothing, (clear) empties a field, locked columns refused).
//
// The picture itself is never changed here; replace it on the Decor page.
// Each piece is written only while it still has the name, tags, size and
// shelf setting the bulk edit read, so an edit on the Decor page that lands
// meanwhile is never overwritten.

import { prisma } from "@/lib/prisma";
import { parseTieTag, tieTag, type DecorTieKind } from "@/lib/bookshelf";
import { CATEGORIES, parseCategory } from "@/lib/categoryRules";
import { DECOR_EXPORT_SELECT, toDecorExportPiece } from "@/lib/exportData";
import {
  DECOR_SIZES,
  MAX_DECOR_LABEL,
  MAX_DECOR_TAG_LENGTH,
  MAX_DECOR_TAGS,
  MAX_DECOR_TIE_LENGTH,
  MAX_DECOR_TIES,
  mergeDecorTags,
  type DecorSize,
} from "@/lib/decorAssets";
import {
  EMPTY_LABEL,
  isClear,
  parseSheet,
  unguardCell,
  type ParsedSheet,
  type ShownChange,
} from "@/lib/bulkEditFields";
import type { BulkEditReport } from "@/lib/bulkEdit";
import type { DecorExportPiece } from "@/lib/csvExport";

export const DECOR_EDITABLE_COLUMNS = [
  "name",
  "tags",
  "size",
  "on_shelf",
  "goes_with_categories",
  "goes_with_authors",
  "goes_with_series",
  "goes_with_books",
] as const;
export type DecorColumn = (typeof DECOR_EDITABLE_COLUMNS)[number];

export const DECOR_LOCKED_COLUMNS: Record<string, string> = {
  picture: "The picture's file, which the app keeps track of. Replace a picture on the Decor page.",
};

const DECOR_COLUMN_LABELS: Record<DecorColumn, string> = {
  name: "Name",
  tags: "Tags",
  size: "Size",
  on_shelf: "On the shelf",
  goes_with_categories: "Goes with categories",
  goes_with_authors: "Goes with authors",
  goes_with_series: "Goes with series",
  goes_with_books: "Goes with books",
};

const TIE_COLUMN: Record<DecorTieKind, DecorColumn> = {
  category: "goes_with_categories",
  author: "goes_with_authors",
  series: "goes_with_series",
  book: "goes_with_books",
};

export type ParsedDecorBulkEdit = ParsedSheet<DecorColumn>;

export function parseDecorBulkEditText(text: string): ParsedDecorBulkEdit | { error: string } {
  return parseSheet(text, {
    download: "Decor",
    editable: DECOR_EDITABLE_COLUMNS,
    locked: DECOR_LOCKED_COLUMNS,
    otherDownloads: [
      {
        columns: ["book_id", "copy", "publish_year", "edition"],
        message: "This looks like the Copies download. Choose Copies under Which list.",
      },
      {
        columns: ["title", "formats", "catalog_book_id", "added_in_app", "finished_date"],
        message: "This looks like a book list, not the Decor download. Choose Catalog under Which list for the catalog.",
      },
    ],
  });
}

// A Goes with cell: names separated by semicolons or new lines (an author can
// hold a comma, "Sanderson, Brandon"). Categories may also be separated by
// commas, since no category has one.
function splitNames(cell: string, commas: boolean): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of unguardCell(cell).split(commas ? /[,;\n]/ : /[;\n]/)) {
    const name = unguardCell(piece.replace(/\s+/g, " ").trim());
    if (!name || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push(name);
  }
  return out;
}

function parseOnShelf(cell: string): boolean | null {
  const word = cell.trim().toLowerCase();
  if (["yes", "y", "true", "1", "on"].includes(word)) return true;
  if (["no", "n", "false", "0", "off"].includes(word)) return false;
  return null;
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  const key = (list: readonly string[]) => list.map((t) => t.toLowerCase()).sort().join("\n");
  return key(a) === key(b);
}

function shown(list: readonly string[]): string {
  return list.length > 0 ? list.join(", ") : EMPTY_LABEL;
}

interface DecorPlan {
  label?: string;
  size?: DecorSize;
  onShelf?: boolean;
  // The piece's whole tag list after the row, when its tags or ties change.
  tags?: string[];
  shownChanges: ShownChange[];
  refused: { column: string; message: string }[];
  errors: { column: string; message: string }[];
  blank: number;
}

export function planDecorRow(
  row: ParsedDecorBulkEdit["rows"][number],
  piece: DecorExportPiece,
  columns: readonly DecorColumn[],
  lockedColumns: readonly string[],
): DecorPlan {
  const plan: DecorPlan = { shownChanges: [], refused: [], errors: [], blank: 0 };
  const error = (column: string, message: string) => plan.errors.push({ column, message });

  for (const column of lockedColumns) {
    const cell = (row.cells[column] ?? "").trim();
    if (column === "picture" && cell !== "" && cell !== piece.filename) {
      plan.refused.push({ column, message: DECOR_LOCKED_COLUMNS[column] });
    }
  }

  let plain = piece.plainTags;
  const ties = { ...piece.ties };
  let tagsTouched = false;

  for (const column of columns) {
    const raw = row.cells[column] ?? "";
    if (raw.trim() === "") {
      plan.blank++;
      continue;
    }
    const clear = isClear(raw);
    switch (column) {
      case "name": {
        if (clear) {
          error(column, "A picture needs a name, so it can't be cleared.");
          break;
        }
        const label = unguardCell(raw).replace(/\s+/g, " ").trim();
        if (label.length > MAX_DECOR_LABEL) {
          error(column, `A name must be ${MAX_DECOR_LABEL} characters or fewer.`);
          break;
        }
        if (label !== piece.label) {
          plan.label = label;
          plan.shownChanges.push({ label: DECOR_COLUMN_LABELS.name, before: piece.label, after: label });
        }
        break;
      }
      case "size": {
        const size = raw.trim().toLowerCase();
        if (clear || !(DECOR_SIZES as readonly string[]).includes(size)) {
          error(column, `A size is one of ${DECOR_SIZES.join(", ")}.`);
          break;
        }
        if (size !== piece.size) {
          plan.size = size as DecorSize;
          plan.shownChanges.push({ label: DECOR_COLUMN_LABELS.size, before: piece.size, after: size });
        }
        break;
      }
      case "on_shelf": {
        const onShelf = clear ? null : parseOnShelf(raw);
        if (onShelf === null) {
          error(column, "Write yes or no.");
          break;
        }
        if (onShelf !== piece.onShelf) {
          plan.onShelf = onShelf;
          plan.shownChanges.push({
            label: DECOR_COLUMN_LABELS.on_shelf,
            before: piece.onShelf ? "yes" : "no",
            after: onShelf ? "yes" : "no",
          });
        }
        break;
      }
      case "tags": {
        // Theme tags, lower case, as the Decor page saves them.
        const typed = clear ? [] : splitNames(raw, true);
        if (typed.some((tag) => parseTieTag(tag))) {
          error(column, "Put what a picture goes with in the goes_with columns, not in tags.");
          break;
        }
        const next = typed.map((tag) => tag.toLowerCase());
        if (next.some((tag) => tag.length > MAX_DECOR_TAG_LENGTH)) {
          error(column, `Each tag must be ${MAX_DECOR_TAG_LENGTH} characters or fewer.`);
          break;
        }
        if (new Set(next).size > MAX_DECOR_TAGS) {
          error(column, `Use ${MAX_DECOR_TAGS} tags or fewer.`);
          break;
        }
        if (!sameKeys(Array.from(new Set(next)), piece.plainTags)) {
          plain = Array.from(new Set(next));
          tagsTouched = true;
          plan.shownChanges.push({ label: DECOR_COLUMN_LABELS.tags, before: shown(piece.plainTags), after: shown(plain) });
        }
        break;
      }
      case "goes_with_categories":
      case "goes_with_authors":
      case "goes_with_series":
      case "goes_with_books": {
        const kind = (Object.keys(TIE_COLUMN) as DecorTieKind[]).find((k) => TIE_COLUMN[k] === column)!;
        let names = clear ? [] : splitNames(raw, kind === "category");
        if (kind === "category") {
          const unknown = names.find((name) => !parseCategory(name));
          if (unknown) {
            error(column, `"${unknown}" isn't one of the categories (${CATEGORIES.join(", ")}).`);
            break;
          }
          names = names.map((name) => parseCategory(name)!);
        }
        if (names.some((name) => tieTag(kind, name).length > MAX_DECOR_TIE_LENGTH)) {
          error(column, `Each name must be ${MAX_DECOR_TIE_LENGTH - kind.length - 2} characters or fewer.`);
          break;
        }
        if (!sameKeys(names, piece.ties[kind])) {
          ties[kind] = names;
          tagsTouched = true;
          plan.shownChanges.push({
            label: DECOR_COLUMN_LABELS[column],
            before: shown(piece.ties[kind]),
            after: shown(names),
          });
        }
        break;
      }
    }
  }

  if (tagsTouched) {
    const tieCount = ties.category.length + ties.author.length + ties.series.length + ties.book.length;
    if (tieCount > MAX_DECOR_TIES) {
      // Keep the name, size and shelf changes; drop the tag ones.
      const kept = new Set([DECOR_COLUMN_LABELS.name, DECOR_COLUMN_LABELS.size, DECOR_COLUMN_LABELS.on_shelf]);
      plan.shownChanges = plan.shownChanges.filter((c) => kept.has(c.label));
      error("goes_with_categories", `A picture can go with ${MAX_DECOR_TIES} things at most.`);
    } else {
      const tags = mergeDecorTags(
        plain,
        ties.category.map((c) => tieTag("category", c)),
        ties.author.map((a) => tieTag("author", a)),
        ties.series.map((name) => tieTag("series", name)),
        ties.book.map((title) => tieTag("book", title)),
      );
      if (!sameKeys(tags, [...piece.plainTags, ...tieTagsOf(piece)])) plan.tags = tags;
    }
  }
  return plan;
}

function tieTagsOf(piece: DecorExportPiece): string[] {
  return [
    ...piece.ties.category.map((c) => tieTag("category", c)),
    ...piece.ties.author.map((a) => tieTag("author", a)),
    ...piece.ties.series.map((name) => tieTag("series", name)),
    ...piece.ties.book.map((title) => tieTag("book", title)),
  ];
}

// Checks every row; with commit, saves the ones that change something.
export async function runDecorBulkEdit(
  parsed: ParsedDecorBulkEdit,
  options: { commit: boolean },
): Promise<BulkEditReport> {
  const report: BulkEditReport = {
    changed: [],
    unchanged: 0,
    blankCells: 0,
    refused: [],
    errors: [],
    notFound: [],
    noId: [],
    repeated: [],
    changedMeanwhile: [],
    editableColumns: parsed.editableColumns,
    lockedColumns: parsed.lockedColumns,
    ignoredColumns: parsed.ignoredColumns,
  };
  const firstLineById = new Map<string, number>();
  const candidates = parsed.rows.filter((row) => {
    if (!row.id) {
      report.noId.push(row.line);
      return false;
    }
    const first = firstLineById.get(row.id);
    if (first !== undefined) {
      report.repeated.push({ line: row.line, id: row.id, firstLine: first });
      return false;
    }
    firstLineById.set(row.id, row.line);
    return true;
  });

  const stored = await prisma.decorAsset.findMany({
    where: { id: { in: candidates.map((row) => row.id) } },
    select: DECOR_EXPORT_SELECT,
  });
  const byId = new Map(stored.map((d) => [d.id, d]));

  for (const row of candidates) {
    const raw = byId.get(row.id);
    if (!raw) {
      report.notFound.push({ line: row.line, id: row.id });
      continue;
    }
    const piece = toDecorExportPiece(raw);
    const plan = planDecorRow(row, piece, parsed.editableColumns, parsed.lockedColumns);
    report.blankCells += plan.blank;
    const cell = (p: { column: string; message: string }) => ({ line: row.line, id: row.id, title: piece.label, ...p });
    report.refused.push(...plan.refused.map(cell));
    report.errors.push(...plan.errors.map(cell));

    const data = {
      ...(plan.label !== undefined ? { label: plan.label } : {}),
      ...(plan.size !== undefined ? { size: plan.size } : {}),
      ...(plan.onShelf !== undefined ? { onShelf: plan.onShelf } : {}),
      ...(plan.tags !== undefined ? { tags: plan.tags } : {}),
    };
    if (Object.keys(data).length === 0) {
      if (plan.errors.length === 0 && plan.refused.length === 0) report.unchanged++;
      continue;
    }
    if (options.commit) {
      const { count } = await prisma.decorAsset.updateMany({
        where: {
          id: raw.id,
          label: raw.label,
          size: raw.size,
          onShelf: raw.onShelf,
          tags: { equals: raw.tags },
        },
        data,
      });
      if (count === 0) {
        const stillThere = await prisma.decorAsset.count({ where: { id: raw.id } });
        if (stillThere > 0) report.changedMeanwhile.push({ line: row.line, id: row.id, title: piece.label });
        else report.notFound.push({ line: row.line, id: row.id });
        continue;
      }
    }
    report.changed.push({ line: row.line, id: row.id, title: piece.label, changes: plan.shownChanges });
  }
  return report;
}
