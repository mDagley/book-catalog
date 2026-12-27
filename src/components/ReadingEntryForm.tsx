"use client";

import { useActionState, useState } from "react";
import type { ReadingEntryFormState } from "@/lib/actions/readingTracker";
import type { ReadingEntryInput } from "@/lib/readingTracker";
import {
  READING_FIELD_HINTS,
  READING_SOURCE_OPTIONS,
  READING_RATING_VALUES,
  READING_STATUS_OPTIONS,
  readingRatingLabel,
  readingStatusTakesRating,
} from "@/lib/readingTrackerFields";
import { Button } from "@/components/ui/Button";
import { BookTagFields } from "@/components/BookTagFields";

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

// Status, then Rating. A To Read book has no rating, so the rating field is
// hidden while To Read is chosen (and saving drops any rating sent with it).
// Lives inside the keyed form, so a failed save starts it from the values
// sent back. The rating chosen is kept in state, so switching to To Read and
// back doesn't lose it.
function StatusAndRating({ status, rating }: { status: string; rating: string }) {
  const [current, setCurrent] = useState(status);
  const [chosenRating, setChosenRating] = useState(rating);
  return (
    <>
      <Field name="status" label="Status">
        <select
          {...inputProps("status")}
          defaultValue={status}
          onChange={(e) => setCurrent(e.target.value)}
        >
          {READING_STATUS_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      {readingStatusTakesRating(current) && (
        <Field name="rating" label="Rating">
          <select
            {...inputProps("rating")}
            value={chosenRating}
            onChange={(e) => setChosenRating(e.target.value)}
          >
            <option value="">Unrated</option>
            {READING_RATING_VALUES.map((n) => (
              <option key={n} value={String(n)}>
                {readingRatingLabel(n)}
              </option>
            ))}
          </select>
        </Field>
      )}
    </>
  );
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
      <StatusAndRating status={values.status} rating={values.rating} />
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
      <BookTagFields idPrefix="reading-" defaultGenre={values.genre} defaultThemes={values.themes} />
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
