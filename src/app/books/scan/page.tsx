import { ScanAddForm } from "./ScanAddForm";
import { SavedNotice } from "@/components/SavedNotice";

export default async function ScanAddPage({
  searchParams,
}: {
  searchParams: Promise<{ saved?: string | string[] }>;
}) {
  const { saved } = await searchParams;
  return (
    <main className="mx-auto max-w-lg p-4">
      <h1 className="mb-4 font-display text-2xl font-semibold text-foreground-strong">Scan a Book</h1>
      {/* Shown after "Save & Scan Another", which lands back here. */}
      <SavedNotice code={saved} />
      <ScanAddForm />
    </main>
  );
}
