import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { prisma } from "@/lib/prisma";
import { SAFE_COVER_FILENAME } from "@/lib/coverStorage";
import { sniffImageType } from "@/lib/photoUpload";
import {
  builtInDecor,
  DECOR_PIECES,
  parseTieTag,
  tieTag,
  type DecorTieKind,
  type BookshelfDecorSettings,
  type ShelfDecor,
} from "@/lib/bookshelf";

// The owner's own bookshelf decor (issue #107 follow-up): pictures of cute
// things (plants, candles, figurines) uploaded on /bookshelf/decor and shown
// on the shelf beside the built-in drawings. Each picture is saved in the
// uploads folder's decor/ subfolder, as covers are saved in the uploads
// folder, and its label, tags and on-shelf flag in a DecorAsset row.
//
// Muse prepares the pictures as clean sticker-style PNGs with a see-through
// background. A file named "Lotus candle [cozy, botanical].png" comes in as
// a piece labeled "Lotus candle" with the tags cozy and botanical.

export const MAX_DECOR_BYTES = 5 * 1024 * 1024;
export const MAX_DECOR_FILES = 20;
export const MAX_DECOR_LABEL = 60;
export const MAX_DECOR_TAGS = 10;
export const MAX_DECOR_TAG_LENGTH = 30;
export const MAX_DECOR_TIES = 20;
export const MAX_DECOR_TIE_LENGTH = 120;

// How big one of the owner's pieces stands on the shelf (issue #148
// follow-up). Medium is what every piece had before; a new piece starts
// there. A piece is only ever scaled, never stretched or squashed: it
// keeps its own shape at every size.
export const DECOR_SIZES = ["small", "medium", "large"] as const;
export type DecorSize = (typeof DECOR_SIZES)[number];
export const DEFAULT_DECOR_SIZE: DecorSize = "medium";

export function parseDecorSize(value: string | undefined): DecorSize {
  return DECOR_SIZES.find((size) => size === value?.trim().toLowerCase()) ?? DEFAULT_DECOR_SIZE;
}

// Same shape as a stored cover: a UUID plus png, jpg or webp. Checked
// before a file name is ever used as a path.
export const SAFE_DECOR_FILENAME = SAFE_COVER_FILENAME;

const TYPE_TO_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
};

export const DECOR_EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

// Read when used rather than at import, so tests can point it at a
// scratch folder.
export function decorDir(): string {
  return path.join(process.env.UPLOADS_DIR ?? "./uploads", "decor");
}

// Tags as typed: separated by commas, semicolons or new lines, lower case,
// inner spaces squeezed. Tags longer than MAX_DECOR_TAG_LENGTH are dropped,
// repeats kept once and at most MAX_DECOR_TAGS kept. "Goes with" ties
// ("series: Skyward", see decorTies) keep their spelling, may be up to
// MAX_DECOR_TIE_LENGTH long and count apart, up to MAX_DECOR_TIES.
export function parseDecorTags(raw: string): string[] {
  return cleanDecorTags(raw.split(/[,;\n]/));
}

function cleanDecorTags(pieces: readonly string[]): string[] {
  const tags: string[] = [];
  const seen = new Set<string>();
  let plain = 0;
  let ties = 0;
  for (const piece of pieces) {
    const tie = parseTieTag(piece);
    const tag = tie ? tieTag(tie.kind, tie.value) : piece.replace(/\s+/g, " ").trim().toLowerCase();
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    if (tie ? tag.length > MAX_DECOR_TIE_LENGTH || ties === MAX_DECOR_TIES : tag.length > MAX_DECOR_TAG_LENGTH || plain === MAX_DECOR_TAGS) continue;
    seen.add(key);
    tags.push(tag);
    if (tie) ties++;
    else plain++;
  }
  return tags;
}

// The Edit form's "Goes with" fields as ties: the ticked categories and the
// authors, series and book titles typed one per line (a name may hold a
// comma: "Sanderson, Brandon").
export function goesWithTags(fields: {
  categories: readonly string[];
  authors: string;
  series: string;
  books: string;
}): string[] {
  const lines = (text: string) => text.split(/\n/).map((line) => line.trim()).filter(Boolean);
  return [
    ...fields.categories.filter((c) => c.trim()).map((c) => tieTag("category", c)),
    ...lines(fields.authors).map((a) => tieTag("author", a)),
    ...lines(fields.series).map((name) => tieTag("series", name)),
    ...lines(fields.books).map((title) => tieTag("book", title)),
  ];
}

// A piece's tags and ties as the Edit form shows them: theme tags in the
// tags box, each kind of tie in its own field.
export function splitDecorTags(tags: readonly string[]): {
  plain: string[];
  ties: Record<DecorTieKind, string[]>;
} {
  const ties: Record<DecorTieKind, string[]> = { category: [], author: [], series: [], book: [] };
  const plain: string[] = [];
  for (const tag of tags) {
    const tie = parseTieTag(tag);
    if (tie) ties[tie.kind].push(tie.value);
    else plain.push(tag);
  }
  return { plain, ties };
}

export function mergeDecorTags(...lists: readonly string[][]): string[] {
  return cleanDecorTags(lists.flat());
}

// A label as typed: inner spaces squeezed, cut to MAX_DECOR_LABEL.
export function cleanDecorLabel(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, MAX_DECOR_LABEL).trim();
}

// The name a picture gets when its file name has none.
export const FALLBACK_DECOR_LABEL = "My decor";

// "lotus_candle [cozy, botanical].png" -> label "Lotus candle", tags
// cozy and botanical. Dashes and underscores become spaces and the first
// letter is capitalized. A name with nothing left becomes "My decor".
export function labelFromFilename(filename: string): { label: string; tags: string[] } {
  const { cleaned, tagText } = splitFilename(filename);
  const label = cleaned ? cleaned.charAt(0).toUpperCase() + cleaned.slice(1) : FALLBACK_DECOR_LABEL;
  return { label, tags: tagText === null ? [] : parseDecorTags(tagText) };
}

// Whether a file name has a name of its own ("[spooky].png" has none, and
// comes in under the stand-in name).
export function fileHasOwnName(filename: string): boolean {
  return splitFilename(filename).cleaned !== "";
}

function splitFilename(filename: string): { cleaned: string; tagText: string | null } {
  const base = path.basename(filename).replace(/\.[a-z0-9]+$/i, "");
  const bracket = /^(.*?)\s*\[([^\]]*)\]\s*$/.exec(base);
  const words = (bracket ? bracket[1] : base).replace(/[_-]+/g, " ");
  return { cleaned: cleanDecorLabel(words), tagText: bracket ? bracket[2] : null };
}

export class DecorUploadError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DecorUploadError";
  }
}

// Saves one picture after checking its real type from its first bytes, so a
// file only named .png is refused. SVG and other formats are refused too.
export async function saveDecorImage(bytes: Uint8Array): Promise<string> {
  if (bytes.length === 0) throw new DecorUploadError("empty");
  if (bytes.length > MAX_DECOR_BYTES) throw new DecorUploadError("too large");
  const type = sniffImageType(bytes);
  const ext = type ? TYPE_TO_EXT[type] : undefined;
  if (!ext) throw new DecorUploadError("not a PNG, JPEG or WebP picture");
  await mkdir(decorDir(), { recursive: true });
  const filename = `${randomUUID()}.${ext}`;
  await writeFile(path.join(decorDir(), filename), (await trimSeeThroughEdges(bytes)) ?? bytes);
  return filename;
}

// ---------- See-through edges (issue #130) ----------

// A sticker-style picture often has a margin of see-through pixels around
// the thing itself, and on the shelf that margin made the piece hover
// above the board with empty space around it. The margin is cut off once,
// when the picture is saved (and at startup for pictures saved before
// this), so the shelf just draws the picture.

// A pixel this see-through or more counts as empty (alpha 0 to 255). Cut-out
// tools often leave a faint haze around the thing (issue #148): pixels a
// few percent opaque that nobody sees but that kept the margin, so the
// piece still floated above the board and looked smaller than the same
// picture cropped tight. About 10% opaque is the line.
export const EMPTY_ALPHA = 24;

// The box around a picture's visible pixels, from its alpha channel (one
// byte per pixel), or null when every pixel is see-through. A lone visible
// pixel with no visible pixel touching it (left-over dust from cutting
// out) doesn't count, so a stray speck far from the thing can't hold the
// margin. Thin parts of the thing itself, like a wick or a stem one pixel
// wide, touch the rest and still count.
export function visibleBox(
  alpha: Uint8Array,
  width: number,
  height: number,
): { left: number; top: number; width: number; height: number } | null {
  const visible = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < width && y < height && alpha[y * width + x] > EMPTY_ALPHA;
  const touched = (x: number, y: number) => {
    for (let dy = -1; dy <= 1; dy++)
      for (let dx = -1; dx <= 1; dx++) if ((dx || dy) && visible(x + dx, y + dy)) return true;
    return false;
  };
  let left = width;
  let right = -1;
  let top = height;
  let bottom = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (!visible(x, y) || !touched(x, y)) continue;
      if (x < left) left = x;
      if (x > right) right = x;
      if (y < top) top = y;
      if (y > bottom) bottom = y;
    }
  }
  if (right < 0) return null;
  return { left, top, width: right - left + 1, height: bottom - top + 1 };
}

// Said once in the server log, so a server without the image library
// (pictures then keep their margins) shows up there.
let warnedNoImageLibrary = false;
function warnNoImageLibrary(error: unknown) {
  if (warnedNoImageLibrary) return;
  warnedNoImageLibrary = true;
  console.warn("Decor pictures can't be trimmed: the sharp image library didn't load.", error);
}

// The picture with its see-through margin cut off, in the same format, or
// null when there's nothing to cut (no see-through pixels at the edges, no
// alpha channel, as in a JPEG, nothing visible at all, or an animated
// picture), or when the
// image library isn't there: then the picture is kept as it came.
export async function trimSeeThroughEdges(bytes: Uint8Array): Promise<Uint8Array | null> {
  let sharp: typeof import("sharp");
  try {
    sharp = (await import("sharp")).default;
  } catch (error) {
    warnNoImageLibrary(error);
    return null;
  }
  try {
    const image = sharp(bytes);
    const meta = await image.metadata();
    if (!meta.hasAlpha || (meta.format !== "png" && meta.format !== "webp")) return null;
    // An animated picture would lose all but its first frame.
    if ((meta.pages ?? 1) > 1) return null;
    // Turned upright first, so the box is in the picture's own way up, and
    // held as a lossless PNG in between: left to itself sharp would save a
    // WebP again with lossy settings and soften it (#134 review).
    const upright = await sharp(bytes).rotate().png().toBuffer();
    const { data, info } = await sharp(upright).extractChannel("alpha").raw().toBuffer({ resolveWithObject: true });
    const box = visibleBox(new Uint8Array(data.buffer, data.byteOffset, data.length), info.width, info.height);
    if (!box || (box.width === info.width && box.height === info.height)) return null;
    const cut = sharp(upright).extract(box);
    const out = meta.format === "png" ? await cut.png().toBuffer() : await cut.webp({ lossless: true }).toBuffer();
    return new Uint8Array(out);
  } catch {
    return null;
  }
}

// Cuts the see-through margin off every stored decor picture that has one.
// Safe to run again: a picture already cut has none left. The cut picture
// gets a new file name, since browsers keep a picture for a year under its
// old name. The old file stays, so a page drawn just before the switch can
// still load it (this runs at startup while pages are being served). Best
// effort, so a picture that can't be read is left as it is. Returns how
// many changed.
export async function trimStoredDecorPictures(): Promise<number> {
  const rows = await prisma.decorAsset.findMany({ select: { id: true, filename: true } });
  let changed = 0;
  for (const { id, filename } of rows) {
    if (!SAFE_DECOR_FILENAME.test(filename)) continue;
    try {
      const trimmed = await trimSeeThroughEdges(new Uint8Array(await readFile(path.join(decorDir(), filename))));
      if (!trimmed) continue;
      const renamed = `${randomUUID()}.${filename.split(".").pop()}`;
      await writeFile(path.join(decorDir(), renamed), trimmed);
      // Only if the row still has the old picture (it may have been
      // deleted meanwhile).
      const { count } = await prisma.decorAsset.updateMany({ where: { id, filename }, data: { filename: renamed } });
      if (count > 0) changed++;
      else await deleteDecorImage(renamed);
    } catch {
      // Leave this one as it is.
    }
  }
  return changed;
}

// Best effort, like deleting a cover: never throws.
export async function deleteDecorImage(filename: string): Promise<void> {
  if (!SAFE_DECOR_FILENAME.test(filename)) return;
  try {
    await rm(path.join(decorDir(), filename), { force: true });
  } catch {
    // Ignore: cleanup only.
  }
}

export interface DecorImportResult {
  added: number;
  // Pieces whose picture was replaced, because an uploaded file had the
  // same name as a piece already in the collection (issue #148).
  replaced: number;
  // Each refused file's name and why, for the page to sum up.
  skipped: { name: string; reason: string }[];
}

// The piece an uploaded picture replaces: one of the owner's pieces with the
// same name, ignoring case. When there are several (copies from before
// uploads replaced), the one with the most tags, then the oldest, since
// that's the one most likely tagged by hand.
async function pieceNamed(label: string): Promise<{ id: string; filename: string; tags: string[] } | null> {
  const matches = await prisma.decorAsset.findMany({
    where: { label: { equals: label, mode: "insensitive" } },
    select: { id: true, filename: true, tags: true, createdAt: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
  });
  if (matches.length === 0) return null;
  return matches.reduce((best, piece) => (piece.tags.length > best.tags.length ? piece : best));
}

// Puts a newly saved picture on the piece with the same name, if there is
// one. The swap only goes through if the piece still has the picture just
// read, so a startup trim or another upload changing it at the same moment
// is never undone; then it reads the piece again and tries once more.
// "busy" if it kept changing, "none" if there's no such piece.
async function replacePiece(
  label: string,
  filename: string,
  extra: string[],
  tags: string[],
): Promise<"replaced" | "none" | "busy"> {
  for (let attempt = 0; attempt < 3; attempt++) {
    const existing = await pieceNamed(label);
    if (!existing) return "none";
    // Its own tags first, so they always fit under the limit.
    const { count } = await prisma.decorAsset.updateMany({
      where: { id: existing.id, filename: existing.filename },
      data: { filename, tags: mergeDecorTags(existing.tags, extra, tags) },
    });
    if (count > 0) {
      await deleteDecorImage(existing.filename);
      return "replaced";
    }
  }
  return "busy";
}

// Adds each uploaded picture as a piece of decor on the shelf. Its label
// and tags come from its file name, plus `batchTags` (typed once for the
// whole upload). A file named like a piece already in the collection
// replaces that piece's picture instead of adding a second piece: the
// piece keeps its name, its tags (any new ones from the file name or the
// upload are added), its size and whether it is on the shelf. A file that can't be
// saved is skipped, not fatal.
export async function importDecorFiles(files: readonly File[], batchTags: string): Promise<DecorImportResult> {
  const extra = parseDecorTags(batchTags);
  const result: DecorImportResult = { added: 0, replaced: 0, skipped: [] };
  for (const [index, file] of files.entries()) {
    if (index >= MAX_DECOR_FILES) {
      result.skipped.push({ name: file.name, reason: `more than ${MAX_DECOR_FILES} files at once` });
      continue;
    }
    if (file.size > MAX_DECOR_BYTES) {
      result.skipped.push({ name: file.name, reason: "too large" });
      continue;
    }
    let filename: string;
    try {
      filename = await saveDecorImage(new Uint8Array(await file.arrayBuffer()));
    } catch (e) {
      if (e instanceof DecorUploadError) {
        result.skipped.push({ name: file.name, reason: e.message });
        continue;
      }
      throw e;
    }
    const { label, tags } = labelFromFilename(file.name);
    try {
      // A file with no name of its own never replaces anything: its
      // stand-in name says nothing about which piece it is.
      const outcome = fileHasOwnName(file.name) ? await replacePiece(label, filename, extra, tags) : "none";
      if (outcome === "replaced") {
        result.replaced++;
        continue;
      }
      if (outcome === "busy") {
        await deleteDecorImage(filename);
        result.skipped.push({ name: file.name, reason: "its piece was changing; upload it again" });
        continue;
      }
      // The typed tags first, so they always fit under the limit.
      await prisma.decorAsset.create({ data: { label, filename, tags: mergeDecorTags(extra, tags) } });
    } catch (e) {
      await deleteDecorImage(filename);
      throw e;
    }
    result.added++;
  }
  return result;
}

export interface DecorAssetRow {
  id: string;
  label: string;
  filename: string;
  tags: string[];
  onShelf: boolean;
  size: string;
  createdAt: Date;
}

export async function listDecorAssets(): Promise<DecorAssetRow[]> {
  return prisma.decorAsset.findMany({
    select: { id: true, label: true, filename: true, tags: true, onShelf: true, size: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "asc" }],
  });
}

export const CUSTOM_DECOR_PREFIX = "custom:";

export function assetDecor(
  asset: Pick<DecorAssetRow, "id" | "label" | "filename" | "tags"> & { size?: string },
): ShelfDecor {
  return {
    id: `${CUSTOM_DECOR_PREFIX}${asset.id}`,
    label: asset.label,
    tags: asset.tags,
    image: asset.filename,
    size: parseDecorSize(asset.size),
  };
}

export function decorImageSrc(filename: string): string {
  return `/api/decor/${filename}`;
}

// What the shuffle may put on the shelf: the built-in pieces not taken off,
// and the owner's own pieces marked on the shelf.
export function shelfDecorPool(
  settings: Pick<BookshelfDecorSettings, "hiddenPieces">,
  assets: readonly DecorAssetRow[],
): ShelfDecor[] {
  const hidden = new Set(settings.hiddenPieces);
  return [
    ...DECOR_PIECES.filter((piece) => !hidden.has(piece.id)).map(builtInDecor),
    ...assets.filter((asset) => asset.onShelf).map(assetDecor),
  ];
}

// ---------- Browsing the collection ----------

export type DecorSource = "all" | "builtin" | "mine";
export type DecorSort = "name" | "newest";

export interface CollectionEntry {
  decor: ShelfDecor;
  source: "builtin" | "mine";
  onShelf: boolean;
  // The DecorAsset id for the owner's own pieces, the piece id for built-in.
  ref: string;
  createdAt: Date | null;
}

export function collectionEntries(
  settings: Pick<BookshelfDecorSettings, "hiddenPieces">,
  assets: readonly DecorAssetRow[],
): CollectionEntry[] {
  const hidden = new Set(settings.hiddenPieces);
  return [
    ...assets.map((asset) => ({
      decor: assetDecor(asset),
      source: "mine" as const,
      onShelf: asset.onShelf,
      ref: asset.id,
      createdAt: asset.createdAt,
    })),
    ...DECOR_PIECES.map((piece) => ({
      decor: builtInDecor(piece),
      source: "builtin" as const,
      onShelf: !hidden.has(piece.id),
      ref: piece.id,
      createdAt: null,
    })),
  ];
}

// Every tag in the collection with how many pieces carry it, by name.
export function decorTagCounts(entries: readonly CollectionEntry[]): { tag: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const entry of entries) for (const tag of entry.decor.tags) counts.set(tag, (counts.get(tag) ?? 0) + 1);
  return [...counts.entries()]
    .map(([tag, count]) => ({ tag, count }))
    .sort((a, b) => a.tag.localeCompare(b.tag));
}

const collator = new Intl.Collator("en", { sensitivity: "base", numeric: true });

// The collection filtered by tag and source, then sorted by name or newest
// first (built-in pieces, which have no upload date, after the owner's).
export function browseDecor(
  entries: readonly CollectionEntry[],
  filter: { tag?: string; source?: DecorSource; sort?: DecorSort },
): CollectionEntry[] {
  const tag = filter.tag?.trim().toLowerCase();
  const shown = entries.filter(
    (entry) =>
      (!tag || entry.decor.tags.some((t) => t.toLowerCase() === tag)) &&
      (!filter.source || filter.source === "all" || entry.source === filter.source),
  );
  return shown.sort((a, b) => {
    if (filter.sort === "newest") {
      const at = a.createdAt?.getTime() ?? -Infinity;
      const bt = b.createdAt?.getTime() ?? -Infinity;
      if (at !== bt) return bt - at;
    }
    return collator.compare(a.decor.label, b.decor.label) || a.decor.id.localeCompare(b.decor.id);
  });
}

export function parseDecorSource(value: string | undefined): DecorSource {
  return value === "builtin" || value === "mine" ? value : "all";
}

export function parseDecorSort(value: string | undefined): DecorSort {
  return value === "newest" ? "newest" : "name";
}

// The href for a collection view, dropping defaults. The tag is the one
// free-text part and goes through URLSearchParams.
export function decorCollectionHref(params: {
  tag?: string;
  source?: DecorSource;
  sort?: DecorSort;
  saved?: string;
  added?: number;
  replaced?: number;
  skipped?: number;
}): string {
  const search = new URLSearchParams();
  if (params.tag) search.set("tag", params.tag);
  if (params.source && params.source !== "all") search.set("source", params.source);
  if (params.sort && params.sort !== "name") search.set("sort", params.sort);
  if (params.saved) search.set("saved", params.saved);
  if (params.added !== undefined) search.set("added", String(params.added));
  if (params.replaced) search.set("replaced", String(params.replaced));
  if (params.skipped !== undefined) search.set("skipped", String(params.skipped));
  const query = search.toString();
  return query ? `/bookshelf/decor?${query}` : "/bookshelf/decor";
}
