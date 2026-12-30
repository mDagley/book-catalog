"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import {
  DECOR_PIECES,
  decorPiece,
  DEFAULT_DECOR,
  getBookshelfDecor,
  newSeed,
  parseDecorForm,
  parseShelfFormat,
  parseShelfPage,
  parseShelfShow,
  parseShelfSort,
  setHiddenPieces,
  setPieceHidden,
  shelfHref,
  shuffleBookshelfDecor,
  updateBookshelfDecor,
} from "@/lib/bookshelf";
import {
  cleanDecorLabel,
  decorCollectionHref,
  deleteDecorImage,
  goesWithTags,
  mergeDecorTags,
  parseDecorSize,
  parseDecorSort,
  parseDecorSource,
  parseDecorTags,
} from "@/lib/decorAssets";
import { stringField } from "@/lib/formData";
import { getShelfDefaultView, saveShelfDefaultView, type ShelfView } from "@/lib/shelfDefaultView";
import { prisma } from "@/lib/prisma";
import { removeSpineImage } from "@/lib/spineImages";

// The bookshelf's Decorate form (/bookshelf) and the decor collection
// (/bookshelf/decor), issue #107 and its follow-up. Every action saves and
// returns to the same view (its filters come along as hidden fields) with
// a saved notice.

function viewFromForm(formData: FormData): ShelfView {
  return {
    show: parseShelfShow(stringField(formData, "show")),
    format: parseShelfFormat(stringField(formData, "format")),
    sort: parseShelfSort(stringField(formData, "sort")),
  };
}

// Back to the view the form came from. Filters that match the saved
// default view are left out of the address, and any that differ are kept,
// so the same books show.
async function backToShelf(formData: FormData, saved: string): Promise<string> {
  const { view: base } = await getShelfDefaultView();
  return shelfHref({ ...viewFromForm(formData), page: parseShelfPage(stringField(formData, "page")), saved, base });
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
  const { finish, backdrop, density, labels, stacks } = parseDecorForm(formData, DEFAULT_DECOR);
  await updateBookshelfDecor({ finish, backdrop, density, labels, stacks });
  revalidateShelf();
  redirect(await backToShelf(formData, "bookshelf-decor"));
}

// A new random arrangement of the same pieces, stacks and plaques.
export async function shuffleDecor(formData: FormData): Promise<void> {
  // Shuffling an empty shelf brings decor back at the usual amount.
  await shuffleBookshelfDecor(newSeed((await getBookshelfDecor()).seed));
  revalidateShelf();
  redirect(await backToShelf(formData, "bookshelf-shuffled"));
}

// Takes every piece off the shelf by setting the amount of decor to none.
// Which pieces are in the collection, and on the shelf, stays as it is.
export async function clearDecor(formData: FormData): Promise<void> {
  await updateBookshelfDecor({ density: "none" });
  revalidateShelf();
  redirect(await backToShelf(formData, "bookshelf-cleared"));
}

// The bookshelf's Set as default button: saves the Show, Format and Arrange
// by choices in the form, so the bookshelf opens on them on every device,
// and shows that view.
export async function saveShelfDefault(formData: FormData): Promise<void> {
  const view = viewFromForm(formData);
  await saveShelfDefaultView(view);
  revalidatePath("/bookshelf");
  redirect(shelfHref({ ...view, saved: "bookshelf-default", base: view }));
}

// Goes back to the built-in view (All books, Any format, by author) as the
// one the bookshelf opens on, staying on the view that was showing.
export async function clearShelfDefault(formData: FormData): Promise<void> {
  await saveShelfDefaultView(null);
  revalidatePath("/bookshelf");
  redirect(
    shelfHref({
      ...viewFromForm(formData),
      page: parseShelfPage(stringField(formData, "page")),
      saved: "bookshelf-default-cleared",
    }),
  );
}

// ---------- The decor collection ----------

// Puts a built-in piece on the shelf or takes it off.
export async function setBuiltInOnShelf(formData: FormData): Promise<void> {
  const piece = decorPiece(stringField(formData, "piece"));
  if (piece) {
    await setPieceHidden(piece.id, stringField(formData, "onShelf") !== "on");
    revalidateShelf();
  }
  redirect(backToCollection(formData, piece ? "decor-saved" : "decor-gone"));
}

// Saves one of the owner's pieces: its label, tags, size and whether it is
// on the shelf. An empty label keeps the old one.
export async function updateDecorAsset(formData: FormData): Promise<void> {
  const id = stringField(formData, "asset");
  const label = cleanDecorLabel(stringField(formData, "label"));
  const { count } = await prisma.decorAsset.updateMany({
    where: { id },
    data: {
      ...(label ? { label } : {}),
      tags: mergeDecorTags(
        parseDecorTags(stringField(formData, "tags")),
        goesWithTags({
          categories: formData.getAll("goesCategory").filter((v): v is string => typeof v === "string"),
          authors: stringField(formData, "goesAuthors"),
          series: stringField(formData, "goesSeries"),
          books: stringField(formData, "goesBooks"),
        }),
      ),
      onShelf: stringField(formData, "onShelf") === "on",
      // A form from before sizes keeps the piece's size.
      ...(stringField(formData, "size") ? { size: parseDecorSize(stringField(formData, "size")) } : {}),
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
  await setHiddenPieces(onShelf ? [] : DECOR_PIECES.map((p) => p.id));
  await prisma.decorAsset.updateMany({ data: { onShelf } });
  revalidateShelf();
  redirect(backToCollection(formData, onShelf ? "decor-all-on" : "decor-all-off"));
}

// Takes a book's spine photo off (issue #140), or a print copy's own one
// when the form names the copy (issue #166): the shelf draws its colored
// spine with its title again, and the photo's file is deleted.
export async function removeSpinePhoto(formData: FormData): Promise<void> {
  const copyId = stringField(formData, "copyId");
  const removed = await removeSpineImage(
    copyId ? { kind: "copy", id: copyId } : stringField(formData, "bookId"),
  );
  revalidatePath("/bookshelf");
  revalidatePath("/bookshelf/spines");
  redirect(removed ? "/bookshelf/spines?removed=1" : "/bookshelf/spines");
}
