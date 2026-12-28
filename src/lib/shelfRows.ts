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
