import Link from "next/link";
import { isPhotoReadingEnabled } from "@/lib/shelfScan";
import { ShelfScanForm } from "./ShelfScanForm";

// Reads the server's environment on each request, so turning the photo
// reader on (adding ANTHROPIC_API_KEY) shows up without a rebuild.
export const dynamic = "force-dynamic";

export default function ShelfScanPage() {
  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">Add a Shelf of Books</h1>
      <p className="mb-4 text-sm text-foreground-muted">
        Add several books at once from a photo of their spines or a list of titles. You check every match
        before anything is added. For one book with a barcode, the{" "}
        <Link href="/books/scan" className="text-link underline">
          scan page
        </Link>{" "}
        is quicker.
      </p>
      <ShelfScanForm photoReadingOn={isPhotoReadingEnabled()} />
    </main>
  );
}
