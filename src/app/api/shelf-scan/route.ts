import { NextResponse } from "next/server";
import {
  isPhotoReadingEnabled,
  matchShelfCandidates,
  parseTypedList,
  countTypedBooks,
  readShelfPhoto,
  isShelfScanError,
  SHELF_SCAN_MAX_PHOTO_BYTES,
  sniffImageType,
  type ShelfCandidate,
} from "@/lib/shelfScan";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Behind the same login as every other route (see middleware.ts). Takes
// either a `photo` file or a `lines` text field, and returns the lines found
// with their lookup matches for the review step. Saves nothing.
export async function POST(request: Request) {
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Send a photo or a list of titles.", 400);
  }

  const photo = form.get("photo");
  const lines = form.get("lines");
  let candidates: ShelfCandidate[];
  let notice: string | undefined;

  if (photo instanceof File && photo.size > 0) {
    if (!isPhotoReadingEnabled()) {
      return error("Reading photos isn't turned on yet. Type the titles instead.", 503);
    }
    if (photo.size > SHELF_SCAN_MAX_PHOTO_BYTES) {
      return error("That photo is too large. Try a smaller one.", 413);
    }
    const bytes = new Uint8Array(await photo.arrayBuffer());
    const mediaType = sniffImageType(bytes);
    if (!mediaType) {
      return error("That file isn't a photo the reader can use (JPEG, PNG, WebP or GIF).", 400);
    }
    try {
      candidates = await readShelfPhoto(Buffer.from(bytes).toString("base64"), mediaType);
    } catch (e) {
      if (isShelfScanError(e)) return error(e.message, 502);
      throw e;
    }
  } else if (typeof lines === "string" && lines.trim()) {
    candidates = parseTypedList(lines);
    const left = countTypedBooks(lines) - candidates.length;
    if (left > 0) {
      notice = `Only the first ${candidates.length} books are listed here. Add the other ${left} in another batch.`;
    }
  } else {
    return error("Send a photo or a list of titles.", 400);
  }

  if (candidates.length === 0) {
    return NextResponse.json({ matches: [], notice: "No book titles were found. Try a closer photo, or type them." });
  }
  return NextResponse.json({ matches: await matchShelfCandidates(candidates), notice });
}
