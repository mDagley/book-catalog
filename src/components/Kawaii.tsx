import type { ReactNode } from "react";
import { PetalsToggle } from "@/components/PetalsToggle";

// The kawaii stationery decorations: the panda mascot, sakura sprigs, washi
// tape, sticker badges and the falling-petal background. Everything here is
// decoration only -- every illustration is aria-hidden, and none of it
// changes a label, a link name or a button name, so people and AI agents
// using the site read exactly the same page as before.

const INK = "#4A3F45";
const BLOSSOM = "#F7C8D8";
const BLOSSOM_EDGE = "#E39AB5";
const BLUSH = "#F7C8D8";
const BRANCH = "#9C7F72";

export type PastelTone = "aqua" | "pink" | "lavender" | "butter" | "mint" | "paper";
export type WashiTone = "aqua" | "pink" | "lavender" | "butter" | "sakura";

// A five-petal cherry blossom centered on (x, y).
function Blossom({ x, y, r = 6, rotate = 0 }: { x: number; y: number; r?: number; rotate?: number }) {
  const petal = `M0 0C${-r * 0.42} ${-r * 0.28} ${-r * 0.45} ${-r * 0.9} 0 ${-r}C${r * 0.45} ${-r * 0.9} ${r * 0.42} ${-r * 0.28} 0 0Z`;
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`}>
      {[0, 72, 144, 216, 288].map((angle) => (
        <path
          key={angle}
          d={petal}
          transform={`rotate(${angle})`}
          fill={BLOSSOM}
          stroke={BLOSSOM_EDGE}
          strokeWidth={0.7}
        />
      ))}
      <circle r={r * 0.22} fill={BLOSSOM_EDGE} />
    </g>
  );
}

// A small sakura branch for page corners. `flip` mirrors it for the right
// side of the page.
export function SakuraSprig({ className, flip = false }: { className?: string; flip?: boolean }) {
  return (
    <svg viewBox="0 0 120 70" className={className} aria-hidden="true" focusable="false">
      <g transform={flip ? "translate(120 0) scale(-1 1)" : undefined}>
        <path
          d="M-2 8C22 14 40 22 58 36 72 47 86 52 106 54"
          fill="none"
          stroke={BRANCH}
          strokeWidth={3}
          strokeLinecap="round"
        />
        <path d="M40 23C44 12 52 8 60 6" fill="none" stroke={BRANCH} strokeWidth={2} strokeLinecap="round" />
        <path d="M72 46C74 56 70 62 66 66" fill="none" stroke={BRANCH} strokeWidth={2} strokeLinecap="round" />
        <Blossom x={24} y={14} r={8} rotate={10} />
        <Blossom x={60} y={7} r={7} rotate={-20} />
        <Blossom x={58} y={38} r={9} rotate={30} />
        <Blossom x={92} y={52} r={7.5} rotate={-8} />
        <Blossom x={66} y={64} r={5.5} rotate={40} />
        <ellipse cx={106} cy={54} rx={3} ry={4.2} fill={BLOSSOM} stroke={BLOSSOM_EDGE} strokeWidth={0.7} />
        <ellipse cx={8} cy={8} rx={2.6} ry={3.6} fill={BLOSSOM} stroke={BLOSSOM_EDGE} strokeWidth={0.7} />
      </g>
    </svg>
  );
}

// The mascot: a round panda reading an aqua book. `branch` adds a blossom
// branch over its head -- the signature panda-under-sakura pairing used in
// the masthead.
export function PandaReading({ className, branch = false }: { className?: string; branch?: boolean }) {
  return (
    <svg viewBox="0 0 120 112" className={className} aria-hidden="true" focusable="false">
      {branch && (
        <g>
          <path
            d="M4 14C30 6 58 8 84 4 98 2 108 4 118 10"
            fill="none"
            stroke={BRANCH}
            strokeWidth={2.6}
            strokeLinecap="round"
          />
          <Blossom x={16} y={12} r={7} rotate={15} />
          <Blossom x={96} y={6} r={8} rotate={-10} />
          <Blossom x={112} y={14} r={5} rotate={30} />
        </g>
      )}
      {/* Body */}
      <ellipse cx={60} cy={88} rx={32} ry={22} fill="#FFFFFF" stroke={INK} strokeWidth={2.2} />
      {/* Ears */}
      <circle cx={37} cy={28} r={9.5} fill={INK} />
      <circle cx={83} cy={28} r={9.5} fill={INK} />
      {/* Head */}
      <circle cx={60} cy={50} r={27} fill="#FFFFFF" stroke={INK} strokeWidth={2.2} />
      {/* Eye patches, eyes looking down at the book */}
      <ellipse cx={48} cy={52} rx={6.2} ry={8.4} transform="rotate(28 48 52)" fill={INK} />
      <ellipse cx={72} cy={52} rx={6.2} ry={8.4} transform="rotate(-28 72 52)" fill={INK} />
      <circle cx={49} cy={55} r={2.1} fill="#FFFFFF" />
      <circle cx={71} cy={55} r={2.1} fill="#FFFFFF" />
      {/* Blush, nose and a tiny smile */}
      <ellipse cx={40} cy={63} rx={4.4} ry={2.6} fill={BLUSH} />
      <ellipse cx={80} cy={63} rx={4.4} ry={2.6} fill={BLUSH} />
      <ellipse cx={60} cy={62} rx={3.2} ry={2.2} fill={INK} />
      <path d="M56.5 66.5Q60 69.5 63.5 66.5" fill="none" stroke={INK} strokeWidth={1.6} strokeLinecap="round" />
      {/* Open aqua book */}
      <path d="M60 80C50 75 40 75 30 78V100C40 97 50 97 60 102Z" fill="#FFFFFF" stroke="#5FB3AD" strokeWidth={2} strokeLinejoin="round" />
      <path d="M60 80C70 75 80 75 90 78V100C80 97 70 97 60 102Z" fill="#FFFFFF" stroke="#5FB3AD" strokeWidth={2} strokeLinejoin="round" />
      <path d="M30 100C40 97 50 97 60 102 70 97 80 97 90 100V104C80 101 70 101 60 106 50 101 40 101 30 104Z" fill="#9FD8D4" stroke="#5FB3AD" strokeWidth={1.6} strokeLinejoin="round" />
      <path d="M36 84Q44 82 54 85M36 89Q44 87 54 90M66 85Q76 82 84 84M66 90Q76 87 84 89" fill="none" stroke="#B9DCD8" strokeWidth={1.4} strokeLinecap="round" />
      {/* Paws holding the book */}
      <ellipse cx={30} cy={90} rx={7} ry={8.5} fill={INK} />
      <ellipse cx={90} cy={90} rx={7} ry={8.5} fill={INK} />
    </svg>
  );
}

// A panda peeking over the top edge of a card: ears, the top of its head
// and two paws gripping the edge. Place it absolutely, just above a card.
export function PandaPeek({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 80 40" className={className} aria-hidden="true" focusable="false">
      <circle cx={22} cy={12} r={7} fill={INK} />
      <circle cx={58} cy={12} r={7} fill={INK} />
      <path d="M17 40A23 23 0 0 1 63 40Z" fill="#FFFFFF" stroke={INK} strokeWidth={2} />
      <ellipse cx={31} cy={31} rx={4.6} ry={6} transform="rotate(25 31 31)" fill={INK} />
      <ellipse cx={49} cy={31} rx={4.6} ry={6} transform="rotate(-25 49 31)" fill={INK} />
      <circle cx={32} cy={30} r={1.6} fill="#FFFFFF" />
      <circle cx={48} cy={30} r={1.6} fill="#FFFFFF" />
      <ellipse cx={40} cy={37.5} rx={2.4} ry={1.6} fill={INK} />
      <ellipse cx={12} cy={37} rx={6} ry={4} fill={INK} />
      <ellipse cx={68} cy={37} rx={6} ry={4} fill={INK} />
    </svg>
  );
}

// A tiny paw print, used as a row of decorative footprints.
export function PawPrint({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 20 20" className={className} aria-hidden="true" focusable="false">
      <ellipse cx={10} cy={13} rx={4.6} ry={3.8} fill="currentColor" />
      <circle cx={4.4} cy={8.2} r={1.9} fill="currentColor" />
      <circle cx={8} cy={5} r={1.9} fill="currentColor" />
      <circle cx={12} cy={5} r={1.9} fill="currentColor" />
      <circle cx={15.6} cy={8.2} r={1.9} fill="currentColor" />
    </svg>
  );
}

// A strip of washi tape across the top of a featured card. The card needs
// `relative` positioning (TicketCard adds it when given a `tape` tone).
export function WashiTape({ tone = "aqua", className = "" }: { tone?: WashiTone; className?: string }) {
  return <span aria-hidden="true" className={`washi washi-${tone} ${className}`} />;
}

// A little status sticker: a pill with a stitched (dashed) edge, one
// pastel per status. The text is the label itself, unchanged.
export function Sticker({
  tone,
  children,
  className = "",
  ...props
}: {
  tone: PastelTone;
  children: ReactNode;
  className?: string;
  "aria-label"?: string;
}) {
  return (
    <span {...props} className={`sticker sticker-${tone} ${className}`}>
      {children}
    </span>
  );
}

// One sticker color per reading tracker status (keys match
// READING_STATUS_LABELS in src/lib/readingTrackerFields.ts).
export const READING_STATUS_TONE: Record<string, PastelTone> = {
  READING: "aqua",
  TO_READ: "butter",
  READ: "mint",
  DID_NOT_FINISH: "paper",
};

// One sticker color per preorder status (keys match PREORDER_STATUS_LABELS).
export const PREORDER_STATUS_TONE: Record<string, PastelTone> = {
  CANDIDATE: "pink",
  ORDERED: "butter",
  SHIPPED: "aqua",
  RECEIVED: "mint",
  CANCELLED: "paper",
};

// An empty list: the reading panda with the page's own message in the
// handwritten font. The message text is passed in unchanged, so the
// wording people and agents look for ("No matches found.") stays the same.
export function EmptyState({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 py-8 text-center">
      <PandaReading className="h-24 w-24" />
      <p className="max-w-sm font-hand text-xl text-foreground-muted">{children}</p>
    </div>
  );
}

// A few blossom petals drifting down behind the page. Slow (25 to 40
// seconds a fall) and sparse (nine petals), purely decorative, and hidden
// entirely when the visitor's system asks for reduced motion (see
// globals.css).
const PETALS = [
  { left: "6%", size: 11, duration: 31, delay: -4 },
  { left: "17%", size: 8, duration: 38, delay: -22 },
  { left: "29%", size: 12, duration: 27, delay: -13 },
  { left: "41%", size: 9, duration: 35, delay: -30 },
  { left: "54%", size: 10, duration: 29, delay: -8 },
  { left: "66%", size: 8, duration: 40, delay: -18 },
  { left: "77%", size: 12, duration: 33, delay: -26 },
  { left: "88%", size: 9, duration: 26, delay: -2 },
  { left: "95%", size: 10, duration: 37, delay: -15 },
];

export function FallingPetals() {
  return (
    <div aria-hidden="true" className="pointer-events-none fixed inset-0 -z-10 overflow-hidden">
      {PETALS.map((petal) => (
        <span
          key={petal.left}
          className="petal"
          style={{
            left: petal.left,
            width: petal.size,
            height: petal.size,
            animationDuration: `${petal.duration}s`,
            animationDelay: `${petal.delay}s`,
          }}
        />
      ))}
    </div>
  );
}

// The page footer: sakura sprigs in both corners, a trail of paw prints and
// the pause-petals button. The art is hidden from assistive technology; the
// button is the footer's only interactive part.
export function StationeryFooter() {
  return (
    <footer className="scallop-top mt-10 bg-accent-soft">
      <div className="relative mx-auto flex h-16 max-w-6xl items-center justify-center gap-3 px-4 text-accent-strong">
        <SakuraSprig className="pointer-events-none absolute bottom-1 left-0 h-14 w-24 sm:w-28" />
        <div aria-hidden="true" className="flex items-center gap-3">
          {[0, 1, 2, 3, 4].map((step) => (
            <PawPrint
              key={step}
              className={`h-3.5 w-3.5 ${step % 2 === 0 ? "-translate-y-1 rotate-12" : "translate-y-1 -rotate-12"}`}
            />
          ))}
        </div>
        <PetalsToggle />
        <SakuraSprig flip className="pointer-events-none absolute bottom-1 right-0 h-14 w-24 sm:w-28" />
      </div>
    </footer>
  );
}
