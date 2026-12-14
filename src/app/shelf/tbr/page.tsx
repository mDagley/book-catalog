import { getPublicTbr } from "@/lib/publicShelf";
import { PublicBookCard } from "@/components/PublicBookCard";
import { EmptyState } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

// Public, read-only to-read list. Reads only through getPublicTbr, which
// leaves out retailer matches, prices and price history.
export default async function PublicTbrPage() {
  const items = await getPublicTbr();
  const toBuy = items.filter((item) => item.toBuy);
  const owned = items.filter((item) => !item.toBuy);

  return (
    <main className="space-y-6">
      <h1 className="page-title font-hand text-4xl text-foreground-strong">To read</h1>

      {items.length === 0 && <EmptyState>Nothing on the list yet.</EmptyState>}

      {toBuy.length > 0 && (
        <section aria-labelledby="to-buy">
          <h2 id="to-buy" className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
            Still to buy ({toBuy.length})
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
            {toBuy.map((item, index) => (
              <PublicBookCard key={`buy-${index}`} book={item} />
            ))}
          </ul>
        </section>
      )}

      {owned.length > 0 && (
        <section aria-labelledby="owned">
          <h2 id="owned" className="section-title mb-2 font-display text-lg font-semibold text-foreground-strong">
            Already on the shelf ({owned.length})
          </h2>
          <ul className="grid grid-cols-[repeat(auto-fill,minmax(160px,1fr))] gap-4">
            {owned.map((item, index) => (
              <PublicBookCard key={`owned-${index}`} book={item} />
            ))}
          </ul>
        </section>
      )}
    </main>
  );
}
