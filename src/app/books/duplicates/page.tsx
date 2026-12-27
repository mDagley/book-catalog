import Link from "next/link";
import {
  getDuplicateGroups,
  isFromBeforeServerStart,
  refreshDuplicateGroupsCache,
} from "@/lib/duplicates";
import { mergeBooks } from "@/lib/actions/duplicates";
import { removeTbrDuplicate } from "@/lib/actions/tbr";
import { findTbrDuplicateGroups } from "@/lib/tbrDuplicates";
import { SavedNotice } from "@/components/SavedNotice";
import { MergeButton } from "@/app/books/duplicates/MergeButton";
import { TicketCard } from "@/components/ui/TicketCard";
import { CoverThumbnail } from "@/components/CoverThumbnail";
import { EmptyState } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

export default async function DuplicateBooksPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string; mergeError?: string }>;
}) {
  const { saved, mergeError } = await searchParams;
  // Duplicate groups are computed at sync/create/merge time and persisted
  // (see refreshDuplicateGroupsCache() in duplicates.ts) rather than
  // recomputed on every page view. It is recomputed here when it was never
  // computed (a fresh install) or was computed before this server started,
  // since a deploy may have changed the matching rules.
  const cached = await getDuplicateGroups();
  const { groups, truncated } = isFromBeforeServerStart(cached.computedAt)
    ? await refreshDuplicateGroupsCache()
    : cached;
  const tbrGroups = await findTbrDuplicateGroups();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      {mergeError && (
        <p role="alert" className="mb-4 text-sm text-danger">
          Nothing was merged. {mergeError} The{" "}
          <Link href="/isbns" className="text-link underline">
            Copy ISBNs
          </Link>{" "}
          page shows each book&apos;s ISBNs.
        </p>
      )}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">
          Possible Duplicate Books
        </h1>
        <div className="flex flex-wrap gap-4 text-sm">
          <Link href="/books/copy-cleanup" className="text-link underline">
            Repeated copies
          </Link>
          <Link href="/books" className="text-link underline">
            Back to All Books
          </Link>
        </div>
      </div>
      <p className="mb-4 text-sm text-foreground-muted">
        Books grouped here have closely-matching titles and may be the same book split across
        multiple rows (e.g. a physical copy scanned separately from an already-owned ebook or
        audiobook). Review each group and, if they really are the same book, pick the one to keep
        — its title, author, and ISBN are kept as-is; the others&apos; physical copies and
        ebook/audiobook ownership move onto it as more editions, each keeping its own ISBN, and the
        other rows are removed.
      </p>
      {truncated && (
        <p className="mb-4 rounded-2xl border-2 border-dashed border-[#d8bb5c] bg-butter/50 px-4 py-2 text-sm text-foreground-strong">
          The last duplicate scan hit an internal safety limit before finishing — some duplicates
          may be missing below. This list is recomputed automatically whenever a book is added,
          edited, or synced, so it should resolve itself the next time that happens.
        </p>
      )}

      {groups.length === 0 && tbrGroups.length === 0 ? (
        <EmptyState>No likely duplicates found.</EmptyState>
      ) : groups.length === 0 ? null : (
        <ul className="space-y-6">
          {groups.map((group) => (
            <TicketCard key={group.books.map((book) => book.id).join(",")} className="p-3">
              <ul className="space-y-2">
                {group.books.map((book) => (
                  <li key={book.id} className="flex gap-3 rounded-2xl border-2 border-dashed border-perforation bg-surface p-2 text-sm">
                    <CoverThumbnail coverImagePath={book.coverImagePath} size="compact" />
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-foreground-strong">{book.title}</p>
                      {book.author && <p className="text-foreground-muted">{book.author}</p>}
                      {book.isbns.length > 0 && (
                        <p className="font-mono text-foreground-muted">
                          {book.isbns.length === 1 ? "ISBN" : "ISBNs"}: {book.isbns.join(", ")}
                        </p>
                      )}
                      <p className="text-foreground-muted">
                        {book.copiesCount} {book.copiesCount === 1 ? "copy" : "copies"}
                        {book.hasEbook ? ", ebook" : ""}
                        {book.hasAudiobook ? ", audiobook" : ""}
                      </p>
                      <form
                        action={mergeBooks.bind(
                          null,
                          book.id,
                          group.books.filter((other) => other.id !== book.id).map((other) => other.id),
                        )}
                      >
                        <MergeButton />
                      </form>
                    </div>
                  </li>
                ))}
              </ul>
            </TicketCard>
          ))}
        </ul>
      )}

      {tbrGroups.length > 0 && (
        <section className="mt-8">
          <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
            On your to-buy list
          </h2>
          <p className="mb-4 text-sm text-foreground-muted">
            Books saved on your to-buy list more than once, or already in your catalog under the same
            title or ISBN. These are never merged: press <strong>Remove</strong> to take a to-buy copy
            off the list.
          </p>
          <ul className="space-y-6">
            {tbrGroups.map((group) => (
              <TicketCard
                key={group.entries.map((entry) => `${entry.kind}:${entry.id}`).join(",")}
                className="p-3"
              >
                <ul className="space-y-2">
                  {group.entries.map((entry) => (
                    <li
                      key={`${entry.kind}:${entry.id}`}
                      className="flex gap-3 rounded-2xl border-2 border-dashed border-perforation bg-surface p-2 text-sm"
                    >
                      <CoverThumbnail coverImagePath={entry.coverImagePath} size="compact" />
                      <div className="min-w-0 flex-1">
                        <p className="font-medium text-foreground-strong">{entry.title}</p>
                        {entry.author && <p className="text-foreground-muted">{entry.author}</p>}
                        {entry.isbns.length > 0 && (
                          <p className="font-mono text-foreground-muted">
                            {entry.isbns.length === 1 ? "ISBN" : "ISBNs"}: {entry.isbns.join(", ")}
                          </p>
                        )}
                        <p className="flex flex-wrap items-center gap-2 text-foreground-muted">
                          <span
                            className={`sticker ${entry.kind === "tbr" ? "sticker-pink" : "sticker-aqua"}`}
                          >
                            {entry.kind === "tbr" ? "To-buy list" : "Catalog"}
                          </span>
                          {entry.detail}
                        </p>
                        {entry.kind === "tbr" ? (
                          <form action={removeTbrDuplicate.bind(null, entry.id)}>
                            <button
                              type="submit"
                              className="text-link underline"
                              aria-label={`Remove ${entry.title} from the to-buy list`}
                            >
                              Remove
                            </button>
                          </form>
                        ) : (
                          <Link href={`/books/${entry.id}`} className="text-link underline">
                            Open book
                          </Link>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </TicketCard>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
