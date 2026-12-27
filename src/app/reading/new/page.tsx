import { addReadingEntry } from "@/lib/actions/readingTracker";
import { ReadingEntryForm } from "@/components/ReadingEntryForm";
import { ReadingNav } from "@/components/ReadingEntryList";
import { parseReadingViewParam, readingViewParam } from "@/lib/readingTrackerFields";

// Adds a book to the reading tracker. A library or borrowed book goes here,
// not on /books/new, which records an owned copy.
export default async function NewReadingEntryPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string | string[] }>;
}) {
  // The status view the owner came from, if any, is the form's starting
  // status (for example "Add a book" from the Read view starts at Read).
  const { status: statusParam } = await searchParams;
  const status = parseReadingViewParam(statusParam) ?? "READ";
  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">
        Add to your reading tracker
      </h1>
      <ReadingNav current="new" />
      <p className="mb-4 text-sm text-foreground-muted">
        For any book you read, including library and borrowed books. Nothing is added to your
        catalog. If you own the book, you can link this entry to it after saving.
      </p>
      <ReadingEntryForm
        key={readingViewParam(status)}
        action={addReadingEntry}
        submitLabel="Save"
        defaults={{
          title: "",
          author: "",
          status,
          rating: "",
          source: "",
          finishedOn: "",
          notes: "",
          genre: "",
          themes: "",
        }}
      />
    </main>
  );
}
