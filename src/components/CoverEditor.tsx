// src/components/CoverEditor.tsx
"use client";

import { useRef, useState, type ChangeEvent } from "react";
import { CoverCamera } from "@/components/CoverCamera";

// Must match src/lib/coverStorage.ts's MIME_TO_EXT exactly -- the server
// only saves these three types, so accepting anything broader here just
// defers a guaranteed failure to after a full round-trip.
const ACCEPTED_COVER_TYPES = ["image/png", "image/jpeg", "image/webp"];

// A picked file bigger than this is shrunk in the browser before it's sent:
// the form saves through a server action, which takes 1 MB at most (sent as
// base64, a file grows by a third), so a phone photo would otherwise fail
// to save (issue #142).
const MAX_UPLOAD_BYTES = 600 * 1024;
// The most characters a shrunk cover's data URL may have, under that 1 MB.
const MAX_DATA_URL_CHARS = 850 * 1024;
// Longest side and JPEG quality, tried in turn until the cover is small
// enough. 800px is plenty for any cover in the app.
const SHRINK_STEPS: [number, number][] = [
  [1200, 0.85],
  [1000, 0.8],
  [800, 0.75],
  [600, 0.7],
];

class CoverTooBigError extends Error {}

// Reads a picked file as a data URL, shrinking it to a JPEG first when it's
// too big to send as is.
async function readCoverFile(file: File): Promise<string> {
  if (file.size > MAX_UPLOAD_BYTES) {
    const bitmap = await createImageBitmap(file);
    try {
      let dataUrl = "";
      for (const [longSide, quality] of SHRINK_STEPS) {
        const scale = Math.min(1, longSide / Math.max(bitmap.width, bitmap.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(bitmap.width * scale));
        canvas.height = Math.max(1, Math.round(bitmap.height * scale));
        const ctx = canvas.getContext("2d");
        if (!ctx) throw new Error("no canvas");
        // JPEG has no see-through parts, so they become white, not black.
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
        dataUrl = canvas.toDataURL("image/jpeg", quality);
        if (dataUrl.length <= MAX_DATA_URL_CHARS) return dataUrl;
      }
      throw new CoverTooBigError();
    } finally {
      bitmap.close();
    }
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => (typeof reader.result === "string" ? resolve(reader.result) : reject(new Error("unreadable")));
    reader.onerror = () => reject(reader.error ?? new Error("unreadable"));
    reader.readAsDataURL(file);
  });
}

interface FoundCoverInfo {
  matchedTitle: string;
  matchedAuthor: string | null;
  firstPublishYear: number | null;
  edition: string | null;
  confidence: "high" | "low";
}

interface CoverEditorProps {
  currentCoverPath: string | null;
  bookIsbn: string | null;
  // The book's title and author, for "Find by title and author" (issue
  // #142), which works when the ISBN is missing or was wrong.
  bookTitle?: string;
  bookAuthor?: string | null;
  allowCamera?: boolean;
  // Both FileReader.readAsDataURL and the Open Library lookup fetch are
  // async -- without this, a submit click that lands in the window before
  // either resolves would submit the hidden fields' stale (empty) values,
  // silently no-op'ing the cover change with no error shown. The parent
  // form uses this to disable its own submit button until either settles.
  onBusyChange?: (busy: boolean) => void;
}

// Shared cover-picking UI reused across the physical/ebook/audiobook copy
// edit pages and the book's Front cover section. Outputs the same two
// hidden fields CoverPicker already established (selectedCoverDataUrl /
// selectedCoverSource), plus removeCover="1" for "Remove cover" (issue
// #142), so the surrounding <form>'s submit handling and resolveCoverUpdate
// (src/lib/copyCovers.ts) don't need to know which UI produced them.
export function CoverEditor({
  currentCoverPath,
  bookIsbn,
  bookTitle,
  bookAuthor,
  allowCamera = false,
  onBusyChange,
}: CoverEditorProps) {
  const [selectedDataUrl, setSelectedDataUrl] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<"dataUrl" | "url" | null>(null);
  const [removing, setRemoving] = useState(false);
  const [found, setFound] = useState<FoundCoverInfo | null>(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [showCamera, setShowCamera] = useState(false);
  // How many lookups or file reads are still running: Save stays off until
  // all of them finish.
  const running = useRef(0);
  // Bumped on every choice (a new lookup, a pick, Remove, Keep, Don't use
  // it), so a slow lookup that finishes after a later choice is dropped
  // instead of undoing it.
  const choice = useRef(0);

  function begin(): number {
    running.current += 1;
    if (running.current === 1) onBusyChange?.(true);
    choice.current += 1;
    return choice.current;
  }

  function end() {
    running.current = Math.max(0, running.current - 1);
    if (running.current === 0) onBusyChange?.(false);
  }

  function stillWanted(token: number): boolean {
    return token === choice.current;
  }

  // Any newly picked cover replaces a pending removal or an earlier pick.
  function pick(dataUrl: string, source: "dataUrl" | "url", info: FoundCoverInfo | null = null) {
    setSelectedDataUrl(dataUrl);
    setSelectedSource(source);
    setFound(info);
    setRemoving(false);
  }

  function clearPick() {
    choice.current += 1;
    setSelectedDataUrl(null);
    setSelectedSource(null);
    setFound(null);
  }

  async function handleTitleSearch() {
    if (!bookTitle) return;
    setIsSearching(true);
    setLookupError(null);
    const token = begin();
    try {
      const params = new URLSearchParams({ title: bookTitle });
      if (bookAuthor) params.set("author", bookAuthor);
      const response = await fetch(`/api/cover-search?${params.toString()}`);
      const data = await response.json();
      if (!stillWanted(token)) return;
      if (response.status === 400) {
        setLookupError("This title can't be searched. Upload a file instead.");
        return;
      }
      if (!response.ok || data.failed) {
        setLookupError("Couldn't reach Open Library. Try again in a moment.");
        return;
      }
      if (!data.found || typeof data.coverUrl !== "string") {
        setLookupError("Open Library has no cover for this title and author.");
        return;
      }
      pick(data.coverUrl, "url", {
        matchedTitle: data.matchedTitle,
        matchedAuthor: data.matchedAuthor ?? null,
        firstPublishYear: data.firstPublishYear ?? null,
        edition: data.edition ?? null,
        confidence: data.confidence === "high" ? "high" : "low",
      });
    } catch {
      if (stillWanted(token)) setLookupError("Couldn't reach Open Library. Try again in a moment.");
    } finally {
      setIsSearching(false);
      end();
    }
  }

  async function handleLookup() {
    if (!bookIsbn) return;
    setIsLookingUp(true);
    setLookupError(null);
    const token = begin();
    try {
      const response = await fetch(`/api/isbn-lookup?isbn=${encodeURIComponent(bookIsbn)}`);
      const data = await response.json();
      if (!stillWanted(token)) return;
      if (!response.ok || !data.coverUrl) {
        setLookupError("No Open Library cover found for this ISBN.");
        return;
      }
      pick(data.coverUrl, "url");
    } catch {
      if (stillWanted(token)) setLookupError("Couldn't reach the lookup service.");
    } finally {
      setIsLookingUp(false);
      end();
    }
  }

  function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ACCEPTED_COVER_TYPES.includes(file.type)) {
      setLookupError("Please choose a PNG, JPEG, or WebP image.");
      return;
    }
    setLookupError(null);
    const token = begin();
    readCoverFile(file)
      .then((dataUrl) => {
        if (stillWanted(token)) pick(dataUrl, "dataUrl");
      })
      .catch((error) => {
        if (!stillWanted(token)) return;
        setLookupError(
          error instanceof CoverTooBigError
            ? "That picture is too big to save, even made smaller. Try a smaller one."
            : "Couldn't read the selected file.",
        );
      })
      .finally(end);
  }

  const previewSrc = removing
    ? null
    : (selectedDataUrl ?? (currentCoverPath ? `/api/covers/${encodeURIComponent(currentCoverPath)}` : null));

  return (
    <div>
      <p className="mb-2 text-sm font-medium text-foreground">Cover Image</p>
      {previewSrc ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={previewSrc}
          alt={selectedDataUrl ? "New cover, not saved yet" : "Current cover"}
          className="mb-2 h-32 w-24 rounded object-cover"
        />
      ) : removing ? (
        <p role="status" className="mb-2 text-sm text-foreground-strong">
          The cover will be removed when you save.
        </p>
      ) : (
        <p className="mb-2 text-sm text-foreground-muted">No cover set.</p>
      )}
      {selectedDataUrl && !removing && (
        <p role="status" className="mb-2 text-sm text-foreground-strong">
          {found
            ? `Found: ${found.matchedTitle}${found.matchedAuthor ? ` by ${found.matchedAuthor}` : ""}${
                found.firstPublishYear ? ` (${found.firstPublishYear})` : ""
              }${found.edition ? `, ${found.edition}` : ""}. ${
                found.confidence === "high"
                  ? "Save to use this cover."
                  : "It may not be the same book, so check it before you save."
              }`
            : "New cover picked. Save to use it."}{" "}
          <button type="button" onClick={clearPick} className="text-link underline">
            Don&apos;t use it
          </button>
        </p>
      )}
      <div className="flex flex-wrap items-center gap-3">
        <label className="cursor-pointer text-sm text-link underline">
          Upload a file
          <input
            type="file"
            accept={ACCEPTED_COVER_TYPES.join(",")}
            onChange={handleFileChange}
            className="sr-only"
          />
        </label>
        {bookIsbn && (
          <button
            type="button"
            onClick={handleLookup}
            disabled={isLookingUp}
            className="text-sm text-link underline disabled:opacity-50"
          >
            {isLookingUp ? "Looking up..." : "Use Open Library cover"}
          </button>
        )}
        {bookTitle && (
          <button
            type="button"
            onClick={handleTitleSearch}
            disabled={isSearching}
            className="text-sm text-link underline disabled:opacity-50"
          >
            {isSearching ? "Searching..." : "Find by title and author"}
          </button>
        )}
        {allowCamera && (
          <button type="button" onClick={() => setShowCamera(true)} className="text-sm text-link underline">
            Take a photo
          </button>
        )}
        {currentCoverPath &&
          (removing ? (
            <button
              type="button"
              onClick={() => {
                choice.current += 1;
                setRemoving(false);
              }}
              className="text-sm text-link underline"
            >
              Keep the cover
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                clearPick();
                setLookupError(null);
                setRemoving(true);
              }}
              className="text-sm text-danger underline"
            >
              Remove cover
            </button>
          ))}
      </div>
      {lookupError && <p role="alert" className="mt-1 text-sm text-danger">{lookupError}</p>}
      {allowCamera && showCamera && (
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
              setLookupError(null);
              choice.current += 1;
              pick(dataUrl, "dataUrl");
              setShowCamera(false);
            }}
            onSkip={() => setShowCamera(false)}
          />
        </div>
      )}
      <input type="hidden" name="selectedCoverDataUrl" value={selectedDataUrl ?? ""} />
      <input type="hidden" name="selectedCoverSource" value={selectedSource ?? ""} />
      <input type="hidden" name="removeCover" value={removing ? "1" : ""} />
    </div>
  );
}
