import { NextResponse } from "next/server";
import { searchBooks } from "@/lib/bookLookup";

// Outside-source title search for the add-book form's suggestions. Behind
// the same login as every other route (see middleware.ts).
export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get("q") ?? "";
  return NextResponse.json(await searchBooks(q));
}
