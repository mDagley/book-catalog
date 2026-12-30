"use client";

import { useActionState, useState } from "react";
import { updateCopy } from "@/lib/actions/copies";
import type { CopyFormState } from "@/lib/copies";
import { CopyFormFields } from "@/components/CopyFormFields";
import { CoverEditor } from "@/components/CoverEditor";
import { Button } from "@/components/ui/Button";

const initialState: CopyFormState = {};

interface EditCopyFormProps {
  copyId: string;
  bookId: string;
  defaultFormat: string;
  defaultPublisher: string;
  defaultPublishYear: string;
  defaultSpecialNotes: string;
  defaultIsbn: string;
  currentCoverPath: string | null;
  // The ISBN the cover lookup uses: this edition's own ISBN when it has
  // one, else the book-level ISBN, never an ebook or audiobook ISBN (see
  // printCopyLookupIsbn).
  bookIsbn: string | null;
  // For the cover editor's "Find by title and author".
  bookTitle?: string;
  bookAuthor?: string | null;
  // Names the copy for screen readers and AI agents (e.g. "ebook #2"), so
  // the several "Save" buttons on the edit page are told apart. Rendered
  // as visually hidden text, so the button still looks the same.
  label?: string;
  // Which edition this copy is ("Leatherbound", "UK"), for the bookshelf
  // (issue #166).
  defaultEdition?: string;
}

export function EditCopyForm({
  copyId,
  bookId,
  defaultFormat,
  defaultPublisher,
  defaultPublishYear,
  defaultSpecialNotes,
  defaultIsbn,
  currentCoverPath,
  bookIsbn,
  bookTitle,
  bookAuthor,
  label,
  defaultEdition = "",
}: EditCopyFormProps) {
  const updateThisCopy = updateCopy.bind(null, copyId, bookId);
  const [state, formAction, isPending] = useActionState(updateThisCopy, initialState);
  const [isPreparingCover, setIsPreparingCover] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      <CopyFormFields
        idPrefix={copyId}
        defaultFormat={defaultFormat}
        defaultPublisher={defaultPublisher}
        defaultPublishYear={defaultPublishYear}
        defaultSpecialNotes={defaultSpecialNotes}
        showIsbn
        defaultIsbn={defaultIsbn}
        showEdition
        defaultEdition={defaultEdition}
      />
      <CoverEditor
        currentCoverPath={currentCoverPath}
        bookIsbn={bookIsbn}
        bookTitle={bookTitle}
        bookAuthor={bookAuthor}
        allowCamera
        onBusyChange={setIsPreparingCover}
      />
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <Button type="submit" disabled={isPending || isPreparingCover} className="w-full">
        {isPending ? (
          "Saving..."
        ) : isPreparingCover ? (
          "Preparing cover..."
        ) : (
          <>
            Save{label && <span className="sr-only"> {label}</span>}
          </>
        )}
      </Button>
    </form>
  );
}
