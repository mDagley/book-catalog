import Link from "next/link";
import { Sticker, READING_STATUS_TONE } from "@/components/Kawaii";
import { TicketCard } from "@/components/ui/TicketCard";
import { formatDateOnly } from "@/lib/preorderFields";
import type { ReadingEntryWithBook } from "@/lib/readingTracker";
import { ProgressLine } from "@/components/ProgressBar";
import { statusShowsProgress } from "@/lib/formatProgressFields";
import { ReadingQuickActions } from "@/components/ReadingQuickActions";
import {
  formatReadingRating,
  NEEDS_RATING_LABEL,
  NEEDS_RATING_PARAM,
  NEEDS_RATING_VIEW,
  READING_SOURCE_LABELS,
  READING_STATUS_LABELS,
  READING_STATUS_OPTIONS,
  readingRatingStars,
  readingStatusTakesRating,
  readingViewParam,
  type ReadingListView,
  type ReadingStatusValue,
} from "@/lib/readingTrackerFields";

// The links between the reading tracker's views, shown at the top of each.
// `current` is the view being shown, which isn't a link; an entry's own page
// passes null so every view stays a link back to its list. `counts` adds
// each view's number of books, on the list page only. From a status view,
// "Add a book" starts the new book at that view's status; from Needs
// rating, at Read. Needs rating sits right after Read, the books it's from.
export function ReadingNav({
  current,
  counts,
}: {
  current: ReadingListView | "all" | "new" | "import" | "stats" | "days" | "quotes" | null;
  counts?: Record<ReadingListView, number>;
}) {
  const startStatus: ReadingStatusValue | null =
    current === NEEDS_RATING_VIEW
      ? "READ"
      : current &&
          current !== "all" &&
          current !== "new" &&
          current !== "import" &&
          current !== "stats" &&
          current !== "days" &&
          current !== "quotes"
        ? current
        : null;
  const withCount = (label: string, view: ReadingListView) =>
    counts ? `${label} (${counts[view]})` : label;
  const links: { key: string; href: string; label: string }[] = [
    { key: "all", href: "/reading", label: "All" },
    ...READING_STATUS_OPTIONS.flatMap((opt) => {
      const link = {
        key: opt.value,
        href: `/reading?status=${readingViewParam(opt.value)}`,
        label: withCount(opt.label, opt.value),
      };
      if (opt.value !== "READ") return [link];
      return [
        link,
        {
          key: NEEDS_RATING_VIEW,
          href: `/reading?status=${NEEDS_RATING_PARAM}`,
          label: withCount(NEEDS_RATING_LABEL, NEEDS_RATING_VIEW),
        },
      ];
    }),
    {
      key: "new",
      // From a status view, the new book starts with that view's status.
      href: startStatus ? `/reading/new?status=${readingViewParam(startStatus)}` : "/reading/new",
      label: "Add a book",
    },
    { key: "import", href: "/reading/import", label: "Import many" },
    { key: "days", href: "/reading/days", label: "Reading days" },
    { key: "quotes", href: "/reading/quotes", label: "Quotes" },
    { key: "stats", href: "/reading/stats", label: "Diversity stats" },
  ];
  // One row of chips (issue #178): on a phone it scrolls sideways rather
  // than wrapping into a tall block of links above the list.
  return (
    <nav aria-label="Reading tracker views" className="chip-row mb-4 text-sm">
      {links.map((link) =>
        link.key === current ? (
          <span key={link.key} aria-current="page" className="sticker sticker-aqua shrink-0 px-3 text-sm leading-8">
            {link.label}
          </span>
        ) : (
          <Link
            key={link.key}
            href={link.href}
            className="sticker sticker-paper sticker-button shrink-0 px-3 text-sm leading-8 focus:outline-none focus:ring-2 focus:ring-link"
          >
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
  // Genre and themes (issue #112).
  const tags = [entry.genre, entry.themes.length > 0 ? entry.themes.join(", ") : null].filter(Boolean);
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
        {entry.rating !== null && readingStatusTakesRating(entry.status) && (
          <span aria-label={`Rated ${formatReadingRating(entry.rating)} of 5`}>
            {readingRatingStars(entry.rating)}
          </span>
        )}
      </p>
      {entry.progress?.[0] && statusShowsProgress(entry.status) && (
        <div className="my-1">
          <ProgressLine progress={entry.progress[0]} />
        </div>
      )}
      {details.length > 0 && <p className="text-sm text-foreground-muted">{details.join(" · ")}</p>}
      {tags.length > 0 && <p className="text-sm text-foreground-muted">{tags.join(" · ")}</p>}
      {entry.book && (
        <p className="text-sm text-foreground-muted">
          In your catalog:{" "}
          <Link href={`/books/${entry.book.id}`} className="text-link underline">
            {entry.book.title}
          </Link>
        </p>
      )}
      {entry.notes && <p className="text-sm text-foreground-muted">{entry.notes}</p>}
      {/* One-tap reading actions on books being read (issue #178). */}
      {entry.status === "READING" && (
        <div className="mt-2">
          <ReadingQuickActions entry={entry} />
        </div>
      )}
    </TicketCard>
  );
}
