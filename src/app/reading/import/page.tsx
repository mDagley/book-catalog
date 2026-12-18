import Link from "next/link";
import { importReadingEntries } from "@/lib/actions/readingTracker";
import { ReadingImportForm } from "@/components/ReadingImportForm";
import { ReadingNav } from "@/components/ReadingEntryList";

export const dynamic = "force-dynamic";

// Adds many books to the reading tracker at once, for example a backfill
// from another reading app. See src/lib/readingImport.ts for the checks.
export default function ImportReadingEntriesPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">
        Import into your reading tracker
      </h1>
      <ReadingNav current="import" />
      <p className="mb-2 text-sm text-foreground-muted">
        Add many books at once from a CSV or JSON file, such as an export from another reading app.
        Books already in your catalog or reading tracker are skipped, and so is anything that only
        might be, so you can check it. Nothing is added to your catalog.
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        Press Preview first to see what would happen. The{" "}
        <Link href="/help#reading-import" className="text-link underline">
          help page
        </Link>{" "}
        lists the columns and the words each one understands.
      </p>
      <ReadingImportForm action={importReadingEntries} />
    </main>
  );
}
