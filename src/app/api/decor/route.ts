import { revalidatePath } from "next/cache";
import { NextResponse } from "next/server";
import { decorCollectionHref, importDecorFiles } from "@/lib/decorAssets";

// Behind the same login as every other route (see middleware.ts). The
// upload form on /bookshelf/decor posts its `pictures` files and the `tags`
// typed for all of them here as a plain multipart form, and comes back to
// the collection with how many were added, replaced and skipped.

// A relative Location, so the browser stays on whatever address it used,
// whatever host the app sees behind EasyPanel's proxy.
function backTo(href: string): NextResponse {
  return new NextResponse(null, { status: 303, headers: { Location: href } });
}

export async function POST(request: Request) {
  // Next.js buffers at most 10 MB of a body that passes through the
  // middleware (experimental.proxyClientMaxBodySize, left at its default so
  // nobody signed out can make the server hold more). A bigger upload
  // arrives cut short and fails to parse, and comes back as nothing added.
  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return backTo(decorCollectionHref({ saved: "decor-none" }));
  }
  const files = form.getAll("pictures").filter((value): value is File => value instanceof File && value.size > 0);
  if (files.length === 0) return backTo(decorCollectionHref({ saved: "decor-none" }));
  const tags = form.get("tags");
  const result = await importDecorFiles(files, typeof tags === "string" ? tags : "");
  revalidatePath("/bookshelf");
  revalidatePath("/bookshelf/decor");
  return backTo(
    decorCollectionHref({
      saved: result.added > 0 ? "decor-added" : result.replaced > 0 ? "decor-replaced" : "decor-none",
      added: result.added,
      replaced: result.replaced,
      skipped: result.skipped.length,
    }),
  );
}
