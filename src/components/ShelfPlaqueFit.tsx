"use client";

import { useEffect } from "react";
import {
  centeredRunEnd,
  FILL_NEARBY_ROWS,
  loneBookends,
  pickFiller,
  shouldSplitRun,
  type FillerChoice,
  type RowThing,
} from "@/lib/shelfRows";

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

// Pushes the row's empty space to the outer side of a bookend that has no
// partner on its row (see loneBookends): a margin of auto on the piece the
// row lays out, which is the whole run when it stands on one row, or else
// the bookend and the book it holds.
const LONE = "data-lone-bookend";

function alignLoneBookends(rows: HTMLElement) {
  for (const el of rows.querySelectorAll<HTMLElement>(`[${LONE}]`)) {
    el.style.marginLeft = "";
    el.style.marginRight = "";
    el.removeAttribute(LONE);
  }
  const ends = [...rows.querySelectorAll<HTMLElement>(".shelf-bookend-left, .shelf-bookend-right")];
  if (ends.length === 0) return;
  const placed = ends.map((el) => ({
    side: el.classList.contains("shelf-bookend-left") ? ("left" as const) : ("right" as const),
    // Its row, by where its bottom stands (rows are the same height).
    row: Math.round(el.getBoundingClientRect().bottom),
  }));
  const pieces = ends.map((el) => {
    const run = el.closest<HTMLElement>(".shelf-bookend-group");
    const hold = el.closest<HTMLElement>(".shelf-bookend-hold");
    // A whole run on one row is laid out as one piece; a split run, or a
    // whole one wrapping inside itself, lays out its holds.
    if (run && !run.classList.contains(SPLIT)) {
      const inner = run.querySelector(":scope > ul");
      const oneRow = inner && Math.abs(inner.getBoundingClientRect().height - el.getBoundingClientRect().height) < 2;
      if (oneRow || !hold) return run;
    }
    return hold ?? el;
  });
  // Measure everything before moving anything.
  const lone = loneBookends(placed);
  lone.forEach((alone, i) => {
    if (!alone) return;
    const piece = pieces[i];
    if (placed[i].side === "left") piece.style.marginLeft = "auto";
    else piece.style.marginRight = "auto";
    piece.setAttribute(LONE, "");
  });
}

// A row that wrapping leaves well short of the shelf's side gets a copy of
// a spare piece that fits its gap and suits its books (see pickFiller),
// put after the row's last thing. Never inside a run held up by bookends,
// so nothing comes between a bookend and its books; never on the shelf's
// last row, which simply ends. The spares wait out of sight in the
// .shelf-fillers list, which the page fills.
const FILLER = "data-filler";

function marginRight(el: Element): number {
  return parseFloat(getComputedStyle(el).marginRight) || 0;
}

const BREAK = "data-shelf-break";
const CENTERED = "data-centered";

// The things the rows lay out, in order: a split run's pieces stand in the
// rows themselves. Row breaks take no room and aren't things.
function rowItems(rows: HTMLElement): Element[] {
  const items: Element[] = [];
  for (const child of rows.children) {
    if (child.hasAttribute(BREAK)) continue;
    if (child.classList.contains(SPLIT)) {
      items.push(...(child.querySelector(":scope > ul")?.children ?? []));
    } else {
      items.push(child);
    }
  }
  return items;
}

// The rows as they stand, each its things in order with their boxes.
function measureLines(rows: HTMLElement): { el: Element; box: DOMRect }[][] {
  const lines: { el: Element; box: DOMRect }[][] = [];
  for (const el of rowItems(rows)) {
    const box = el.getBoundingClientRect();
    if (box.width === 0 && box.height === 0) continue;
    const line = lines[lines.length - 1];
    if (line && Math.abs(line[0].box.bottom - box.bottom) <= 2) line.push({ el, box });
    else lines.push([{ el, box }]);
  }
  return lines;
}

// The shelf slots inside a thing the rows lay out (a run or a hold holds
// several), in order.
function slotsOf(el: Element): HTMLElement[] {
  return el.matches(".shelf-slot") ? [el as HTMLElement] : [...el.querySelectorAll<HTMLElement>(".shelf-slot")];
}

function thingOf(slot: HTMLElement): RowThing {
  if (slot.classList.contains("shelf-bookend-left")) return { kind: "left", run: slot.dataset.run };
  if (slot.classList.contains("shelf-bookend-right")) return { kind: "right", run: slot.dataset.run };
  // A flat stack holds two or three books, so it isn't one lone book.
  return slot.classList.contains("shelf-decor") || slot.classList.contains("shelf-stack")
    ? { kind: "other" }
    : { kind: "book" };
}

// A whole bookend set that starts its row with only one book after it
// (see centeredRunEnd): a row break goes in before the lone book, and the
// set's pieces take the row's space on both sides. Rows are checked again
// after each change, since the book moves the rows after it.
function centerRuns(rows: HTMLElement) {
  const done = new Set<Element>();
  for (let pass = 0; pass < 50; pass++) {
    let moved = false;
    for (const line of measureLines(rows)) {
      const slots = line.flatMap(({ el }) => slotsOf(el).map((slot) => ({ slot, item: el as HTMLElement })));
      if (slots.length === 0 || done.has(slots[0].slot)) continue;
      const end = centeredRunEnd(slots.map(({ slot }) => thingOf(slot)));
      if (end < 0) continue;
      done.add(slots[0].slot);
      const left = slots[0].item;
      const right = slots[end].item;
      const lone = slots[end + 1].item;
      const brk = document.createElement("li");
      brk.setAttribute(BREAK, "");
      brk.setAttribute("role", "none");
      brk.setAttribute("aria-hidden", "true");
      brk.className = "shelf-break";
      rows.insertBefore(brk, topLevel(rows, lone));
      left.style.marginLeft = "auto";
      right.style.marginRight = "auto";
      left.setAttribute(CENTERED, "");
      right.setAttribute(CENTERED, "");
      moved = true;
      break;
    }
    if (!moved) return;
  }
}

function topLevel(rows: HTMLElement, el: Element): Element {
  let node = el;
  while (node.parentElement && node.parentElement !== rows) node = node.parentElement;
  return node;
}

function readList<T>(value: string | undefined): T[] | null {
  if (!value) return null;
  try {
    const list: unknown = JSON.parse(value);
    return Array.isArray(list) ? (list as T[]) : null;
  } catch {
    return null;
  }
}

function fillGaps(rows: HTMLElement, spares: HTMLElement | null) {
  if (!spares) return;
  const choices: { slot: Element; choice: FillerChoice }[] = [];
  for (const li of spares.querySelectorAll<HTMLElement>(":scope > li[data-filler-index]")) {
    const slot = li.querySelector(".shelf-decor");
    if (!slot) continue;
    const style = getComputedStyle(slot);
    const width = slot.getBoundingClientRect().width + (parseFloat(style.marginLeft) || 0) + (parseFloat(style.marginRight) || 0);
    if (width <= 0) continue;
    choices.push({
      slot,
      choice: {
        look: li.dataset.fillerLook ?? "",
        width,
        sections: readList<number>(li.dataset.fillerSections) ?? [],
        general: li.dataset.fillerGeneral === "true",
        books: readList<string>(li.dataset.fillerBooks),
      },
    });
  }
  if (choices.length === 0) return;
  const style = getComputedStyle(rows);
  const right = rows.getBoundingClientRect().right - (parseFloat(style.paddingRight) || 0);
  const gap = parseFloat(style.columnGap) || 0;
  const lines = measureLines(rows);
  const looksOf = lines.map((line) => {
    const looks = new Set<string>();
    for (const { el } of line) {
      for (const node of [el, ...el.querySelectorAll("[data-decor-look]")]) {
        const look = (node as HTMLElement).dataset?.decorLook;
        if (look) looks.add(look);
      }
    }
    return looks;
  });
  const used = new Set<number>();
  for (let r = 0; r < lines.length - 1; r++) {
    const last = lines[r][lines[r].length - 1];
    const next = lines[r + 1][0];
    // A centered bookend set keeps its space on both sides.
    if (lines[r].some(({ el }) => el.hasAttribute(CENTERED))) continue;
    // Inside a run held up by bookends: the run carries on to the next row.
    const run = last.el.closest(".shelf-bookend-group");
    if (run && run === next.el.closest(".shelf-bookend-group")) continue;
    // Between two books of one series, which stays together: the slots on
    // either side of the gap, inside a run or hold too.
    // Bookends don't part a series here: a run can end partway through
    // one, so the books past them count.
    const notBookend = (slot: HTMLElement) => !slot.classList.contains("shelf-bookend");
    const slotBefore = slotsOf(last.el).at(-1);
    const bookBefore = slotsOf(last.el).filter(notBookend).at(-1);
    const bookAfter = slotsOf(next.el).find(notBookend);
    const seriesBefore = bookBefore?.dataset.seriesLast;
    if (seriesBefore && seriesBefore === bookAfter?.dataset.seriesFirst) continue;
    const sections = new Set<number>();
    for (const { el } of lines[r]) {
      for (const node of [el, ...el.querySelectorAll("[data-section]")]) {
        const section = (node as HTMLElement).dataset?.section;
        if (section) sections.add(Number(section));
      }
    }
    // The books right before the gap (the last slot's, none after a piece
    // of decor), for a piece tied to books.
    const books = new Set<string>();
    if (slotBefore) {
      for (const node of [slotBefore, ...slotBefore.querySelectorAll<HTMLElement>("[data-book-id]")]) {
        const id = node.dataset.bookId;
        if (id) books.add(id);
      }
    }
    const nearbyLooks = new Set<string>();
    for (let n = Math.max(0, r - FILL_NEARBY_ROWS); n <= Math.min(lines.length - 1, r + FILL_NEARBY_ROWS); n++) {
      for (const look of looksOf[n]) nearbyLooks.add(look);
    }
    const pick = pickFiller(
      choices.map((c) => c.choice),
      used,
      { gap: right - (last.box.right + marginRight(last.el)) - gap - 1, sections, books, nearbyLooks },
    );
    if (pick < 0) continue;
    const copy = choices[pick].slot.cloneNode(true) as HTMLElement;
    copy.setAttribute(FILLER, "");
    const after = topLevel(rows, last.el);
    rows.insertBefore(copy, after.nextSibling);
    used.add(pick);
    looksOf[r].add(choices[pick].choice.look);
  }
}

export function ShelfPlaqueFit() {
  useEffect(() => {
    const rows = document.querySelector<HTMLElement>(".bookshelf-rows:not(.shelf-fillers)");
    if (!rows) return;
    // The spare list comes and goes with the decor settings, so it's
    // looked up on every fit.
    const shelf = rows.parentElement ?? document;
    const fit = () => {
      const spares = shelf.querySelector<HTMLElement>(".shelf-fillers");
      for (const el of rows.querySelectorAll<HTMLElement>(`[${LONE}]`)) {
        el.style.marginLeft = "";
        el.style.marginRight = "";
        el.removeAttribute(LONE);
      }
      for (const el of rows.querySelectorAll(`[${FILLER}], [${BREAK}]`)) el.remove();
      for (const el of rows.querySelectorAll<HTMLElement>(`[${CENTERED}]`)) {
        el.style.marginLeft = "";
        el.style.marginRight = "";
        el.removeAttribute(CENTERED);
      }
      fitRuns(rows);
      centerRuns(rows);
      fillGaps(rows, spares);
      alignLoneBookends(rows);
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
    // Putting in or taking out a gap filler is this script's own change.
    const own = (node: Node) => node instanceof Element && (node.hasAttribute(FILLER) || node.hasAttribute(BREAK));
    const changed = new MutationObserver((records) => {
      if (records.every((record) => [...record.addedNodes, ...record.removedNodes].every(own))) return;
      refit();
    });
    changed.observe(shelf, { childList: true, subtree: true });
    // Pictures loading in the rows or in the spare list; a copied filler's
    // picture loading is this script's own doing.
    const loaded = (event: Event) => {
      if (event.target instanceof Element && event.target.closest(`[${FILLER}]`)) return;
      refit();
    };
    shelf.addEventListener("load", loaded, true);
    void document.fonts?.ready.then(refit);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      changed.disconnect();
      shelf.removeEventListener("load", loaded, true);
      for (const el of rows.querySelectorAll(`[${FILLER}], [${BREAK}]`)) el.remove();
    };
  }, []);
  return null;
}
