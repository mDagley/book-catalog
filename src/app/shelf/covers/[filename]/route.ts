import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { isPublicCoverFile } from "@/lib/publicShelf";

const UPLOADS_DIR = process.env.UPLOADS_DIR ?? "./uploads";

const EXT_TO_MIME: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  webp: "image/webp",
};

// Cover images for the read-only public shelf. Unlike /api/covers (which
// stays behind the login), this serves a file only when a book copy or TBR
// item listed on the shelf uses it -- see isPublicCoverFile, which also
// rejects any filename that isn't a UUID plus a known image extension.
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ filename: string }> },
) {
  const { filename } = await params;

  if (!(await isPublicCoverFile(filename))) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  const ext = filename.split(".").pop()!;
  try {
    const data = await readFile(path.join(UPLOADS_DIR, filename));
    return new NextResponse(data, {
      headers: {
        "Content-Type": EXT_TO_MIME[ext],
        "Cache-Control": "public, max-age=86400",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
