import Link from "next/link";
import { CoverBackfillForm } from "@/components/CoverBackfillForm";
import { coverBackfillAction } from "@/lib/actions/coverBackfill";
import { FIND_BATCH_SIZE, getBackfillStatus } from "@/lib/coverBackfill";

export const dynamic = "force-dynamic";

// The bulk cover fill (issue #125): finds covers by title and author for
// books the ISBN cover lookup can't help, and saves only the ones ticked.
// See src/lib/coverBackfill.ts for the rules.
export default async function CoverBackfillPage() {
  const [catalog, tbr] = await Promise.all([getBackfillStatus("catalog"), getBackfillStatus("tbr")]);
  return (
    <main className="mx-auto max-w-2xl p-4">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Find covers by title</h1>
        <Link href="/covers" className="text-sm text-link underline">
          Back to missing covers
        </Link>
      </div>
      <p className="mb-2 text-sm text-foreground-muted">
        For books with no cover, or no print cover (they show audiobook art until they get one), that
        the ISBN lookup can&apos;t help: no ISBN, or Open Library has no cover for the one they have. Each press of Find covers searches Open Library by title and
        author for the next {FIND_BATCH_SIZE} books and shows what it found. Nothing is saved until you tick a
        cover and press Save; saved covers are downloaded into the app like any other cover.
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        For books it can&apos;t find, you can{" "}
        <Link href="/covers/isbns" className="text-link underline">
          fill in ISBNs from a spreadsheet
        </Link>{" "}
        and the cover lookup fetches their covers, 25 books every 30 minutes, or pick a cover by hand on the
        book&apos;s page.
      </p>
      <CoverBackfillForm action={coverBackfillAction} statuses={{ catalog, tbr }} />
    </main>
  );
}
