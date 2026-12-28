import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { saveSpineFile, SPINE_RETRY_REASON, SPINE_TOOLS_MISSING_REASON } from "@/lib/spineImages";

// Behind the same login as every other route (see middleware.ts). The
// Spine photo form on a book's edit page (issue #142) posts one `picture`
// here as a plain multipart form, so a phone photo up to 8 MB fits (a
// server action takes far less). Only the spine photo changes; the book's
// front cover is never touched. Comes back to the edit page with a saved
// notice.

// A relative Location, so the browser stays on whatever address it used,
// whatever host the app sees behind EasyPanel's proxy.
function backTo(bookId: string, saved: string): NextResponse {
  return new NextResponse(null, {
    status: 303,
    headers: { Location: `/books/${encodeURIComponent(bookId)}/edit?saved=${saved}#covers` },
  });
}

// The saved notice for why saveSpineFile didn't save the photo.
function failureNotice(reason: string): string {
  if (reason === SPINE_RETRY_REASON) return "spine-retry";
  if (reason === SPINE_TOOLS_MISSING_REASON) return "spine-server-error";
  return "spine-not-saved";
}

export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return backTo(id, "spine-not-saved");
  }
  const picture = form.get("picture");
  if (!(picture instanceof File) || picture.size === 0) return backTo(id, "spine-not-saved");
  const result = await saveSpineFile(id, picture);
  if ("reason" in result) return backTo(id, failureNotice(result.reason));
  revalidatePath(`/books/${id}`);
  revalidatePath(`/books/${id}/edit`);
  revalidatePath("/bookshelf");
  revalidatePath("/bookshelf/spines");
  return backTo(id, "spine");
}
