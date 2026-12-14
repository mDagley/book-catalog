import type { ReadStatus } from "@prisma/client";
import { READ_STATUS_LABELS, ratingStars } from "@/components/ReadingProgressFields";
import { PandaStamp } from "@/components/PandaStamp";
import { TicketCard } from "@/components/ui/TicketCard";

// Grid card for the read-only public shelf. Deliberately its own component
// rather than CoverGridCard: it takes only the allow-listed public fields
// (see src/lib/publicShelf.ts), links nowhere (the detail and edit pages
// stay private), and loads covers from the public /shelf/covers route
// instead of the password-protected /api/covers.
export interface PublicBookCardData {
  title: string;
  author: string | null;
  coverFile: string | null;
  formats?: string[];
  readStatus?: ReadStatus | null;
  rating?: number | null;
  toBuy?: boolean;
}

export function publicCoverUrl(coverFile: string): string {
  return `/shelf/covers/${encodeURIComponent(coverFile)}`;
}

export function PublicBookCard({ book }: { book: PublicBookCardData }) {
  const meta = [
    ...(book.formats ?? []),
    ...(book.readStatus ? [READ_STATUS_LABELS[book.readStatus]] : []),
  ];

  return (
    <li data-testid="public-book" className="flex flex-col">
      <TicketCard as="div" className="flex h-full flex-col overflow-hidden p-0">
        <div className="relative aspect-[2/3] w-full bg-surface">
          {book.coverFile ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={publicCoverUrl(book.coverFile)}
              alt=""
              loading="lazy"
              className="h-full w-full object-cover"
            />
          ) : (
            <div
              className="flex h-full w-full items-center justify-center text-3xl text-foreground/40"
              aria-hidden="true"
            >
              📖
            </div>
          )}
          {book.readStatus === "READ" && (
            <PandaStamp
              title="Read"
              className="absolute right-2 top-2 h-5 w-5 rounded-full bg-background/80 p-0.5 text-status-positive"
            />
          )}
          {book.toBuy && (
            <span className="absolute left-2 top-2 rounded-full bg-background/80 px-2 py-0.5 font-mono text-[10px] uppercase tracking-wide text-foreground-strong">
              To buy
            </span>
          )}
        </div>
        <div className="flex-1 space-y-1 p-2">
          <p className="line-clamp-2 font-display text-sm font-semibold text-foreground-strong">
            {book.title}
          </p>
          {book.author && <p className="line-clamp-1 text-xs text-foreground/70">{book.author}</p>}
          {meta.length > 0 && (
            <p className="font-mono text-[10px] uppercase tracking-wide text-foreground/70">
              {meta.join(" · ")}
            </p>
          )}
          {book.rating !== null && book.rating !== undefined && (
            <p className="text-xs text-foreground/70" aria-label={`Rated ${book.rating} out of 5`}>
              {ratingStars(book.rating)}
            </p>
          )}
        </div>
      </TicketCard>
    </li>
  );
}
