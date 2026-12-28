import type { NextRequest } from "next/server";
import { EXPORT_LISTS, exportFilename, type ExportList } from "@/lib/csvExport";
import { buildExportCsv } from "@/lib/exportData";

// CSV downloads (issue #101): /export/catalog, /export/tbr,
// /export/reading and /export/decor. Behind the login in src/middleware.ts like every other
// private page; never add these to the public routes.
export const dynamic = "force-dynamic";

function isExportList(value: string): value is ExportList {
  return (EXPORT_LISTS as readonly string[]).includes(value);
}

export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ list: string }> },
) {
  const { list } = await params;
  if (!isExportList(list)) {
    return new Response("Not found", { status: 404 });
  }
  const csv = await buildExportCsv(list);
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${exportFilename(list)}"`,
      "Cache-Control": "no-store",
    },
  });
}
