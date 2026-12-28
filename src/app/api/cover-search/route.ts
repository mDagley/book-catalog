import { NextResponse } from "next/server";
import { describeEdition, findCoverByTitle } from "@/lib/coverSearch";

// Behind the login (see middleware.ts). The cover editor's "Find by title
// and author" (issue #142): one Open Library search for a book whose ISBN
// can't find its cover (no ISBN, or one that was wrong and cleared). Saves
// nothing; the editor shows the find for a yes, and the save step accepts
// only an Open Library cover address.
const MAX_FIELD = 300;

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const title = (searchParams.get("title") ?? "").trim();
  const author = (searchParams.get("author") ?? "").trim();
  if (!title || title.length > MAX_FIELD || author.length > MAX_FIELD) {
    return NextResponse.json({ error: "A title is required" }, { status: 400 });
  }

  const result = await findCoverByTitle({ title, author: author || null });
  if (result.status === "failed") {
    return NextResponse.json({ found: false, failed: true });
  }
  if (result.status === "no_match") {
    return NextResponse.json({ found: false, failed: false });
  }
  const { cover } = result;
  return NextResponse.json({
    found: true,
    coverUrl: cover.coverUrl,
    matchedTitle: cover.matchedTitle,
    matchedAuthor: cover.matchedAuthor,
    firstPublishYear: cover.firstPublishYear,
    edition: describeEdition(cover.edition),
    confidence: cover.confidence,
  });
}
