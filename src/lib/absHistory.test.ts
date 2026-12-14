// src/lib/absHistory.test.ts
import { describe, it, expect, vi, afterEach, beforeEach } from "vitest";
import { prisma } from "@/lib/prisma";
import { syncAbsCache } from "@/lib/absSync";
import {
  copyReadStatus,
  fetchAbsListeningSessions,
  parseAbsListeningSession,
  parseAbsProgress,
} from "@/lib/absHistory";

const originalFetch = global.fetch;
const BASE = "https://abs.example.com";

async function cleanup(): Promise<void> {
  await prisma.listeningSession.deleteMany({ where: { absItemId: { startsWith: "test-hist-" } } });
  await prisma.ebookCopy.deleteMany({ where: { book: { title: { startsWith: "Test Abs History" } } } });
  await prisma.audiobookCopy.deleteMany({
    where: { book: { title: { startsWith: "Test Abs History" } } },
  });
  await prisma.physicalCopy.deleteMany({
    where: { book: { title: { startsWith: "Test Abs History" } } },
  });
  await prisma.book.deleteMany({ where: { title: { startsWith: "Test Abs History" } } });
}

beforeEach(cleanup);
afterEach(async () => {
  global.fetch = originalFetch;
  vi.restoreAllMocks();
  await cleanup();
});

const MS = (iso: string) => new Date(iso).getTime();

interface MockAbs {
  audiobooks?: { id: string; title: string }[];
  ebooks?: { id: string; title: string }[];
  progress?: unknown[] | "fail";
  sessions?: unknown[];
}

// Serves the two "Panda" libraries plus /api/me and its listening sessions,
// one page of sessions at a time (pages of 2, to exercise paging).
function mockAbs({ audiobooks = [], ebooks = [], progress = [], sessions = [] }: MockAbs) {
  const toItems = (list: { id: string; title: string }[]) =>
    list.map((i) => ({ id: i.id, media: { metadata: { title: i.title } } }));
  global.fetch = vi.fn().mockImplementation((url: string) => {
    const ok = (body: unknown) => Promise.resolve({ ok: true, json: async () => body } as Response);
    if (url.endsWith("/api/libraries")) {
      return ok({
        libraries: [
          { id: "audio-lib", name: "Panda Audiobooks" },
          { id: "ebook-lib", name: "Panda EBooks" },
        ],
      });
    }
    if (url.includes("/libraries/audio-lib/items")) {
      const results = url.includes("page=0") ? toItems(audiobooks) : [];
      return ok({ results, total: audiobooks.length });
    }
    if (url.includes("/libraries/ebook-lib/items")) {
      const results = url.includes("page=0") ? toItems(ebooks) : [];
      return ok({ results, total: ebooks.length });
    }
    if (url.endsWith("/api/me")) {
      if (progress === "fail") return Promise.resolve({ ok: false, status: 500 } as Response);
      return ok({ id: "user-1", mediaProgress: progress });
    }
    if (url.includes("/api/me/listening-sessions")) {
      const page = Number(new URL(url).searchParams.get("page"));
      const perPage = 2;
      return ok({
        total: sessions.length,
        numPages: Math.ceil(sessions.length / perPage),
        page,
        itemsPerPage: perPage,
        sessions: sessions.slice(page * perPage, page * perPage + perPage),
      });
    }
    throw new Error(`Unexpected URL in test: ${url}`);
  });
}

function absSession(overrides: Record<string, unknown> = {}) {
  return {
    id: "sess-1",
    libraryItemId: "test-hist-audio-1",
    episodeId: null,
    date: "2026-12-01",
    startedAt: MS("2026-12-01T20:00:00Z"),
    updatedAt: MS("2026-12-01T20:45:00Z"),
    timeListening: 2700,
    startTime: 600,
    currentTime: 3300,
    deviceInfo: { deviceName: "Phone" },
    ...overrides,
  };
}

describe("parseAbsProgress", () => {
  it("reads an audiobook's progress and timestamps", () => {
    expect(
      parseAbsProgress({
        libraryItemId: "li-1",
        episodeId: null,
        progress: 0.42,
        isFinished: false,
        startedAt: MS("2026-11-01T00:00:00Z"),
        finishedAt: null,
        lastUpdate: MS("2026-11-05T00:00:00Z"),
      }),
    ).toEqual({
      absItemId: "li-1",
      progress: 0.42,
      isFinished: false,
      startedAt: new Date("2026-11-01T00:00:00Z"),
      finishedAt: null,
      updatedAt: new Date("2026-11-05T00:00:00Z"),
    });
  });

  it("uses ebookProgress for an ebook, whose audio progress stays 0", () => {
    expect(parseAbsProgress({ libraryItemId: "li-2", progress: 0, ebookProgress: 0.3 })?.progress).toBe(0.3);
  });

  it("skips podcast episodes and rows without an item", () => {
    expect(parseAbsProgress({ libraryItemId: "li-3", episodeId: "ep-1", progress: 1 })).toBeNull();
    expect(parseAbsProgress({ progress: 1 })).toBeNull();
  });
});

describe("parseAbsListeningSession", () => {
  it("keeps the day, times, time listened and positions, and drops the device", () => {
    expect(parseAbsListeningSession(absSession())).toEqual({
      id: "sess-1",
      absItemId: "test-hist-audio-1",
      day: "2026-12-01",
      startedAt: new Date("2026-12-01T20:00:00Z"),
      endedAt: new Date("2026-12-01T20:45:00Z"),
      secondsListened: 2700,
      startPosition: 600,
      endPosition: 3300,
    });
  });

  it("skips a session without a start time", () => {
    expect(parseAbsListeningSession(absSession({ startedAt: null }))).toBeNull();
  });
});

describe("fetchAbsListeningSessions", () => {
  it("reads every page", async () => {
    mockAbs({
      sessions: [
        absSession({ id: "a" }),
        absSession({ id: "b" }),
        absSession({ id: "c" }),
      ],
    });
    const sessions = await fetchAbsListeningSessions(BASE, "token");
    expect(sessions.map((s) => s.id)).toEqual(["a", "b", "c"]);
  });
});

describe("copyReadStatus", () => {
  it("is read when finished, reading with any progress, and nothing otherwise", () => {
    expect(copyReadStatus({ absFinished: true, absProgress: 1 })).toBe("READ");
    expect(copyReadStatus({ absFinished: false, absProgress: 0.1 })).toBe("READING");
    expect(copyReadStatus({ absFinished: false, absProgress: 0 })).toBeNull();
    expect(copyReadStatus({ absFinished: false, absProgress: null })).toBeNull();
  });
});

describe("syncAbsCache brings in Audiobookshelf history", () => {
  it("stores a finished audiobook's dates and marks the book read", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Finished",
        readStatus: "TO_READ",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-1" } },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-1", title: "Test Abs History Finished" }],
      progress: [
        {
          libraryItemId: "test-hist-audio-1",
          progress: 1,
          isFinished: true,
          startedAt: MS("2026-11-01T12:00:00Z"),
          finishedAt: MS("2026-11-20T12:00:00Z"),
          lastUpdate: MS("2026-11-20T12:00:00Z"),
        },
      ],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs History Finished" },
      include: { audiobookCopies: true },
    });
    expect(book.readStatus).toBe("READ");
    expect(book.absReadStatus).toBe("READ");
    expect(book.readStatusManual).toBe(false);
    const copy = book.audiobookCopies[0];
    expect(copy.absFinished).toBe(true);
    expect(copy.absProgress).toBe(1);
    expect(copy.absStartedAt).toEqual(new Date("2026-11-01T12:00:00Z"));
    expect(copy.absFinishedAt).toEqual(new Date("2026-11-20T12:00:00Z"));
  });

  it("marks a book in progress as reading, including from an ebook", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Ebook In Progress",
        hasEbook: true,
        ebookCopies: { create: { absItemId: "test-hist-ebook-1" } },
      },
    });
    mockAbs({
      ebooks: [{ id: "test-hist-ebook-1", title: "Test Abs History Ebook In Progress" }],
      progress: [{ libraryItemId: "test-hist-ebook-1", progress: 0, ebookProgress: 0.25 }],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs History Ebook In Progress" },
      include: { ebookCopies: true },
    });
    expect(book.readStatus).toBe("READING");
    expect(book.ebookCopies[0].absProgress).toBe(0.25);
  });

  it("never moves a read book back to reading when it's being listened to again", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Relisten",
        readStatus: "READ",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-2" } },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-2", title: "Test Abs History Relisten" }],
      progress: [{ libraryItemId: "test-hist-audio-2", progress: 0.1, isFinished: false }],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({ where: { title: "Test Abs History Relisten" } });
    expect(book.readStatus).toBe("READ");
    expect(book.absReadStatus).toBe("READING");
  });

  it("leaves a hand-set read status alone but still records Audiobookshelf's", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Manual",
        readStatus: "TO_READ",
        readStatusManual: true,
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-3" } },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-3", title: "Test Abs History Manual" }],
      progress: [{ libraryItemId: "test-hist-audio-3", progress: 1, isFinished: true }],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({ where: { title: "Test Abs History Manual" } });
    expect(book.readStatus).toBe("TO_READ");
    expect(book.absReadStatus).toBe("READ");
  });

  it("takes the furthest along of several copies", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Two Copies",
        hasAudiobook: true,
        hasEbook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-4" } },
        ebookCopies: { create: { absItemId: "test-hist-ebook-4" } },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-4", title: "Test Abs History Two Copies" }],
      ebooks: [{ id: "test-hist-ebook-4", title: "Test Abs History Two Copies" }],
      progress: [
        { libraryItemId: "test-hist-ebook-4", ebookProgress: 0.5 },
        { libraryItemId: "test-hist-audio-4", progress: 1, isFinished: true },
      ],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({ where: { title: "Test Abs History Two Copies" } });
    expect(book.absReadStatus).toBe("READ");
    expect(book.readStatus).toBe("READ");
  });

  it("clears a copy's progress once Audiobookshelf no longer has it, without lowering the book's status", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Reset",
        readStatus: "READING",
        absReadStatus: "READING",
        hasAudiobook: true,
        audiobookCopies: {
          create: { absItemId: "test-hist-audio-5", absProgress: 0.4, absStartedAt: new Date() },
        },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-5", title: "Test Abs History Reset" }],
      progress: [],
    });

    await syncAbsCache(BASE, "token");

    const book = await prisma.book.findFirstOrThrow({
      where: { title: "Test Abs History Reset" },
      include: { audiobookCopies: true },
    });
    expect(book.audiobookCopies[0].absProgress).toBeNull();
    expect(book.audiobookCopies[0].absStartedAt).toBeNull();
    expect(book.absReadStatus).toBeNull();
    expect(book.readStatus).toBe("READING");
  });

  it("stores listening sessions only for items in the catalog, across pages", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Sessions",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-1" } },
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-1", title: "Test Abs History Sessions" }],
      sessions: [
        absSession({ id: "test-hist-s1" }),
        absSession({ id: "test-hist-s2", date: "2026-12-02", startedAt: MS("2026-12-02T20:00:00Z") }),
        absSession({ id: "test-hist-s3", libraryItemId: "test-hist-not-in-catalog" }),
      ],
    });

    await syncAbsCache(BASE, "token");

    const sessions = await prisma.listeningSession.findMany({
      where: { absItemId: { startsWith: "test-hist-" } },
      orderBy: { startedAt: "asc" },
    });
    expect(sessions.map((s) => s.id)).toEqual(["test-hist-s1", "test-hist-s2"]);
    expect(sessions[0]).toMatchObject({
      absItemId: "test-hist-audio-1",
      day: "2026-12-01",
      secondsListened: 2700,
      startPosition: 600,
      endPosition: 3300,
    });
  });

  it("updates a session that grew since the last sync and drops one deleted in Audiobookshelf", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Session Update",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-1" } },
      },
    });
    const common = {
      absItemId: "test-hist-audio-1",
      day: "2026-12-01",
      startedAt: new Date("2026-12-01T20:00:00Z"),
      endedAt: new Date("2026-12-01T20:10:00Z"),
      secondsListened: 600,
      startPosition: 600,
      endPosition: 1200,
    };
    await prisma.listeningSession.createMany({
      data: [
        { id: "test-hist-grow", ...common },
        { id: "test-hist-deleted", ...common },
      ],
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-1", title: "Test Abs History Session Update" }],
      sessions: [absSession({ id: "test-hist-grow" })],
    });

    await syncAbsCache(BASE, "token");

    const sessions = await prisma.listeningSession.findMany({
      where: { absItemId: { startsWith: "test-hist-" } },
    });
    expect(sessions.map((s) => s.id)).toEqual(["test-hist-grow"]);
    expect(sessions[0].secondsListened).toBe(2700);
    expect(sessions[0].endPosition).toBe(3300);
    expect(sessions[0].endedAt).toEqual(new Date("2026-12-01T20:45:00Z"));
  });

  it("drops an item's sessions when it leaves the catalog", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Leaving",
        copies: { create: { format: "PAPERBACK" } },
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-gone" } },
      },
    });
    await prisma.book.create({
      data: {
        title: "Test Abs History Staying",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-1" } },
      },
    });
    await prisma.listeningSession.create({
      data: {
        id: "test-hist-orphan",
        absItemId: "test-hist-audio-gone",
        day: "2026-11-01",
        startedAt: new Date("2026-11-01T10:00:00Z"),
        endedAt: new Date("2026-11-01T11:00:00Z"),
        secondsListened: 3600,
        startPosition: 0,
        endPosition: 3600,
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-1", title: "Test Abs History Staying" }],
      sessions: [],
    });

    await syncAbsCache(BASE, "token");

    expect(await prisma.listeningSession.count({ where: { id: "test-hist-orphan" } })).toBe(0);
  });

  it("keeps stored sessions when Audiobookshelf returns none at all", async () => {
    await prisma.book.create({
      data: {
        title: "Test Abs History Empty Answer",
        hasAudiobook: true,
        audiobookCopies: { create: { absItemId: "test-hist-audio-1" } },
      },
    });
    await prisma.listeningSession.create({
      data: {
        id: "test-hist-kept",
        absItemId: "test-hist-audio-1",
        day: "2026-11-01",
        startedAt: new Date("2026-11-01T10:00:00Z"),
        endedAt: new Date("2026-11-01T11:00:00Z"),
        secondsListened: 3600,
        startPosition: 0,
        endPosition: 3600,
      },
    });
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-1", title: "Test Abs History Empty Answer" }],
      sessions: [],
    });

    await syncAbsCache(BASE, "token");

    expect(await prisma.listeningSession.count({ where: { id: "test-hist-kept" } })).toBe(1);
  });

  it("still syncs the catalog when the history can't be fetched", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    mockAbs({
      audiobooks: [{ id: "test-hist-audio-new", title: "Test Abs History New Book" }],
      progress: "fail",
    });

    const result = await syncAbsCache(BASE, "token");

    expect(result).toEqual({ synced: 1 });
    const book = await prisma.book.findFirstOrThrow({ where: { title: "Test Abs History New Book" } });
    expect(book.hasAudiobook).toBe(true);
    expect(book.absReadStatus).toBeNull();
    expect(console.warn).toHaveBeenCalled();
  });
});
