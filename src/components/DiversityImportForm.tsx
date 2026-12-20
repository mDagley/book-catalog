"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { DiversityImportState } from "@/lib/actions/readingDiversity";
import type { DiversityImportReport, DiversityRowSummary } from "@/lib/diversityImport";
import { Button } from "@/components/ui/Button";
import { MAX_TEXT_BYTES, readFileText, RowList } from "@/components/ReadingImportForm";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

function rowLabel(row: DiversityRowSummary): string {
  return `${row.title}${row.author ? ` by ${row.author}` : ""} (line ${row.line})`;
}

function ReportView({ mode, report }: { mode: "preview" | "apply"; report: DiversityImportReport }) {
  const n = report.filled.length;
  const heading =
    mode === "apply"
      ? `Filled in ${n} ${n === 1 ? "book" : "books"}`
      : `Preview: ${n} ${n === 1 ? "book" : "books"} would be filled in`;
  const notRead = report.filled.filter((r) => r.notRead);
  const datesChanged = report.filled.filter((r) => r.dateChanged).length;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{heading}</h2>
      <p className="text-sm text-foreground-muted">
        {report.authorsSaved.length} {report.authorsSaved.length === 1 ? "author" : "authors"}
        {mode === "apply" ? " saved" : " would be saved"}, {datesChanged} finished{" "}
        {datesChanged === 1 ? "date" : "dates"} {mode === "apply" ? "changed" : "would change"}.{" "}
        {report.notInTracker.length} not in the tracker, {report.unclear.length} unclear,{" "}
        {report.errors.length} with a problem.
        {mode === "preview" && " Nothing has been saved yet."}
        {mode === "apply" && n > 0 && (
          <>
            {" "}
            <Link href="/reading/stats" className="text-link underline">
              See the diversity stats
            </Link>
            .
          </>
        )}
      </p>
      {report.ignoredColumns.length > 0 && (
        <p className="text-sm text-foreground-muted">Columns not used: {report.ignoredColumns.join(", ")}.</p>
      )}
      <RowList title="Problems to fix" count={report.errors.length} open>
        {report.errors.map((e) => (
          <li key={e.line}>
            Line {e.line}
            {e.title ? ` (${e.title})` : ""}: {e.error}
          </li>
        ))}
      </RowList>
      <RowList title="Unclear, nothing changed" count={report.unclear.length} open>
        {report.unclear.map((u) => (
          <li key={u.line}>
            {rowLabel(u)}: {u.reason}. Might be{" "}
            <Link href={`/reading/${u.match.id}`} className="text-link underline">
              {u.match.title}
            </Link>
            {u.match.author ? ` by ${u.match.author}` : ""}.
          </li>
        ))}
      </RowList>
      <RowList title="Not in your reading tracker, nothing changed" count={report.notInTracker.length} open>
        {report.notInTracker.map((r) => (
          <li key={r.line}>{rowLabel(r)}</li>
        ))}
      </RowList>
      <RowList title="Notes" count={report.warnings.length} open>
        {report.warnings.map((w, i) => (
          <li key={`${w.line}-${i}`}>
            {w.title} (line {w.line}): {w.warning}
          </li>
        ))}
      </RowList>
      <RowList title="Not marked Read, so the stats leave them out" count={notRead.length} open>
        {notRead.map((r) => (
          <li key={r.line}>
            <Link href={`/reading/${r.entry.id}`} className="text-link underline">
              {r.entry.title}
            </Link>{" "}
            (line {r.line})
          </li>
        ))}
      </RowList>
      <RowList title={mode === "apply" ? "Filled in" : "Would be filled in"} count={n}>
        {report.filled.map((r) => (
          <li key={r.line}>
            {rowLabel(r)}:{" "}
            <Link href={`/reading/${r.entry.id}`} className="text-link underline">
              {r.entry.title}
            </Link>
            {r.dateChanged && ", finished date changed"}
          </li>
        ))}
      </RowList>
      <RowList title="Repeated in this file, skipped" count={report.repeated.length}>
        {report.repeated.map((r) => (
          <li key={r.line}>
            {rowLabel(r)}: same book as line {r.firstLine}
          </li>
        ))}
      </RowList>
    </section>
  );
}

// Paste or upload many books' diversity details at once. Preview runs every
// check and saves nothing; Apply saves what passed.
export function DiversityImportForm({
  action,
}: {
  action: (state: DiversityImportState, formData: FormData) => Promise<DiversityImportState>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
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
          <label htmlFor="diversity-import-file" className="block text-sm font-medium text-foreground">
            Choose a file
          </label>
          <input
            id="diversity-import-file"
            type="file"
            accept=".csv,.tsv,.txt,.json,text/csv,application/json"
            onChange={onFile}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="diversity-import-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="diversity-import-text"
            name="text"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="diversity-import-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={
              "title,author,finishedOn,format,setting,translatedFrom,leadPoc,leadLgbtq,leadDisability,authorCountry,authorGender,authorPoc\nThe Friend Zone,Abby Jimenez,2026-05-02,novel,USA,,no,no,no,USA,woman,yes"
            }
          />
          <p id="diversity-import-text-hint" className={hintClass}>
            The first row names the columns. Only title is required; columns you leave out stay as
            they are.
          </p>
        </div>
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
      {state.report && state.mode && <ReportView mode={state.mode} report={state.report} />}
    </>
  );
}
