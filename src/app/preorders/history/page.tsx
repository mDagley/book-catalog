import Link from "next/link";
import { getPreorderHistory } from "@/lib/preorders";
import { formatDateOnly } from "@/lib/preorderFields";
import { PreorderCard, PreorderNav } from "@/components/PreorderList";

export const dynamic = "force-dynamic";

// Received and cancelled preorders, most recent first.
export default async function PreorderHistoryPage() {
  const history = await getPreorderHistory();

  return (
    <main className="mx-auto max-w-2xl p-4">
      <h1 className="mb-2 font-display text-2xl font-semibold text-foreground-strong">
        Preorder history
      </h1>
      <PreorderNav current="history" />

      {history.length === 0 ? (
        <p className="text-foreground/70">No received or cancelled preorders yet.</p>
      ) : (
        <ul className="space-y-2">
          {history.map((preorder) => (
            <PreorderCard key={preorder.id} preorder={preorder}>
              {preorder.status === "RECEIVED" && (
                <p className="mt-1 text-sm text-foreground/70">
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
