import Link from "next/link";
import { copyCatalogToTracker, importReadingEntries } from "@/lib/actions/readingTracker";
import { CatalogCopyForm } from "@/components/CatalogCopyForm";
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
        Books already in your reading tracker are skipped, and so is anything that only might be, so
        you can check it. A book that&apos;s in your catalog but not yet in your tracker is added and
        linked to its catalog page. Nothing is added to your catalog.
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        Press Preview first to see what would happen. The{" "}
        <Link href="/help#reading-import" className="text-link underline">
          help page
        </Link>{" "}
        lists the columns and the words each one understands.
      </p>
      <ReadingImportForm action={importReadingEntries} />

      <section aria-labelledby="catalog-copy" className="mt-10 border-t-2 border-perforation pt-6">
        <h2 id="catalog-copy" className="mb-2 section-title text-2xl text-foreground-strong">
          Copy read books from your catalog
        </h2>
        <p className="mb-2 text-sm text-foreground-muted">
          Adds a tracker entry for each catalog book marked Read, Reading or Did Not Finish that the
          tracker doesn&apos;t have yet, with its rating and the day you read it, linked to its
          catalog page. To Read books aren&apos;t copied. Nothing already in your tracker or your
          catalog is changed, and pressing it again adds nothing new.
        </p>
        <p className="mb-4 text-sm text-foreground-muted">
          Press Preview first to see what would be copied. The preview also lists any book saved
          more than once in your catalog with different statuses, which you can merge or fix.
        </p>
        <CatalogCopyForm action={copyCatalogToTracker} />
      </section>
    </main>
  );
}
