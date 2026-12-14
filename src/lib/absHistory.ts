// src/lib/absHistory.ts
//
// Brings the owner's Audiobookshelf history into the catalog: each ebook and
// audiobook copy's progress (started, how far, finished) and the list of
// listening sessions. Everything here is for the user the ABS_TOKEN belongs
// to -- Audiobookshelf's /api/me endpoints only ever answer for the token's
// own user.
//
// Endpoints and field names were checked against Audiobookshelf's own server
// source (MeController, MediaProgress and PlaybackSession models), because
// api.audiobookshelf.org says its docs are out of date:
// - GET /api/me                      -> { mediaProgress: [...] }
// - GET /api/me/listening-sessions   -> { total, numPages, page, itemsPerPage, sessions }
// Timestamps there are milliseconds since the epoch.
import type { ReadStatus } from "@prisma/client";
import { prisma } from "@/lib/prisma";
import { fetchWithTimeout } from "@/lib/fetchWithTimeout";
import { furthestReadStatus } from "@/lib/readingProgress";

const ABS_FETCH_TIMEOUT_MS = 30_000;
// Audiobookshelf pages sessions in memory, so a big page is cheap for it.
const SESSIONS_PER_PAGE = 500;
// 200 * 500 = 100,000 sessions, far beyond any real listening history.
const MAX_SESSION_PAGES = 200;

export interface AbsProgress {
  absItemId: string;
  // 0 to 1. The larger of Audiobookshelf's audio and ebook progress, since an
  // ebook's position lives in ebookProgress rather than progress.
  progress: number;
  isFinished: boolean;
  startedAt: Date | null;
  finishedAt: Date | null;
  updatedAt: Date | null;
}

export interface AbsListeningSession {
  id: string;
  absItemId: string;
  day: string;
  startedAt: Date;
  endedAt: Date;
  secondsListened: number;
  startPosition: number;
  endPosition: number;
}

export interface AbsHistory {
  progress: AbsProgress[];
  sessions: AbsListeningSession[];
}

function toNumber(value: unknown): number | null {
  const n = typeof value === "string" ? Number(value) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

function toDate(value: unknown): Date | null {
  const ms = toNumber(value);
  return ms !== null && ms > 0 ? new Date(ms) : null;
}

function clampProgress(value: number): number {
  return Math.min(1, Math.max(0, value));
}

export function parseAbsProgress(raw: unknown): AbsProgress | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  // Podcast episodes have their own progress rows; the catalog has none.
  if (entry.episodeId) return null;
  if (typeof entry.libraryItemId !== "string" || !entry.libraryItemId) return null;
  const progress = clampProgress(
    Math.max(toNumber(entry.progress) ?? 0, toNumber(entry.ebookProgress) ?? 0),
  );
  return {
    absItemId: entry.libraryItemId,
    progress,
    isFinished: entry.isFinished === true,
    startedAt: toDate(entry.startedAt),
    finishedAt: toDate(entry.finishedAt),
    updatedAt: toDate(entry.lastUpdate),
  };
}

export function parseAbsListeningSession(raw: unknown): AbsListeningSession | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.id !== "string" || !entry.id) return null;
  if (typeof entry.libraryItemId !== "string" || !entry.libraryItemId) return null;
  if (entry.episodeId) return null;
  const startedAt = toDate(entry.startedAt);
  if (!startedAt) return null;
  const endedAt = toDate(entry.updatedAt) ?? startedAt;
  const startPosition = toNumber(entry.startTime) ?? 0;
  return {
    id: entry.id,
    absItemId: entry.libraryItemId,
    day:
      typeof entry.date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(entry.date)
        ? entry.date
        : startedAt.toISOString().slice(0, 10),
    startedAt,
    endedAt,
    secondsListened: Math.max(0, Math.round(toNumber(entry.timeListening) ?? 0)),
    startPosition,
    endPosition: toNumber(entry.currentTime) ?? startPosition,
  };
}

export async function fetchAbsMediaProgress(baseUrl: string, token: string): Promise<AbsProgress[]> {
  const response = await fetchWithTimeout(
    `${baseUrl}/api/me`,
    { headers: { Authorization: `Bearer ${token}` } },
    ABS_FETCH_TIMEOUT_MS,
    "Audiobookshelf",
  );
  if (!response.ok) {
    throw new Error(`Failed to fetch ABS progress: HTTP ${response.status}`);
  }
  const data = await response.json();
  const raw: unknown[] = Array.isArray(data?.mediaProgress) ? data.mediaProgress : [];
  return raw.map(parseAbsProgress).filter((p): p is AbsProgress => p !== null);
}

export async function fetchAbsListeningSessions(
  baseUrl: string,
  token: string,
): Promise<AbsListeningSession[]> {
  const headers = { Authorization: `Bearer ${token}` };
  const sessions: AbsListeningSession[] = [];
  for (let page = 0; page < MAX_SESSION_PAGES; page++) {
    const response = await fetchWithTimeout(
      `${baseUrl}/api/me/listening-sessions?itemsPerPage=${SESSIONS_PER_PAGE}&page=${page}`,
      { headers },
      ABS_FETCH_TIMEOUT_MS,
      "Audiobookshelf",
    );
    if (!response.ok) {
      throw new Error(`Failed to fetch ABS listening sessions (page ${page}): HTTP ${response.status}`);
    }
    const data = await response.json();
    const raw: unknown[] = Array.isArray(data?.sessions) ? data.sessions : [];
    for (const entry of raw) {
      const session = parseAbsListeningSession(entry);
      if (session) sessions.push(session);
    }
    const numPages = toNumber(data?.numPages) ?? 0;
    if (raw.length === 0 || page + 1 >= numPages) break;
  }
  return sessions;
}

// Fetches both halves of the history. Called before the ABS sync writes
// anything, like every other Audiobookshelf call.
export async function fetchAbsHistory(baseUrl: string, token: string): Promise<AbsHistory> {
  const progress = await fetchAbsMediaProgress(baseUrl, token);
  const sessions = await fetchAbsListeningSessions(baseUrl, token);
  return { progress, sessions };
}

// A copy's own status: READ once finished, READING once it has any progress.
export function copyReadStatus(copy: { absFinished: boolean; absProgress: number | null }): ReadStatus | null {
  if (copy.absFinished) return "READ";
  if ((copy.absProgress ?? 0) > 0) return "READING";
  return null;
}

interface CopyProgressRow {
  id: string;
  bookId: string;
  absItemId: string;
  absProgress: number | null;
  absFinished: boolean;
  absStartedAt: Date | null;
  absFinishedAt: Date | null;
  absProgressUpdatedAt: Date | null;
}

const COPY_PROGRESS_SELECT = {
  id: true,
  bookId: true,
  absItemId: true,
  absProgress: true,
  absFinished: true,
  absStartedAt: true,
  absFinishedAt: true,
  absProgressUpdatedAt: true,
} as const;

function sameTime(a: Date | null, b: Date | null): boolean {
  return (a?.getTime() ?? null) === (b?.getTime() ?? null);
}

// The copy columns that `progress` implies (all cleared when Audiobookshelf
// has no progress for the item, e.g. after it was reset there), or null when
// the row already holds exactly that.
function progressUpdate(
  copy: CopyProgressRow,
  progress: AbsProgress | undefined,
): Omit<CopyProgressRow, "id" | "bookId" | "absItemId"> | null {
  const next = {
    absProgress: progress ? progress.progress : null,
    absFinished: progress?.isFinished ?? false,
    absStartedAt: progress?.startedAt ?? null,
    absFinishedAt: progress?.isFinished ? progress.finishedAt : null,
    absProgressUpdatedAt: progress?.updatedAt ?? null,
  };
  const unchanged =
    copy.absProgress === next.absProgress &&
    copy.absFinished === next.absFinished &&
    sameTime(copy.absStartedAt, next.absStartedAt) &&
    sameTime(copy.absFinishedAt, next.absFinishedAt) &&
    sameTime(copy.absProgressUpdatedAt, next.absProgressUpdatedAt);
  return unchanged ? null : next;
}

// Writes the fetched history onto the catalog. Runs after the ABS sync has
// linked and unlinked copies, so a newly linked copy gets its progress in the
// same pass and an unlinked one's sessions go away with it.
//
// Read status: Book.absReadStatus records what Audiobookshelf says. When the
// owner hasn't set the status by hand, Book.readStatus only ever moves
// FORWARD here (to-read -> reading -> read): a re-listen in progress never
// pulls a book Goodreads calls read back to reading, and the Goodreads sync
// in turn takes the furthest along of its shelf and absReadStatus, so the two
// syncs can't undo each other every half hour.
export async function applyAbsHistory(history: AbsHistory): Promise<void> {
  const progressByItem = new Map(history.progress.map((p) => [p.absItemId, p]));

  const [ebookCopies, audiobookCopies] = await Promise.all([
    prisma.ebookCopy.findMany({ select: COPY_PROGRESS_SELECT }),
    prisma.audiobookCopy.findMany({ select: COPY_PROGRESS_SELECT }),
  ]);

  const copyStatusesByBook = new Map<string, (ReadStatus | null)[]>();
  const tables = [
    { copies: ebookCopies, table: "ebook" as const },
    { copies: audiobookCopies, table: "audiobook" as const },
  ];
  for (const { copies, table } of tables) {
    for (const copy of copies) {
      const data = progressUpdate(copy, progressByItem.get(copy.absItemId));
      const current = data ? { ...copy, ...data } : copy;
      if (data) {
        if (table === "ebook") await prisma.ebookCopy.update({ where: { id: copy.id }, data });
        else await prisma.audiobookCopy.update({ where: { id: copy.id }, data });
      }
      const statuses = copyStatusesByBook.get(copy.bookId) ?? [];
      statuses.push(copyReadStatus(current));
      copyStatusesByBook.set(copy.bookId, statuses);
    }
  }

  // Every book with a linked copy, plus any whose stored absReadStatus needs
  // clearing because it no longer has one.
  const books = await prisma.book.findMany({
    where: {
      OR: [{ id: { in: Array.from(copyStatusesByBook.keys()) } }, { absReadStatus: { not: null } }],
    },
    select: { id: true, readStatus: true, readStatusManual: true, absReadStatus: true },
  });
  for (const book of books) {
    const absReadStatus = (copyStatusesByBook.get(book.id) ?? []).reduce<ReadStatus | null>(
      (furthest, status) => furthestReadStatus(furthest, status),
      null,
    );
    const data: { absReadStatus?: ReadStatus | null; readStatus?: ReadStatus } = {};
    if (book.absReadStatus !== absReadStatus) data.absReadStatus = absReadStatus;
    if (!book.readStatusManual) {
      const readStatus = furthestReadStatus(book.readStatus, absReadStatus);
      if (readStatus && readStatus !== book.readStatus) data.readStatus = readStatus;
    }
    if (Object.keys(data).length > 0) {
      await prisma.book.update({ where: { id: book.id }, data });
    }
  }

  await applyListeningSessions(
    history.sessions,
    new Set([...ebookCopies, ...audiobookCopies].map((c) => c.absItemId)),
  );
}

async function applyListeningSessions(
  fetched: AbsListeningSession[],
  linkedItemIds: Set<string>,
): Promise<void> {
  const wanted = fetched.filter((s) => linkedItemIds.has(s.absItemId));
  const wantedIds = new Set(wanted.map((s) => s.id));

  const stored = await prisma.listeningSession.findMany({
    select: { id: true, absItemId: true, endedAt: true, secondsListened: true, endPosition: true },
  });
  const storedById = new Map(stored.map((s) => [s.id, s]));

  // A session is dropped when its item is no longer in the catalog, or when
  // it's gone from Audiobookshelf. The second only when Audiobookshelf
  // returned some sessions at all, so an empty answer from a hiccup never
  // wipes the history.
  const staleIds = stored
    .filter((s) => !linkedItemIds.has(s.absItemId) || (fetched.length > 0 && !wantedIds.has(s.id)))
    .map((s) => s.id);
  if (staleIds.length > 0) {
    await prisma.listeningSession.deleteMany({ where: { id: { in: staleIds } } });
  }

  const toCreate = wanted.filter((s) => !storedById.has(s.id));
  if (toCreate.length > 0) {
    // skipDuplicates: an overlapping sync run may have inserted some already.
    await prisma.listeningSession.createMany({ data: toCreate, skipDuplicates: true });
  }

  // A session still in progress keeps growing, so refresh the ones that moved.
  for (const session of wanted) {
    const existing = storedById.get(session.id);
    if (!existing) continue;
    if (
      existing.endedAt.getTime() === session.endedAt.getTime() &&
      existing.secondsListened === session.secondsListened &&
      existing.endPosition === session.endPosition
    ) {
      continue;
    }
    const { id, ...data } = session;
    await prisma.listeningSession.update({ where: { id }, data });
  }
}
