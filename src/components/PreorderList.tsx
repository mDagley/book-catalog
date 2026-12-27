import Link from "next/link";
import { Sticker, PREORDER_STATUS_TONE } from "@/components/Kawaii";
import type { Preorder } from "@prisma/client";
import { TicketCard } from "@/components/ui/TicketCard";
import {
  PREORDER_FORMAT_LABELS,
  PREORDER_STATUS_LABELS,
  formatCents,
  formatDateOnly,
} from "@/lib/preorderFields";

// The links between the preorder views, shown at the top of each.
export function PreorderNav({ current }: { current: "active" | "candidates" | "history" | "new" }) {
  const links = [
    { key: "active", href: "/preorders", label: "Active preorders" },
    { key: "candidates", href: "/preorders/candidates", label: "Candidates" },
    { key: "history", href: "/preorders/history", label: "History" },
    { key: "new", href: "/preorders/new", label: "Add a preorder" },
  ] as const;
  return (
    <nav aria-label="Preorder views" className="mb-4 flex flex-wrap items-center gap-4 text-sm">
      {links.map((link) =>
        link.key === current ? (
          <span key={link.key} aria-current="page" className="sticker sticker-aqua text-sm">
            {link.label}
          </span>
        ) : (
          <Link key={link.key} href={link.href} className="text-link underline">
            {link.label}
          </Link>
        ),
      )}
      <Link href="/tbr" className="text-link underline">
        TBR
      </Link>
      <Link href="/tbr/coming-soon" className="text-link underline">
        Coming soon
      </Link>
    </nav>
  );
}

// One preorder as a card. Order details are shown only here, behind the
// login; the public shelf never reads preorders.
export function PreorderCard({
  preorder,
  children,
}: {
  preorder: Preorder;
  children?: React.ReactNode;
}) {
  const details = [
    preorder.format ? PREORDER_FORMAT_LABELS[preorder.format] : null,
    preorder.store,
    preorder.orderNumber ? `Order #${preorder.orderNumber}` : null,
    preorder.priceCents !== null ? formatCents(preorder.priceCents) : null,
  ].filter(Boolean);
  return (
    <TicketCard tape={preorder.status === "CANDIDATE" ? "sakura" : "aqua"} className="mt-2 p-4">
      <p className="font-display font-bold text-foreground-strong">
        <Link href={`/preorders/${preorder.id}`} className="underline">
          {preorder.title}
        </Link>
      </p>
      {preorder.author && <p className="text-sm text-foreground-muted">{preorder.author}</p>}
      <p className="my-1 flex flex-wrap items-center gap-x-1 text-sm text-foreground">
        <Sticker tone={PREORDER_STATUS_TONE[preorder.status]}>{PREORDER_STATUS_LABELS[preorder.status]}</Sticker>
        <span>
          {preorder.releaseDate
            ? ` · Releases ${formatDateOnly(preorder.releaseDate)}`
            : " · Release date not known"}
        </span>
      </p>
      {details.length > 0 && <p className="text-sm text-foreground-muted">{details.join(" · ")}</p>}
      {preorder.notes && <p className="text-sm text-foreground-muted">{preorder.notes}</p>}
      {children}
    </TicketCard>
  );
}
