"use client";

import { useEffect, useSyncExternalStore } from "react";

// The one control for the falling-petal background: pauses or restarts the
// petals and remembers the choice on this device. It sets data-petals on
// <html>, which globals.css reads to freeze the animation. People whose
// system asks for reduced motion never see petals, so the button hides for
// them too.
export const PETALS_STORAGE_KEY = "petals-paused";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

// Storage is best-effort: when the browser blocks localStorage (it can
// throw), the choice still works for this page view from memory.
let pausedInMemory = false;
let storageWriteFailed = false;

function readPaused() {
  if (storageWriteFailed) return pausedInMemory;
  try {
    return window.localStorage.getItem(PETALS_STORAGE_KEY) === "true";
  } catch {
    return pausedInMemory;
  }
}

function writePaused(paused: boolean) {
  pausedInMemory = paused;
  try {
    window.localStorage.setItem(PETALS_STORAGE_KEY, String(paused));
  } catch {
    // Storage refused the write (blocked or full), so read from memory from
    // now on rather than the stale stored value.
    storageWriteFailed = true;
  }
}

export function PetalsToggle() {
  const paused = useSyncExternalStore(subscribe, readPaused, () => false);

  useEffect(() => {
    document.documentElement.dataset.petals = paused ? "paused" : "playing";
  }, [paused]);

  function toggle() {
    writePaused(!paused);
    listeners.forEach((listener) => listener());
  }

  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={paused}
      className="sticker sticker-paper sticker-button px-3 text-sm font-bold focus:outline-none focus:ring-2 focus:ring-link motion-reduce:hidden"
    >
      {paused ? "Play petals" : "Pause petals"}
    </button>
  );
}
