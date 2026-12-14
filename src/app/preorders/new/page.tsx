import { addPreorder } from "@/lib/actions/preorders";
import { PreorderForm } from "@/components/PreorderForm";
import { PreorderNav } from "@/components/PreorderList";

// Adds a preorder or candidate for a book that isn't on the TBR or in the
// catalog. Books on the TBR or in the catalog can be flagged with one tap
// from their own row or page instead.
export default function NewPreorderPage() {
  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="mb-2 font-display text-2xl font-semibold text-foreground-strong">
        Add a preorder
      </h1>
      <PreorderNav current="new" />
      <p className="mb-4 text-sm text-foreground/70">
        Leave the status at Candidate for a book you haven&apos;t ordered yet. Nothing is added to your
        catalog until the preorder is marked received.
      </p>
      <PreorderForm
        action={addPreorder}
        submitLabel="Save"
        defaults={{
          title: "",
          author: "",
          isbn: "",
          status: "CANDIDATE",
          store: "",
          orderNumber: "",
          orderDate: "",
          priceCents: "",
          format: "",
          releaseDate: "",
          notes: "",
        }}
      />
    </main>
  );
}
