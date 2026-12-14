"use client";

import Link from "next/link";
import { useActionState } from "react";
import { addTbrItem, type AddTbrFormState } from "@/lib/actions/tbr";
import { BookFormFields } from "@/components/BookFormFields";
import { Button } from "@/components/ui/Button";
import { TBR_PRIORITY_OPTIONS } from "@/components/TbrPriorityOptions";

const initialState: AddTbrFormState = {};

export default function NewTbrItemPage() {
  const [state, formAction, isPending] = useActionState(addTbrItem, initialState);

  return (
    <main className="mx-auto max-w-lg p-4">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">
          Add a Book to Buy
        </h1>
        <Link href="/tbr" className="text-sm text-link underline">
          Back to TBR
        </Link>
      </div>
      <p className="mb-4 text-sm text-foreground-muted">
        For a book you want to read but don&apos;t own yet. It shows on your TBR until a matching
        book is added to your catalog, or you remove it there.
      </p>
      {/* Keyed on the last submitted values so a failed save re-renders the
          inputs with what was typed, instead of clearing the form. */}
      <form
        key={JSON.stringify(state.values ?? {})}
        action={formAction}
        className="space-y-4"
      >
        <BookFormFields
          defaultTitle={state.values?.title}
          defaultAuthor={state.values?.author}
          defaultIsbn={state.values?.isbn}
        />
        <div className="flex flex-col gap-1">
          <label htmlFor="priority" className="text-sm font-medium text-foreground">
            Priority
          </label>
          <select
            id="priority"
            name="priority"
            defaultValue={state.values?.priority ?? ""}
            className="rounded-2xl border-2 border-perforation bg-surface px-2 py-1 text-sm text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link"
          >
            <option value="">Not set</option>
            {TBR_PRIORITY_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>
        <p className="text-xs text-foreground-muted">
          Author, ISBN and priority are optional. With an ISBN, a cover is fetched at the next sync.
        </p>

        {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
        {state.notice && <p role="status" className="text-sm text-foreground-muted">{state.notice}</p>}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? "Saving..." : "Add to TBR"}
        </Button>
      </form>
    </main>
  );
}
