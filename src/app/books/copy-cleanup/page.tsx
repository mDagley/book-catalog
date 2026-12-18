import Link from "next/link";
import { getCopyCleanupPlan } from "@/lib/copyCleanup";
import { collapseOtherCopies } from "@/lib/actions/copyCleanup";
import { SavedNotice } from "@/components/SavedNotice";
import { TicketCard } from "@/components/ui/TicketCard";
import { EmptyState } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

function plural(n: number, one: string, many: string): string {
  return `${n.toLocaleString()} ${n === 1 ? one : many}`;
}

export default async function CopyCleanupPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const plan = await getCopyCleanupPlan();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h1 className="page-title font-hand text-4xl text-foreground-strong">Repeated Copies</h1>
        <Link href="/books/duplicates" className="text-sm text-link underline">
          Back to duplicates
        </Link>
      </div>
      <p className="mb-4 text-sm text-foreground-muted">
        Some books from the original import have several copies with format &quot;Other&quot; that
        are identical in every detail, apart from a cover that only the oldest copy has. This page
        lists them. Nothing changes until you press the button, and then each of those books keeps
        its oldest copy.
      </p>

      <section className="mb-6">
        <h2 className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
          Identical copies to remove
        </h2>
        {plan.collapsible.length === 0 ? (
          <EmptyState>No book has identical extra copies.</EmptyState>
        ) : (
          <>
            <form action={collapseOtherCopies} className="mb-3">
              <button
                type="submit"
                className="rounded-full border-2 border-link px-4 py-1.5 text-sm font-semibold text-link"
              >
                Remove {plural(plan.copiesToRemove, "extra copy", "extra copies")} from{" "}
                {plural(plan.collapsible.length, "book", "books")}
              </button>
            </form>
            <ul className="space-y-2">
              {plan.collapsible.map((book) => (
                <TicketCard key={book.bookId} className="p-3 text-sm">
                  <Link href={`/books/${book.bookId}`} className="font-medium text-link underline">
                    {book.title}
                  </Link>
                  {book.author && <span className="text-foreground-muted"> by {book.author}</span>}
                  <p className="text-foreground-muted">
                    {book.copyCount} identical copies, keeps 1
                  </p>
                </TicketCard>
              ))}
            </ul>
          </>
        )}
      </section>

      {plan.ambiguous.length > 0 && (
        <section className="mb-6">
          <h2 className="section-title mb-1 font-display text-lg font-semibold text-foreground-strong">
            Check these yourself
          </h2>
          <p className="mb-2 text-sm text-foreground-muted">
            These books have more than one &quot;Other&quot; copy, but the copies differ in some
            detail or the book has copies in other formats too, so the button leaves them alone.
          </p>
          <ul className="space-y-2">
            {plan.ambiguous.map((book) => (
              <TicketCard key={book.bookId} className="p-3 text-sm">
                <Link href={`/books/${book.bookId}`} className="font-medium text-link underline">
                  {book.title}
                </Link>
                {book.author && <span className="text-foreground-muted"> by {book.author}</span>}
                <p className="text-foreground-muted">{book.copyCount} copies</p>
              </TicketCard>
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
