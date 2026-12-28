import {
  parseShelfFormat,
  parseShelfShow,
  parseShelfSort,
  SHELF_FORMAT_OPTIONS,
  SHELF_SHOW_OPTIONS,
  SHELF_SORT_OPTIONS,
  type ShelfFormat,
  type ShelfShow,
  type ShelfSort,
} from "@/lib/bookshelf";
import { prisma } from "@/lib/prisma";

// The view the bookshelf (/bookshelf) opens on: its Show, Format and
// Arrange by choices. The owner saves one with the Set as default button
// and can go back to the built-in view. It is stored on the bookshelf's
// one settings row, so it is the same on the phone and the computer.
export type ShelfView = { show: ShelfShow; format: ShelfFormat; sort: ShelfSort };

export const BUILT_IN_SHELF_VIEW: ShelfView = { show: "all", format: "any", sort: "author" };

export type ShelfDefaultView = {
  view: ShelfView;
  // True when the owner saved one; false when it is the built-in view.
  saved: boolean;
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

function isOption(options: readonly { value: string }[], value: string | undefined | null): boolean {
  return value != null && options.some((o) => o.value === value);
}

// Cleans what was stored: anything that isn't one of the choices any more
// falls back to the built-in choice.
export function normalizeShelfDefaultView(raw: {
  defaultShow?: string | null;
  defaultFormat?: string | null;
  defaultSort?: string | null;
}): ShelfDefaultView {
  const saved =
    isOption(SHELF_SHOW_OPTIONS, raw.defaultShow) ||
    isOption(SHELF_FORMAT_OPTIONS, raw.defaultFormat) ||
    isOption(SHELF_SORT_OPTIONS, raw.defaultSort);
  return {
    view: {
      show: isOption(SHELF_SHOW_OPTIONS, raw.defaultShow) ? (raw.defaultShow as ShelfShow) : BUILT_IN_SHELF_VIEW.show,
      format: isOption(SHELF_FORMAT_OPTIONS, raw.defaultFormat)
        ? (raw.defaultFormat as ShelfFormat)
        : BUILT_IN_SHELF_VIEW.format,
      sort: isOption(SHELF_SORT_OPTIONS, raw.defaultSort) ? (raw.defaultSort as ShelfSort) : BUILT_IN_SHELF_VIEW.sort,
    },
    saved,
  };
}

// The view to show for a request: each filter the address names (and that
// is one of the choices) wins; any it leaves out comes from the default.
// So /bookshelf opens on the saved default, while a link like
// /bookshelf?sort=category still arranges by category.
export function resolveShelfView(
  params: { show?: string | string[]; format?: string | string[]; sort?: string | string[] },
  defaults: ShelfView,
): ShelfView {
  const show = first(params.show);
  const format = first(params.format);
  const sort = first(params.sort);
  return {
    show: isOption(SHELF_SHOW_OPTIONS, show) ? parseShelfShow(show) : defaults.show,
    format: isOption(SHELF_FORMAT_OPTIONS, format) ? parseShelfFormat(format) : defaults.format,
    sort: isOption(SHELF_SORT_OPTIONS, sort) ? parseShelfSort(sort) : defaults.sort,
  };
}

const SORT_PHRASES: Record<ShelfSort, string> = {
  author: "arranged by author",
  category: "arranged by category",
  genre: "arranged by genre",
  title: "arranged by title",
  added: "newest added first",
};

// The default view in words, like "Read, ebook, arranged by genre".
export function shelfDefaultViewLabel(view: ShelfView): string {
  const showLabel = SHELF_SHOW_OPTIONS.find((o) => o.value === view.show)?.label ?? "All books";
  const formatLabel = SHELF_FORMAT_OPTIONS.find((o) => o.value === view.format)?.label ?? "Any format";
  return `${showLabel}, ${formatLabel.toLowerCase()}, ${SORT_PHRASES[view.sort]}`;
}

export async function getShelfDefaultView(): Promise<ShelfDefaultView> {
  const row = await prisma.bookshelfDecor.findUnique({
    where: { id: "main" },
    select: { defaultShow: true, defaultFormat: true, defaultSort: true },
  });
  return normalizeShelfDefaultView(row ?? {});
}

// Saves the view, or with null goes back to the built-in one. Only these
// three columns change, so the shelf's look is left as it is. The one
// settings row is made first if it isn't there yet, with ON CONFLICT DO
// NOTHING (as the Decorate saves do), so saves arriving together never trip
// over each other making it.
export async function saveShelfDefaultView(view: ShelfView | null): Promise<void> {
  const data = view
    ? { defaultShow: view.show, defaultFormat: view.format, defaultSort: view.sort }
    : { defaultShow: null, defaultFormat: null, defaultSort: null };
  await prisma.$executeRaw`
    INSERT INTO "BookshelfDecor" (id, "updatedAt") VALUES ('main', now())
    ON CONFLICT (id) DO NOTHING`;
  await prisma.bookshelfDecor.update({ where: { id: "main" }, data });
}
