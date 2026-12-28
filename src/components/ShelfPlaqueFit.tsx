"use client";

import { useEffect } from "react";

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

export function ShelfPlaqueFit() {
  useEffect(() => {
    const rows = document.querySelector<HTMLElement>(".bookshelf-rows");
    if (!rows) return;
    const fit = () => {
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
