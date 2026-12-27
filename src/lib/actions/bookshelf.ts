"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  DECOR_PIECES,
  decorPiece,
  getBookshelfDecor,
  newSeed,
  parseDecorForm,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  saveBookshelfDecor,
  shelfHref,
} from "@/lib/bookshelf";
import {
  cleanDecorLabel,
  decorCollectionHref,
  deleteDecorImage,
  parseDecorSort,
  parseDecorSource,
  parseDecorTags,
} from "@/lib/decorAssets";
import { stringField } from "@/lib/formData";
import { prisma } from "@/lib/prisma";

// The bookshelf's Decorate form (/bookshelf) and the decor collection
// (/bookshelf/decor), issue #107 and its follow-up. Every action saves and
// returns to the same view (its filters come along as hidden fields) with
// a saved notice.

function backToShelf(formData: FormData, saved: string): string {
  return shelfHref({
    show: parseShelfShow(stringField(formData, "show")),
    sort: parseShelfSort(stringField(formData, "sort")),
    page: parseShelfPage(stringField(formData, "page")),
    saved,
  });
}

function backToCollection(formData: FormData, saved: string): string {
  return decorCollectionHref({
    tag: stringField(formData, "tag") || undefined,
    source: parseDecorSource(stringField(formData, "source")),
    sort: parseDecorSort(stringField(formData, "decorSort")),
    saved,
  });
}

function revalidateShelf() {
  revalidatePath("/bookshelf");
  revalidatePath("/bookshelf/decor");
}

export async function saveDecor(formData: FormData): Promise<void> {
  await saveBookshelfDecor(parseDecorForm(formData, await getBookshelfDecor()));
  revalidateShelf();
  redirect(backToShelf(formData, "bookshelf-decor"));
}

// A new random arrangement of the same pieces, stacks and plaques.
export async function shuffleDecor(formData: FormData): Promise<void> {
  const current = await getBookshelfDecor();
  // Shuffling an empty shelf brings decor back at the usual amount.
  const density = current.density === "none" ? "some" : current.density;
  await saveBookshelfDecor({ ...current, density, seed: newSeed(current.seed) });
  revalidateShelf();
  redirect(backToShelf(formData, "bookshelf-shuffled"));
}

// Takes every piece off the shelf by setting the amount of decor to none.
// Which pieces are in the collection, and on the shelf, stays as it is.
export async function clearDecor(formData: FormData): Promise<void> {
  const current = await getBookshelfDecor();
  await saveBookshelfDecor({ ...current, density: "none" });
  revalidateShelf();
  redirect(backToShelf(formData, "bookshelf-cleared"));
}

// ---------- The decor collection ----------

// Puts a built-in piece on the shelf or takes it off.
export async function setBuiltInOnShelf(formData: FormData): Promise<void> {
  const piece = decorPiece(stringField(formData, "piece"));
  if (piece) {
    const current = await getBookshelfDecor();
    const hidden = new Set(current.hiddenPieces);
    if (stringField(formData, "onShelf") === "on") hidden.delete(piece.id);
    else hidden.add(piece.id);
    await saveBookshelfDecor({ ...current, hiddenPieces: [...hidden] });
    revalidateShelf();
  }
  redirect(backToCollection(formData, piece ? "decor-saved" : "decor-gone"));
}

// Saves one of the owner's pieces: its label, tags and whether it is on
// the shelf. An empty label keeps the old one.
export async function updateDecorAsset(formData: FormData): Promise<void> {
  const id = stringField(formData, "asset");
  const label = cleanDecorLabel(stringField(formData, "label"));
  const { count } = await prisma.decorAsset.updateMany({
    where: { id },
    data: {
      ...(label ? { label } : {}),
      tags: parseDecorTags(stringField(formData, "tags")),
      onShelf: stringField(formData, "onShelf") === "on",
    },
  });
  if (count > 0) revalidateShelf();
  redirect(backToCollection(formData, count > 0 ? "decor-saved" : "decor-gone"));
}

export async function deleteDecorAsset(formData: FormData): Promise<void> {
  const id = stringField(formData, "asset");
  const asset = await prisma.decorAsset.findUnique({ where: { id }, select: { filename: true } });
  if (asset) {
    await prisma.decorAsset.deleteMany({ where: { id } });
    await deleteDecorImage(asset.filename);
    revalidateShelf();
  }
  redirect(backToCollection(formData, asset ? "decor-deleted" : "decor-gone"));
}

// Puts every piece, built-in and the owner's own, on the shelf, or takes
// every one off.
export async function setAllOnShelf(formData: FormData): Promise<void> {
  const onShelf = stringField(formData, "onShelf") === "on";
  const current = await getBookshelfDecor();
  await saveBookshelfDecor({ ...current, hiddenPieces: onShelf ? [] : DECOR_PIECES.map((p) => p.id) });
  await prisma.decorAsset.updateMany({ data: { onShelf } });
  revalidateShelf();
  redirect(backToCollection(formData, onShelf ? "decor-all-on" : "decor-all-off"));
}
