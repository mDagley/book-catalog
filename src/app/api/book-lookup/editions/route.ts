import { NextResponse } from "next/server";
import { isValidWorkId, listWorkEditions } from "@/lib/bookLookup";

// Every edition of one Open Library work, so the add-book form can fill in
// the exact edition owned.
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const work = searchParams.get("work") ?? "";
  if (!isValidWorkId(work)) {
    return NextResponse.json({ error: "A valid Open Library work id is required" }, { status: 400 });
  }
  const offsetParam = searchParams.get("offset") ?? "0";
  const offset = /^\d+$/.test(offsetParam) ? parseInt(offsetParam, 10) : NaN;
  if (!Number.isSafeInteger(offset)) {
    return NextResponse.json({ error: "offset must be a whole number" }, { status: 400 });
  }
  return NextResponse.json(await listWorkEditions(work, offset));
}
