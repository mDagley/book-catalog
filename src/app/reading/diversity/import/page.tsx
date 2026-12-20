import Link from "next/link";
import { ReadingNav } from "@/components/ReadingEntryList";
import { DiversityImportForm } from "@/components/DiversityImportForm";
import { importDiversityDetails } from "@/lib/actions/readingDiversity";

export const dynamic = "force-dynamic";

// Fills in many books' diversity details at once (issue #99). See
// src/lib/diversityImport.ts for the checks.
export default function DiversityImportPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Fill in diversity details</h1>
      <ReadingNav current={null} />
      <p className="mb-2 text-sm text-foreground-muted">
        Fill in the diversity details of many books already in your reading tracker at once, from a
        CSV or JSON file: each book&apos;s format, setting, translation and documented lead
        characters, its author&apos;s country, gender and whether they&apos;re a documented author of
        color, and the day it was finished. A row only fills in a book that is surely in your
        tracker; anything that only might be, or isn&apos;t there, is listed and nothing changes.
        Nothing is added to or removed from the tracker or your catalog.
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        Press Preview first to see what would happen. The{" "}
        <Link href="/help#reading-diversity" className="text-link underline">
          help page
        </Link>{" "}
        lists the columns and the words each one understands.
      </p>
      <DiversityImportForm action={importDiversityDetails} />
    </main>
  );
}
