// Small display helpers for Audiobookshelf history on a book's page.

// Time spent listening: "1h 5m", "12m", or "under a minute".
export function formatListeningTime(seconds: number): string {
  const totalMinutes = Math.floor(seconds / 60);
  if (totalMinutes < 1) return "under a minute";
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours === 0) return `${minutes}m`;
  return minutes === 0 ? `${hours}h` : `${hours}h ${minutes}m`;
}

// A position in a recording, like a player shows it: "1:02:03" or "4:05".
export function formatPosition(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const ss = String(s).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
}

// "42%" from Audiobookshelf's 0-1 progress, never showing 100% for a copy
// that isn't marked finished.
export function formatProgress(progress: number): string {
  const percent = Math.floor(progress * 100);
  return `${Math.min(percent, 99)}%`;
}

// "Dec 1, 2026", from a YYYY-MM-DD day (read as that calendar day, so no
// time-zone shift) or a Date (in the server's time zone).
export function formatDay(day: string | Date): string {
  const date = typeof day === "string" ? new Date(`${day}T12:00:00Z`) : day;
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    ...(typeof day === "string" ? { timeZone: "UTC" } : {}),
  });
}

// One line for a copy's Audiobookshelf progress, or null when it has none.
export function describeAbsProgress(copy: {
  absProgress: number | null;
  absFinished: boolean;
  absStartedAt: Date | null;
  absFinishedAt: Date | null;
}): string | null {
  if (copy.absFinished) {
    return copy.absFinishedAt ? `Finished ${formatDay(copy.absFinishedAt)}` : "Finished";
  }
  if (copy.absProgress !== null && copy.absProgress > 0) {
    const started = copy.absStartedAt ? `, started ${formatDay(copy.absStartedAt)}` : "";
    return `${formatProgress(copy.absProgress)} done${started}`;
  }
  return null;
}
