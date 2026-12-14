import Link from "next/link";
import { getCandidates } from "@/lib/preorders";
import { removeCandidate } from "@/lib/actions/preorders";
import { PreorderCard, PreorderNav } from "@/components/PreorderList";
import { SavedNotice } from "@/components/SavedNotice";

export const dynamic = "force-dynamic";

// Books flagged as wanted for preorder but not ordered yet, earliest known
// release first.
export default async function PreorderCandidatesPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string }>;
}) {
  const { saved } = await searchParams;
  const candidates = await getCandidates();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <SavedNotice code={saved} />
      <h1 className="mb-2 font-display text-2xl font-semibold text-foreground-strong">
        Preorder candidates
      </h1>
      <PreorderNav current="candidates" />
      <p className="mb-4 text-sm text-foreground/70">
        Books you&apos;d like to preorder but haven&apos;t ordered. Open one to add its order details
        and set its status to Ordered.
      </p>

      {candidates.length === 0 ? (
        <p className="text-foreground/70">No preorder candidates.</p>
      ) : (
        <ul className="space-y-2">
          {candidates.map((candidate) => (
            <PreorderCard key={candidate.id} preorder={candidate}>
              <div className="mt-2 flex flex-wrap gap-3 text-sm">
                <Link href={`/preorders/${candidate.id}`} className="text-link underline">
                  Convert to a preorder
                </Link>
                <form action={removeCandidate.bind(null, candidate.id)}>
                  <button
                    type="submit"
                    className="text-link underline"
                    aria-label={`Unflag ${candidate.title} as a preorder candidate`}
                  >
                    Unflag
                  </button>
                </form>
              </div>
            </PreorderCard>
          ))}
        </ul>
      )}
    </main>
  );
}
