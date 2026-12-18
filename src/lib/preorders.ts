import { prisma } from "@/lib/prisma";
import type { Preorder, PreorderStatus } from "@prisma/client";
import { createBookWithCopyData } from "@/lib/books";
import { addCopyData } from "@/lib/copies";
import { isValidIsbn, normalizeIsbn } from "@/lib/isbn";
import { normalizeTitle } from "@/lib/matching";
import {
  CLOSED_STATUSES,
  EDITABLE_STATUSES,
  OPEN_STATUSES,
  OUTSTANDING_STATUSES,
  PREORDER_FORMAT_OPTIONS,
  isUnreleased,
  parseDateOnly,
  parsePriceCents,
  type EditableStatus,
  type PreorderFormatValue,
} from "@/lib/preorderFields";

// Preorder tracking: a book moves from the TBR to a preorder CANDIDATE, to
// ORDERED/SHIPPED, to RECEIVED (an owned copy is made) or CANCELLED. See the
// Preorder model in prisma/schema.prisma for why a preorder keeps its own
// title rather than living on a Book or TBR row.
//
// Nothing here ever creates an owned copy except receivePreorder.

export interface PreorderInput {
  title: string;
  author: string;
  isbn: string;
  status: string;
  store: string;
  orderNumber: string;
  orderDate: string;
  priceCents: string;
  format: string;
  releaseDate: string;
  notes: string;
}

interface ParsedPreorder {
  title: string;
  author: string | null;
  isbn: string | null;
  status: EditableStatus;
  store: string | null;
  orderNumber: string | null;
  orderDate: Date | null;
  priceCents: number | null;
  format: PreorderFormatValue | null;
  releaseDate: Date | null;
  notes: string | null;
}

const FORMAT_VALUES = PREORDER_FORMAT_OPTIONS.map((opt) => opt.value) as readonly string[];

export function parsePreorderInput(input: PreorderInput): ParsedPreorder | { error: string } {
  const title = input.title.trim();
  if (!title) return { error: "Title is required" };

  const rawIsbn = input.isbn.trim();
  if (rawIsbn && !isValidIsbn(rawIsbn)) {
    return { error: "ISBN must be 10 or 13 digits (an ISBN-10 can end in X)" };
  }

  if (!(EDITABLE_STATUSES as readonly string[]).includes(input.status)) {
    return { error: "Choose a status" };
  }

  const format = input.format.trim();
  if (format && !FORMAT_VALUES.includes(format)) {
    return { error: "Choose a format from the list" };
  }

  const priceCents = parsePriceCents(input.priceCents);
  if (priceCents !== null && typeof priceCents === "object") return priceCents;
  const orderDate = parseDateOnly(input.orderDate, "Order date");
  if (orderDate !== null && !(orderDate instanceof Date)) return orderDate;
  const releaseDate = parseDateOnly(input.releaseDate, "Release date");
  if (releaseDate !== null && !(releaseDate instanceof Date)) return releaseDate;

  return {
    title,
    author: input.author.trim() || null,
    isbn: rawIsbn ? normalizeIsbn(rawIsbn) : null,
    status: input.status as EditableStatus,
    store: input.store.trim() || null,
    orderNumber: input.orderNumber.trim() || null,
    orderDate,
    priceCents,
    format: (format || null) as PreorderFormatValue | null,
    releaseDate,
    notes: input.notes.trim() || null,
  };
}

export async function createPreorder(
  input: PreorderInput,
): Promise<{ id: string } | { error: string }> {
  const parsed = parsePreorderInput(input);
  if ("error" in parsed) return parsed;
  const created = await prisma.preorder.create({ data: parsed, select: { id: true } });
  return { id: created.id };
}

export async function updatePreorder(
  id: string,
  input: PreorderInput,
): Promise<{ id: string } | { error: string }> {
  const existing = await prisma.preorder.findUnique({ where: { id }, select: { status: true } });
  if (!existing) return { error: "That preorder was not found" };

  // A received preorder already made its owned copy. Its details can still be
  // corrected, but it can't be moved back to outstanding (the copy would stay)
  // -- so its status is kept as it is.
  const status = existing.status === "RECEIVED" ? "ORDERED" : input.status;
  const parsed = parsePreorderInput({ ...input, status });
  if ("error" in parsed) return parsed;
  const data =
    existing.status === "RECEIVED" ? { ...parsed, status: "RECEIVED" as const } : parsed;

  await prisma.preorder.update({ where: { id }, data });
  return { id };
}

export async function deletePreorder(id: string): Promise<boolean> {
  const { count } = await prisma.preorder.deleteMany({ where: { id } });
  return count > 0;
}

// The one tap on a TBR row: flags it as a preorder candidate. Returns the
// existing open preorder instead of making a second one when the row, or a
// book with the same title, already has one.
export async function flagTbrItemAsCandidate(tbrItemId: string): Promise<{ id: string } | null> {
  const item = await prisma.goodreadsTbrItem.findUnique({
    where: { id: tbrItemId },
    select: { id: true, title: true, author: true, isbn: true, releaseDate: true },
  });
  if (!item) return null;

  const existing = await findOpenPreorderFor({ tbrItemId: item.id, title: item.title });
  if (existing) {
    if (existing.tbrItemId === null) {
      await prisma.preorder.update({ where: { id: existing.id }, data: { tbrItemId: item.id } });
    }
    return { id: existing.id };
  }

  // Only a book that isn't out yet can become a new candidate (issue #79).
  // The TBR page only offers the flag then; this guards a stale page.
  if (!isUnreleased(item.releaseDate)) return null;

  const created = await prisma.preorder.create({
    data: {
      title: item.title,
      author: item.author,
      isbn: item.isbn,
      status: "CANDIDATE",
      releaseDate: item.releaseDate,
      tbrItemId: item.id,
    },
    select: { id: true },
  });
  return { id: created.id };
}

// The same tap on a catalog book's page (for example a new edition of a book
// already owned). Never touches the book's copies.
export async function flagBookAsCandidate(bookId: string): Promise<{ id: string } | null> {
  const book = await prisma.book.findUnique({
    where: { id: bookId },
    select: { id: true, title: true, author: true, isbn: true },
  });
  if (!book) return null;

  const existing = await prisma.preorder.findFirst({
    where: { bookId: book.id, status: { in: [...OPEN_STATUSES] } },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  });
  if (existing) return existing;

  const created = await prisma.preorder.create({
    data: { title: book.title, author: book.author, isbn: book.isbn, status: "CANDIDATE", bookId: book.id },
    select: { id: true },
  });
  return { id: created.id };
}

// Taps the flag back off. Only a candidate is removed: a preorder that was
// ordered keeps its order details, so it is cancelled on its own page instead.
export async function unflagCandidate(id: string): Promise<boolean> {
  const { count } = await prisma.preorder.deleteMany({ where: { id, status: "CANDIDATE" } });
  return count > 0;
}

async function findOpenPreorderFor({
  tbrItemId,
  title,
}: {
  tbrItemId: string;
  title: string;
}): Promise<{ id: string; tbrItemId: string | null } | null> {
  const open = await prisma.preorder.findMany({
    where: { status: { in: [...OPEN_STATUSES] } },
    select: { id: true, tbrItemId: true, title: true },
    orderBy: { createdAt: "asc" },
  });
  const normalized = normalizeTitle(title);
  return (
    open.find((p) => p.tbrItemId === tbrItemId) ??
    open.find((p) => p.tbrItemId === null && normalizeTitle(p.title) === normalized) ??
    null
  );
}

// The owned copy's format and special notes for a received preorder. Owned
// copies have no comic format, so a comic issue becomes OTHER, marked
// "Comic issue" in its notes.
export function copyFieldsForPreorder(preorder: {
  format: PreorderFormatValue | null;
  notes: string | null;
}): { format: "HARDCOVER" | "PAPERBACK" | "MASS_MARKET" | "OTHER"; specialNotes: string } | null {
  if (!preorder.format) return null;
  const isComic = preorder.format === "COMIC_ISSUE";
  const format = preorder.format === "COMIC_ISSUE" ? "OTHER" : preorder.format;
  const specialNotes = [isComic ? "Comic issue" : null, preorder.notes?.trim() || null]
    .filter(Boolean)
    .join(". ");
  return { format, specialNotes };
}

export type ReceiveResult = { bookId: string } | { error: string };

// Marks an outstanding preorder received: makes the owned copy with the
// preorder's format and closes the preorder. The status is claimed first, so
// a double-click can't make two copies; if making the copy fails, the claim
// is undone.
export async function receivePreorder(id: string): Promise<ReceiveResult> {
  const preorder = await prisma.preorder.findUnique({ where: { id } });
  if (!preorder) return { error: "That preorder was not found" };
  if (!(OUTSTANDING_STATUSES as readonly string[]).includes(preorder.status)) {
    return { error: "Only an ordered or shipped preorder can be marked received" };
  }
  const copyFields = copyFieldsForPreorder(preorder);
  if (!copyFields) {
    return { error: "Set the format first, so the owned copy gets the right one" };
  }

  const claimed = await prisma.preorder.updateMany({
    where: { id, status: { in: [...OUTSTANDING_STATUSES] } },
    data: { status: "RECEIVED", receivedAt: new Date() },
  });
  if (claimed.count === 0) {
    return { error: "That preorder was already marked received" };
  }

  try {
    const linkedBook = preorder.bookId
      ? await prisma.book.findUnique({ where: { id: preorder.bookId }, select: { id: true } })
      : null;

    let bookId: string;
    if (linkedBook) {
      const added = await addCopyData(linkedBook.id, {
        ...copyFields,
        publisher: "",
        publishYear: "",
        isbn: preorder.isbn ?? "",
      });
      if ("error" in added) throw new Error(added.error);
      bookId = linkedBook.id;
    } else {
      // The same path as the add-book page: attaches to a book already in the
      // catalog (same ISBN or title) or makes a new one, and marks a matching
      // TBR row owned.
      const created = await createBookWithCopyData({
        title: preorder.title,
        author: preorder.author ?? "",
        isbn: preorder.isbn ?? "",
        ...copyFields,
        publisher: "",
        publishYear: "",
        matchExistingTitle: true,
      });
      if ("error" in created) throw new Error(created.error);
      bookId = created.bookId;
    }

    await prisma.preorder.update({ where: { id }, data: { bookId } });
    return { bookId };
  } catch (error) {
    await prisma.preorder.update({
      where: { id },
      data: { status: preorder.status, receivedAt: null },
    });
    return { error: error instanceof Error ? error.message : "The owned copy couldn't be made" };
  }
}

// Earliest release first; no release date last; then by title.
function byReleaseDate(a: Preorder, b: Preorder): number {
  const at = a.releaseDate?.getTime() ?? Number.POSITIVE_INFINITY;
  const bt = b.releaseDate?.getTime() ?? Number.POSITIVE_INFINITY;
  if (at !== bt) return at - bt;
  return a.title.localeCompare(b.title);
}

async function preordersWithStatus(statuses: readonly PreorderStatus[]): Promise<Preorder[]> {
  const rows = await prisma.preorder.findMany({ where: { status: { in: [...statuses] } } });
  return rows.sort(byReleaseDate);
}

export function getCandidates(): Promise<Preorder[]> {
  return preordersWithStatus(["CANDIDATE"]);
}

export function getActivePreorders(): Promise<Preorder[]> {
  return preordersWithStatus(OUTSTANDING_STATUSES);
}

// Newest finished first: received by when it arrived, cancelled by its last
// change.
export async function getPreorderHistory(): Promise<Preorder[]> {
  const rows = await prisma.preorder.findMany({ where: { status: { in: [...CLOSED_STATUSES] } } });
  const when = (p: Preorder) => (p.receivedAt ?? p.updatedAt).getTime();
  return rows.sort((a, b) => when(b) - when(a));
}

// The dollars committed across outstanding preorders. Preorders with no
// price yet are counted separately, so the total is never quietly short.
export function summarizeCommitted(preorders: Pick<Preorder, "status" | "priceCents">[]): {
  totalCents: number;
  outstanding: number;
  withoutPrice: number;
} {
  const outstanding = preorders.filter((p) =>
    (OUTSTANDING_STATUSES as readonly string[]).includes(p.status),
  );
  return {
    totalCents: outstanding.reduce((sum, p) => sum + (p.priceCents ?? 0), 0),
    outstanding: outstanding.length,
    withoutPrice: outstanding.filter((p) => p.priceCents === null).length,
  };
}

// Open preorders keyed by TBR row id, for the flag on each TBR row.
export async function openPreordersByTbrItem(
  tbrItemIds: string[],
): Promise<Map<string, { id: string; status: PreorderStatus }>> {
  if (tbrItemIds.length === 0) return new Map();
  const rows = await prisma.preorder.findMany({
    where: { tbrItemId: { in: tbrItemIds }, status: { in: [...OPEN_STATUSES] } },
    select: { id: true, status: true, tbrItemId: true },
    orderBy: { createdAt: "asc" },
  });
  const map = new Map<string, { id: string; status: PreorderStatus }>();
  for (const row of rows) {
    if (row.tbrItemId && !map.has(row.tbrItemId)) {
      map.set(row.tbrItemId, { id: row.id, status: row.status });
    }
  }
  return map;
}
