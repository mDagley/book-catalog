"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { IsbnImportState } from "@/lib/actions/coverBackfill";
import type { IsbnImportReport } from "@/lib/isbnImport";
import { Button } from "@/components/ui/Button";
import { MAX_TEXT_BYTES, readFileText, RowList } from "@/components/ReadingImportForm";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

function ReportView({ mode, report }: { mode: "preview" | "apply"; report: IsbnImportReport }) {
  const n = report.changed.length;
  const heading =
    mode === "apply"
      ? `Saved ${n} ${n === 1 ? "ISBN" : "ISBNs"}`
      : `Preview: ${n} ${n === 1 ? "ISBN" : "ISBNs"} would be saved`;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h2 className="section-title text-xl text-foreground-strong">{heading}</h2>
      <p className="text-sm text-foreground-muted">
        {report.unchanged} blank or left as they were, {report.notFound.length} not found,{" "}
        {report.errors.length} with a problem, {report.repeated.length} repeated.
        {mode === "preview" && " Nothing has been saved yet."}
        {mode === "apply" && n > 0 && " The cover lookup fetches their covers, 25 books every 30 minutes."}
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
      <RowList title={mode === "apply" ? "Saved" : "Would be saved"} count={n}>
        {report.changed.map((c) => (
          <li key={c.line}>
            {c.title}: {c.isbn}
            {c.before ? ` (was ${c.before})` : ""}
          </li>
        ))}
      </RowList>
      <RowList title="Changed by someone else while saving, left as they are" count={report.changedMeanwhile.length} open>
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

// Paste or upload many ISBNs at once. Preview runs every check and saves
// nothing; Apply saves what passed.
//
// The Copy ISBNs page (/isbns, issue #137) uses it for corrections: rows
// are always print copies (fixedList), "Only fill blanks" starts unticked
// so a wrong ISBN can be replaced, and the back link goes to that page.
export function IsbnImportForm({
  action,
  fixedList,
  defaultOnlyEmpty = true,
  back = { href: "/covers", label: "Back to missing covers" },
}: {
  action: (state: IsbnImportState, formData: FormData) => Promise<IsbnImportState>;
  fixedList?: "catalog";
  defaultOnlyEmpty?: boolean;
  back?: { href: string; label: string };
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const [text, setText] = useState("");
  const [fileError, setFileError] = useState<string | null>(null);
  const [onlyEmpty, setOnlyEmpty] = useState(defaultOnlyEmpty);
  const [list, setList] = useState("catalog");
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
        {fixedList ? (
          <input type="hidden" name="list" value={fixedList} />
        ) : (
          <div>
            <label htmlFor="isbn-import-list" className="block text-sm font-medium text-foreground">
              Which list the rows are from
            </label>
            <select
              id="isbn-import-list"
              name="list"
              value={list}
              onChange={(event) => setList(event.target.value)}
              className={fieldClass}
            >
              <option value="catalog">Catalog</option>
              <option value="tbr">To-buy list</option>
            </select>
          </div>
        )}
        <div>
          <label htmlFor="isbn-import-file" className="block text-sm font-medium text-foreground">
            Choose a file
          </label>
          <input id="isbn-import-file" type="file" accept=".csv,.tsv,.txt,text/csv" onChange={onFile} className={fieldClass} />
        </div>
        <div>
          <label htmlFor="isbn-import-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="isbn-import-text"
            name="text"
            rows={10}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="isbn-import-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={"id,title,isbn\nclx123abc,The Fifth Season,9780316229296"}
          />
          <p id="isbn-import-text-hint" className={hintClass}>
            The first row names the columns: id and isbn. Other columns, like title, are ignored.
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
          Only fill blanks: leave an ISBN a copy already has
        </label>
        {(fileError || tooBig || state.error) && (
          <p role="alert" className="text-sm text-danger">
            {fileError ??
              (tooBig ? "That's more than about 1 MB of text. Split it into smaller batches." : state.error)}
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
      <p className="mt-6 text-sm text-foreground-muted">
        <Link href={back.href} className="text-link underline">
          {back.label}
        </Link>
      </p>
    </>
  );
}
