import { refreshBookCategories } from "@/lib/categories";
import { prisma } from "@/lib/prisma";
import { prepareTags } from "@/lib/tags";
import type { ReadStatus } from "@prisma/client";
import { isReadingRating } from "@/lib/readingTrackerFields";

export const READ_STATUS_VALUES = [
  "TO_READ",
  "READING",
  "READ",
  "DID_NOT_FINISH",
  "ON_HOLD",
] as const satisfies readonly ReadStatus[];

// Did not finish and on hold are set by hand and sit between reading and
// read: more listening doesn't undo them, but finishing the book does.
const READ_STATUS_RANK: Record<ReadStatus, number> = {
  TO_READ: 0,
  READING: 1,
  ON_HOLD: 1.5,
  DID_NOT_FINISH: 1.5,
  READ: 2,
};

// The further along of two statuses (read > did not finish, on hold >
// reading > to-read > none). The Audiobookshelf sync uses it so a book only
// ever moves forward, never backward (e.g. a re-listen in progress doesn't
// pull a read book back).
export function furthestReadStatus(a: ReadStatus | null, b: ReadStatus | null): ReadStatus | null {
  if (a === null) return b;
  if (b === null) return a;
  return READ_STATUS_RANK[b] > READ_STATUS_RANK[a] ? b : a;
}

function parseReadStatusInput(raw: string): { value: ReadStatus | null } | { error: string } {
  if (raw === "") return { value: null };
  if ((READ_STATUS_VALUES as readonly string[]).includes(raw)) {
    return { value: raw as ReadStatus };
  }
  return { error: "Invalid read status" };
}

// A catalog rating takes the same half-star steps as the reading tracker
// (0.5 to 5), so a book's rating can match its tracker entry (issue #97).
function parseRatingInput(raw: string): { value: number | null } | { error: string } {
  if (raw === "") return { value: null };
  const n = Number(raw);
  if (!isReadingRating(n)) {
    return { error: "Rating must be from 0.5 to 5, in half-star steps" };
  }
  return { value: n };
}

export async function updateReadStatusData(
  bookId: string,
  rawStatus: string,
): Promise<{ ok: true } | { error: string }> {
  const parsed = parseReadStatusInput(rawStatus);
  if ("error" in parsed) return parsed;

  await prisma.book.update({
    where: { id: bookId },
    data: { readStatus: parsed.value, readStatusManual: true },
  });
  return { ok: true };
}

export async function updateRatingData(
  bookId: string,
  rawRating: string,
): Promise<{ ok: true } | { error: string }> {
  const parsed = parseRatingInput(rawRating);
  if ("error" in parsed) return parsed;

  await prisma.book.update({
    where: { id: bookId },
    data: { rating: parsed.value, ratingManual: true },
  });
  return { ok: true };
}

export async function clearReadStatusManualData(bookId: string): Promise<void> {
  await prisma.book.update({ where: { id: bookId }, data: { readStatusManual: false } });
}

// A read date typed on the edit page (YYYY-MM-DD from <input type="date">),
// or "" to clear it. Stored as a calendar date, so no time zone moves it.
function parseFinishedOnInput(raw: string): { value: Date | null } | { error: string } {
  if (raw === "") return { value: null };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { error: "Read date must be a date" };
  const date = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== raw) {
    return { error: "Read date must be a real date" };
  }
  return { value: date };
}

export async function updateFinishedOnData(
  bookId: string,
  rawDate: string,
): Promise<{ ok: true } | { error: string }> {
  const parsed = parseFinishedOnInput(rawDate.trim());
  if ("error" in parsed) return parsed;
  await prisma.book.update({ where: { id: bookId }, data: { finishedOn: parsed.value } });
  return { ok: true };
}

// Genre, themes and language: free text, trimmed, "" clears it. Themes are
// comma-separated (issue #112); left out (undefined), they stay as they are.
// The genre and themes take the spelling already used on other books (see
// src/lib/tags.ts), and the book is marked tagsManual so the Audiobookshelf
// sync never fills them again.
export async function updateGenreLanguageData(
  bookId: string,
  rawGenre: string,
  rawLanguage: string,
  rawThemes?: string,
): Promise<{ ok: true } | { error: string }> {
  const language = rawLanguage.trim();
  if (rawGenre.trim().length > 100 || language.length > 100) {
    return { error: "Genre and language must be 100 characters or fewer" };
  }
  const tags = await prepareTags(rawGenre, rawThemes ?? "");
  if ("error" in tags) return tags;
  await prisma.book.update({
    where: { id: bookId },
    data: {
      genre: tags.genre,
      ...(rawThemes !== undefined ? { themes: tags.themes } : {}),
      language: language || null,
      tagsManual: true,
    },
  });
  await refreshBookCategories([bookId]);
  return { ok: true };
}
