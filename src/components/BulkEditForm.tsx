"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { BulkEditList, BulkEditState } from "@/lib/actions/bulkEdit";
import type { BulkEditReport } from "@/lib/bulkEdit";
import { Button } from "@/components/ui/Button";
import { MAX_TEXT_BYTES, readFileText, RowList } from "@/components/ReadingImportForm";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function ReportView({
  mode,
  list,
  report,
}: {
  mode: "preview" | "apply";
  list: BulkEditList;
  report: BulkEditReport;
}) {
  const n = report.changed.length;
  const thing = list === "decor" ? ["picture", "pictures"] : list === "copies" ? ["copy", "copies"] : ["book", "books"];
  const fieldCount = report.changed.reduce((sum, book) => sum + book.changes.length, 0);
  const heading =
    mode === "apply"
      ? `Updated ${plural(n, thing[0], thing[1])}`
      : `Preview: ${plural(n, thing[0], thing[1])} would change`;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{heading}</h2>
      <p className="text-sm text-foreground-muted">
        {plural(fieldCount, "field", "fields")} in all. {plural(report.unchanged, "row", "rows")} already as{" "}
        {list === "decor" ? "the picture has it" : list === "copies" ? "the copy has it" : "the book has it"}, {plural(report.blankCells, "blank cell", "blank cells")} left as they were,{" "}
        {plural(report.refused.length, "locked cell", "locked cells")} refused,{" "}
        {plural(report.errors.length, "cell", "cells")} with a problem, {report.notFound.length} not found.
        {mode === "preview" && " Nothing has been saved yet."}
      </p>
      <p className="text-sm text-foreground-muted">
        Columns read: {report.editableColumns.join(", ")}.
        {report.ignoredColumns.length > 0 && ` Columns not used: ${report.ignoredColumns.join(", ")}.`}
      </p>
      <RowList title="Problems, those cells were skipped" count={report.errors.length} open>
        {report.errors.map((e, i) => (
          <li key={`${e.line}-${e.column}-${i}`}>
            Line {e.line}, {e.title}, {e.column}: {e.message}
          </li>
        ))}
      </RowList>
      <RowList title="Locked columns, those changes were refused" count={report.refused.length} open>
        {report.refused.map((r, i) => (
          <li key={`${r.line}-${r.column}-${i}`}>
            Line {r.line}, {r.title}, {r.column}: {r.message}
          </li>
        ))}
      </RowList>
      <RowList title={`No ${thing[0]} has this id, nothing changed`} count={report.notFound.length + report.noId.length} open>
        {report.noId.map((line) => (
          <li key={`noid-${line}`}>Line {line}: no id</li>
        ))}
        {report.notFound.map((r) => (
          <li key={r.line}>
            Line {r.line}: {r.id}. Ids can&apos;t be changed: keep each row&apos;s id as it was downloaded.
          </li>
        ))}
      </RowList>
      <RowList title={mode === "apply" ? "Updated" : "Would change"} count={n} open={n <= 50}>
        {report.changed.map((book) => (
          <li key={book.line}>
            {list === "decor" ? (
              <span className="font-medium">{book.title}</span>
            ) : (
              <Link href={list === "copies" && book.bookId ? `/books/${book.bookId}/edit` : `/books/${book.id}`} className="text-link underline">
                {book.title}
              </Link>
            )}{" "}
            <span className="text-foreground-muted">(line {book.line})</span>
            <ul className="mt-1 list-none space-y-0.5 pl-2">
              {book.changes.map((c, i) => (
                <li key={i}>
                  <span className="font-medium">{c.label}:</span> {c.before} → {c.after}
                  {c.note && <span className="text-foreground-muted"> {c.note}</span>}
                </li>
              ))}
            </ul>
          </li>
        ))}
      </RowList>
      <RowList title="Changed by someone else meanwhile, left as they are" count={report.changedMeanwhile.length} open>
        {report.changedMeanwhile.map((r) => (
          <li key={r.line}>
            Line {r.line}: {r.title}. Download the list again to see what it has now.
          </li>
        ))}
      </RowList>
      <RowList title="Repeated in this file, skipped" count={report.repeated.length}>
        {report.repeated.map((r) => (
          <li key={r.line}>
            Line {r.line}: same id as line {r.firstLine}
          </li>
        ))}
      </RowList>
    </section>
  );
}

// Choose or paste the edited Catalog, Copies or Decor download. Preview shows every change and
// every refused cell; Apply is offered once the same text has been previewed.
export function BulkEditForm({
  action,
}: {
  action: (state: BulkEditState, formData: FormData) => Promise<BulkEditState>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [list, setList] = useState<BulkEditList>("catalog");
  // The list and text the last Preview ran on, so Apply is only offered for
  // the file whose changes are on the screen.
  const [previewed, setPreviewed] = useState<string | null>(null);
  const tooBig = new TextEncoder().encode(text).length > MAX_TEXT_BYTES;

  async function onFile(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file) return;
    setFileError(null);
    try {
      setText(await readFileText(file));
    } catch {
      setFileError("That file couldn't be read. Try saving it as CSV and choosing it again.");
    }
  }

  const canApply =
    !isPending &&
    !tooBig &&
    state.mode === "preview" &&
    previewed === `${list}\n${text}` &&
    (state.report?.changed.length ?? 0) > 0;

  return (
    <>
      <form action={formAction} className="space-y-4">
        <div>
          <label htmlFor="bulk-edit-list" className="block text-sm font-medium text-foreground">
            Which list
          </label>
          <select
            id="bulk-edit-list"
            name="list"
            value={list}
            onChange={(event) => {
              const value = event.target.value;
              setList(value === "decor" || value === "copies" ? value : "catalog");
            }}
            className={fieldClass}
          >
            <option value="catalog">Catalog (books)</option>
            <option value="copies">Copies (each print copy)</option>
            <option value="decor">Decor (your pictures)</option>
          </select>
        </div>
        <div>
          <label htmlFor="bulk-edit-file" className="block text-sm font-medium text-foreground">
            Choose the edited file
          </label>
          <input
            id="bulk-edit-file"
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={onFile}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="bulk-edit-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="bulk-edit-text"
            name="text"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="bulk-edit-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={
              list === "decor"
                ? "id,size,goes_with_series\nclx456def,small,Skyward"
                : list === "copies"
                  ? "id,format,edition,publisher\nclx789ghi,Hardcover,FairyLoot,Tor"
                  : "id,title,rating,category\nclx123abc,The Fifth Season,4.5,Fantasy"
            }
          />
          <p id="bulk-edit-text-hint" className={hintClass}>
            The first row names the columns. It needs id and at least one column to change; any other
            column can be left out.
          </p>
        </div>
        {(fileError || tooBig || state.error) && (
          <p role="alert" className="text-sm text-danger">
            {fileError ??
              (tooBig ? "That's more than about 1 MB of text. Split it into smaller batches." : state.error)}
          </p>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button
            type="submit"
            name="mode"
            value="preview"
            variant="secondary"
            disabled={isPending || tooBig}
            onClick={() => setPreviewed(`${list}\n${text}`)}
          >
            {isPending ? "Checking..." : "Preview"}
          </Button>
          <Button type="submit" name="mode" value="apply" disabled={!canApply}>
            {isPending ? "Working..." : "Apply these changes"}
          </Button>
          {!canApply && !isPending && (
            <span className="text-xs text-foreground-muted">Apply is offered after a Preview that finds changes.</span>
          )}
        </div>
      </form>
      {state.report && state.mode && state.list && (
        <ReportView mode={state.mode} list={state.list} report={state.report} />
      )}
    </>
  );
}
