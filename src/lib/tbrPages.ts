import type { TbrGapGroup, TbrGapItem } from "@/lib/tbrGap";

// The TBR page in pages (issue #178 follow-up). With every book on one page,
// the list of about 800 books came to about 10 MB, so on a phone the To read
// tab seemed to do nothing for several seconds. The whole filtered list is
// still worked out (grouping, counts, "Tag these books" and the jump links
// cover every page); only the books drawn are cut to one page.
//
// This module imports only types, so it can be unit tested on its own.
export const TBR_PAGE_SIZE = 50;

// The ?page= value: a whole number from 1, or 1 for anything else.
export function parseTbrPage(raw: string | string[] | undefined): number {
  const value = Array.isArray(raw) ? raw[0] : raw;
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : 1;
}

export interface TbrPageGroup {
  letter: string;
  // The group's place among all groups, for its anchor (genre headings go
  // by position, see the page).
  index: number;
  items: TbrGapItem[];
  // True when the group started on an earlier page.
  continued: boolean;
}

export interface TbrPageSlice {
  page: number;
  pageCount: number;
  total: number;
  // 1-based positions of the first and last book shown, 0 when none.
  first: number;
  last: number;
  groups: TbrPageGroup[];
  // The page each group's first book is on, by group index, for the jump
  // links.
  groupPages: number[];
}

// Cuts the grouped list to one page, in display order. A page past the end
// (after removing the last book on the last page) shows the last page.
export function sliceTbrPage(groups: TbrGapGroup[], requestedPage: number, pageSize = TBR_PAGE_SIZE): TbrPageSlice {
  const total = groups.reduce((sum, group) => sum + group.items.length, 0);
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(Math.max(1, requestedPage), pageCount);
  const start = (page - 1) * pageSize;
  const end = Math.min(start + pageSize, total);

  const groupPages: number[] = [];
  const shown: TbrPageGroup[] = [];
  let offset = 0;
  groups.forEach((group, index) => {
    groupPages.push(Math.floor(offset / pageSize) + 1);
    const from = Math.max(start, offset);
    const to = Math.min(end, offset + group.items.length);
    if (from < to) {
      shown.push({
        letter: group.letter,
        index,
        items: group.items.slice(from - offset, to - offset),
        continued: from > offset,
      });
    }
    offset += group.items.length;
  });

  return {
    page,
    pageCount,
    total,
    first: total === 0 ? 0 : start + 1,
    last: end,
    groups: shown,
    groupPages,
  };
}
