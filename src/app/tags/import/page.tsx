import Link from "next/link";
import { TagImportForm } from "@/components/TagImportForm";
import { importTags } from "@/lib/actions/tags";

export const dynamic = "force-dynamic";

// Fills in many books' genre and themes at once (issue #112), from a CSV
// downloaded at /export with its genre and themes columns filled in. See
// src/lib/tagImport.ts for the rules.
export default function TagImportPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Fill in genres and themes</h1>
      <p className="mb-2 text-sm text-foreground-muted">
        Give many books a genre and themes at once. Download a list from the{" "}
        <Link href="/export" className="text-link underline">
          Download lists
        </Link>{" "}
        page, fill in its genre and themes columns (themes separated by semicolons or commas), and
        paste it or choose the file here. Rows are matched by their id, so each row only changes the
        book it came from. A blank cell changes nothing; to clear a genre or theme, edit the book
        itself. Nothing is added or removed.
      </p>
      <p className="mb-4 text-sm text-foreground-muted">
        Press Preview first to see what would change.{" "}
        <Link href="/help#tags" className="text-link underline">
          More on genres and themes
        </Link>
        .
      </p>
      <TagImportForm action={importTags} />
    </main>
  );
}
