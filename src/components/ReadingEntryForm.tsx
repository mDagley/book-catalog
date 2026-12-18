"use client";

import { useActionState } from "react";
import type { ReadingEntryFormState } from "@/lib/actions/readingTracker";
import type { ReadingEntryInput } from "@/lib/readingTracker";
import {
  READING_FIELD_HINTS,
  READING_SOURCE_OPTIONS,
  READING_STATUS_OPTIONS,
} from "@/lib/readingTrackerFields";
import { RATING_OPTIONS } from "@/components/ReadingProgressFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

type FieldName = keyof typeof READING_FIELD_HINTS;

function Field({
  name,
  label,
  children,
}: {
  name: FieldName;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={`reading-${name}`} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      <p id={`reading-${name}-hint`} className={hintClass}>
        {READING_FIELD_HINTS[name]}
      </p>
    </div>
  );
}

function inputProps(name: FieldName) {
  return {
    id: `reading-${name}`,
    name,
    "aria-describedby": `reading-${name}-hint`,
    className: fieldClass,
  };
}

// The add and edit form for a reading tracker entry.
export function ReadingEntryForm({
  action,
  defaults,
  submitLabel,
}: {
  action: (state: ReadingEntryFormState, formData: FormData) => Promise<ReadingEntryFormState>;
  defaults: ReadingEntryInput;
  submitLabel: string;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const values = state.values ?? defaults;

  return (
    <form key={JSON.stringify(values)} action={formAction} className="space-y-4">
      <Field name="title" label="Title">
        <input {...inputProps("title")} required defaultValue={values.title} />
      </Field>
      <Field name="author" label="Author">
        <input {...inputProps("author")} defaultValue={values.author} />
      </Field>
      <Field name="status" label="Status">
        <select {...inputProps("status")} defaultValue={values.status}>
          {READING_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="rating" label="Rating">
        <select {...inputProps("rating")} defaultValue={values.rating}>
          <option value="">Unrated</option>
          {RATING_OPTIONS.map((n) => (
            <option key={n} value={String(n)}>
              {n} {n === 1 ? "star" : "stars"}
            </option>
          ))}
        </select>
      </Field>
      <Field name="source" label="Source">
        <select {...inputProps("source")} defaultValue={values.source}>
          <option value="">Not set</option>
          {READING_SOURCE_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="finishedOn" label="Finished on">
        <input {...inputProps("finishedOn")} type="date" defaultValue={values.finishedOn} />
      </Field>
      <Field name="notes" label="Notes">
        <textarea {...inputProps("notes")} rows={2} defaultValue={values.notes} />
      </Field>

      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Saving..." : submitLabel}
      </Button>
    </form>
  );
}
