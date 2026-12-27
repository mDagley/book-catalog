import { Fragment } from "react";
import Link from "next/link";
import type { ReadStatus } from "@prisma/client";
import type { SearchResult } from "@/lib/search";
import type { Density } from "@/lib/density";
import { FORMAT_LABELS } from "@/components/CopyFormFields";
import { READ_STATUS_LABELS, ratingStars } from "@/components/ReadingProgressFields";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { PandaStamp } from "@/components/PandaStamp";
import { TicketCard, TicketDivider } from "@/components/ui/TicketCard";

// `satisfies` (rather than `: Record<string, string>`) means a future
// ReadStatus enum value that's added to the Prisma schema but forgotten here
// fails at compile time instead of silently producing an undefined
// className at runtime.
// Each read status shows as its own pastel sticker (see .sticker in
// globals.css); the label text itself is unchanged.
const STATUS_CLASS = {
  READ: "sticker sticker-mint",
  READING: "sticker sticker-pink",
  TO_READ: "sticker sticker-lavender",
  DID_NOT_FINISH: "sticker sticker-paper",
  ON_HOLD: "sticker sticker-butter",
} satisfies Record<ReadStatus, string>;

export interface MetaPart {
  key: string;
  label: string;
  className?: string;
  ariaLabel?: string;
}

// Comfortable shows each physical copy's publisher/year; compact strips
// that down to just the format name -- per the design spec, publisher/year
// is "the bulk of today's meta line and rarely what you scan for".
export function buildMetaParts(result: SearchResult, density: Density): MetaPart[] {
  return [
    ...result.physicalCopies.map((copy) => ({
      key: `physical-${copy.id}`,
      label:
        density === "comfortable"
          ? `${FORMAT_LABELS[copy.format]}${copy.publisher ? `, ${copy.publisher}` : ""}${copy.publishYear ? ` ${copy.publishYear}` : ""}`
          : FORMAT_LABELS[copy.format],
    })),
    ...(result.hasEbook ? [{ key: "ebook", label: "Ebook" }] : []),
    ...(result.hasAudiobook ? [{ key: "audiobook", label: "Audiobook" }] : []),
    ...(result.readStatus
      ? [
          {
            key: "status",
            label: READ_STATUS_LABELS[result.readStatus],
            className: STATUS_CLASS[result.readStatus],
          },
        ]
      : []),
    ...(result.rating !== null
      ? [
          {
            key: "rating",
            label: ratingStars(result.rating),
            ariaLabel: `Rated ${result.rating} out of 5`,
          },
        ]
      : []),
    // Genre and themes (issue #112). Compact keeps only the genre.
    ...(result.genre ? [{ key: "genre", label: result.genre, ariaLabel: `Genre: ${result.genre}` }] : []),
    ...(density === "comfortable" && result.themes.length > 0
      ? [
          {
            key: "themes",
            label: result.themes.join(", "),
            ariaLabel: `Themes: ${result.themes.join(", ")}`,
          },
        ]
      : []),
    // Hand-set tags such as whose book it is (issue #116), in both
    // densities, since they decide which books are whose.
    ...(result.shelfTags.length > 0
      ? [
          {
            key: "shelfTags",
            label: `Tags: ${result.shelfTags.join(", ")}`,
            ariaLabel: `Tags: ${result.shelfTags.join(", ")}`,
          },
        ]
      : []),
  ];
}

// The name a screen reader or an AI agent hears for a row's link: the title,
// author and read status, the same facts the row shows. A bare title hid the
// row's status from anything that reads the page by its links (issue #91).
export function rowLinkLabel(result: SearchResult): string {
  return [
    result.title,
    result.author ? `by ${result.author}` : null,
    result.readStatus ? `Status: ${READ_STATUS_LABELS[result.readStatus]}` : "No status",
  ]
    .filter(Boolean)
    .join(", ");
}

// One catalog entry as rendered in a search/browse result list -- shared
// between the home page's unified search and /books' "All Books" browse
// view. `density` defaults to "comfortable" (the home page's own default;
// /books passes its own cookie-backed value explicitly).
export function CatalogResultCard({
  result,
  density = "comfortable",
}: {
  result: SearchResult;
  density?: Density;
}) {
  const metaParts = buildMetaParts(result, density);

  if (density === "compact") {
    const rowClassName =
      "paper-card relative flex items-center gap-3 p-2 hover:bg-surface-tint";
    const content = (
      <>
        {result.readStatus === "READ" && (
          <PandaStamp
            title="Read"
            className="absolute right-2 top-2 h-4 w-4 text-status-positive"
          />
        )}
        <CoverThumbnail coverImagePath={result.coverImagePath} size="compact" />
        <div className="min-w-0 flex-1">
          <p
            className="truncate font-display font-semibold text-foreground-strong"
            title={result.title}
          >
            {result.title}
          </p>
          {result.author && <p className="truncate text-sm text-foreground-muted">{result.author}</p>}
          {metaParts.length > 0 && (
            <p className="flex flex-wrap items-center font-mono text-xs uppercase tracking-wide text-foreground-muted">
              {metaParts.map((part, index) => (
                <Fragment key={part.key}>
                  {index > 0 && <span className="mx-1 text-foreground/40">·</span>}
                  <span className={part.className} aria-label={part.ariaLabel}>
                    {part.label}
                  </span>
                </Fragment>
              ))}
            </p>
          )}
        </div>
      </>
    );

    return (
      <li data-testid="catalog-row">
        {result.bookId ? (
          <Link href={`/books/${result.bookId}`} className={rowClassName} aria-label={rowLinkLabel(result)}>
            {content}
          </Link>
        ) : (
          <div className={rowClassName}>{content}</div>
        )}
      </li>
    );
  }

  return (
    <TicketCard className="relative p-4" data-testid="catalog-row">
      {result.readStatus === "READ" && (
        <PandaStamp title="Read" className="absolute right-3 top-3 h-5 w-5 text-status-positive" />
      )}
      <CoverThumbnail coverImagePath={result.coverImagePath} className="mb-2" />
      <p className="font-display font-semibold text-foreground-strong">{result.title}</p>
      {result.author && <p className="text-sm text-foreground-muted">{result.author}</p>}
      {metaParts.length > 0 && (
        <>
          <TicketDivider />
          <p className="flex flex-wrap items-center font-mono text-xs uppercase tracking-wide text-foreground-muted">
            {metaParts.map((part, index) => (
              <Fragment key={part.key}>
                {index > 0 && <span className="mx-1 text-foreground/40">·</span>}
                <span className={part.className} aria-label={part.ariaLabel}>
                  {part.label}
                </span>
              </Fragment>
            ))}
          </p>
        </>
      )}
      {result.bookId && (
        <Link
          href={`/books/${result.bookId}`}
          className="mt-2 inline-block text-sm text-link underline"
          aria-label={`View details: ${rowLinkLabel(result)}`}
        >
          View details
        </Link>
      )}
    </TicketCard>
  );
}
