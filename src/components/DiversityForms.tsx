"use client";

import { useActionState } from "react";
import type {
  AuthorProfileFormState,
  EntryDiversityFormState,
} from "@/lib/actions/readingDiversity";
import type { AuthorProfileInput, EntryDiversityInput } from "@/lib/readingDiversity";
import {
  AUTHOR_GENDER_OPTIONS,
  AUTHOR_POC_OPTIONS,
  DIVERSITY_FIELD_HINTS,
  DIVERSITY_SETTING_SUGGESTIONS,
  LEAD_TAGS,
  WORK_FORM_OPTIONS,
} from "@/lib/diversityFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

type HintName = keyof typeof DIVERSITY_FIELD_HINTS;

function Field({
  id,
  hint,
  label,
  children,
}: {
  id: string;
  hint: HintName;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      {children}
      <p id={`${id}-hint`} className={hintClass}>
        {DIVERSITY_FIELD_HINTS[hint]}
      </p>
    </div>
  );
}

// One reading tracker entry's diversity details (issue #99).
export function EntryDiversityForm({
  action,
  defaults,
}: {
  action: (state: EntryDiversityFormState, formData: FormData) => Promise<EntryDiversityFormState>;
  defaults: EntryDiversityInput;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const values = state.values ?? defaults;
  return (
    <form key={JSON.stringify(values)} action={formAction} className="space-y-4">
      <Field id="diversity-workForm" hint="workForm" label="Format">
        <select
          id="diversity-workForm"
          name="workForm"
          defaultValue={values.workForm}
          aria-describedby="diversity-workForm-hint"
          className={fieldClass}
        >
          <option value="">Not set</option>
          {WORK_FORM_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field id="diversity-setting" hint="setting" label="Setting">
        <input
          id="diversity-setting"
          name="setting"
          list="diversity-setting-options"
          defaultValue={values.setting}
          aria-describedby="diversity-setting-hint"
          className={fieldClass}
        />
        <datalist id="diversity-setting-options">
          {DIVERSITY_SETTING_SUGGESTIONS.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>
      </Field>
      <Field id="diversity-translatedFrom" hint="translatedFrom" label="Translated from">
        <input
          id="diversity-translatedFrom"
          name="translatedFrom"
          defaultValue={values.translatedFrom}
          aria-describedby="diversity-translatedFrom-hint"
          className={fieldClass}
        />
      </Field>
      <fieldset>
        <legend className="block text-sm font-medium text-foreground">
          Lead or main characters (documented)
        </legend>
        <div className="mt-1 space-y-1">
          {LEAD_TAGS.map((tag) => (
            <label key={tag.field} className="flex items-center gap-2 text-sm text-foreground">
              <input type="checkbox" name={tag.field} defaultChecked={values[tag.field]} />
              {tag.label}
            </label>
          ))}
        </div>
        <p className={hintClass}>{DIVERSITY_FIELD_HINTS.lead}</p>
      </fieldset>
      <Field id="diversity-note" hint="diversityNote" label="Note">
        <textarea
          id="diversity-note"
          name="diversityNote"
          rows={2}
          defaultValue={values.diversityNote}
          aria-describedby="diversity-note-hint"
          className={fieldClass}
        />
      </Field>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" variant="secondary" disabled={isPending}>
        {isPending ? "Saving..." : "Save diversity details"}
      </Button>
    </form>
  );
}

// One author's details (issue #99), shared by every book with that author.
export function AuthorProfileForm({
  action,
  defaults,
}: {
  action: (state: AuthorProfileFormState, formData: FormData) => Promise<AuthorProfileFormState>;
  defaults: AuthorProfileInput;
}) {
  const [state, formAction, isPending] = useActionState(action, {});
  const values = state.values ?? defaults;
  return (
    <form key={JSON.stringify(values)} action={formAction} className="space-y-4">
      <Field id="author-country" hint="country" label="Country of origin">
        <input
          id="author-country"
          name="country"
          defaultValue={values.country}
          aria-describedby="author-country-hint"
          className={fieldClass}
        />
      </Field>
      <Field id="author-gender" hint="gender" label="Gender">
        <select
          id="author-gender"
          name="gender"
          defaultValue={values.gender}
          aria-describedby="author-gender-hint"
          className={fieldClass}
        >
          <option value="">Not set</option>
          {AUTHOR_GENDER_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field id="author-poc" hint="poc" label="Author of color">
        <select
          id="author-poc"
          name="poc"
          defaultValue={values.poc}
          aria-describedby="author-poc-hint"
          className={fieldClass}
        >
          <option value="">Not set</option>
          {AUTHOR_POC_OPTIONS.map((opt) => (
            <option key={opt.value} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </Field>
      <Field id="author-note" hint="authorNote" label="Note">
        <textarea
          id="author-note"
          name="note"
          rows={2}
          defaultValue={values.note}
          aria-describedby="author-note-hint"
          className={fieldClass}
        />
      </Field>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={isPending}>
        {isPending ? "Saving..." : "Save author details"}
      </Button>
    </form>
  );
}
