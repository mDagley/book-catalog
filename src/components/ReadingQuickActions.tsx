import Link from "next/link";
import { markReadingEntryFinishedAction } from "@/lib/actions/readingTracker";
import { TimeZoneInput } from "@/components/ReadingTimer";

// The three things done most while reading (issue #178), one tap each:
// update progress, add a quote, and mark the book finished. Shown on the
// home page's Reading now strip, on Currently Reading cards in the reading
// tracker, and at the top of an entry's own page (inPage, where the first
// two jump down the page instead of opening it).
//
// Finished posts straight away (markReadingEntryFinishedAction): Read,
// finished today in the browser's time zone. It's left off a book that is
// already Read.
const chipClass =
  "sticker sticker-button min-h-9 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-link";

export function ReadingQuickActions({
  entry,
  inPage = false,
}: {
  entry: { id: string; title: string; status: string };
  inPage?: boolean;
}) {
  const base = inPage ? "" : `/reading/${entry.id}`;
  // Named for the book on lists, where several rows have the same buttons.
  const forBook = inPage ? "" : ` for ${entry.title}`;
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Link href={`${base}#progress`} className={`${chipClass} sticker-paper`} aria-label={`Update progress${forBook}`}>
        Update progress
      </Link>
      <Link
        href={`${inPage ? `/reading/${entry.id}` : base}?quote=1#add-quote`}
        className={`${chipClass} sticker-paper`}
        aria-label={`Add a quote${forBook}`}
      >
        Add a quote
      </Link>
      {entry.status !== "READ" && (
        <form action={markReadingEntryFinishedAction.bind(null, entry.id)}>
          <TimeZoneInput />
          <button type="submit" className={`${chipClass} sticker-mint`} aria-label={`Mark finished${forBook}`}>
            Finished
          </button>
        </form>
      )}
    </div>
  );
}
