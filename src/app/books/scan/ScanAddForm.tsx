"use client";

import { useActionState, useState } from "react";
import Link from "next/link";
import { createBookFromScan, type ScanFormState } from "@/lib/actions/books";
import { BarcodeScanner } from "@/components/BarcodeScanner";
import { CoverCamera } from "@/components/CoverCamera";
import { CoverPicker } from "@/components/CoverPicker";
import { CopyFormFields } from "@/components/CopyFormFields";
import { BookTagFields } from "@/components/BookTagFields";
import { Button } from "@/components/ui/Button";
// Safe to import in a client component: src/lib/isbn.ts is deliberately
// Prisma-free (unlike src/lib/books.ts, which this used to duplicate).
import { isValidIsbn } from "@/lib/isbn";

const initialState: ScanFormState = {};


interface LookupData {
  title: string;
  author: string;
  publisher: string;
  publishYear: string;
  coverUrl: string | null;
  // A genre suggested from the lookup's subjects (issue #112), or "".
  genre?: string;
}

interface ScanBookFormProps {
  isbn: string;
  capturedImage: string | null;
  lookup: LookupData | null;
  lookupNotice: string | null;
  onRetake: () => void;
}

// Rendered with `key={isbn}` by ScanAddForm so that a fresh scan fully
// remounts this component, resetting its useActionState state — otherwise a
// stale error from a previous failed submission would persist across
// rescans. A failed submission on the SAME isbn does not remount this
// component; `state.values` (returned by the action on error) covers that
// case by re-supplying whatever was last submitted as each field's
// defaultValue.
function ScanBookForm({ isbn, capturedImage, lookup, lookupNotice, onRetake }: ScanBookFormProps) {
  const [state, formAction, isPending] = useActionState(createBookFromScan, initialState);
  const fieldClass =
    "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";

  return (
    <form action={formAction} className="space-y-4">
      {/*
        Only submitted when the scanned text actually looks like an ISBN --
        /api/isbn-lookup already rejects anything else for the lookup step,
        but the raw scanned text was still being submitted here regardless,
        risking a malformed non-ISBN value (e.g. a misread barcode) getting
        persisted as this book's isbn on save. An empty value here means the
        server stores null, matching a manually-entered book with no ISBN.
      */}
      <input type="hidden" name="isbn" value={isValidIsbn(isbn) ? isbn : ""} />
      {lookupNotice && <p className="text-sm text-foreground-muted">{lookupNotice}</p>}
      <div>
        <label htmlFor="title" className="block text-sm font-medium text-foreground">
          Title
        </label>
        <input
          id="title"
          name="title"
          defaultValue={state.values?.title ?? lookup?.title}
          className={fieldClass}
        />
      </div>
      <div>
        <label htmlFor="author" className="block text-sm font-medium text-foreground">
          Author
        </label>
        <input
          id="author"
          name="author"
          defaultValue={state.values?.author ?? lookup?.author}
          className={fieldClass}
        />
      </div>
      <CoverPicker
        capturedImageDataUrl={capturedImage}
        openLibraryCoverUrl={lookup?.coverUrl ?? null}
        onRetake={onRetake}
      />
      {/*
        Keyed by the resolved values so a failed submission remounts these
        fields with the just-submitted values as their fresh defaults.
        This isn't just belt-and-suspenders: React's <select> caches its
        *first-ever* mount-time default and silently re-applies that cached
        value on every later render, ignoring a subsequently-updated
        defaultFormat prop — plain <input>/<textarea> don't have this
        quirk, but without remounting, the format dropdown would reset to
        blank after every failed save regardless of what defaultFormat says.
      */}
      <CopyFormFields
        key={JSON.stringify(state.values)}
        defaultFormat={state.values?.format}
        defaultPublisher={state.values?.publisher ?? lookup?.publisher}
        defaultPublishYear={state.values?.publishYear ?? lookup?.publishYear}
        defaultSpecialNotes={state.values?.specialNotes}
      />
      <BookTagFields
        key={`tags-${JSON.stringify(state.values)}`}
        defaultGenre={state.values?.genre ?? lookup?.genre}
        defaultThemes={state.values?.themes}
        genreNote={!state.values && lookup?.genre ? "Suggested by the lookup; change or clear it." : null}
      />
      {state.error && <p role="alert" className="text-sm text-danger">{state.error}</p>}
      <div className="flex gap-3">
        <Button type="submit" disabled={isPending} className="flex-1">
          {isPending ? "Saving..." : "Save"}
        </Button>
        <Button
          type="submit"
          name="scanAnother"
          value="true"
          variant="secondary"
          disabled={isPending}
          className="flex-1"
        >
          Save &amp; Scan Another
        </Button>
      </div>
    </form>
  );
}

export function ScanAddForm() {
  const [isbn, setIsbn] = useState<string | null>(null);
  const [capturedImage, setCapturedImage] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(true);
  const [lookup, setLookup] = useState<LookupData | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [lookupNotice, setLookupNotice] = useState<string | null>(null);

  async function handleDecode(decodedIsbn: string) {
    setIsbn(decodedIsbn);
    setCapturedImage(null);
    setShowCamera(true);
    setIsLookingUp(true);
    setLookupNotice(null);

    try {
      const response = await fetch(`/api/isbn-lookup?isbn=${encodeURIComponent(decodedIsbn)}`);
      const data = await response.json();

      // The route returns a non-2xx status (e.g. 400 when the decoded
      // barcode text doesn't look like an ISBN -- some books carry a second,
      // non-ISBN barcode, like a UPC price/retail code, that the scanner can
      // pick up instead) with an `{ error }` body, not a lookup result. Never
      // treat that body's (nonexistent) title/author/etc. fields as real
      // data -- doing so previously produced a silently blank form with no
      // indication anything had gone wrong.
      if (!response.ok) {
        setLookup({ title: "", author: "", publisher: "", publishYear: "", coverUrl: null });
        // Prefer the route's own { error } message when present -- it's the
        // more accurate, single source of truth (see /api/isbn-lookup) and
        // stays correct if that route's validation message ever changes.
        setLookupNotice(
          typeof data.error === "string" && data.error
            ? data.error
            : "Couldn't recognize that barcode as an ISBN. Enter the details below manually, or try scanning again.",
        );
        return;
      }

      setLookup({
        title: data.title ?? "",
        author: data.author ?? "",
        publisher: data.publisher ?? "",
        publishYear: data.publishYear?.toString() ?? "",
        coverUrl: data.coverUrl ?? null,
        genre: typeof data.genre === "string" ? data.genre : "",
      });
      // Only when EVERY field came back empty -- lookupIsbn's real-world
      // shape means a genuinely partial result (e.g. title present but no
      // cover) is plausible, and "No details found" would be inaccurate
      // (and confusing) if some fields actually did populate.
      if (!data.title && !data.author && !data.publisher && !data.publishYear && !data.coverUrl) {
        setLookupNotice("No details found for this ISBN. Enter them below manually.");
      }
    } catch {
      setLookup({ title: "", author: "", publisher: "", publishYear: "", coverUrl: null });
      setLookupNotice("Couldn't reach the lookup service. Enter the details below manually.");
    } finally {
      setIsLookingUp(false);
    }
  }

  if (!isbn) {
    return (
      <div>
        <BarcodeScanner onDecode={handleDecode} />
        <Link href="/books/new" className="mt-4 inline-block text-sm text-link underline">
          Enter manually instead
        </Link>
        <Link href="/books/shelf-scan" className="mt-4 ml-4 inline-block text-sm text-link underline">
          Add a whole shelf from a photo
        </Link>
      </div>
    );
  }

  if (isLookingUp) {
    return <p className="text-foreground">Looking up ISBN {isbn}...</p>;
  }

  return (
    <div className="relative">
      <ScanBookForm
        key={isbn}
        isbn={isbn}
        capturedImage={capturedImage}
        lookup={lookup}
        lookupNotice={lookupNotice}
        onRetake={() => setShowCamera(true)}
      />
      {/*
        Rendered as an overlay (not swapped in for the form) so that
        "Retake photo"/"Add a photo" — reopening this — never unmounts
        ScanBookForm. If it did, any in-progress edits to title/format/etc.
        the user had already typed (uncontrolled inputs, not yet submitted)
        would be lost when the form remounted with only the original lookup
        defaults.

        onRetake deliberately does NOT clear capturedImage up front: it's
        only replaced if CoverCamera's onCapture actually fires with a new
        photo below. Clearing it eagerly would lose an already-good photo
        if the user opens this overlay and then hits Skip instead of taking
        a new one.
      */}
      {showCamera && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Take a cover photo"
          // Above the phone tab bar (z-40) and the masthead dropdowns (z-50),
          // so nothing outside the camera can be tapped while it's open.
          className="fixed inset-0 z-[60] overflow-y-auto bg-background p-4"
        >
          <CoverCamera
            onCapture={(dataUrl) => {
              setCapturedImage(dataUrl);
              setShowCamera(false);
            }}
            onSkip={() => setShowCamera(false)}
          />
        </div>
      )}
    </div>
  );
}
