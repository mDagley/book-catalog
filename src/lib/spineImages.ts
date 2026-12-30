import { readFile } from "node:fs/promises";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { deleteCoverImage, saveCoverImage, SAFE_COVER_FILENAME } from "@/lib/coverStorage";
import { toCsv } from "@/lib/csvExport";
import { visibleBox } from "@/lib/decorAssets";
import type { Format } from "@prisma/client";
import { copyLabel } from "@/lib/bookshelf";

// Photos of books' real spines (issue #140), drawn on /bookshelf in place of
// a colored spine. They're stored like covers (a UUID file name in the
// uploads folder, served by /api/covers) on Book.spineImagePath, with the
// photo's width over its height in Book.spineAspect, saved with it so the
// shelf can size the spine before the photo loads. A print copy can have
// its own spine photo too (issue #166), on PhysicalCopy.spineImagePath, for
// a book owned in more than one edition: a leatherbound spine doesn't look
// like the paperback's.

// What a spine photo is saved on: a book, or one of its print copies.
export type SpineTarget = { kind: "book"; id: string } | { kind: "copy"; id: string };

// Each photo is one book's spine, named with that book's id from the
// spines list (/bookshelf/spines/list): "cmabc123.jpg", or the id and then
// anything after a space, dash, underscore or dot, like
// "cmabc123 Kindred.jpg". The list also has a row for each print copy of a
// book owned more than once, with the copy's own id, and a photo named with
// it is saved on that copy.
export const MAX_SPINE_FILES = 40;
export const MAX_SPINE_BYTES = 8 * 1024 * 1024;
// Photos are saved at most this tall, plenty for a spine on a shelf.
const SPINE_HEIGHT = 900;

export interface SpineImportResult {
  added: number;
  skipped: { name: string; reason: string }[];
}

// The book id a file is named for, if its name starts with one of ids.
export function spineFileBookId(filename: string, ids: ReadonlySet<string>): string | null {
  const stem = filename.replace(/\.[a-z0-9]+$/i, "").trim();
  if (ids.has(stem)) return stem;
  const first = stem.split(/[\s._-]+/)[0];
  return first && ids.has(first) ? first : null;
}

// The ids a batch of file names could be for, to look up in one query.
export function spineFileIdCandidates(filenames: readonly string[]): string[] {
  const candidates = new Set<string>();
  for (const name of filenames) {
    const stem = name.replace(/\.[a-z0-9]+$/i, "").trim();
    if (stem) candidates.add(stem);
    const first = stem.split(/[\s._-]+/)[0];
    if (first) candidates.add(first);
  }
  return [...candidates];
}

export class SpineImageError extends Error {}

// Reasons a photo wasn't saved that aren't about the photo itself.
export const SPINE_RETRY_REASON = "the book changed while saving; try again";
export const SPINE_TOOLS_MISSING_REASON = "the picture tools aren't available on the server";

// A spine cut out of its background often comes with clear space around
// it, or clear rounded corners. The book on the shelf takes the photo's
// shape, so that space showed as bands of the book's placeholder color above
// and below the photo (issue #173 follow-up). It's cut off the way decor
// pictures' margins are (visibleBox, issue #130).
// The picture cut to inside its see-through edges, or as it was when it has
// none (a JPEG never does).
async function trimClearEdges(
  sharp: typeof import("sharp"),
  picture: Buffer,
): Promise<{ data: Buffer; width: number; height: number }> {
  const image = sharp(picture);
  const meta = await image.metadata();
  const width = meta.width ?? 0;
  const height = meta.height ?? 0;
  if (!meta.hasAlpha || !width || !height) return { data: picture, width, height };
  const alpha = await sharp(picture).extractChannel("alpha").raw().toBuffer();
  const box = visibleBox(new Uint8Array(alpha.buffer, alpha.byteOffset, alpha.length), width, height);
  if (!box || (box.width === width && box.height === height)) return { data: picture, width, height };
  // Held as a lossless PNG until it's saved, so it isn't softened twice.
  const data = await sharp(picture).extract(box).png().toBuffer();
  return { data, width: box.width, height: box.height };
}

// The photo turned upright (by its camera's orientation tag), cut to inside
// any see-through edges, turned a quarter clockwise when it's wider than
// tall (a spine photographed lying down, title reading left to right),
// shrunk to SPINE_HEIGHT and saved as WebP, with its width over its height.
export async function prepareSpineImage(bytes: Uint8Array): Promise<{ data: Buffer; aspect: number }> {
  let sharp: typeof import("sharp");
  try {
    sharp = (await import("sharp")).default;
  } catch {
    throw new SpineImageError(SPINE_TOOLS_MISSING_REASON);
  }
  let upright: Buffer;
  let width: number;
  let height: number;
  try {
    const turned = await sharp(bytes).rotate().toBuffer({ resolveWithObject: true });
    upright = turned.data;
    ({ width, height } = turned.info);
  } catch {
    throw new SpineImageError("not a picture that can be read");
  }
  ({ data: upright, width, height } = await trimClearEdges(sharp, upright));
  const lyingDown = width > height;
  const image = sharp(upright).rotate(lyingDown ? 90 : 0);
  const tall = lyingDown ? width : height;
  const out = await image
    .resize({ height: Math.min(SPINE_HEIGHT, tall), withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, aspect: out.info.width / out.info.height };
}

// Saves each photo on the book or copy it's named for, replacing (and
// deleting) a photo it had before.
export async function importSpineFiles(files: readonly File[]): Promise<SpineImportResult> {
  const result: SpineImportResult = { added: 0, skipped: [] };
  const candidates = spineFileIdCandidates(files.map((file) => file.name));
  const [found, foundCopies] = await Promise.all([
    prisma.book.findMany({ where: { id: { in: candidates } }, select: { id: true } }),
    prisma.physicalCopy.findMany({ where: { id: { in: candidates } }, select: { id: true } }),
  ]);
  const copyIds = new Set(foundCopies.map((copy) => copy.id));
  const ids = new Set([...found.map((book) => book.id), ...copyIds]);
  for (const [index, file] of files.entries()) {
    if (index >= MAX_SPINE_FILES) {
      result.skipped.push({ name: file.name, reason: `more than ${MAX_SPINE_FILES} at once` });
      continue;
    }
    if (file.size > MAX_SPINE_BYTES) {
      result.skipped.push({ name: file.name, reason: "too large" });
      continue;
    }
    const bookId = spineFileBookId(file.name, ids);
    if (!bookId) {
      result.skipped.push({ name: file.name, reason: "its name doesn't start with a book id from the spines list" });
      continue;
    }
    const saved = await saveSpineFile(copyIds.has(bookId) ? { kind: "copy", id: bookId } : bookId, file);
    if ("reason" in saved) {
      result.skipped.push({ name: file.name, reason: saved.reason });
      continue;
    }
    result.added++;
  }
  return result;
}

// Saves one photo as a book's (or a print copy's) spine, replacing (and
// deleting) the photo it had before. Used by the bulk upload and by the
// book's own edit page (issue #142). Gives the reason when the photo wasn't
// saved. A plain id is a book's.
export async function saveSpineFile(
  target: string | SpineTarget,
  file: File,
): Promise<{ ok: true } | { reason: string }> {
  const on: SpineTarget = typeof target === "string" ? { kind: "book", id: target } : target;
  if (file.size > MAX_SPINE_BYTES) return { reason: "too large" };
  let prepared: { data: Buffer; aspect: number };
  try {
    prepared = await prepareSpineImage(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    if (e instanceof SpineImageError) return { reason: e.message };
    throw e;
  }
  const filename = await saveCoverImage(`data:image/webp;base64,${prepared.data.toString("base64")}`);
  let replaced: string | null | undefined;
  try {
    replaced = await setSpineImage(on, filename, prepared.aspect);
  } catch (e) {
    await deleteCoverImage(filename).catch(() => {});
    throw e;
  }
  if (replaced === undefined) {
    await deleteCoverImage(filename).catch(() => {});
    return { reason: SPINE_RETRY_REASON };
  }
  if (replaced) await deleteCoverImage(replaced).catch(() => {});
  return { ok: true };
}

// The spine photo a book or copy has now (undefined when it's gone), and
// a write of a new one that only lands over the photo read (count 0
// otherwise).
async function readSpine(on: SpineTarget): Promise<string | null | undefined> {
  const row =
    on.kind === "book"
      ? await prisma.book.findUnique({ where: { id: on.id }, select: { spineImagePath: true } })
      : await prisma.physicalCopy.findUnique({ where: { id: on.id }, select: { spineImagePath: true } });
  return row ? row.spineImagePath : undefined;
}

async function writeSpine(
  on: SpineTarget,
  before: string | null,
  data: { spineImagePath: string | null; spineAspect: number | null },
): Promise<number> {
  const { count } =
    on.kind === "book"
      ? await prisma.book.updateMany({ where: { id: on.id, spineImagePath: before }, data })
      : await prisma.physicalCopy.updateMany({ where: { id: on.id, spineImagePath: before }, data });
  return count;
}

// Puts a saved photo on a book or copy, only over the photo read just
// before (so two uploads at once can't both replace the same old photo and
// leave one new file with nothing pointing at it), trying again a few times
// if another upload got there first. Gives the photo it replaced (null for
// none), or undefined when the book or copy is gone or kept changing.
async function setSpineImage(on: SpineTarget, filename: string, aspect: number): Promise<string | null | undefined> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = await readSpine(on);
    if (before === undefined) return undefined;
    const count = await writeSpine(on, before, { spineImagePath: filename, spineAspect: aspect });
    if (count === 1) return before;
  }
  return undefined;
}

// Cuts every saved spine photo, a book's or a print copy's, to inside its
// see-through edges, for photos saved before uploads did that (issue #173
// follow-up). A photo with no clear edge is left as it is, so running this
// again changes nothing. Each new photo only lands over the photo read (one
// replaced in between stays).
const UPLOADS_DIR = process.env.UPLOADS_DIR ?? "./uploads";

export async function trimSavedSpinePhotos(): Promise<{ checked: number; trimmed: number }> {
  let sharp: typeof import("sharp");
  try {
    sharp = (await import("sharp")).default;
  } catch {
    throw new SpineImageError(SPINE_TOOLS_MISSING_REASON);
  }
  const [books, copies] = await Promise.all([
    prisma.book.findMany({ where: { spineImagePath: { not: null } }, select: { id: true, spineImagePath: true } }),
    prisma.physicalCopy.findMany({ where: { spineImagePath: { not: null } }, select: { id: true, spineImagePath: true } }),
  ]);
  const photos: { on: SpineTarget; file: string }[] = [
    ...books.map((b) => ({ on: { kind: "book" as const, id: b.id }, file: b.spineImagePath! })),
    ...copies.map((c) => ({ on: { kind: "copy" as const, id: c.id }, file: c.spineImagePath! })),
  ];
  const result = { checked: 0, trimmed: 0 };
  for (const { on, file } of photos) {
    if (!SAFE_COVER_FILENAME.test(file)) continue;
    let bytes: Buffer;
    try {
      bytes = await readFile(path.join(UPLOADS_DIR, file));
    } catch {
      continue;
    }
    result.checked++;
    let cut: { data: Buffer; width: number; height: number };
    let original: { width: number; height: number };
    try {
      const meta = await sharp(bytes).metadata();
      original = { width: meta.width ?? 0, height: meta.height ?? 0 };
      cut = await trimClearEdges(sharp, bytes);
    } catch {
      continue;
    }
    if (cut.width === original.width && cut.height === original.height) continue;
    // Stood up like an upload, in case what's left is wider than tall.
    const out = await sharp(cut.data)
      .rotate(cut.width > cut.height ? 90 : 0)
      .webp({ quality: 90 })
      .toBuffer({ resolveWithObject: true });
    const filename = await saveCoverImage(`data:image/webp;base64,${out.data.toString("base64")}`);
    const count = await writeSpine(on, file, {
      spineImagePath: filename,
      spineAspect: out.info.width / out.info.height,
    }).catch(async (e) => {
      await deleteCoverImage(filename).catch(() => {});
      throw e;
    });
    if (count === 0) {
      await deleteCoverImage(filename).catch(() => {});
      continue;
    }
    // The old file stays, so a page drawn just before the swap (this runs at
    // startup while pages are served) can still load it, as with decor.
    result.trimmed++;
  }
  return result;
}

// Takes a book's (or a copy's) photo off, only if it's still the one read
// here (a photo uploaded in between stays), and deletes its file. A plain
// id is a book's.
export async function removeSpineImage(target: string | SpineTarget): Promise<boolean> {
  const on: SpineTarget = typeof target === "string" ? { kind: "book", id: target } : target;
  const current = await readSpine(on);
  if (!current) return false;
  const count = await writeSpine(on, current, { spineImagePath: null, spineAspect: null });
  if (count === 0) return false;
  await deleteCoverImage(current).catch(() => {});
  return true;
}

// Deletes a deleted book's spine photo file, if it had one.
export async function deleteSpineFile(spineImagePath: string | null | undefined): Promise<void> {
  if (spineImagePath) await deleteCoverImage(spineImagePath).catch(() => {});
}

type ListedCopy = { id: string; format: Format; edition: string | null; spineImagePath: string | null; createdAt: Date };

// The spines list rows for one book: the book itself, then, when it has
// more than one print copy, each copy after the oldest with its own id
// (issue #166). The oldest copy shows the book's photo, so it has no row of
// its own; "copy" names which copy a row is for.
export function spineListRows(book: {
  id: string;
  title: string;
  author: string | null;
  spineImagePath: string | null;
  copies: readonly ListedCopy[];
}): string[][] {
  const copies = [...book.copies].sort(
    (a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0),
  );
  const several = copies.length > 1;
  const rows = [
    [book.id, book.title, book.author ?? "", book.spineImagePath ? "yes" : "no", several ? copyLabel(copies[0], 0) : ""],
  ];
  if (several) {
    copies.slice(1).forEach((copy, i) => {
      rows.push([copy.id, book.title, book.author ?? "", copy.spineImagePath ? "yes" : "no", copyLabel(copy, i + 1)]);
    });
  }
  return rows;
}

// The spines list: every catalog book with the id its spine photo is named
// with, and whether it has one yet, plus a row for each further print copy
// of a book owned more than once.
export async function spineListCsv(): Promise<string> {
  const books = await prisma.book.findMany({
    select: {
      id: true,
      title: true,
      author: true,
      spineImagePath: true,
      copies: { select: { id: true, format: true, edition: true, spineImagePath: true, createdAt: true } },
    },
    orderBy: [{ author: "asc" }, { title: "asc" }],
  });
  return toCsv(["id", "title", "author", "has_spine_photo", "copy"], books.flatMap(spineListRows));
}

// Every spine photo, a book's or a print copy's. copyId is set for a
// copy's photo, with copyLabel saying which copy.
export interface ListedSpine {
  id: string;
  bookId: string;
  copyId: string | null;
  copyLabel: string | null;
  title: string;
  author: string | null;
  spineImagePath: string;
}

export async function listSpineBooks(): Promise<ListedSpine[]> {
  const [books, copies] = await Promise.all([
    prisma.book.findMany({
      where: { spineImagePath: { not: null } },
      select: { id: true, title: true, author: true, spineImagePath: true },
      orderBy: [{ author: "asc" }, { title: "asc" }],
    }),
    prisma.physicalCopy.findMany({
      where: { spineImagePath: { not: null } },
      select: {
        id: true,
        format: true,
        edition: true,
        spineImagePath: true,
        book: { select: { id: true, title: true, author: true } },
      },
    }),
  ]);
  const listed: ListedSpine[] = books.flatMap((book) =>
    book.spineImagePath
      ? [{ ...book, bookId: book.id, copyId: null, copyLabel: null, spineImagePath: book.spineImagePath }]
      : [],
  );
  for (const copy of copies) {
    if (!copy.spineImagePath) continue;
    listed.push({
      id: copy.id,
      bookId: copy.book.id,
      copyId: copy.id,
      copyLabel: copyLabel(copy, 1),
      title: copy.book.title,
      author: copy.book.author,
      spineImagePath: copy.spineImagePath,
    });
  }
  // A copy's photo stands next to its book's, by author then title.
  const by = new Intl.Collator("en", { sensitivity: "base", numeric: true });
  return listed.sort(
    (a, b) =>
      by.compare(a.author ?? "\uffff", b.author ?? "\uffff") ||
      by.compare(a.title, b.title) ||
      (a.copyId === null ? -1 : 0) - (b.copyId === null ? -1 : 0),
  );
}
