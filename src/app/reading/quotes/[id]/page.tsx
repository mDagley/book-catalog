import Link from "next/link";
import { notFound } from "next/navigation";
import { ReadingNav } from "@/components/ReadingEntryList";
import { SavedNotice } from "@/components/SavedNotice";
import { QuoteCard } from "@/components/QuoteCard";
import { QuoteForm } from "@/components/QuoteForm";
import { deleteQuoteAction, updateQuoteAction } from "@/lib/actions/quotes";
import { isPhotoReadingEnabled } from "@/lib/photoUpload";
import { getQuote } from "@/lib/quotes";

export const dynamic = "force-dynamic";

const h2Class = "section-title font-display text-lg font-medium text-foreground-strong";

// One saved quote (issue #109): its shareable quote card, then Edit and
// Delete.
export default async function QuotePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const quote = await getQuote(id);
  if (!quote) notFound();

  return (
    <main className="mx-auto max-w-lg p-4">
      <SavedNotice code={saved} />
      <h1 className="page-title font-hand text-4xl text-foreground-strong">Quote card</h1>
      <p className="text-foreground-muted">
        From{" "}
        <Link href={`/reading/${quote.entry.id}#quotes`} className="text-link underline">
          {quote.entry.title}
        </Link>
        {quote.entry.author && ` by ${quote.entry.author}`}
      </p>
      <ReadingNav current={null} />

      <section className="mb-6 space-y-2" aria-labelledby="card">
        <h2 id="card" className={h2Class}>
          Share it
        </h2>
        <p className="text-sm text-foreground-muted">
          The picture is made on your device. Nothing is posted anywhere unless you share it yourself.
        </p>
        <QuoteCard text={quote.text} location={quote.location} entry={quote.entry} />
      </section>

      <section className="mb-6 space-y-2" aria-labelledby="edit">
        <h2 id="edit" className={h2Class}>
          Edit
        </h2>
        <QuoteForm
          action={updateQuoteAction.bind(null, quote.id)}
          defaults={{ text: quote.text, location: quote.location ?? "", note: quote.note ?? "" }}
          submitLabel="Save"
          photoEnabled={isPhotoReadingEnabled()}
        />
      </section>

      <form action={deleteQuoteAction.bind(null, quote.id)}>
        <button type="submit" className="text-sm text-danger underline">
          Delete this quote
        </button>
        <p className="mt-1 text-xs text-foreground-muted">Removes only this quote, not the book.</p>
      </form>
    </main>
  );
}
