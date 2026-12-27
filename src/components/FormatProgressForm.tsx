"use client";

import { useActionState, useState } from "react";
import type { FormatProgressFormState } from "@/lib/actions/readingTracker";
import {
  PROGRESS_FIELD_HINTS,
  PROGRESS_FORMAT_OPTIONS,
  PROGRESS_UNIT_LABELS,
  PROGRESS_UNITS_BY_FORMAT,
  isProgressFormat,
  type ProgressFormatValue,
  type ProgressInput,
} from "@/lib/formatProgressFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

const POSITION_LABELS: Record<string, string> = {
  PAGES: "Page",
  PERCENT: "Percent",
  MINUTES: "Time listened",
};
const TOTAL_LABELS: Record<string, string> = {
  PAGES: "Page count",
  MINUTES: "Length",
};
const POSITION_PLACEHOLDERS: Record<string, string> = {
  PAGES: "120",
  PERCENT: "45",
  MINUTES: "5:30",
};
const TOTAL_PLACEHOLDERS: Record<string, string> = {
  PAGES: "350",
  MINUTES: "11:15",
};

function emptyValues(format: ProgressFormatValue): ProgressInput {
  return { format, unit: PROGRESS_UNITS_BY_FORMAT[format][0], position: "", total: "" };
}

// Lives inside the keyed form, so a failed save starts it from the values
// sent back. Picking another format fills in what that format has saved,
// or starts it empty in that format's usual unit.
function ProgressFields({
  values,
  saved,
}: {
  values: ProgressInput;
  saved: Partial<Record<ProgressFormatValue, ProgressInput>>;
}) {
  const [current, setCurrent] = useState<ProgressInput>(values);
  const format: ProgressFormatValue = isProgressFormat(current.format) ? current.format : "PRINT";
  const units = PROGRESS_UNITS_BY_FORMAT[format];
  const unit = (units as readonly string[]).includes(current.unit) ? current.unit : units[0];
  const set = (patch: Partial<ProgressInput>) => setCurrent((prev) => ({ ...prev, ...patch }));

  return (
    <>
      <div>
        <label htmlFor="progress-format" className="block text-sm font-medium text-foreground">
          Format
        </label>
        <select
          id="progress-format"
          name="format"
          value={format}
          aria-describedby="progress-format-hint"
          className={fieldClass}
          onChange={(e) => {
            const next = e.target.value as ProgressFormatValue;
            setCurrent(saved[next] ?? emptyValues(next));
          }}
        >
          {PROGRESS_FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <p id="progress-format-hint" className={hintClass}>
          {PROGRESS_FIELD_HINTS.format}
        </p>
      </div>

      <fieldset>
        <legend className="block text-sm font-medium text-foreground">Count by</legend>
        <div className="mt-1 flex flex-wrap gap-4">
          {units.map((u) => (
            <label key={u} className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="radio"
                name="unit"
                value={u}
                checked={unit === u}
                onChange={() => set({ unit: u, position: "", total: u === "PERCENT" ? "" : current.total })}
              />
              {PROGRESS_UNIT_LABELS[u]}
            </label>
          ))}
        </div>
        <p className={hintClass}>{PROGRESS_FIELD_HINTS.unit}</p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="progress-position" className="block text-sm font-medium text-foreground">
            {POSITION_LABELS[unit]}
          </label>
          <input
            id="progress-position"
            name="position"
            required
            inputMode={unit === "MINUTES" ? "text" : "decimal"}
            placeholder={POSITION_PLACEHOLDERS[unit]}
            value={current.position}
            onChange={(e) => set({ position: e.target.value })}
            aria-describedby="progress-position-hint"
            className={fieldClass}
          />
          <p id="progress-position-hint" className={hintClass}>
            {PROGRESS_FIELD_HINTS.position}
          </p>
        </div>
        {unit !== "PERCENT" && (
          <div>
            <label htmlFor="progress-total" className="block text-sm font-medium text-foreground">
              {TOTAL_LABELS[unit]}
            </label>
            <input
              id="progress-total"
              name="total"
              inputMode={unit === "MINUTES" ? "text" : "numeric"}
              placeholder={TOTAL_PLACEHOLDERS[unit]}
              value={current.total}
              onChange={(e) => set({ total: e.target.value })}
              aria-describedby="progress-total-hint"
              className={fieldClass}
            />
            <p id="progress-total-hint" className={hintClass}>
              {PROGRESS_FIELD_HINTS.total}
            </p>
          </div>
        )}
      </div>
    </>
  );
}

// The entry page's progress form (issue #111). `saved` holds each format's
// saved progress, so switching formats shows what that format has.
export function FormatProgressForm({
  action,
  defaults,
  saved,
}: {
  action: (state: FormatProgressFormState, formData: FormData) => Promise<FormatProgressFormState>;
  defaults: ProgressInput;
  saved: Partial<Record<ProgressFormatValue, ProgressInput>>;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const values = state.values ?? defaults;
  return (
    <form key={JSON.stringify(values)} action={formAction} className="space-y-4">
      <ProgressFields values={values} saved={saved} />
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={isPending} className="w-full">
        {isPending ? "Saving..." : "Save progress"}
      </Button>
    </form>
  );
}
