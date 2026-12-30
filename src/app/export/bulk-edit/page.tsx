import type { Metadata } from "next";
import Link from "next/link";
import { BulkEditForm } from "@/components/BulkEditForm";
import { BulkEditRules, CopyBulkEditRules, DecorBulkEditRules } from "@/components/BulkEditRules";
import { bulkEdit } from "@/lib/actions/bulkEdit";

export const metadata: Metadata = {
  title: "Bulk edit · Book Catalog",
};

export const dynamic = "force-dynamic";

// Change many catalog books, print copies or decor pictures at once by
// bringing back an edited Catalog, Copies or Decor download. See
// src/lib/bulkEditFields.ts, src/lib/copyBulkEdit.ts and
// src/lib/decorBulkEdit.ts for the rules.
export default function BulkEditPage() {
  return (
    <main className="mx-auto max-w-2xl space-y-3 p-4 text-sm">
      <h1 className="page-title font-hand text-4xl text-foreground-strong">Bulk edit</h1>
      <p>
        Download the{" "}
        <a href="/export/catalog" download className="text-link underline">
          Catalog CSV
        </a>
        , the{" "}
        <a href="/export/copies" download className="text-link underline">
          Copies CSV
        </a>{" "}
        (each print copy&apos;s format, edition, publisher, year and ISBN) or the{" "}
        <a href="/export/decor" download className="text-link underline">
          Decor CSV
        </a>
        , change any cells you like in a spreadsheet, save it as CSV, and choose it here. Press
        Preview to see every change before anything is saved.
      </p>
      <details className="rounded-2xl border-2 border-perforation bg-surface p-3">
        <summary className="cursor-pointer font-medium text-foreground">What can be changed in the catalog</summary>
        <div className="mt-2 space-y-2">
          <BulkEditRules listClass="list-disc space-y-1 pl-5" />
        </div>
      </details>
      <details className="rounded-2xl border-2 border-perforation bg-surface p-3">
        <summary className="cursor-pointer font-medium text-foreground">What can be changed in the copies</summary>
        <div className="mt-2 space-y-2">
          <CopyBulkEditRules listClass="list-disc space-y-1 pl-5" />
        </div>
      </details>
      <details className="rounded-2xl border-2 border-perforation bg-surface p-3">
        <summary className="cursor-pointer font-medium text-foreground">What can be changed in the decor</summary>
        <div className="mt-2 space-y-2">
          <DecorBulkEditRules listClass="list-disc space-y-1 pl-5" />
        </div>
      </details>
      <BulkEditForm action={bulkEdit} />
      <p>
        <Link href="/help#bulk-edit" className="text-link underline">
          More on the bulk edit
        </Link>
      </p>
    </main>
  );
}
