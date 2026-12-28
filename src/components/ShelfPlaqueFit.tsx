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
const MAX_WIDTH = 176;
const MIN_WIDTH = 16;
const GAP = 4;

export function ShelfPlaqueFit() {
  useEffect(() => {
    const rows = document.querySelector<HTMLElement>(".bookshelf-rows");
    if (!rows) return;
    const fit = () => {
      const edge = rows.getBoundingClientRect();
      const plaques = [...rows.querySelectorAll<HTMLElement>(".shelf-plaque")];
      for (const plaque of plaques) {
        plaque.style.transform = "";
        plaque.style.maxWidth = `${MAX_WIDTH}px`;
      }
      // Where each plaque starts and how wide its whole name is.
      const boxes = plaques.map((plaque) => plaque.getBoundingClientRect());
      let previousRight = edge.left;
      let previousTop = Number.NaN;
      plaques.forEach((plaque, i) => {
        const box = boxes[i];
        if (Math.abs(box.top - previousTop) >= 2) previousRight = edge.left;
        const next = boxes.slice(i + 1).find((other) => Math.abs(other.top - box.top) < 2);
        // The whole name's width, rounded up so it never ends in "...".
        const whole = Math.ceil(box.width) + 1;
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
        width = Math.max(MIN_WIDTH, width);
        plaque.style.maxWidth = `${width}px`;
        if (left < box.left) plaque.style.transform = `translateX(-${Math.ceil(box.left - left)}px)`;
        previousRight = left + width;
        previousTop = box.top;
      });
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(rows);
    void document.fonts?.ready.then(fit);
    return () => observer.disconnect();
  }, []);
  return null;
}
