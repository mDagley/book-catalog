import { NextResponse } from "next/server";
import { isPhotoReadingEnabled, MAX_PHOTO_BYTES, sniffImageType } from "@/lib/photoUpload";
import { isQuoteScanError, readPagePhoto } from "@/lib/quoteScan";

function error(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

// Behind the same login as every other route (see middleware.ts). Takes a
// `photo` file of a book page and returns the page's text for the quote
// form (issue #109). Saves nothing, and the photo isn't kept.
export async function POST(request: Request) {
  if (!isPhotoReadingEnabled()) {
    return error("Reading photos isn't turned on yet. Type the quote instead.", 503);
  }
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return error("Send a photo of the page.", 400);
  }
  const photo = form.get("photo");
  if (!(photo instanceof File) || photo.size === 0) {
    return error("Send a photo of the page.", 400);
  }
  if (photo.size > MAX_PHOTO_BYTES) {
    return error("That photo is too large. Try a smaller one.", 413);
  }
  const bytes = new Uint8Array(await photo.arrayBuffer());
  const mediaType = sniffImageType(bytes);
  if (!mediaType) {
    return error("That file isn't a photo the reader can use (JPEG, PNG, WebP or GIF).", 400);
  }
  try {
    const reading = await readPagePhoto(Buffer.from(bytes).toString("base64"), mediaType);
    if (!reading.pageText && !reading.marked) {
      return NextResponse.json({
        reading,
        notice: "No text was found on that page. Try a closer photo, or type the quote.",
      });
    }
    return NextResponse.json({ reading });
  } catch (e) {
    if (isQuoteScanError(e)) return error(e.message, 502);
    throw e;
  }
}
