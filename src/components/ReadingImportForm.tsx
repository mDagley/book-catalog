"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { ReadingImportState } from "@/lib/actions/readingTracker";
import type { ImportMatch, ImportReport, ImportRowSummary } from "@/lib/readingImport";
import { READING_STATUS_LABELS } from "@/lib/readingTrackerFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

// Server actions take requests up to 1 MB (Next's default), so a bigger
// file is turned away here with a clear message instead of a failed request.
export const MAX_TEXT_BYTES = 950_000;

// A file as text: UTF-8 when it is valid UTF-8, otherwise Windows-1252
// (Latin-1), which is what older spreadsheet exports use, so accented
// names arrive intact either way.
export async function readFileText(file: File): Promise<string> {
  const bytes = await file.arrayBuffer();
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

function rowLabel(row: ImportRowSummary): string {
  const by = row.author ? ` by ${row.author}` : "";
  return `${row.title}${by} (${READING_STATUS_LABELS[row.status] ?? row.status}, line ${row.line})`;
}

function matchLabel(match: ImportMatch["match"]): string {
  return match.author ? `${match.title} by ${match.author}` : match.title;
}

export function RowList({
  title,
  count,
  open,
  children,
}: {
  title: string;
  count: number;
  open?: boolean;
  children: React.ReactNode;
}) {
  if (count === 0) return null;
  return (
    <details open={open} className="rounded-2xl border-2 border-perforation bg-surface p-3">
      <summary className="cursor-pointer font-medium text-foreground">
        {title} ({count})
      </summary>
      <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">{children}</ul>
    </details>
  );
}

function ImportReportView({ mode, report }: { mode: "preview" | "import"; report: ImportReport }) {
  const skipped = report.inTracker.length + report.repeated.length;
  const linked = report.added.filter((row) => row.book).length;
  const heading =
    mode === "import"
      ? `Imported ${report.added.length} ${report.added.length === 1 ? "book" : "books"}`
      : `Preview: ${report.added.length} ${report.added.length === 1 ? "book" : "books"} would be added`;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{heading}</h2>
      <p className="text-sm text-foreground-muted">
        {linked > 0 && `${linked} of them ${linked === 1 ? "is a book" : "are books"} in your catalog and ${mode === "import" ? (linked === 1 ? "was" : "were") : "would be"} linked to ${linked === 1 ? "it" : "them"}. `}
        {skipped} skipped as already there, {report.unclear.length} skipped as unclear,{" "}
        {report.errors.length} with a problem.
        {mode === "preview" && " Nothing has been saved yet."}
        {mode === "import" && report.added.length > 0 && (
          <>
            {" "}
            <Link href="/reading" className="text-link underline">
              See your reading tracker
            </Link>
            .
          </>
        )}
      </p>
      {report.ignoredColumns.length > 0 && (
        <p className="text-sm text-foreground-muted">
          Columns not used: {report.ignoredColumns.join(", ")}.
        </p>
      )}
      <RowList title="Problems to fix" count={report.errors.length} open>
        {report.errors.map((e) => (
          <li key={e.line}>
            Line {e.line}
            {e.title ? ` (${e.title})` : ""}: {e.error}
          </li>
        ))}
      </RowList>
      <RowList title="Unclear, skipped for you to check" count={report.unclear.length} open>
        {report.unclear.map((u) => (
          <li key={u.row.line}>
            {rowLabel(u.row)}: {u.reason}. Might be {matchLabel(u.match)}
            {u.where === "catalog" && " in your catalog"}
            {u.where === "tracker" && " in your reading tracker"}
            {u.where === "file" && `, ${u.match.id}`}.
          </li>
        ))}
      </RowList>
      <RowList title={mode === "import" ? "Added" : "Would be added"} count={report.added.length}>
        {report.added.map((row) => (
          <li key={row.line}>
            {rowLabel(row)}
            {row.book && (
              <>
                , linked to your catalog book{" "}
                <Link href={`/books/${row.book.id}`} className="text-link underline">
                  {matchLabel(row.book)}
                </Link>
              </>
            )}
          </li>
        ))}
      </RowList>
      <RowList title="Already in your reading tracker" count={report.inTracker.length}>
        {report.inTracker.map((m) => (
          <li key={m.row.line}>
            {rowLabel(m.row)}: <Link href={`/reading/${m.match.id}`} className="text-link underline">{matchLabel(m.match)}</Link>
          </li>
        ))}
      </RowList>
      <RowList title="Repeated in this file" count={report.repeated.length}>
        {report.repeated.map((m) => (
          <li key={m.row.line}>
            {rowLabel(m.row)}: same as {m.match.id}
          </li>
        ))}
      </RowList>
    </section>
  );
}

// Paste or upload many books at once. Preview runs every check and saves
// nothing; Import saves the books that passed.
export function ReadingImportForm({
  action,
}: {
  action: (state: ReadingImportState, formData: FormData) => Promise<ReadingImportState>;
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
          <label htmlFor="reading-import-file" className="block text-sm font-medium text-foreground">
            Choose a file
          </label>
          <input
            id="reading-import-file"
            type="file"
            accept=".csv,.tsv,.txt,.json,text/csv,application/json"
            onChange={onFile}
            aria-describedby="reading-import-file-hint"
            className={fieldClass}
          />
          <p id="reading-import-file-hint" className={hintClass}>
            A CSV or JSON file. Its contents appear in the box below, where you can check or edit
            them.
          </p>
        </div>
        <div>
          <label htmlFor="reading-import-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="reading-import-text"
            name="text"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="reading-import-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={"title,author,status,rating,source,finishedOn,notes\nThe Friend Zone,Abby Jimenez,Read,4.5,,2024-05-02,"}
          />
          <p id="reading-import-text-hint" className={hintClass}>
            The first row names the columns. Only title is required.
          </p>
        </div>

        {(fileError || tooBig || state.error) && (
          <p role="alert" className="text-sm text-danger">
            {fileError ??
              (tooBig
                ? "That's more than about 1 MB of text. Split it into smaller batches and import them one at a time."
                : state.error)}
          </p>
        )}
        <div className="flex flex-wrap gap-3">
          <Button type="submit" name="mode" value="preview" variant="secondary" disabled={isPending || tooBig}>
            {isPending ? "Checking..." : "Preview"}
          </Button>
          <Button type="submit" name="mode" value="import" disabled={isPending || tooBig}>
            {isPending ? "Working..." : "Import"}
          </Button>
        </div>
      </form>
      {state.report && state.mode && <ImportReportView mode={state.mode} report={state.report} />}
    </>
  );
}
