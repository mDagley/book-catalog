import Link from "next/link";
import { Sticker, READING_STATUS_TONE } from "@/components/Kawaii";
import { TicketCard } from "@/components/ui/TicketCard";
import { formatDateOnly } from "@/lib/preorderFields";
import type { ReadingEntryWithBook } from "@/lib/readingTracker";
import {
  formatReadingRating,
  READING_SOURCE_LABELS,
  READING_STATUS_LABELS,
  READING_STATUS_OPTIONS,
  readingRatingStars,
  readingViewParam,
  type ReadingStatusValue,
} from "@/lib/readingTrackerFields";

// The links between the reading tracker's views, shown at the top of each.
// `current` is the view being shown, which isn't a link; an entry's own page
// passes null so every view stays a link back to its list. `counts` adds
// each status view's number of books, on the list page only. From a status
// view, "Add a book" starts the new book at that view's status.
export function ReadingNav({
  current,
  counts,
}: {
  current: ReadingStatusValue | "all" | "new" | "import" | null;
  counts?: Record<ReadingStatusValue, number>;
}) {
  const startStatus =
    current && current !== "all" && current !== "new" && current !== "import" ? current : null;
  const links: { key: string; href: string; label: string }[] = [
    { key: "all", href: "/reading", label: "All" },
    ...READING_STATUS_OPTIONS.map((opt) => ({
      key: opt.value,
      href: `/reading?status=${readingViewParam(opt.value)}`,
      label: counts ? `${opt.label} (${counts[opt.value]})` : opt.label,
    })),
    {
      key: "new",
      // From a status view, the new book starts with that view's status.
      href: startStatus ? `/reading/new?status=${readingViewParam(startStatus)}` : "/reading/new",
      label: "Add a book",
    },
    { key: "import", href: "/reading/import", label: "Import many" },
  ];
  return (
    <nav aria-label="Reading tracker views" className="mb-4 flex flex-wrap items-center gap-4 text-sm">
      {links.map((link) =>
        link.key === current ? (
          <span key={link.key} aria-current="page" className="sticker sticker-aqua text-sm">
            {link.label}
          </span>
        ) : (
          <Link key={link.key} href={link.href} className="text-link underline">
            {link.label}
          </Link>
        ),
      )}
    </nav>
  );
}

// One reading tracker entry as a card. Shown only behind the login; the
// public shelf never reads the tracker.
export function ReadingEntryCard({ entry }: { entry: ReadingEntryWithBook }) {
  const details = [
    entry.source ? READING_SOURCE_LABELS[entry.source] : null,
    entry.finishedOn ? `Finished ${formatDateOnly(entry.finishedOn)}` : null,
  ].filter(Boolean);
  return (
    <TicketCard className="mt-2 p-4">
      <p className="font-display font-bold text-foreground-strong">
        <Link href={`/reading/${entry.id}`} className="underline">
          {entry.title}
        </Link>
      </p>
      {entry.author && <p className="text-sm text-foreground-muted">{entry.author}</p>}
      <p className="my-1 flex flex-wrap items-center gap-x-2 text-sm text-foreground">
        <Sticker tone={READING_STATUS_TONE[entry.status] ?? "paper"}>
          {READING_STATUS_LABELS[entry.status] ?? entry.status}
        </Sticker>
        {entry.rating !== null && (
          <span aria-label={`Rated ${formatReadingRating(entry.rating)} of 5`}>
            {readingRatingStars(entry.rating)}
          </span>
        )}
      </p>
      {details.length > 0 && <p className="text-sm text-foreground-muted">{details.join(" · ")}</p>}
      {entry.book && (
        <p className="text-sm text-foreground-muted">
          In your catalog:{" "}
          <Link href={`/books/${entry.book.id}`} className="text-link underline">
            {entry.book.title}
          </Link>
        </p>
      )}
      {entry.notes && <p className="text-sm text-foreground-muted">{entry.notes}</p>}
    </TicketCard>
  );
}
