import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { DECOR_EXT_TO_MIME, decorDir, SAFE_DECOR_FILENAME } from "@/lib/decorAssets";

// Serves one of the owner's decor pictures (see src/lib/decorAssets.ts),
// behind the login like the cover route next to it. Only a UUID plus a known
// extension is ever read, so no path can reach outside the decor folder.
export async function GET(_request: Request, { params }: { params: Promise<{ filename: string }> }) {
  const { filename } = await params;
  if (!SAFE_DECOR_FILENAME.test(filename)) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  const mimeType = DECOR_EXT_TO_MIME[filename.split(".").pop()!];
  try {
    const data = await readFile(path.join(decorDir(), filename));
    return new NextResponse(data, {
      headers: {
        "Content-Type": mimeType,
        "Cache-Control": "private, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
}
