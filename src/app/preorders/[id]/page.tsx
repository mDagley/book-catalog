import Link from "next/link";
import { Sticker, PREORDER_STATUS_TONE } from "@/components/Kawaii";
import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { markPreorderReceived, removePreorder, savePreorder } from "@/lib/actions/preorders";
import { PreorderForm, ReceivePreorderButton } from "@/components/PreorderForm";
import { PreorderNav } from "@/components/PreorderList";
import { SavedNotice } from "@/components/SavedNotice";
import {
  OUTSTANDING_STATUSES,
  PREORDER_STATUS_LABELS,
  dateInputValue,
  formatDateOnly,
  priceInputValue,
} from "@/lib/preorderFields";

export const dynamic = "force-dynamic";

// One preorder or candidate: its details form (which is also how a candidate
// becomes a preorder: set Status to Ordered), the Mark received button while
// it's outstanding, and links to its TBR row or catalog book.
export default async function PreorderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ saved?: string }>;
}) {
  const { id } = await params;
  const { saved } = await searchParams;
  const preorder = await prisma.preorder.findUnique({
    where: { id },
    include: {
      book: { select: { id: true, title: true } },
      tbrItem: { select: { id: true, title: true } },
    },
  });
  if (!preorder) notFound();

  const outstanding = (OUTSTANDING_STATUSES as readonly string[]).includes(preorder.status);
  const received = preorder.status === "RECEIVED";
  const isCandidate = preorder.status === "CANDIDATE";

  return (
    <main className="mx-auto max-w-lg p-4">
      <SavedNotice code={saved} />
      <h1 className="page-title font-hand text-4xl text-foreground-strong">{preorder.title}</h1>
      {preorder.author && <p className="text-foreground-muted">{preorder.author}</p>}
      <p className="mb-2 text-foreground">
        Status:{" "}
        <Sticker tone={PREORDER_STATUS_TONE[preorder.status]}>{PREORDER_STATUS_LABELS[preorder.status]}</Sticker>
        {received && preorder.receivedAt && `, ${formatDateOnly(preorder.receivedAt)}`}
      </p>
      <PreorderNav current={isCandidate ? "candidates" : received || preorder.status === "CANCELLED" ? "history" : "active"} />

      <ul className="mb-4 space-y-1 text-sm">
        {preorder.book && (
          <li>
            In your catalog:{" "}
            <Link href={`/books/${preorder.book.id}`} className="text-link underline">
              {preorder.book.title}
            </Link>
          </li>
        )}
        {preorder.tbrItem && <li>On your TBR as &quot;{preorder.tbrItem.title}&quot;.</li>}
      </ul>

      {outstanding && (
        <section className="mb-6 space-y-2" aria-labelledby="receive">
          <h2 id="receive" className="section-title font-display text-lg font-medium text-foreground-strong">
            Has it arrived?
          </h2>
          <p className="text-sm text-foreground-muted">
            Marking it received adds an owned copy to your catalog with this preorder&apos;s format
            and notes, and moves it to the history.
          </p>
          <ReceivePreorderButton action={markPreorderReceived.bind(null, preorder.id)} />
        </section>
      )}

      <section className="space-y-2" aria-labelledby="details">
        <h2 id="details" className="section-title font-display text-lg font-medium text-foreground-strong">
          {isCandidate ? "Details, or convert to a preorder" : "Details"}
        </h2>
        {isCandidate && (
          <p className="text-sm text-foreground-muted">
            To turn this candidate into a preorder, set Status to Ordered, fill in the order details
            and press Save.
          </p>
        )}
        {received && (
          <p className="text-sm text-foreground-muted">
            This preorder was received, so its status stays Received. Its details can still be
            corrected.
          </p>
        )}
        <PreorderForm
          action={savePreorder.bind(null, preorder.id)}
          submitLabel="Save"
          statusLocked={received}
          defaults={{
            title: preorder.title,
            author: preorder.author ?? "",
            isbn: preorder.isbn ?? "",
            status: preorder.status,
            store: preorder.store ?? "",
            orderNumber: preorder.orderNumber ?? "",
            orderDate: dateInputValue(preorder.orderDate),
            priceCents: priceInputValue(preorder.priceCents),
            format: preorder.format ?? "",
            releaseDate: dateInputValue(preorder.releaseDate),
            notes: preorder.notes ?? "",
          }}
        />
      </section>

      <form action={removePreorder.bind(null, preorder.id)} className="mt-6">
        <button type="submit" className="text-sm text-danger underline">
          Delete this preorder
        </button>
        <p className="mt-1 text-xs text-foreground-muted">
          For a mistake. To keep a record of an order that won&apos;t come, set its status to
          Cancelled instead. Deleting never removes a copy from your catalog.
        </p>
      </form>
    </main>
  );
}
