import type { HTMLAttributes } from "react";
import { WashiTape, type WashiTone } from "@/components/Kawaii";

interface TicketCardProps extends HTMLAttributes<HTMLElement> {
  as?: "li" | "div";
  /** Adds a strip of washi tape across the top, for featured cards. */
  tape?: WashiTone;
}

// The index-card treatment used for book/copy listings: a white card with
// big rounded corners and a soft paper shadow (.paper-card in globals.css),
// optionally with a strip of washi tape on top. Renders as an <li> by
// default since most callers sit inside a <ul>/<ol>; pass `as="div"` for
// call sites that don't. Deliberately carries no padding of its own --
// every caller supplies it via `className` (e.g. `className="p-3"`), so
// there's no risk of a caller's padding override silently losing to this
// component's own.
export function TicketCard({ as = "li", tape, className = "", children, ...props }: TicketCardProps) {
  const Tag = as;
  return (
    <Tag {...props} className={`paper-card ${tape ? "relative" : ""} ${className}`}>
      {tape && <WashiTape tone={tape} />}
      {children}
    </Tag>
  );
}

// The stitched divider separating a card's title/author block from its
// metadata block.
export function TicketDivider() {
  return <hr className="my-2 border-t-2 border-dashed border-perforation" />;
}
