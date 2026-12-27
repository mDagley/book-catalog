"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { TagImportState } from "@/lib/actions/tags";
import type { TagImportReport } from "@/lib/tagImport";
import { Button } from "@/components/ui/Button";
import { MAX_TEXT_BYTES, readFileText, RowList } from "@/components/ReadingImportForm";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

// Mirrors TAG_IMPORT_LIST_LABELS, kept here so this client form doesn't pull
// in the database code.
const LIST_OPTIONS = [
  { value: "catalog", label: "Catalog" },
  { value: "tbr", label: "TBR (not owned yet)" },
  { value: "reading", label: "Reading tracker" },
] as const;

function bookHref(list: string, id: string): string | null {
  if (list === "catalog") return `/books/${id}`;
  if (list === "reading") return `/reading/${id}`;
  return null;
}

function ReportView({
  mode,
  list,
  report,
}: {
  mode: "preview" | "apply";
  list: string;
  report: TagImportReport;
}) {
  const n = report.changed.length;
  const heading =
    mode === "apply"
      ? `Updated ${n} ${n === 1 ? "book" : "books"}`
      : `Preview: ${n} ${n === 1 ? "book" : "books"} would change`;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{heading}</h2>
      <p className="text-sm text-foreground-muted">
        {report.unchanged} already as given or left as they were, {report.notFound.length} not found,{" "}
        {report.errors.length} with a problem, {report.repeated.length} repeated.
        {mode === "preview" && " Nothing has been saved yet."}
      </p>
      {report.ignoredColumns.length > 0 && (
        <p className="text-sm text-foreground-muted">Columns not used: {report.ignoredColumns.join(", ")}.</p>
      )}
      <RowList title="Problems to fix" count={report.errors.length} open>
        {report.errors.map((e) => (
          <li key={e.line}>
            Line {e.line}
            {e.id ? ` (${e.id})` : ""}: {e.error}
          </li>
        ))}
      </RowList>
      <RowList title="Not found in this list, nothing changed" count={report.notFound.length} open>
        {report.notFound.map((r) => (
          <li key={r.line}>
            Line {r.line}: {r.id}
          </li>
        ))}
      </RowList>
      <RowList title={mode === "apply" ? "Updated" : "Would change"} count={n}>
        {report.changed.map((c) => {
          const href = bookHref(list, c.id);
          return (
            <li key={c.line}>
              {href ? (
                <Link href={href} className="text-link underline">
                  {c.title}
                </Link>
              ) : (
                c.title
              )}
              : {[c.genre ?? "no genre", c.themes.length > 0 ? c.themes.join(", ") : "no themes"].join(" · ")}
            </li>
          );
        })}
      </RowList>
      <RowList title="Changed by someone else while importing, left as they are" count={report.changedMeanwhile.length} open>
        {report.changedMeanwhile.map((r) => (
          <li key={r.line}>
            Line {r.line}: {r.id}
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

// Paste or upload many books' genres and themes at once. Preview runs every
// check and saves nothing; Apply saves what passed.
export function TagImportForm({
  action,
}: {
  action: (state: TagImportState, formData: FormData) => Promise<TagImportState>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  // Controlled, so both choices survive the form reset after Preview and
  // Apply runs with the same list and setting the preview showed.
  const [onlyEmpty, setOnlyEmpty] = useState(true);
  const [list, setList] = useState<string>("catalog");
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

  return (
    <>
      <form action={formAction} className="space-y-4">
        <div>
          <label htmlFor="tag-import-list" className="block text-sm font-medium text-foreground">
            Which list the rows are from
          </label>
          <select
            id="tag-import-list"
            name="list"
            value={list}
            onChange={(event) => setList(event.target.value)}
            className={fieldClass}
          >
            {LIST_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="tag-import-file" className="block text-sm font-medium text-foreground">
            Choose a file
          </label>
          <input
            id="tag-import-file"
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={onFile}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="tag-import-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="tag-import-text"
            name="text"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="tag-import-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={"id,title,genre,themes\nclx123abc,The Fifth Season,Fantasy,found family; climate"}
          />
          <p id="tag-import-text-hint" className={hintClass}>
            The first row names the columns: id, and genre, themes or both. Other columns, like title,
            are ignored.
          </p>
        </div>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            name="onlyEmpty"
            value="1"
            checked={onlyEmpty}
            onChange={(event) => setOnlyEmpty(event.target.checked)}
            className="accent-accent"
          />
          Only fill blanks: leave a genre or themes a book already has
        </label>
        {(fileError || tooBig || state.error) && (
          <p role="alert" className="text-sm text-danger">
            {fileError ??
              (tooBig
                ? "That's more than about 1 MB of text. Split it into smaller batches."
                : state.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" name="mode" value="preview" variant="secondary" disabled={isPending || tooBig}>
            {isPending ? "Checking..." : "Preview"}
          </Button>
          <Button type="submit" name="mode" value="apply" disabled={isPending || tooBig}>
            {isPending ? "Working..." : "Apply"}
          </Button>
        </div>
      </form>
      {state.report && state.mode && state.list && (
        <ReportView mode={state.mode} list={state.list} report={state.report} />
      )}
    </>
  );
}
