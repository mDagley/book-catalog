import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { importSpineFiles } from "@/lib/spineImages";
import { spinesPageHref } from "@/lib/spinesPage";

// Behind the same login as every other route (see middleware.ts). The
// upload form on /bookshelf/spines posts its `pictures` files here as a
// plain multipart form (issue #140), and comes back to that page with how
// many were added and why any were skipped.

// A relative Location, so the browser stays on whatever address it used,
// whatever host the app sees behind EasyPanel's proxy.
function backTo(href: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: href } });
}

export async function POST(request: Request) {
  // Next.js buffers at most 10 MB of a body that passes through the
  // middleware, so a bigger upload arrives cut short, fails to parse and
  // comes back as nothing added (the page says to send fewer at a time).
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return backTo(spinesPageHref({ added: 0, skipped: [], tooBig: true }));
  }
  const files = form.getAll("pictures").filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length === 0) return backTo(spinesPageHref({ added: 0, skipped: [] }));
  const result = await importSpineFiles(files);
  revalidatePath("/bookshelf");
  revalidatePath("/bookshelf/spines");
  return backTo(spinesPageHref(result));
}
