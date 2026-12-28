import Link from "next/link";
import { IsbnImportForm } from "@/components/IsbnImportForm";
import { importIsbns } from "@/lib/actions/coverBackfill";

export const dynamic = "force-dynamic";

const DOWNLOADS = [
  {
    list: "catalog",
    label: "Download catalog books with no cover and no ISBN",
    note: "(one row per print copy, so each edition gets its own ISBN)",
  },
  { list: "tbr", label: "Download to-buy books with no cover and no ISBN", note: null },
] as const;

// The bulk ISBN fill (issue #125): download the books with no cover and no
// ISBN, fill in their ISBNs, and paste or upload the file back. See
// src/lib/isbnImport.ts for the rules.
export default function IsbnFillPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Fill in ISBNs</h1>
      <p className="mb-2 text-sm text-foreground-muted">
        Give many books an ISBN at once, so the cover lookup can find their covers. Download the
        list, fill in the isbn column (format it as text first, so the spreadsheet keeps every
        digit), and paste it or choose the file here. Rows are matched by their id, so each row only
        changes the copy or to-buy book it came from. A blank cell changes nothing, and an ISBN
        that&apos;s already on another book is refused.
      </p>
      <ul className="mb-2 list-disc space-y-1 pl-5 text-sm">
        {DOWNLOADS.map(({ list, label, note }) => (
          <li key={list}>
            <a href={`/covers/isbns/${list}`} download className="text-link underline">
              {label}
            </a>
            {note && ` ${note}`}
          </li>
        ))}
      </ul>
      <p className="mb-2 text-sm text-foreground-muted">
        To correct an ISBN that belongs to another format or edition, use{" "}
        <Link href="/isbns" className="text-link underline">
          Copy ISBNs
        </Link>
        .
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        Press Preview first to see what would be saved. Books with no ISBN can also be{" "}
        <Link href="/covers/backfill" className="text-link underline">
          searched by title
        </Link>
        .
      </p>
      <IsbnImportForm action={importIsbns} />
    </main>
  );
}
