"use client";

import { useActionState, useRef, useState } from "react";
import type { QuoteFormState } from "@/lib/actions/quotes";
import type { QuoteInput } from "@/lib/quotes";
import { QUOTE_LOCATION_MAX_LENGTH, QUOTE_MAX_LENGTH, QUOTE_NOTE_MAX_LENGTH } from "@/lib/quoteLimits";
import { startingQuoteText, type PageReading } from "@/lib/quoteReading";
import { Button } from "@/components/ui/Button";

// The quote form (issue #109), on a reading tracker entry's page and on a
// quote's own page. A photo of the page fills the Quote box; she trims it to
// the lines she wants and fixes any misread word, and nothing is saved until
// she presses Save.

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const hintClass = "mt-1 text-xs text-foreground-muted";

// Photos are shrunk to this many pixels on the long side before upload: big
// enough to read a page of print, small enough to send quickly from a phone.
const MAX_PHOTO_EDGE = 2000;

async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.88));
    return blob ?? file;
  } catch {
    // A format the browser can't draw (some HEIC files) goes as it is; the
    // server says so if it can't use it either.
    return file;
  }
}

function PhotoReader({
  onRead,
}: {
  onRead: (reading: PageReading) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  async function read() {
    const file = inputRef.current?.files?.[0];
    if (!file) {
      setMessage("Pick or take a photo of the page first.");
      return;
    }
    setBusy(true);
    setMessage(null);
    try {
      const body = new FormData();
      body.set("photo", await shrinkPhoto(file), "page.jpg");
      const response = await fetch("/api/quote-scan", { method: "POST", body });
      const data = (await response.json().catch(() => ({}))) as {
        reading?: PageReading;
        notice?: string;
        error?: string;
      };
      if (!response.ok || !data.reading) {
        setMessage(data.error ?? "The page couldn't be read. Try again, or type the quote.");
        return;
      }
      if (data.notice) {
        setMessage(data.notice);
        return;
      }
      onRead(data.reading);
      if (inputRef.current) inputRef.current.value = "";
    } catch {
      setMessage("The photo couldn't be sent. Check the connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-2 rounded-2xl border-2 border-dashed border-perforation p-3">
      <label className="block text-sm font-medium text-foreground">
        Photo of the page
        <input
          ref={inputRef}
          type="file"
          accept="image/*"
          capture="environment"
          className="mt-1 block w-full text-sm text-foreground"
        />
      </label>
      <p className={hintClass}>
        Hold the page flat, in good light. If you mark the lines first (a highlighter, an underline, a
        finger pointing), only those lines are filled in. The photo is read once and not kept.
      </p>
      <Button type="button" variant="secondary" onClick={read} disabled={busy}>
        {busy ? "Reading the page…" : "Read the page"}
      </Button>
      {message && (
        <p role="status" className="text-sm text-foreground">
          {message}
        </p>
      )}
    </div>
  );
}

export function QuoteForm({
  action,
  defaults,
  submitLabel,
  photoEnabled,
}: {
  action: (state: QuoteFormState, formData: FormData) => Promise<QuoteFormState>;
  defaults: QuoteInput;
  submitLabel: string;
  photoEnabled: boolean;
}) {
  const [state, formAction, pending] = useActionState(action, {});
  const values = state.values ?? defaults;
  // Controlled so a photo reading can fill them; the key below resets them
  // to what the server sent back after a failed save.
  const [text, setText] = useState(values.text);
  const [location, setLocation] = useState(values.location);
  const [reading, setReading] = useState<PageReading | null>(null);
  // The Where it is value the last photo filled in, so the next photo can
  // replace it, while anything she typed there herself is left alone.
  const [autoLocation, setAutoLocation] = useState<string | null>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);

  function applyReading(next: PageReading) {
    setReading(next);
    setText(startingQuoteText(next));
    if (!location.trim() || location === autoLocation) {
      const filled = next.pageNumber ? `p. ${next.pageNumber}` : "";
      setLocation(filled);
      setAutoLocation(filled || null);
    }
    textRef.current?.focus();
  }

  return (
    <form action={formAction} className="space-y-3">
      {photoEnabled ? (
        <PhotoReader onRead={applyReading} />
      ) : (
        <p className={hintClass}>
          Reading a photo of the page isn&apos;t turned on for this site yet, so type or paste the quote.
        </p>
      )}

      {reading && (
        <div role="status" className="space-y-1 text-sm text-foreground">
          <p>
            {reading.marked
              ? "Filled in the lines you marked."
              : "Filled in the whole page. Delete everything but the lines you want to keep."}{" "}
            {reading.legibility === "partly"
              ? "Some words were hard to read, so check the text against the page."
              : "Check it against the page before saving."}
          </p>
          {reading.marked && reading.pageText && (
            <button
              type="button"
              className="text-link underline"
              onClick={() => setText(reading.pageText.slice(0, QUOTE_MAX_LENGTH))}
            >
              Use the whole page instead
            </button>
          )}
        </div>
      )}

      <label className="block text-sm font-medium text-foreground">
        Quote
        <textarea
          ref={textRef}
          name="text"
          required
          rows={6}
          maxLength={QUOTE_MAX_LENGTH}
          value={text}
          onChange={(e) => setText(e.target.value)}
          className={fieldClass}
        />
      </label>
      <label className="block text-sm font-medium text-foreground">
        Where it is (optional)
        <input
          name="location"
          maxLength={QUOTE_LOCATION_MAX_LENGTH}
          value={location}
          onChange={(e) => setLocation(e.target.value)}
          placeholder="p. 112, Chapter 4, 38%"
          className={fieldClass}
        />
      </label>
      <label className="block text-sm font-medium text-foreground">
        Your note (optional)
        <textarea
          name="note"
          rows={2}
          maxLength={QUOTE_NOTE_MAX_LENGTH}
          defaultValue={values.note}
          key={`note-${state.values ? "returned" : "start"}`}
          className={fieldClass}
        />
      </label>
      {state.error && (
        <p role="alert" className="text-sm text-danger">
          {state.error}
        </p>
      )}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : submitLabel}
      </Button>
    </form>
  );
}
