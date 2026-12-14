import { getActivePreorders, summarizeCommitted } from "@/lib/preorders";
import { formatCents } from "@/lib/preorderFields";
import { PreorderCard, PreorderNav } from "@/components/PreorderList";
import { SavedNotice } from "@/components/SavedNotice";
import { EmptyState } from "@/components/Kawaii";
import { ReceivePreorderButton } from "@/components/PreorderForm";
import { markPreorderReceived } from "@/lib/actions/preorders";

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
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">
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
        <EmptyState>No outstanding preorders.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {preorders.map((preorder) => (
            <PreorderCard key={preorder.id} preorder={preorder}>
              {/* Same action as the preorder's own page: adds the owned copy
                  and moves it to History. */}
              <div className="mt-2">
                <ReceivePreorderButton
                  action={markPreorderReceived.bind(null, preorder.id)}
                  title={preorder.title}
                />
              </div>
            </PreorderCard>
          ))}
        </ul>
      )}
    </main>
  );
}
