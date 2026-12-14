import type { Metadata } from "next";
import Link from "next/link";

// The read-only public shelf: the one part of the site that opens without
// the owner's password (see src/lib/publicRoutes.ts). Kept out of search
// engines -- anyone with the link can look, but it isn't listed anywhere.
export const metadata: Metadata = {
  title: "Bookshelf",
  description: "A read-only view of a personal book catalog.",
  robots: { index: false, follow: false, nocache: true },
};

export default function ShelfLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto w-full max-w-6xl min-w-0 p-4">
      <nav className="mb-4 flex flex-wrap gap-4 text-sm" aria-label="Shelf sections">
        <Link href="/shelf" className="text-link underline">
          Catalog
        </Link>
        <Link href="/shelf/tbr" className="text-link underline">
          To read
        </Link>
      </nav>
      {children}
      <p className="mt-8 text-xs text-foreground-muted">A read-only view. Nothing here can be changed.</p>
    </div>
  );
}
