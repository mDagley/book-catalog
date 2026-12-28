"use client";

import { useActionState, useState } from "react";
import { updateAudiobookCopyCover } from "@/lib/actions/audiobookCopies";
import type { CopyFormState } from "@/lib/copies";
import { CoverEditor } from "@/components/CoverEditor";
import { Button } from "@/components/ui/Button";

const initialState: CopyFormState = {};

interface EditAudiobookCopyCoverFormProps {
  copyId: string;
  bookId: string;
  currentCoverPath: string | null;
  bookIsbn: string | null;
  // For the cover editor's "Find by title and author".
  bookTitle?: string;
  bookAuthor?: string | null;
  // Names the copy for screen readers and AI agents (e.g. "ebook #2"), so
  // the several "Save" buttons on the edit page are told apart. Rendered
  // as visually hidden text, so the button still looks the same.
  label?: string;
}

export function EditAudiobookCopyCoverForm({
  copyId,
  bookId,
  currentCoverPath,
  bookIsbn,
  bookTitle,
  bookAuthor,
  label,
}: EditAudiobookCopyCoverFormProps) {
  const updateThisCopy = updateAudiobookCopyCover.bind(null, copyId, bookId);
  const [state, formAction, isPending] = useActionState(updateThisCopy, initialState);
  const [isPreparingCover, setIsPreparingCover] = useState(false);

  return (
    <form action={formAction} className="space-y-4">
      <CoverEditor
        currentCoverPath={currentCoverPath}
        bookIsbn={bookIsbn}
        bookTitle={bookTitle}
        bookAuthor={bookAuthor}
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
