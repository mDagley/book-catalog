"use client";

import { useActionState } from "react";
import type { PreorderFormState } from "@/lib/actions/preorders";
import type { PreorderInput } from "@/lib/preorders";
import {
  EDITABLE_STATUSES,
  PREORDER_FIELD_HINTS,
  PREORDER_FORMAT_OPTIONS,
  PREORDER_STATUS_LABELS,
} from "@/lib/preorderFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

type FieldName = keyof typeof PREORDER_FIELD_HINTS;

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
      <label htmlFor={`preorder-${name}`} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      <p id={`preorder-${name}-hint`} className={hintClass}>
        {PREORDER_FIELD_HINTS[name]}
      </p>
    </div>
  );
}

function inputProps(name: FieldName) {
  return {
    id: `preorder-${name}`,
    name,
    "aria-describedby": `preorder-${name}-hint`,
    className: fieldClass,
  };
}

// The add and edit form for a preorder or candidate. `statusLocked` is set
// for a received preorder: its owned copy exists, so its status can't change
// here (see updatePreorder).
export function PreorderForm({
  action,
  defaults,
  submitLabel,
  statusLocked = false,
}: {
  action: (state: PreorderFormState, formData: FormData) => Promise<PreorderFormState>;
  defaults: PreorderInput;
  submitLabel: string;
  statusLocked?: boolean;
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
      <Field name="isbn" label="ISBN">
        <input
          {...inputProps("isbn")}
          defaultValue={values.isbn}
          className={`${fieldClass} font-mono`}
        />
      </Field>
      {statusLocked ? (
        <input type="hidden" name="status" value="ORDERED" />
      ) : (
        <Field name="status" label="Status">
          <select {...inputProps("status")} defaultValue={values.status}>
            {EDITABLE_STATUSES.map((status) => (
              <option key={status} value={status}>
                {PREORDER_STATUS_LABELS[status]}
              </option>
            ))}
          </select>
        </Field>
      )}
      <Field name="store" label="Store">
        <input {...inputProps("store")} defaultValue={values.store} />
      </Field>
      <Field name="orderNumber" label="Order number">
        <input {...inputProps("orderNumber")} defaultValue={values.orderNumber} />
      </Field>
      <Field name="orderDate" label="Order date">
        <input {...inputProps("orderDate")} type="date" defaultValue={values.orderDate} />
      </Field>
      <Field name="priceCents" label="Price paid (total, including shipping)">
        <input
          {...inputProps("priceCents")}
          inputMode="decimal"
          defaultValue={values.priceCents}
        />
      </Field>
      <Field name="format" label="Format">
        <select {...inputProps("format")} defaultValue={values.format}>
          <option value="">Not set yet</option>
          {PREORDER_FORMAT_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field name="releaseDate" label="Release date">
        <input {...inputProps("releaseDate")} type="date" defaultValue={values.releaseDate} />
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

// "Mark received" with room for its error (no format set, already received).
// `title` names the book in the button's accessible name, for lists where
// several "Mark received" buttons share a page.
export function ReceivePreorderButton({
  action,
  title,
}: {
  action: (state: PreorderFormState, formData: FormData) => Promise<PreorderFormState>;
  title?: string;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  return (
    <form action={formAction} className="space-y-2">
      <Button
        type="submit"
        disabled={isPending}
        aria-label={title ? `Mark received: ${title}` : undefined}
      >
        {isPending ? "Saving..." : "Mark received"}
      </Button>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
    </form>
  );
}
