import { prisma } from "@/lib/prisma";
import { deleteCoverImage, saveCoverImage } from "@/lib/coverStorage";
import { toCsv } from "@/lib/csvExport";

// Photos of books' real spines (issue #140), drawn on /bookshelf in place of
// a colored spine. They're stored like covers (a UUID file name in the
// uploads folder, served by /api/covers) on Book.spineImagePath, with the
// photo's width over its height in Book.spineAspect, saved with it so the
// shelf can size the spine before the photo loads.

// Each photo is one book's spine, named with that book's id from the
// spines list (/bookshelf/spines/list): "cmabc123.jpg", or the id and then
// anything after a space, dash, underscore or dot, like
// "cmabc123 Kindred.jpg".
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

// The photo turned upright (by its camera's orientation tag), turned a
// quarter clockwise when it's wider than tall (a spine photographed lying
// down, title reading left to right), shrunk to SPINE_HEIGHT and saved as
// WebP, with its width over its height.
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
  const lyingDown = width > height;
  const image = sharp(upright).rotate(lyingDown ? 90 : 0);
  const tall = lyingDown ? width : height;
  const out = await image
    .resize({ height: Math.min(SPINE_HEIGHT, tall), withoutEnlargement: true })
    .webp({ quality: 85 })
    .toBuffer({ resolveWithObject: true });
  return { data: out.data, aspect: out.info.width / out.info.height };
}

// Saves each photo on the book it's named for, replacing (and deleting) a
// photo the book had before.
export async function importSpineFiles(files: readonly File[]): Promise<SpineImportResult> {
  const result: SpineImportResult = { added: 0, skipped: [] };
  const candidates = spineFileIdCandidates(files.map((file) => file.name));
  const found = await prisma.book.findMany({ where: { id: { in: candidates } }, select: { id: true } });
  const ids = new Set(found.map((book) => book.id));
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
    const saved = await saveSpineFile(bookId, file);
    if ("reason" in saved) {
      result.skipped.push({ name: file.name, reason: saved.reason });
      continue;
    }
    result.added++;
  }
  return result;
}

// Saves one photo as a book's spine, replacing (and deleting) the photo it
// had before. Used by the bulk upload and by the book's own edit page
// (issue #142). Gives the reason when the photo wasn't saved.
export async function saveSpineFile(bookId: string, file: File): Promise<{ ok: true } | { reason: string }> {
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
    replaced = await setSpineImage(bookId, filename, prepared.aspect);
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

// Puts a saved photo on a book, only over the photo read just before (so
// two uploads at once can't both replace the same old photo and leave one
// new file with nothing pointing at it), trying again a few times if
// another upload got there first. Gives the photo it replaced (null for
// none), or undefined when the book is gone or kept changing.
async function setSpineImage(bookId: string, filename: string, aspect: number): Promise<string | null | undefined> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const before = await prisma.book.findUnique({ where: { id: bookId }, select: { spineImagePath: true } });
    if (!before) return undefined;
    const { count } = await prisma.book.updateMany({
      where: { id: bookId, spineImagePath: before.spineImagePath },
      data: { spineImagePath: filename, spineAspect: aspect },
    });
    if (count === 1) return before.spineImagePath;
  }
  return undefined;
}

// Takes a book's photo off, only if it's still the one read here (a photo
// uploaded in between stays), and deletes its file.
export async function removeSpineImage(bookId: string): Promise<boolean> {
  const book = await prisma.book.findUnique({ where: { id: bookId }, select: { spineImagePath: true } });
  if (!book?.spineImagePath) return false;
  const { count } = await prisma.book.updateMany({
    where: { id: bookId, spineImagePath: book.spineImagePath },
    data: { spineImagePath: null, spineAspect: null },
  });
  if (count === 0) return false;
  await deleteCoverImage(book.spineImagePath).catch(() => {});
  return true;
}

// Deletes a deleted book's spine photo file, if it had one.
export async function deleteSpineFile(spineImagePath: string | null | undefined): Promise<void> {
  if (spineImagePath) await deleteCoverImage(spineImagePath).catch(() => {});
}

// The spines list: every catalog book with the id its spine photo is named
// with, and whether it has one yet.
export async function spineListCsv(): Promise<string> {
  const books = await prisma.book.findMany({
    select: { id: true, title: true, author: true, spineImagePath: true },
    orderBy: [{ author: "asc" }, { title: "asc" }],
  });
  return toCsv(
    ["id", "title", "author", "has_spine_photo"],
    books.map((book) => [book.id, book.title, book.author, book.spineImagePath ? "yes" : "no"]),
  );
}

export async function listSpineBooks(): Promise<{ id: string; title: string; author: string | null; spineImagePath: string }[]> {
  const books = await prisma.book.findMany({
    where: { spineImagePath: { not: null } },
    select: { id: true, title: true, author: true, spineImagePath: true },
    orderBy: [{ author: "asc" }, { title: "asc" }],
  });
  return books.flatMap((book) => (book.spineImagePath ? [{ ...book, spineImagePath: book.spineImagePath }] : []));
}
