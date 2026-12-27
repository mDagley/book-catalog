import type { NextRequest } from "next/server";
import { parseBackfillList } from "@/lib/coverBackfill";
import { buildIsbnFillCsv, isbnFillFilename } from "@/lib/isbnImport";

// The ISBN fill download (issue #125): /covers/isbns/catalog and
// /covers/isbns/tbr. Behind the login in src/middleware.ts like every other
// private page; never add these to the public routes.
export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: Promise<{ list: string }> }) {
  const list = parseBackfillList((await params).list);
  if (!list) return new Response("Not found", { status: 404 });
  const { csv } = await buildIsbnFillCsv(list);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${isbnFillFilename(list)}"`,
      "Cache-Control": "no-store",
    },
  });
}
