import { prisma } from "@/lib/prisma";
import type { CountBucket } from "@/lib/stats";

// The stats added from Muse's review (December 2026): genre, language,
// series, narrators and listening, average rating, preorder money, TBR
// priority and age, and books finished by year and month. Like the rest of
// /stats, every figure is worked out in Postgres on each visit -- nothing is
// copied into a stats table, so nothing can go stale.

const TOP_N = 10;
// How many rows the short lists (series, in progress, oldest TBR) show.
const LIST_N = 10;

export interface SeriesRow {
  name: string;
  books: number;
  read: number;
}

export interface SeriesSummary {
  started: number;
  complete: number;
  waiting: number;
  list: SeriesRow[];
}

// Series counts from one row per series. A series counts as started when
// any of its books is read or being read, complete when every book of it in
// the catalog is read (the catalog may not hold the whole series), and
// waiting when it's started and still has unread books.
export function summarizeSeries(
  rows: { name: string; books: number; read: number; reading: number }[],
): SeriesSummary {
  let started = 0;
  let complete = 0;
  let waiting = 0;
  for (const row of rows) {
    const isStarted = row.read > 0 || row.reading > 0;
    if (!isStarted) continue;
    started++;
    if (row.read >= row.books) complete++;
    else waiting++;
  }
  const list = [...rows]
    .sort((a, b) => b.books - a.books || a.name.localeCompare(b.name))
    .slice(0, LIST_N)
    .map(({ name, books, read }) => ({ name, books, read }));
  return { started, complete, waiting, list };
}

// Counts recordings per narrator. Audiobookshelf keeps several narrators as
// one comma-separated string, so each name is counted on its own.
export function countNarrators(narrators: (string | null)[]): CountBucket[] {
  const counts = new Map<string, number>();
  for (const raw of narrators) {
    if (!raw) continue;
    const names = new Set(raw.split(",").map((n) => n.trim()).filter(Boolean));
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, TOP_N)
    .map(([label, count]) => ({ label, count }));
}

// Groups a free-text column (genre, language) case-insensitively, keeping
// the most common spelling as the label, with "Not set" last.
export function bucketFreeText(
  groups: { value: string | null; count: number }[],
): CountBucket[] {
  const byKey = new Map<string, { labels: Map<string, number>; count: number }>();
  let notSet = 0;
  for (const { value, count } of groups) {
    const trimmed = value?.trim() ?? "";
    if (!trimmed) {
      notSet += count;
      continue;
    }
    const key = trimmed.toLowerCase();
    const entry = byKey.get(key) ?? { labels: new Map(), count: 0 };
    entry.count += count;
    entry.labels.set(trimmed, (entry.labels.get(trimmed) ?? 0) + count);
    byKey.set(key, entry);
  }
  const buckets = [...byKey.values()]
    .map((entry) => ({
      label: [...entry.labels.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0],
      count: entry.count,
    }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  const top = buckets.slice(0, TOP_N);
  const rest = buckets.slice(TOP_N).reduce((sum, b) => sum + b.count, 0);
  return [
    ...top,
    ...(rest > 0 ? [{ label: "Everything else", count: rest }] : []),
    { label: "Not set", count: notSet },
  ];
}

const MONTH_LABELS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Twelve month buckets for one year, empty months included.
export function monthBuckets(rows: { month: number; count: number }[]): CountBucket[] {
  return MONTH_LABELS.map((label, i) => ({
    label,
    count: rows.find((r) => r.month === i + 1)?.count ?? 0,
  }));
}

export interface InProgressRow {
  bookId: string;
  title: string;
  progress: number;
}

export interface OldestTbrRow {
  id: string;
  title: string;
  addedAt: Date;
}

export interface MoreStats {
  genres: CountBucket[];
  languages: CountBucket[];
  series: SeriesSummary;
  narrators: CountBucket[];
  listening: {
    ownedSeconds: number;
    recordingsWithoutLength: number;
    listenedSeconds: number;
    inProgress: InProgressRow[];
  };
  averageRating: number | null;
  ratedBooks: number;
  money: {
    committedCents: number;
    committedCount: number;
    committedWithoutPrice: number;
    spentCents: number;
    spentCount: number;
    spentWithoutPrice: number;
    byStore: { store: string; committedCents: number; spentCents: number }[];
  };
  tbrPriority: CountBucket[];
  oldestTbr: OldestTbrRow[];
  goodreadsTbrRows: number;
  finished: {
    byYear: CountBucket[];
    year: number | null;
    byMonth: CountBucket[];
    readWithoutDate: number;
  };
}

// The date a book was read: its typed read date, else the latest date
// Audiobookshelf says one of its ebook or audiobook copies was finished.
// Same rule as bookReadDate in src/lib/readDate.ts.
const READ_DATE_SQL = `
  WITH abs_finished AS (
    SELECT "bookId", MAX("absFinishedAt") AS finished FROM "EbookCopy"
      WHERE "absFinishedAt" IS NOT NULL GROUP BY "bookId"
    UNION ALL
    SELECT "bookId", MAX("absFinishedAt") AS finished FROM "AudiobookCopy"
      WHERE "absFinishedAt" IS NOT NULL GROUP BY "bookId"
  ),
  read_dates AS (
    SELECT b.id, COALESCE(b."finishedOn"::timestamp, MAX(a.finished)) AS read_on
    FROM "Book" b
    LEFT JOIN abs_finished a ON a."bookId" = b.id
    WHERE b."readStatus" = 'READ'
    GROUP BY b.id, b."finishedOn"
  )
`;

export async function getMoreStats(): Promise<MoreStats> {
  const [
    genreGroups,
    languageGroups,
    seriesRows,
    narratorRows,
    durationAgg,
    recordingsWithoutLength,
    listenedAgg,
    inProgressRows,
    ratingAgg,
    preorders,
    priorityGroups,
    oldestTbr,
    goodreadsTbrRows,
    yearRows,
    readWithoutDateRows,
  ] = await Promise.all([
    prisma.book.groupBy({ by: ["genre"], _count: { _all: true } }),
    prisma.book.groupBy({ by: ["language"], _count: { _all: true } }),
    prisma.$queryRaw<{ name: string; books: number; read: number; reading: number }[]>`
      SELECT btrim("seriesName") AS name,
        COUNT(*)::int AS books,
        COUNT(*) FILTER (WHERE "readStatus" = 'READ')::int AS read,
        COUNT(*) FILTER (WHERE "readStatus" = 'READING')::int AS reading
      FROM "Book"
      WHERE "seriesName" IS NOT NULL AND btrim("seriesName") <> ''
      GROUP BY btrim("seriesName")
    `,
    prisma.audiobookCopy.findMany({ where: { narrator: { not: null } }, select: { narrator: true } }),
    prisma.audiobookCopy.aggregate({ _sum: { durationSeconds: true } }),
    prisma.audiobookCopy.count({ where: { durationSeconds: null } }),
    prisma.listeningSession.aggregate({ _sum: { secondsListened: true } }),
    // Started but not finished in Audiobookshelf, newest progress first.
    prisma.$queryRaw<InProgressRow[]>`
      SELECT b.id AS "bookId", b.title, MAX(c."absProgress")::float AS progress
      FROM (
        SELECT "bookId", "absProgress", "absProgressUpdatedAt" FROM "EbookCopy"
          WHERE "absProgress" > 0 AND NOT "absFinished"
        UNION ALL
        SELECT "bookId", "absProgress", "absProgressUpdatedAt" FROM "AudiobookCopy"
          WHERE "absProgress" > 0 AND NOT "absFinished"
      ) c
      JOIN "Book" b ON b.id = c."bookId"
      WHERE b."readStatus" IS DISTINCT FROM 'READ'
      GROUP BY b.id, b.title
      ORDER BY MAX(c."absProgressUpdatedAt") DESC NULLS LAST, b.title
      LIMIT ${LIST_N}
    `,
    prisma.book.aggregate({ _avg: { rating: true }, _count: { rating: true } }),
    prisma.preorder.findMany({
      where: { status: { in: ["ORDERED", "SHIPPED", "RECEIVED"] } },
      select: { status: true, priceCents: true, store: true },
    }),
    prisma.goodreadsTbrItem.groupBy({
      by: ["priority"],
      where: { owned: false },
      _count: { _all: true },
    }),
    // lastSyncedAt is never changed for a book added in the app, so it is
    // the day it was added. Books from the old Goodreads sync carry their
    // last sync time instead, not when they were shelved, so they're left
    // out of this list and counted separately.
    prisma.goodreadsTbrItem.findMany({
      where: { owned: false, source: "MANUAL" },
      orderBy: [{ lastSyncedAt: "asc" }, { title: "asc" }],
      take: LIST_N,
      select: { id: true, title: true, lastSyncedAt: true },
    }),
    prisma.goodreadsTbrItem.count({ where: { owned: false, NOT: { source: "MANUAL" } } }),
    prisma.$queryRawUnsafe<{ year: number; count: number }[]>(
      `${READ_DATE_SQL}
      SELECT EXTRACT(YEAR FROM read_on)::int AS year, COUNT(*)::int AS count
      FROM read_dates WHERE read_on IS NOT NULL
      GROUP BY year ORDER BY year`,
    ),
    prisma.$queryRawUnsafe<{ count: number }[]>(
      `${READ_DATE_SQL}
      SELECT COUNT(*)::int AS count FROM read_dates WHERE read_on IS NULL`,
    ),
  ]);

  const latestYear = yearRows.length > 0 ? yearRows[yearRows.length - 1].year : null;
  const monthRows =
    latestYear === null
      ? []
      : await prisma.$queryRawUnsafe<{ month: number; count: number }[]>(
          `${READ_DATE_SQL}
          SELECT EXTRACT(MONTH FROM read_on)::int AS month, COUNT(*)::int AS count
          FROM read_dates WHERE EXTRACT(YEAR FROM read_on) = $1
          GROUP BY month`,
          latestYear,
        );

  const committed = preorders.filter((p) => p.status === "ORDERED" || p.status === "SHIPPED");
  const received = preorders.filter((p) => p.status === "RECEIVED");
  const storeTotals = new Map<string, { committedCents: number; spentCents: number }>();
  for (const p of preorders) {
    const store = p.store?.trim() || "No store";
    const entry = storeTotals.get(store) ?? { committedCents: 0, spentCents: 0 };
    if (p.status === "RECEIVED") entry.spentCents += p.priceCents ?? 0;
    else entry.committedCents += p.priceCents ?? 0;
    storeTotals.set(store, entry);
  }

  const priorityCount = (value: "HIGH" | "MEDIUM" | "LOW" | null) =>
    priorityGroups.find((g) => g.priority === value)?._count._all ?? 0;

  return {
    genres: bucketFreeText(genreGroups.map((g) => ({ value: g.genre, count: g._count._all }))),
    languages: bucketFreeText(
      languageGroups.map((g) => ({ value: g.language, count: g._count._all })),
    ),
    series: summarizeSeries(seriesRows),
    narrators: countNarrators(narratorRows.map((r) => r.narrator)),
    listening: {
      ownedSeconds: durationAgg._sum.durationSeconds ?? 0,
      recordingsWithoutLength,
      listenedSeconds: listenedAgg._sum.secondsListened ?? 0,
      inProgress: inProgressRows,
    },
    averageRating: ratingAgg._avg.rating,
    ratedBooks: ratingAgg._count.rating,
    money: {
      committedCents: committed.reduce((sum, p) => sum + (p.priceCents ?? 0), 0),
      committedCount: committed.length,
      committedWithoutPrice: committed.filter((p) => p.priceCents === null).length,
      spentCents: received.reduce((sum, p) => sum + (p.priceCents ?? 0), 0),
      spentCount: received.length,
      spentWithoutPrice: received.filter((p) => p.priceCents === null).length,
      byStore: [...storeTotals.entries()]
        .map(([store, totals]) => ({ store, ...totals }))
        .sort(
          (a, b) =>
            b.committedCents + b.spentCents - (a.committedCents + a.spentCents) ||
            a.store.localeCompare(b.store),
        ),
    },
    tbrPriority: [
      { label: "High", count: priorityCount("HIGH") },
      { label: "Medium", count: priorityCount("MEDIUM") },
      { label: "Low", count: priorityCount("LOW") },
      { label: "Not set", count: priorityCount(null) },
    ],
    oldestTbr: oldestTbr.map((row) => ({ id: row.id, title: row.title, addedAt: row.lastSyncedAt })),
    goodreadsTbrRows,
    finished: {
      byYear: yearRows.map((r) => ({ label: String(r.year), count: r.count })),
      year: latestYear,
      byMonth: monthBuckets(monthRows),
      readWithoutDate: readWithoutDateRows[0]?.count ?? 0,
    },
  };
}
