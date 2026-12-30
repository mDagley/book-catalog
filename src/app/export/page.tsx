import type { Metadata } from "next";
import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { EXPORT_DESCRIPTIONS, EXPORT_LISTS, type ExportList } from "@/lib/csvExport";

export const metadata: Metadata = {
  title: "Download lists · Book Catalog",
};

export const dynamic = "force-dynamic";

// Links to the CSV downloads (issue #101), with how many rows each holds
// right now. The files themselves come from src/app/export/[list]/route.ts.
export default async function ExportPage() {
  const [catalog, copies, tbr, reading, decor] = await Promise.all([
    prisma.book.count(),
    prisma.physicalCopy.count(),
    prisma.goodreadsTbrItem.count({ where: { owned: false } }),
    prisma.readingEntry.count(),
    prisma.decorAsset.count(),
  ]);
  const counts: Record<ExportList, number> = { catalog, copies, tbr, reading, decor };

  return (
    <main className="mx-auto max-w-2xl space-y-4 p-4 text-sm">
      <h1 className="page-title font-hand text-4xl text-foreground-strong">Download lists</h1>
      <p>
        Each list downloads as a CSV file with every row, however long the list is. The first row
        names the columns. Dates are written as YYYY-MM-DD, and a cell that starts with =, +, -
        or @ gets an apostrophe in front so a spreadsheet won&apos;t treat it as a formula.
      </p>
      <ul className="space-y-4">
        {EXPORT_LISTS.map((list) => {
          const info = EXPORT_DESCRIPTIONS[list];
          const count = counts[list];
          return (
            <li key={list} className="space-y-1">
              <h2 className="section-title font-display text-lg font-medium text-foreground-strong">
                {info.label}
              </h2>
              <p>
                {info.what} {count} {count === 1 ? "row" : "rows"}.
              </p>
              <p className="text-foreground-muted">
                Columns: <span className="font-mono text-xs">{info.columns.join(", ")}</span>
              </p>
              {/* A plain link, not next/link: it's a file download, not a page. */}
              <a href={`/export/${list}`} download className="text-link underline">
                Download {info.label} CSV
              </a>
            </li>
          );
        })}
      </ul>
      <p>
        To change many books, print copies or decor pictures at once, edit the Catalog, Copies or
        Decor download in a
        spreadsheet and bring it back on the{" "}
        <Link href="/export/bulk-edit" className="text-link underline">
          Bulk edit
        </Link>{" "}
        page. You&apos;ll see every change before it&apos;s saved.
      </p>
      <p>
        To give many books a genre and themes at once, fill in a download&apos;s genre and themes
        columns and bring it back on the{" "}
        <Link href="/tags/import" className="text-link underline">
          Fill in genres and themes
        </Link>{" "}
        page.
      </p>
      <p>
        <Link href="/" className="text-link underline">
          Back to the catalog
        </Link>
      </p>
    </main>
  );
}
