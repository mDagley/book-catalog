"use client";

import { useEffect } from "react";
import { shouldSplitRun } from "@/lib/shelfRows";

// Fits every section plaque on /bookshelf to its row (issue #140). A plaque
// hangs under its section's first thing, and the server caps it at its
// section's width, which can leave a one-book section's name cut short, or
// run a plaque past the shelf's side when its section starts at the end of
// a row. Only the browser knows where the rows wrap, so this gives each
// plaque the room up to the next plaque on its row, and the last plaque on
// a row its whole name, nudged left (never onto the plaque before it) so it
// ends inside the shelf. It runs again
// whenever the shelf changes size. Without scripts plaques keep the
// server's cap, with their whole names in their tooltips.
const GAP = 4;
// A plaque with less room than this can't show even a letter, so it's
// hidden from sight (screen readers still read it) rather than drawn over
// its neighbor.
const MIN_VISIBLE = 14;

// A run held up by bookends that would leave the row before it mostly empty
// gives way to the rows (see shouldSplitRun): it draws no box of its own,
// and its pieces wrap like everything else, each bookend still held to its
// book. Runs are decided in shelf order, since splitting one moves the
// rest.
const SPLIT = "shelf-bookend-group-split";

// Where the last thing drawn before a run ends, its right margin included
// (a whole run before it keeps a little space on its sides): a split run
// before it draws no box, so its own last piece counts.
function outerBox(el: Element): { right: number; bottom: number } {
  const box = el.getBoundingClientRect();
  return { right: box.right + (parseFloat(getComputedStyle(el).marginRight) || 0), bottom: box.bottom };
}

function lastBox(el: Element | null): { right: number; bottom: number } | null {
  while (el) {
    if (el.classList.contains(SPLIT)) {
      const last = el.querySelector(":scope > ul")?.lastElementChild;
      if (last) return outerBox(last);
      el = el.previousElementSibling;
      continue;
    }
    return outerBox(el);
  }
  return null;
}

function fitRuns(rows: HTMLElement) {
  const runs = [...rows.querySelectorAll<HTMLElement>(":scope > .shelf-bookend-group")];
  for (const run of runs) run.classList.remove(SPLIT);
  if (runs.length === 0) return;
  const style = getComputedStyle(rows);
  const box = rows.getBoundingClientRect();
  const left = box.left + (parseFloat(style.paddingLeft) || 0);
  const right = box.right - (parseFloat(style.paddingRight) || 0);
  const gap = parseFloat(style.columnGap) || 0;
  for (const run of runs) {
    const before = lastBox(run.previousElementSibling);
    const first = run.querySelector(":scope > ul")?.firstElementChild;
    if (!before || !first) continue;
    const place = run.getBoundingClientRect();
    if (
      shouldSplitRun({
        startsNewRow: place.top >= before.bottom - 1,
        roomBefore: right - before.right - gap,
        rowWidth: right - left,
        firstPieceWidth: first.getBoundingClientRect().width,
      })
    ) {
      run.classList.add(SPLIT);
    }
  }
}

export function ShelfPlaqueFit() {
  useEffect(() => {
    const rows = document.querySelector<HTMLElement>(".bookshelf-rows");
    if (!rows) return;
    const fit = () => {
      fitRuns(rows);
      const edge = rows.getBoundingClientRect();
      const plaques = [...rows.querySelectorAll<HTMLElement>(".shelf-plaque")];
      for (const plaque of plaques) {
        plaque.style.transform = "";
        plaque.style.maxWidth = "";
        plaque.style.opacity = "";
      }
      // Where each plaque starts, and how wide its whole name is: the name's
      // full width (scrollWidth, past any cap) plus the plaque's borders.
      const boxes = plaques.map((plaque) => plaque.getBoundingClientRect());
      const wholes = plaques.map((plaque) => plaque.scrollWidth + (plaque.offsetWidth - plaque.clientWidth));
      let previousRight = edge.left;
      let previousTop = Number.NaN;
      plaques.forEach((plaque, i) => {
        const box = boxes[i];
        if (Math.abs(box.top - previousTop) >= 2) previousRight = edge.left;
        const next = boxes.slice(i + 1).find((other) => Math.abs(other.top - box.top) < 2);
        // Rounded up so a name that fits never ends in "...".
        const whole = Math.ceil(wholes[i]) + 1;
        let left = box.left;
        let width: number;
        if (next) {
          // Up to the next plaque on this row.
          width = Math.min(whole, Math.floor(next.left - box.left - GAP));
        } else {
          // The last plaque on its row: its whole name, moved left as far as
          // the plaque before it allows so it stays on the shelf.
          width = whole;
          const over = left + width - edge.right;
          if (over > 0) left -= Math.min(over, Math.max(0, left - previousRight - GAP));
          width = Math.min(width, Math.floor(edge.right - left));
        }
        // Never wider than the room, so it never overlaps the next plaque.
        width = Math.max(0, width);
        plaque.style.maxWidth = `${width}px`;
        if (width < MIN_VISIBLE) plaque.style.opacity = "0";
        if (left < box.left) plaque.style.transform = `translateX(-${Math.ceil(box.left - left)}px)`;
        previousRight = left + width;
        previousTop = box.top;
      });
    };
    // Fit again whenever the shelf's size or contents change, or a picture
    // loads (which can move the books beside it), at most once a frame.
    let frame = 0;
    const refit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(fit);
    };
    fit();
    const resized = new ResizeObserver(refit);
    resized.observe(rows);
    const changed = new MutationObserver(refit);
    changed.observe(rows, { childList: true, subtree: true });
    rows.addEventListener("load", refit, true);
    void document.fonts?.ready.then(refit);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      changed.disconnect();
      rows.removeEventListener("load", refit, true);
    };
  }, []);
  return null;
}
