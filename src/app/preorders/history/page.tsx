import Link from "next/link";
import { getPreorderHistory } from "@/lib/preorders";
import { formatDateOnly } from "@/lib/preorderFields";
import { PreorderCard, PreorderNav } from "@/components/PreorderList";
import { EmptyState } from "@/components/Kawaii";

export const dynamic = "force-dynamic";

// Received and cancelled preorders, most recent first.
export default async function PreorderHistoryPage() {
  const history = await getPreorderHistory();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 page-title font-hand text-4xl text-foreground-strong">
        Preorder history
      </h1>
      <PreorderNav current="history" />

      {history.length === 0 ? (
        <EmptyState>No received or cancelled preorders yet.</EmptyState>
      ) : (
        <ul className="space-y-2">
          {history.map((preorder) => (
            <PreorderCard key={preorder.id} preorder={preorder}>
              {preorder.status === "RECEIVED" && (
                <p className="mt-1 text-sm text-foreground-muted">
                  Received {preorder.receivedAt ? formatDateOnly(preorder.receivedAt) : ""}
                  {preorder.bookId && (
                    <>
                      {" · "}
                      <Link href={`/books/${preorder.bookId}`} className="text-link underline">
                        Open the book
                      </Link>
                    </>
                  )}
                </p>
              )}
            </PreorderCard>
          ))}
        </ul>
      )}
    </main>
  );
}
