"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState, type KeyboardEvent } from "react";
import { addShelfBooks } from "@/lib/actions/shelfScan";
import type { BookSuggestion } from "@/lib/bookLookup";
import type { ShelfAddState, ShelfMatch } from "@/lib/shelfScan";
import { buildItems, defaultRow, type ReviewRow } from "@/lib/shelfScanReview";
import { FORMAT_OPTIONS } from "@/components/CopyFormFields";
import { Button } from "@/components/ui/Button";

const fieldClass =
  "mt-1 w-full rounded-2xl border-2 border-perforation bg-surface px-3 py-2 text-foreground focus:border-accent-strong focus:outline-none focus:ring-2 focus:ring-link";
const panelClass = "rounded-2xl border-2 border-perforation bg-surface p-3";
const hintClass = "mt-1 text-xs text-foreground-muted";

// Photos are shrunk to this many pixels on the long side before upload: big
// enough to read spine text, small enough to send quickly from a phone.
const MAX_PHOTO_EDGE = 1600;

async function shrinkPhoto(file: File): Promise<Blob> {
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
    return blob ?? file;
  } catch {
    // A format the browser can't draw (some HEIC files) goes as it is; the
    // server tells her if it can't use it either.
    return file;
  }
}

function workLabel(work: BookSuggestion): string {
  const parts = [work.title];
  if (work.author) parts.push(`by ${work.author}`);
  if (work.firstPublishYear !== null) parts.push(`(${work.firstPublishYear})`);
  return parts.join(" ");
}

function FormatSelect({
  id,
  value,
  onChange,
  blankLabel,
}: {
  id: string;
  value: string;
  onChange: (value: string) => void;
  blankLabel: string;
}) {
  return (
    <select id={id} value={value} onChange={(e) => onChange(e.target.value)} className={fieldClass}>
      <option value="">{blankLabel}</option>
      {FORMAT_OPTIONS.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

// Typing over the title or author means the picked result may be wrong, so
// the row moves to "none of these" and is unticked until she confirms it.
function editText(row: ReviewRow, change: { title?: string; author?: string }): ReviewRow {
  const next = { ...row, ...change };
  return row.choice >= 0 ? { ...next, choice: -1, include: false } : next;
}

function ReviewRowCard({
  row,
  index,
  onChange,
  onUpdate,
}: {
  row: ReviewRow;
  index: number;
  onChange: (next: ReviewRow) => void;
  // Applies a change to this row as it is when the change lands, so a slow
  // search can't undo edits made to this or other rows meanwhile.
  onUpdate: (update: (current: ReviewRow) => ReviewRow) => void;
}) {
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const { match } = row;
  const read = match.author ? `${match.title} by ${match.author}` : match.title;
  const prefix = `shelf-${index}`;

  async function searchAgain() {
    const title = row.title;
    const author = row.author;
    const query = [title, author].map((s) => s.trim()).filter(Boolean).join(" ");
    // One search per row at a time, whether from the button or Enter.
    if (query.length < 2 || searching) return;
    setSearching(true);
    setSearchError(null);
    // Untick while searching, so the old pick can't be added mid-search.
    onUpdate((current) => ({ ...current, include: false }));
    try {
      const response = await fetch(`/api/book-lookup?q=${encodeURIComponent(query)}`);
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data: unknown = await response.json();
      const suggestions = (Array.isArray(data) ? data : []).slice(0, 3) as BookSuggestion[];
      if (suggestions.length === 0) {
        // The lookup answers the same way when the book sites are down, so an
        // empty answer never wipes the picks she already has.
        setSearchError(
          match.suggestions.length > 0
            ? "No matches came back for that. Your earlier matches are still here; try other words."
            : "No matches came back for that. Try other words, or add it as typed.",
        );
        return;
      }
      onUpdate((current) =>
        // Typed over since the search started: that search is out of date.
        current.title !== title || current.author !== author
          ? current
          : {
              ...current,
              match: { ...current.match, suggestions, topIsSameBook: false },
              choice: 0,
              // New results need a fresh look before this book is added.
              include: false,
            },
      );
    } catch {
      // Keep the picks she had; she can try again.
      setSearchError("The search didn't work. Try again.");
    } finally {
      setSearching(false);
    }
  }

  function stopEnter(event: KeyboardEvent<HTMLInputElement>) {
    // Enter here searches again instead of adding the whole batch.
    if (event.key === "Enter") {
      event.preventDefault();
      void searchAgain();
    }
  }

  return (
    <li className={panelClass}>
      <label className="flex items-start gap-2 font-medium text-foreground">
        <input
          type="checkbox"
          checked={row.include}
          onChange={(e) => onChange({ ...row, include: e.target.checked })}
          disabled={searching}
          className="mt-1"
        />
        <span>
          Add this book
          <span className="block text-sm font-normal text-foreground-muted">
            Read as: {read}
            {match.confidence === "low" && " (hard to read, so check it)"}
          </span>
        </span>
      </label>

      {match.inCatalog && (
        <p className="mt-2 text-sm text-foreground">
          From the first lookup, this may be{" "}
          <Link href={`/books/${match.inCatalog.bookId}`} className="text-link underline" target="_blank">
            {match.inCatalog.title}
          </Link>
          , already in your catalog. If it is, adding it gives that book another copy.
        </p>
      )}

      <fieldset className="mt-2 space-y-1">
        <legend className="sr-only">Which book is it?</legend>
        {match.suggestions.map((work, choice) => (
          <label key={`${work.workId ?? work.title}-${choice}`} className="flex items-center gap-2 text-sm text-foreground">
            <input
              type="radio"
              name={`${prefix}-choice`}
              checked={row.choice === choice}
              onChange={() => onChange({ ...row, choice })}
            />
            {(work.edition?.coverUrl ?? work.coverUrl) && (
              // eslint-disable-next-line @next/next/no-img-element -- remote preview only; the server saves its own copy on add
              <img src={(work.edition?.coverUrl ?? work.coverUrl)!} alt="" className="h-12 w-8 rounded object-cover" />
            )}
            <span>{workLabel(work)}</span>
          </label>
        ))}
        {match.suggestions.length === 0 && (
          <p className="text-sm text-foreground-muted">No match found online. Fix the title and search again, or add it as typed.</p>
        )}
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="radio"
            name={`${prefix}-choice`}
            checked={row.choice === -1}
            onChange={() => onChange({ ...row, choice: -1 })}
          />
          <span>None of these: use the title and author below</span>
        </label>
      </fieldset>

      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        <div>
          <label htmlFor={`${prefix}-title`} className="block text-xs font-medium text-foreground">
            Title
          </label>
          <input
            id={`${prefix}-title`}
            value={row.title}
            onChange={(e) => onChange(editText(row, { title: e.target.value }))}
            onKeyDown={stopEnter}
            className={fieldClass}
          />
        </div>
        <div>
          <label htmlFor={`${prefix}-author`} className="block text-xs font-medium text-foreground">
            Author
          </label>
          <input
            id={`${prefix}-author`}
            value={row.author}
            onChange={(e) => onChange(editText(row, { author: e.target.value }))}
            onKeyDown={stopEnter}
            className={fieldClass}
          />
        </div>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <Button type="button" variant="secondary" disabled={searching} onClick={searchAgain}>
          {searching ? "Searching..." : "Search again"}
        </Button>
        {searchError && (
          <p role="alert" className="w-full text-sm text-danger">
            {searchError}
          </p>
        )}
        <div className="min-w-40 flex-1">
          <label htmlFor={`${prefix}-format`} className="block text-xs font-medium text-foreground">
            Format
          </label>
          <FormatSelect
            id={`${prefix}-format`}
            value={row.format}
            onChange={(format) => onChange({ ...row, format })}
            blankLabel="Same as above"
          />
        </div>
      </div>
    </li>
  );
}

export function ShelfScanForm({ photoReadingOn }: { photoReadingOn: boolean }) {
  const [photo, setPhoto] = useState<Blob | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  // The preview of the photo actually sent, shown on the review step.
  const [sentPreview, setSentPreview] = useState<string | null>(null);
  // Bumped on every new pick, so a slow resize of an earlier photo is dropped.
  const pickIdRef = useRef(0);
  const [typed, setTyped] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [batchFormat, setBatchFormat] = useState("");
  const [addError, setAddError] = useState<string | null>(null);
  const [state, formAction, isPending] = useActionState<ShelfAddState, FormData>(addShelfBooks, {});

  useEffect(() => {
    return () => {
      if (preview) URL.revokeObjectURL(preview);
    };
  }, [preview]);

  async function pickPhoto(file: File | undefined) {
    const pickId = ++pickIdRef.current;
    setError(null);
    setPhoto(null);
    setPreview(null);
    if (!file) return;
    const shrunk = await shrinkPhoto(file);
    if (pickId !== pickIdRef.current) return;
    setPhoto(shrunk);
    setPreview(URL.createObjectURL(shrunk));
  }

  async function send(body: FormData, photoPreview: string | null) {
    setLoading(true);
    setError(null);
    setNotice(null);
    try {
      const response = await fetch("/api/shelf-scan", { method: "POST", body });
      const data = (await response.json().catch(() => ({}))) as {
        matches?: ShelfMatch[];
        notice?: string;
        error?: string;
      };
      if (!response.ok || !data.matches) {
        setError(data.error ?? "Something went wrong. Try again.");
        return;
      }
      if (data.matches.length === 0) {
        setNotice(data.notice ?? "No book titles were found.");
        return;
      }
      setNotice(data.notice ?? null);
      setSentPreview(photoPreview);
      setRows(data.matches.map(defaultRow));
    } catch {
      setError("Couldn't reach the app. Check your connection and try again.");
    } finally {
      setLoading(false);
    }
  }

  function readPhoto() {
    if (!photo) return;
    const body = new FormData();
    body.append("photo", photo, "shelf.jpg");
    void send(body, preview);
  }

  function lookUpTyped() {
    const body = new FormData();
    body.append("lines", typed);
    void send(body, null);
  }

  function startOver() {
    pickIdRef.current++;
    setRows(null);
    setPhoto(null);
    setPreview(null);
    setSentPreview(null);
    setTyped("");
    setError(null);
    setNotice(null);
    setAddError(null);
    setBatchFormat("");
  }

  // Done: show what was added and what wasn't.
  if (state.results) {
    const added = state.results.filter((r) => r.bookId);
    const failed = state.results.filter((r) => r.error);
    return (
      <div className="space-y-4">
        <p role="status" className="font-medium text-foreground">
          Added {added.length} {added.length === 1 ? "book" : "books"}.
        </p>
        {added.length > 0 && (
          <ul className="list-disc space-y-1 pl-5 text-sm">
            {added.map((r, i) => (
              <li key={`${r.bookId}-${i}`}>
                <Link href={`/books/${r.bookId}`} className="text-link underline">
                  {r.title}
                </Link>
              </li>
            ))}
          </ul>
        )}
        {failed.length > 0 && (
          <div role="alert" className="text-sm text-danger">
            <p>These need a look (check All Books before trying one again):</p>
            <ul className="list-disc pl-5">
              {failed.map((r, i) => (
                <li key={`${r.title}-${i}`}>
                  {r.title}: {r.error}
                </li>
              ))}
            </ul>
          </div>
        )}
        {/* A fresh page load clears the finished add along with the form. */}
        <Button type="button" variant="secondary" onClick={() => window.location.reload()}>
          Scan another shelf
        </Button>
      </div>
    );
  }

  // Review: every line with its matches; nothing is saved until Add.
  if (rows) {
    const tickedCount = rows.filter((r) => r.include).length;
    return (
      <form
        action={formAction}
        onSubmit={(event) => {
          const items = buildItems(rows, batchFormat);
          if ("error" in items) {
            event.preventDefault();
            setAddError(items.error);
            return;
          }
          setAddError(null);
          const field = event.currentTarget.elements.namedItem("items");
          if (field instanceof HTMLInputElement) field.value = JSON.stringify(items);
        }}
        className="space-y-4"
      >
        <input type="hidden" name="items" defaultValue="" />
        <p className="text-sm text-foreground">
          Check each book before adding. Lines that were hard to read, had no match or are already in your catalog
          start unticked.
        </p>
        {notice && <p role="status" className="text-sm text-foreground">{notice}</p>}
        {sentPreview && (
          // eslint-disable-next-line @next/next/no-img-element -- local preview of her own photo
          <img src={sentPreview} alt="Your shelf photo" className="max-h-64 rounded-2xl" />
        )}
        <div>
          <label htmlFor="shelf-batch-format" className="block text-sm font-medium text-foreground">
            Format for these books
          </label>
          <FormatSelect id="shelf-batch-format" value={batchFormat} onChange={setBatchFormat} blankLabel="Select a format" />
          <p className={hintClass}>Each book can pick its own format below if it differs.</p>
        </div>
        <ol className="space-y-3">
          {rows.map((row, index) => (
            <ReviewRowCard
              key={row.id}
              row={row}
              index={index}
              onChange={(next) => setRows((current) => current && current.map((r) => (r.id === row.id ? next : r)))}
              onUpdate={(update) => setRows((current) => current && current.map((r) => (r.id === row.id ? update(r) : r)))}
            />
          ))}
        </ol>
        {(addError ?? state.error) && (
          <p role="alert" className="text-sm text-danger">
            {addError ?? state.error}
          </p>
        )}
        <div className="flex gap-3">
          <Button type="submit" disabled={isPending || tickedCount === 0} className="flex-1">
            {isPending ? "Adding..." : `Add ${tickedCount} ${tickedCount === 1 ? "book" : "books"}`}
          </Button>
          <Button type="button" variant="secondary" onClick={startOver} disabled={isPending}>
            Start over
          </Button>
        </div>
      </form>
    );
  }

  // Start: a photo, or a typed list.
  return (
    <div className="space-y-4">
      <section className={panelClass} aria-labelledby="shelf-photo-heading">
        <h2 id="shelf-photo-heading" className="font-medium text-foreground">
          Take or pick a photo
        </h2>
        {photoReadingOn ? (
          <>
            <p className={hintClass}>
              Spines facing the camera, as straight on as you can. Up to about 20 books per photo. The photo is
              sent to Anthropic (the company that makes Claude) to read the spines; type the titles instead if
              you&apos;d rather not.
            </p>
            <input
              type="file"
              accept="image/*"
              capture="environment"
              aria-label="Shelf photo"
              disabled={loading}
              onChange={(e) => void pickPhoto(e.target.files?.[0])}
              className="mt-2 block w-full text-sm"
            />
            {preview && (
              // eslint-disable-next-line @next/next/no-img-element -- local preview of her own photo
              <img src={preview} alt="Your shelf photo" className="mt-2 max-h-64 rounded-2xl" />
            )}
            <Button type="button" className="mt-2" disabled={!photo || loading} onClick={readPhoto}>
              {loading && photo ? "Reading the spines..." : "Read the spines"}
            </Button>
          </>
        ) : (
          <p className="mt-1 text-sm text-foreground-muted">
            Reading photos isn&apos;t turned on yet. It needs an Anthropic API key on the server
            (ANTHROPIC_API_KEY). Until then, type what you see below.
          </p>
        )}
      </section>

      <section className={panelClass} aria-labelledby="shelf-typed-heading">
        <h2 id="shelf-typed-heading" className="font-medium text-foreground">
          {photoReadingOn ? "Or type the titles" : "Type the titles"}
        </h2>
        <label htmlFor="shelf-typed" className={hintClass}>
          One book per line, like &quot;Project Hail Mary by Andy Weir&quot; or &quot;Circe - Madeline
          Miller&quot;. The author is optional. Put a title in quotes if it has &quot;by&quot; or a dash in it.
        </label>
        <textarea
          id="shelf-typed"
          rows={6}
          value={typed}
          readOnly={loading}
          onChange={(e) => setTyped(e.target.value)}
          className={fieldClass}
        />
        <Button type="button" variant="secondary" className="mt-2" disabled={!typed.trim() || loading} onClick={lookUpTyped}>
          {loading && !photo ? "Looking them up..." : "Look these up"}
        </Button>
      </section>

      {error && <p role="alert" className="text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="text-sm text-foreground-muted">{notice}</p>}
    </div>
  );
}
