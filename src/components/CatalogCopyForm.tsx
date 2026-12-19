"use client";

import Link from "next/link";
import { useActionState } from "react";
import type { CatalogCopyState } from "@/lib/actions/readingTracker";
import type { CatalogCopyBook, CatalogCopyReport } from "@/lib/readingCatalogCopy";
import { READ_STATUS_LABELS } from "@/components/ReadingProgressFields";
import { readingRatingLabel } from "@/lib/readingTrackerFields";
import { Button } from "@/components/ui/Button";

function statusLabel(status: CatalogCopyBook["status"]): string {
  return status ? (READ_STATUS_LABELS[status] ?? status) : "No status";
}

function BookLink({ book }: { book: Pick<CatalogCopyBook, "id" | "title" | "author"> }) {
  return (
    <Link href={`/books/${book.id}`} className="text-link underline">
      {book.author ? `${book.title} by ${book.author}` : book.title}
    </Link>
  );
}

function EntryLink({ entry }: { entry: { id: string; title: string; author: string | null } }) {
  return (
    <Link href={`/reading/${entry.id}`} className="text-link underline">
      {entry.author ? `${entry.title} by ${entry.author}` : entry.title}
    </Link>
  );
}

function List({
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

function CopyReportView({ mode, report }: { mode: "preview" | "copy"; report: CatalogCopyReport }) {
  const n = report.added.length;
  const heading =
    mode === "copy"
      ? `Copied ${n} ${n === 1 ? "book" : "books"} into your reading tracker`
      : `Preview: ${n} ${n === 1 ? "book" : "books"} would be copied`;
  return (
    <section aria-live="polite" className="mt-4 space-y-3">
      <h3 className="section-title text-lg text-foreground-strong">{heading}</h3>
      <p className="text-sm text-foreground-muted">
        {report.inTracker.length} already in your tracker, {report.twins.length} left out because
        another record of the same book was copied, {report.unclear.length} left for you to check.{" "}
        {report.conflicts.length}{" "}
        {report.conflicts.length === 1 ? "pair" : "pairs"} of catalog records may be the same book
        saved with different statuses.
        {mode === "preview" && " Nothing has been saved yet."}
        {mode === "copy" && n > 0 && (
          <>
            {" "}
            <Link href="/reading" className="text-link underline">
              See your reading tracker
            </Link>
            .
          </>
        )}
      </p>
      <List title="Unclear, left for you to check" count={report.unclear.length} open>
        {report.unclear.map((u) => (
          <li key={u.book.id}>
            <BookLink book={u.book} /> ({statusLabel(u.book.status)}): {u.reason}. Might be{" "}
            {u.where === "tracker" ? (
              <>
                <EntryLink entry={u.match} /> in your reading tracker.
              </>
            ) : (
              <>
                <BookLink book={u.match} /> in your catalog, which is being copied.
              </>
            )}
          </li>
        ))}
      </List>
      <List
        title="Pairs of catalog records that may be the same book, with different statuses"
        count={report.conflicts.length}
        open
      >
        {report.conflicts.map((c) => (
          <li key={`${c.a.id}-${c.b.id}`}>
            <BookLink book={c.a} /> ({statusLabel(c.a.status)}) and <BookLink book={c.b} /> (
            {statusLabel(c.b.status)})
            {!c.sure && ", maybe the same book (an author is missing or the titles differ a little)"}
          </li>
        ))}
      </List>
      <List title={mode === "copy" ? "Copied" : "Would be copied"} count={n}>
        {report.added.map((item) => (
          <li key={item.id}>
            <BookLink book={item} />: {statusLabel(item.status)}
            {item.rating !== null && `, ${readingRatingLabel(item.rating)}`}
            {item.finishedOn && `, read ${item.finishedOn}`}
          </li>
        ))}
      </List>
      <List title="Already in your reading tracker" count={report.inTracker.length}>
        {report.inTracker.map((m) => (
          <li key={m.book.id}>
            <BookLink book={m.book} />: <EntryLink entry={m.entry} />
          </li>
        ))}
      </List>
      <List title="Left out: another record of the same book was copied" count={report.twins.length}>
        {report.twins.map((t) => (
          <li key={t.book.id}>
            <BookLink book={t.book} /> ({statusLabel(t.book.status)}), same book as{" "}
            <BookLink book={t.copied} /> ({statusLabel(t.copied.status)})
          </li>
        ))}
      </List>
    </section>
  );
}

// Copies read books from the catalog into the reading tracker. Preview
// writes nothing; Copy adds the entries the preview listed.
export function CatalogCopyForm({
  action,
}: {
  action: (state: CatalogCopyState, formData: FormData) => Promise<CatalogCopyState>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  return (
    <>
      <form action={formAction} className="flex flex-wrap gap-3">
        <Button type="submit" name="mode" value="preview" variant="secondary" disabled={isPending}>
          {isPending ? "Checking..." : "Preview the copy"}
        </Button>
        <Button type="submit" name="mode" value="copy" disabled={isPending}>
          {isPending ? "Working..." : "Copy into the tracker"}
        </Button>
      </form>
      {state.error && (
        <p role="alert" className="mt-2 text-sm text-danger">
          {state.error}
        </p>
      )}
      {state.report && state.mode && <CopyReportView mode={state.mode} report={state.report} />}
    </>
  );
}
