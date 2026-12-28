"use client";

import { useActionState, useState } from "react";
import { updateFrontCover } from "@/lib/actions/covers";
import type { CopyFormState } from "@/lib/copies";
import { CoverEditor } from "@/components/CoverEditor";
import { Button } from "@/components/ui/Button";

const initialState: CopyFormState = {};

interface FrontCoverFormProps {
  bookId: string;
  copyKind: "physical" | "ebook" | "audiobook";
  copyId: string;
  currentCoverPath: string | null;
  bookIsbn: string | null;
  bookTitle: string;
  bookAuthor: string | null;
}

// The edit page's Front cover section (issue #142): replace or remove the
// cover the book shows, on the copy it comes from. Only the front cover is
// sent; the spine photo has its own form.
export function FrontCoverForm({
  bookId,
  copyKind,
  copyId,
  currentCoverPath,
  bookIsbn,
  bookTitle,
  bookAuthor,
}: FrontCoverFormProps) {
  const [state, formAction, isPending] = useActionState(updateFrontCover.bind(null, bookId), initialState);
  const [isPreparingCover, setIsPreparingCover] = useState(false);

  return (
    <form action={formAction} className="space-y-3">
      <input type="hidden" name="copyKind" value={copyKind} />
      <input type="hidden" name="copyId" value={copyId} />
      <CoverEditor
        currentCoverPath={currentCoverPath}
        bookIsbn={bookIsbn}
        bookTitle={bookTitle}
        bookAuthor={bookAuthor}
        allowCamera={copyKind === "physical"}
        onBusyChange={setIsPreparingCover}
      />
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <Button type="submit" variant="secondary" disabled={isPending || isPreparingCover}>
        {isPending ? "Saving..." : isPreparingCover ? "Preparing cover..." : "Save front cover"}
      </Button>
    </form>
  );
}
