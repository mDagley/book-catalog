import { getActivePreorders, summarizeCommitted } from "@/lib/preorders";
import { formatCents } from "@/lib/preorderFields";
import { PreorderCard, PreorderNav } from "@/components/PreorderList";
import { SavedNotice } from "@/components/SavedNotice";

export const dynamic = "force-dynamic";

// Outstanding preorders (ordered or shipped), earliest release first, with
// the dollars committed across them.
export default async function ActivePreordersPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const preorders = await getActivePreorders();
  const summary = summarizeCommitted(preorders);

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 font-display text-2xl font-semibold text-foreground-strong">
        Active preorders
      </h1>
      <PreorderNav current="active" />

      <p className="mb-4 text-foreground-strong" aria-live="polite">
        <span className="font-medium">{formatCents(summary.totalCents)}</span> committed across{" "}
        {summary.outstanding} {summary.outstanding === 1 ? "preorder" : "preorders"}
        {summary.withoutPrice > 0 &&
          ` (${summary.withoutPrice} ${summary.withoutPrice === 1 ? "has" : "have"} no price yet)`}
        .
      </p>

      {preorders.length === 0 ? (
        <p className="text-foreground/70">No outstanding preorders.</p>
      ) : (
        <ul className="space-y-2">
          {preorders.map((preorder) => (
            <PreorderCard key={preorder.id} preorder={preorder} />
          ))}
        </ul>
      )}
    </main>
  );
}
