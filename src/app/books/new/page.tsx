"use client";

import { useActionState, useRef, useState } from "react";
import { createBookWithCopy } from "@/lib/actions/books";
import type { BookFormState } from "@/lib/books";
import { CopyFormFields } from "@/components/CopyFormFields";
import { BookFormFields } from "@/components/BookFormFields";
import { BookLookup, type BookPrefill } from "@/components/BookLookup";
import { Button } from "@/components/ui/Button";

const initialState: BookFormState = {};

export default function NewBookPage() {
  const [state, formAction, isPending] = useActionState(createBookWithCopy, initialState);
  const [prefill, setPrefill] = useState<BookPrefill | null>(null);
  // Bumped on every lookup pick so the uncontrolled fields below remount
  // with the picked book's details as their defaults.
  const [prefillVersion, setPrefillVersion] = useState(0);
  // Special notes aren't something a lookup knows, so carry over whatever
  // was already typed there across the remount a pick causes.
  const [notes, setNotes] = useState("");
  const formRef = useRef<HTMLFormElement>(null);

  function handlePick(next: BookPrefill) {
    const notesField = formRef.current?.elements.namedItem("specialNotes");
    setNotes(notesField instanceof HTMLTextAreaElement ? notesField.value : "");
    setPrefill(next);
    setPrefillVersion((n) => n + 1);
  }

  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="mb-4 font-display text-2xl font-semibold text-foreground-strong">Add a Book</h1>
      <div className="mb-4">
        <BookLookup onPick={handlePick} />
      </div>
      <form ref={formRef} action={formAction} className="space-y-4">
        {prefill && <input type="hidden" name="fromLookup" value="1" />}
        <BookFormFields
          key={`book-${prefillVersion}`}
          defaultTitle={prefill?.title}
          defaultAuthor={prefill?.author}
          defaultIsbn={prefill?.isbn}
        />

        <CopyFormFields
          key={`copy-${prefillVersion}`}
          defaultFormat={prefill?.format}
          defaultPublisher={prefill?.publisher}
          defaultPublishYear={prefill?.publishYear}
          defaultSpecialNotes={notes}
        />

        {prefill?.coverUrl && (
          <div className="flex items-center gap-3">
            <input type="hidden" name="coverUrl" value={prefill.coverUrl} />
            {/* eslint-disable-next-line @next/next/no-img-element -- remote preview only; the server saves its own copy on submit */}
            <img src={prefill.coverUrl} alt="Cover from the lookup" className="h-24 rounded" />
            <Button
              type="button"
              variant="secondary"
              onClick={() => setPrefill({ ...prefill, coverUrl: null })}
            >
              Remove cover
            </Button>
          </div>
        )}

        {state.error && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
        <Button type="submit" disabled={isPending} className="w-full">
          {isPending ? "Saving..." : "Save"}
        </Button>
      </form>
    </main>
  );
}
