import type { NextRequest } from "next/server";
import { buildCopyIsbnCsv, copyIsbnFilename, parseCopyIsbnList } from "@/lib/copyIsbns";

// The Copy ISBNs downloads (issue #137): /isbns/review and /isbns/print.
// Behind the login in src/middleware.ts like every other private page;
// never add these to the public routes.
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ list: string }> }) {
  const list = parseCopyIsbnList((await params).list);
  if (!list) return new Response("Not found", { status: 404 });
  const { csv } = await buildCopyIsbnCsv(list);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${copyIsbnFilename(list)}"`,
      "Cache-Control": "no-store",
    },
  });
}
