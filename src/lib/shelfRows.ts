// Whether a run held up by bookends should give way to the rows (Melissa,
// Dec 28). A run moves as one piece, so it stays together on one row, but
// when it doesn't fit after the things before it, the row before it is left
// mostly empty. Then the run splits instead: its first piece (a bookend and
// the book beside it) fills that row and the rest follows on the next, each
// bookend still held to its book. A run that leaves only a small gap stays
// whole. Only the browser knows where rows wrap, so ShelfPlaqueFit measures
// and this decides. No database or server code here: it runs in the browser.

// A run splits only when moving it whole would leave at least this share of
// the row empty.
export const SPLIT_GAP_SHARE = 0.25;

export interface RunPlacement {
  // Whether the run starts a row of its own although something comes
  // before it on the shelf.
  startsNewRow: boolean;
  // Room left on the row before the run (pixels).
  roomBefore: number;
  // The whole row's width (pixels).
  rowWidth: number;
  // Width of the run's first piece, which must fit in that room (pixels).
  firstPieceWidth: number;
}

export function shouldSplitRun({ startsNewRow, roomBefore, rowWidth, firstPieceWidth }: RunPlacement): boolean {
  if (!startsNewRow || rowWidth <= 0) return false;
  return roomBefore >= firstPieceWidth && roomBefore >= rowWidth * SPLIT_GAP_SHARE;
}

// A bookend on a row without its partner (Melissa, Dec 28): a left bookend
// whose run carries on to the next row, or one of a set with no right
// piece, takes the row's empty space before it, so it and the books after
// it stand at the far right of the row: space beside a bookend makes more
// sense than space between the last book and the end of the shelf. The
// mirror: a right bookend without a left one on its row takes the empty
// space after it, so its run stands at the far left. Given each bookend's
// side and row, says which ones push the row's space to their outer side.
export interface PlacedBookend {
  side: "left" | "right";
  row: number;
}

export function loneBookends(bookends: readonly PlacedBookend[]): boolean[] {
  return bookends.map(
    (bookend) =>
      !bookends.some((other) => other.row === bookend.row && other.side !== bookend.side),
  );
}

// A row ending at least this far (pixels) short of the shelf's side gets a
// spare piece of decor, when one fits (Melissa, Dec 28): about the width of
// a thin piece, so a gap of a book or two isn't filled.
export const MIN_FILL_GAP = 48;
// How many rows above and below a filler may not show the same piece.
export const FILL_NEARBY_ROWS = 2;

export interface FillerChoice {
  look: string;
  // Its width on the shelf, with its margins (pixels).
  width: number;
  // The sections its theme suits.
  sections: readonly number[];
  // Whether it suits any section too (no tags, or cozy or cute).
  general: boolean;
  // For a piece tied to books, the books it may stand beside.
  books: readonly string[] | null;
}

export interface FillRow {
  gap: number;
  sections: ReadonlySet<number>;
  // The books right before the gap (the last book or stack on the row): a
  // piece tied to books stands only right beside them.
  books: ReadonlySet<string>;
  // Looks of the pieces on this row and the nearby rows.
  nearbyLooks: ReadonlySet<string>;
}

// Which spare piece fills a row's gap: one not used yet, not on a nearby
// row, no wider than the gap, that suits the row. A piece tied to books on
// the row comes first, then a piece themed for the row's books, then a
// general one. Returns -1 when none fits, and the gap stays.
export function pickFiller(fillers: readonly FillerChoice[], used: ReadonlySet<number>, row: FillRow): number {
  if (row.gap < MIN_FILL_GAP) return -1;
  const open = fillers
    .map((filler, index) => ({ filler, index }))
    .filter(({ filler, index }) => !used.has(index) && !row.nearbyLooks.has(filler.look) && filler.width <= row.gap);
  const tied = open.find(({ filler }) => filler.books?.some((id) => row.books.has(id)));
  if (tied) return tied.index;
  const themed = open.find(({ filler }) => !filler.books && filler.sections.some((s) => row.sections.has(s)));
  if (themed) return themed.index;
  const general = open.find(({ filler }) => !filler.books && filler.general);
  return general ? general.index : -1;
}

// A whole bookend set that starts its row with only one book after it on
// that row (Melissa, Dec 28): the lone book moves on to the next row and
// the set stands centered. Given the row's things in order, says where the
// set's right bookend stands, or -1 when the rule doesn't apply. Each thing
// is its kind and, for a bookend, its run.
export interface RowThing {
  kind: "left" | "right" | "book" | "other";
  run?: string;
}

export function centeredRunEnd(row: readonly RowThing[]): number {
  if (row.length < 3 || row[0].kind !== "left" || !row[0].run) return -1;
  const end = row.findIndex((thing) => thing.kind === "right" && thing.run === row[0].run);
  if (end < 0 || end !== row.length - 2) return -1;
  return row[end + 1].kind === "book" ? end : -1;
}
