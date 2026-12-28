import { spineListCsv } from "@/lib/spineImages";

// The spines list (issue #140): every catalog book's id, title, author and
// whether it has a spine photo, as a CSV, so photos can be named with the
// right book's id. Behind the login in src/middleware.ts like every other
// private page; never add it to the public routes.
export const dynamic = "force-dynamic";

export async function GET() {
  const csv = await spineListCsv();
  return new Response(csv, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": 'attachment; filename="bookshelf-spines.csv"',
      "Cache-Control": "no-store",
    },
  });
}
