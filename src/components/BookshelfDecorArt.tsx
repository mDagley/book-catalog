import type { ReactNode } from "react";

// Drawings for the bookshelf's decor pieces (DECOR_PIECES in
// src/lib/bookshelf.ts), in the kawaii stationery style: soft pastels, a
// plum-brown ink outline and the odd little face. Every drawing is
// decoration only and aria-hidden; the shelf names each piece in text for
// people and agents (see src/app/bookshelf/page.tsx).
//
// Each one sits on the shelf, so every drawing shares one viewBox with its
// base on the bottom edge.

const INK = "#4A3F45";
const BLUSH = "#F7C8D8";
const AQUA = "#9FD8D4";
const AQUA_EDGE = "#5FB3AD";
const LEAF = "#8FCFA6";
const LEAF_DARK = "#5FA77B";
const PINK = "#F7C8D8";
const PINK_EDGE = "#E39AB5";
const BUTTER = "#FBE8A6";
const LAVENDER = "#D9CFF2";
const LAVENDER_EDGE = "#AD9DDC";
const FLAME = "#FFB86B";
const BRANCH = "#9C7F72";

export const DECOR_VIEWBOX = "0 0 64 80";

// A tiny face: two dot eyes, blush and a smile, centered on (x, y).
function Face({ x, y, scale = 1 }: { x: number; y: number; scale?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`}>
      <circle cx={-4} cy={0} r={1.1} fill={INK} />
      <circle cx={4} cy={0} r={1.1} fill={INK} />
      <ellipse cx={-6.5} cy={2.6} rx={1.8} ry={1.1} fill={BLUSH} />
      <ellipse cx={6.5} cy={2.6} rx={1.8} ry={1.1} fill={BLUSH} />
      <path d="M-1.6 2Q0 3.4 1.6 2" fill="none" stroke={INK} strokeWidth={0.9} strokeLinecap="round" />
    </g>
  );
}

// A rounded pot with a rim, base on the bottom edge.
function Pot({ color = PINK, edge = PINK_EDGE, width = 28 }: { color?: string; edge?: string; width?: number }) {
  const left = 32 - width / 2;
  return (
    <g>
      <path
        d={`M${left + 2} 60H${left + width - 2}L${left + width - 5} 79H${left + 5}Z`}
        fill={color}
        stroke={INK}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      <rect x={left} y={56} width={width} height={6} rx={2} fill={color} stroke={INK} strokeWidth={1.4} />
      <path d={`M${left + 5} 66H${left + width - 5}`} stroke={edge} strokeWidth={1.4} strokeLinecap="round" />
    </g>
  );
}

function Fern() {
  const fronds = [-58, -32, -10, 12, 34, 58];
  return (
    <g>
      {fronds.map((angle) => (
        <g key={angle} transform={`translate(32 56) rotate(${angle})`}>
          <path d="M0 0Q-2 -18 0 -36" fill="none" stroke={LEAF_DARK} strokeWidth={1.4} strokeLinecap="round" />
          {[8, 15, 22, 29].map((y) => (
            <g key={y}>
              <ellipse cx={-3.6} cy={-y} rx={3.6} ry={1.8} transform={`rotate(-25 -3.6 ${-y})`} fill={LEAF} />
              <ellipse cx={3.6} cy={-y} rx={3.6} ry={1.8} transform={`rotate(25 3.6 ${-y})`} fill={LEAF} />
            </g>
          ))}
        </g>
      ))}
      <Pot color={AQUA} edge={AQUA_EDGE} />
    </g>
  );
}

function Succulent() {
  return (
    <g>
      {[-60, -30, 0, 30, 60].map((angle) => (
        <ellipse
          key={angle}
          cx={32}
          cy={46}
          rx={5}
          ry={11}
          transform={`rotate(${angle} 32 58)`}
          fill={angle === 0 ? LEAF : "#A9DDBD"}
          stroke={LEAF_DARK}
          strokeWidth={1.1}
        />
      ))}
      <Pot color={BUTTER} edge="#D8BB5C" width={26} />
      <Face x={32} y={70} scale={0.8} />
    </g>
  );
}

function Cactus() {
  return (
    <g>
      <path
        d="M26 58V30a6 6 0 0 1 12 0v28Z"
        fill={LEAF}
        stroke={INK}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      <path d="M26 44h-4a4 4 0 0 1-4-4v-6a3 3 0 0 1 6 0v4h2" fill={LEAF} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M38 40h4a3 3 0 0 0 3-3v-4a3 3 0 0 0-6 0v1h-1" fill={LEAF} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      {[
        [30, 34],
        [34, 40],
        [30, 48],
        [35, 52],
      ].map(([x, y]) => (
        <path key={`${x}-${y}`} d={`M${x} ${y}l1.4 -1.4`} stroke={LEAF_DARK} strokeWidth={1} strokeLinecap="round" />
      ))}
      {/* Flower on top */}
      {[0, 72, 144, 216, 288].map((angle) => (
        <ellipse key={angle} cx={32} cy={21} rx={2.2} ry={3.4} transform={`rotate(${angle} 32 24)`} fill={PINK} stroke={PINK_EDGE} strokeWidth={0.6} />
      ))}
      <circle cx={32} cy={24} r={1.4} fill={PINK_EDGE} />
      <Pot color={LAVENDER} edge={LAVENDER_EDGE} width={26} />
      <Face x={32} y={42} scale={0.75} />
    </g>
  );
}

function SakuraVase() {
  const blossom = (x: number, y: number, r: number) => (
    <g key={`${x}-${y}`} transform={`translate(${x} ${y})`}>
      {[0, 72, 144, 216, 288].map((angle) => (
        <ellipse key={angle} cx={0} cy={-r * 0.55} rx={r * 0.42} ry={r * 0.6} transform={`rotate(${angle})`} fill={PINK} stroke={PINK_EDGE} strokeWidth={0.5} />
      ))}
      <circle r={r * 0.2} fill={PINK_EDGE} />
    </g>
  );
  return (
    <g>
      <path d="M31 56C29 40 22 28 12 18M32 54C34 38 40 26 52 14M31 44C33 36 30 26 32 10" fill="none" stroke={BRANCH} strokeWidth={1.8} strokeLinecap="round" />
      {[
        [12, 18, 6],
        [20, 26, 5],
        [52, 14, 6],
        [44, 24, 5],
        [32, 10, 5.5],
        [31, 26, 4.5],
        [38, 34, 4],
      ].map(([x, y, r]) => blossom(x, y, r))}
      <path
        d="M24 79c-4-6-4-14 2-20 1-1 2-3 2-5h8c0 2 1 4 2 5 6 6 6 14 2 20Z"
        fill="#FFFFFF"
        stroke={INK}
        strokeWidth={1.4}
        strokeLinejoin="round"
      />
      <path d="M24 70h16" stroke={AQUA_EDGE} strokeWidth={2.2} strokeLinecap="round" />
    </g>
  );
}

function Flame({ x, y, size = 1 }: { x: number; y: number; size?: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${size})`}>
      <ellipse cx={0} cy={-2} rx={7} ry={8} fill={BUTTER} opacity={0.45} />
      <path d="M0 -10C3 -5 4 -2 4 1a4 4 0 0 1-8 0c0-3 1-6 4-11Z" fill={FLAME} stroke="#E8913A" strokeWidth={0.6} />
      <path d="M0 -4c1.4 2 2 3 2 4a2 2 0 0 1-4 0c0-1 .6-2 2-4Z" fill={BUTTER} />
    </g>
  );
}

function PillarCandle() {
  return (
    <g>
      <rect x={20} y={34} width={24} height={45} rx={4} fill="#FFF6F9" stroke={INK} strokeWidth={1.4} />
      <path d="M20 40c4 3 6-2 9 2s5 1 7-1 5 3 8 0" fill="none" stroke={PINK_EDGE} strokeWidth={1.1} strokeLinecap="round" />
      <rect x={20} y={58} width={24} height={6} fill={PINK} />
      <path d="M32 34v-4" stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
      <Flame x={32} y={28} />
      <Face x={32} y={50} scale={0.9} />
    </g>
  );
}

function TeaLights() {
  const light = (x: number, color: string) => (
    <g key={x}>
      <path d={`M${x - 8} 66h16l-1.5 13h-13Z`} fill={color} stroke={INK} strokeWidth={1.2} strokeLinejoin="round" />
      <ellipse cx={x} cy={66} rx={8} ry={2} fill="#FFFFFF" stroke={INK} strokeWidth={1} />
      <path d={`M${x} 66v-3`} stroke={INK} strokeWidth={1} strokeLinecap="round" />
      <Flame x={x} y={61} size={0.7} />
    </g>
  );
  return <g>{[light(13, AQUA), light(32, PINK), light(51, LAVENDER)]}</g>;
}

function Lantern() {
  return (
    <g>
      <path d="M32 4v12" stroke={INK} strokeWidth={1.2} strokeLinecap="round" />
      <rect x={24} y={14} width={16} height={5} rx={1.5} fill={INK} />
      <ellipse cx={32} cy={44} rx={19} ry={26} fill={PINK} stroke={INK} strokeWidth={1.4} />
      <ellipse cx={32} cy={44} rx={11} ry={26} fill="none" stroke={PINK_EDGE} strokeWidth={1} />
      <path d="M32 18v52" stroke={PINK_EDGE} strokeWidth={1} />
      <ellipse cx={32} cy={46} rx={8} ry={10} fill={BUTTER} opacity={0.55} />
      <rect x={24} y={69} width={16} height={5} rx={1.5} fill={INK} />
      <path d="M32 74v5M29 74l-1 5M35 74l1 5" stroke={PINK_EDGE} strokeWidth={1.2} strokeLinecap="round" />
      <Face x={32} y={44} />
    </g>
  );
}

function Panda() {
  return (
    <g>
      <ellipse cx={32} cy={66} rx={18} ry={13} fill="#FFFFFF" stroke={INK} strokeWidth={1.5} />
      <circle cx={18} cy={28} r={6} fill={INK} />
      <circle cx={46} cy={28} r={6} fill={INK} />
      <circle cx={32} cy={42} r={17} fill="#FFFFFF" stroke={INK} strokeWidth={1.5} />
      <ellipse cx={25} cy={43} rx={4} ry={5.4} transform="rotate(25 25 43)" fill={INK} />
      <ellipse cx={39} cy={43} rx={4} ry={5.4} transform="rotate(-25 39 43)" fill={INK} />
      <circle cx={25.6} cy={42.4} r={1.3} fill="#FFFFFF" />
      <circle cx={38.4} cy={42.4} r={1.3} fill="#FFFFFF" />
      <ellipse cx={20} cy={50} rx={2.8} ry={1.7} fill={BLUSH} />
      <ellipse cx={44} cy={50} rx={2.8} ry={1.7} fill={BLUSH} />
      <ellipse cx={32} cy={49} rx={2} ry={1.4} fill={INK} />
      <ellipse cx={18} cy={66} rx={4.5} ry={5.5} fill={INK} />
      <ellipse cx={46} cy={66} rx={4.5} ry={5.5} fill={INK} />
      {/* A sakura blossom tucked behind one ear */}
      {[0, 72, 144, 216, 288].map((angle) => (
        <ellipse key={angle} cx={48} cy={25} rx={1.8} ry={2.8} transform={`rotate(${angle} 48 27.5)`} fill={PINK} stroke={PINK_EDGE} strokeWidth={0.5} />
      ))}
    </g>
  );
}

function Cat() {
  return (
    <g>
      <path
        d="M8 79c0-14 10-22 24-22s24 8 24 22Z"
        fill={BUTTER}
        stroke={INK}
        strokeWidth={1.5}
        strokeLinejoin="round"
      />
      <path d="M54 76c6 0 8-6 4-9" fill="none" stroke={INK} strokeWidth={1.5} strokeLinecap="round" />
      <path d="M14 62l2-9 6 6Z" fill={BUTTER} stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
      <path d="M30 59l4-8 4 8Z" fill={BUTTER} stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
      {/* Sleeping eyes */}
      <path d="M19 68q2 1.6 4 0M29 68q2 1.6 4 0" fill="none" stroke={INK} strokeWidth={1.1} strokeLinecap="round" />
      <ellipse cx={17} cy={71} rx={2} ry={1.2} fill={BLUSH} />
      <ellipse cx={35} cy={71} rx={2} ry={1.2} fill={BLUSH} />
      <text x={40} y={52} fontSize={8} fill={AQUA_EDGE} fontFamily="sans-serif">
        z
      </text>
      <text x={45} y={45} fontSize={6} fill={AQUA_EDGE} fontFamily="sans-serif">
        z
      </text>
    </g>
  );
}

function Crystal() {
  return (
    <g>
      <path d="M32 30l7 10-2 39h-10l-2-39Z" fill={LAVENDER} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M32 30v49" stroke={LAVENDER_EDGE} strokeWidth={1} />
      <path d="M18 50l5 6-1 23h-8l-1-23Z" fill="#E8E1F8" stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
      <path d="M46 46l5 7-2 26h-7l-1-26Z" fill={AQUA} stroke={INK} strokeWidth={1.3} strokeLinejoin="round" />
      <path d="M12 20l1.2 2.8L16 24l-2.8 1.2L12 28l-1.2-2.8L8 24l2.8-1.2Z" fill={BUTTER} />
      <path d="M52 28l1 2 2 1-2 1-1 2-1-2-2-1 2-1Z" fill={BUTTER} />
    </g>
  );
}

function Teacup() {
  return (
    <g>
      <path d="M26 46c-2-4 2-6 0-10M34 46c-2-4 2-6 0-10" fill="none" stroke="#D8CBBD" strokeWidth={1.4} strokeLinecap="round" />
      <ellipse cx={32} cy={77} rx={24} ry={3} fill="#FFFFFF" stroke={INK} strokeWidth={1.3} />
      <path d="M14 52h36c0 14-6 22-18 22S14 66 14 52Z" fill={AQUA} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M50 56h3a5 5 0 0 1 0 10h-4" fill="none" stroke={INK} strokeWidth={1.4} />
      <ellipse cx={32} cy={52} rx={18} ry={3} fill="#E6C9A8" stroke={INK} strokeWidth={1.2} />
      <Face x={32} y={62} />
    </g>
  );
}

function SnowGlobe() {
  return (
    <g>
      <circle cx={32} cy={44} r={20} fill="#EAF7F6" stroke={INK} strokeWidth={1.4} />
      <path d="M22 56l10-16 10 16Z" fill={LEAF} stroke={LEAF_DARK} strokeWidth={1} strokeLinejoin="round" />
      <path d="M25 50l7-12 7 12Z" fill={LEAF} stroke={LEAF_DARK} strokeWidth={1} strokeLinejoin="round" />
      <path d="M32 33l1 2 2 .4-1.5 1.4.4 2.2L32 38l-1.9 1 .4-2.2L29 35.4l2-.4Z" fill={BUTTER} />
      {[
        [20, 38],
        [42, 34],
        [26, 30],
        [44, 46],
        [18, 48],
        [36, 28],
      ].map(([x, y]) => (
        <circle key={`${x}-${y}`} cx={x} cy={y} r={1.2} fill="#FFFFFF" stroke="#D8CBBD" strokeWidth={0.4} />
      ))}
      <path d="M14 79l4-16h28l4 16Z" fill={PINK} stroke={INK} strokeWidth={1.4} strokeLinejoin="round" />
      <path d="M20 70h24" stroke={PINK_EDGE} strokeWidth={1.4} strokeLinecap="round" />
    </g>
  );
}

const ART: Record<string, () => ReactNode> = {
  fern: Fern,
  succulent: Succulent,
  cactus: Cactus,
  "sakura-vase": SakuraVase,
  "pillar-candle": PillarCandle,
  "tea-lights": TeaLights,
  lantern: Lantern,
  panda: Panda,
  cat: Cat,
  crystal: Crystal,
  teacup: Teacup,
  "snow-globe": SnowGlobe,
};

export function hasDecorArt(id: string): boolean {
  return Object.hasOwn(ART, id);
}

export function DecorArt({ id, className }: { id: string; className?: string }) {
  const Drawing = ART[id];
  if (!Drawing) return null;
  return (
    <svg viewBox={DECOR_VIEWBOX} className={className} aria-hidden="true" focusable="false">
      <Drawing />
    </svg>
  );
}

// One piece of shelf decor: a built-in drawing, or the owner's own picture
// (served from /api/decor/<file>, see src/lib/decorAssets.ts). Decoration
// only, like the drawings: the page names each piece in text.
export function DecorPicture({
  decor,
  className,
  eager = false,
}: {
  decor: { id: string; image: string | null; size?: string };
  className?: string;
  // Load right away: a spare piece the bookshelf measures before it shows.
  eager?: boolean;
}) {
  if (decor.image) {
    const size = decor.size ? ` decor-size-${decor.size}` : "";
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={`/api/decor/${decor.image}`}
        alt=""
        aria-hidden="true"
        loading={eager ? "eager" : "lazy"}
        decoding="async"
        className={`decor-picture${size} ${className ?? ""}`}
      />
    );
  }
  return <DecorArt id={decor.id} className={className} />;
}
