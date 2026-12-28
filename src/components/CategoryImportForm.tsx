"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import type { CategoryImportState } from "@/lib/actions/categories";
import type { CategoryImportReport } from "@/lib/categoryImport";
import { Button } from "@/components/ui/Button";
import { MAX_TEXT_BYTES, readFileText, RowList } from "@/components/ReadingImportForm";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

function choiceLabel(choice: string): string {
  if (choice === "auto") return "from its genre and themes";
  if (choice === "none") return "no category";
  return choice;
}

function ReportView({ mode, report }: { mode: "preview" | "apply"; report: CategoryImportReport }) {
  const n = report.changed.length;
  const heading =
    mode === "apply"
      ? `Updated ${n} ${n === 1 ? "book" : "books"}`
      : `Preview: ${n} ${n === 1 ? "book" : "books"} would change`;
  return (
    <section aria-live="polite" className="mt-6 space-y-3">
      <h3 className="section-title text-lg text-foreground-strong">{heading}</h3>
      <p className="text-sm text-foreground-muted">
        {report.unchanged} already as given, {report.blank} left blank, {report.notFound.length} not found,{" "}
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
      <RowList title="Not found in the catalog, nothing changed" count={report.notFound.length} open>
        {report.notFound.map((r) => (
          <li key={r.line}>
            Line {r.line}: {r.id}
          </li>
        ))}
      </RowList>
      <RowList title={mode === "apply" ? "Updated" : "Would change"} count={n}>
        {report.changed.map((c) => (
          <li key={c.line}>
            <Link href={`/books/${c.id}`} className="text-link underline">
              {c.title}
            </Link>
            : {choiceLabel(c.choice)}
          </li>
        ))}
      </RowList>
      <RowList title="Changed by someone else while uploading, left as they are" count={report.changedMeanwhile.length} open>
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

// Paste or upload many books' categories at once. Preview runs every check
// and saves nothing; Apply saves what passed.
export function CategoryImportForm({
  action,
}: {
  action: (state: CategoryImportState, formData: FormData) => Promise<CategoryImportState>;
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
          <label htmlFor="category-import-file" className="block text-sm font-medium text-foreground">
            Choose a file
          </label>
          <input
            id="category-import-file"
            type="file"
            accept=".csv,.tsv,.txt,text/csv"
            onChange={onFile}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor="category-import-text" className="block text-sm font-medium text-foreground">
            Or paste the rows
          </label>
          <textarea
            id="category-import-text"
            name="text"
            rows={8}
            value={text}
            onChange={(event) => setText(event.target.value)}
            aria-describedby="category-import-text-hint"
            className={`${fieldClass} font-mono text-xs`}
            placeholder={"id,title,category\nclx123abc,The Fifth Season,Fantasy"}
          />
          <p id="category-import-text-hint" className={hintClass}>
            The first row names the columns: id and category. Other columns, like title, are ignored.
            Write a category as listed above, auto to go back to the book&apos;s genre, or none.
          </p>
        </div>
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
    </>
  );
}
