import { describe, it, expect } from "vitest";
import { isPublicPath, isPublicRequest } from "@/lib/publicRoutes";
import { SAFE_COVER_FILENAME } from "@/lib/coverStorage";

const COVER = "/shelf/covers/0f8e1c2a-1111-4c3b-9d2e-abcdef012345.jpg";

function headers(init: Record<string, string> = {}): Headers {
  return new Headers(init);
}

describe("isPublicPath", () => {
  it.each(["/shelf", "/shelf/tbr", COVER])("opens %s", (path) => {
    expect(isPublicPath(path)).toBe(true);
  });

  it.each([
    "/",
    "/books",
    "/tbr",
    "/stats",
    "/help",
    "/books/abc",
    "/books/abc/edit",
    "/api/covers/0f8e1c2a-1111-4c3b-9d2e-abcdef012345.jpg",
    "/api/sync/abs",
    "/api/tbr/run-price-tracking",
    "/shelfx",
    "/shelf/",
    "/shelf/tbr/",
    "/shelf/tbr/new",
    "/shelf/anything",
    "/SHELF",
    "/shelf/covers/",
    "/shelf/covers/notes.txt",
    "/shelf/covers/0f8e1c2a.jpg/extra",
    "/shelf/covers/..%2F..%2Fapi%2Fsync.jpg",
    "/x/shelf",
  ])("keeps %s private", (path) => {
    expect(isPublicPath(path)).toBe(false);
  });

  it("accepts exactly the cover filenames coverStorage itself accepts", () => {
    for (const name of ["abc-123.png", "abc.webp", "ABC.jpg", "abc.gif", "a/b.jpg", "abc.jpg.exe"]) {
      expect(isPublicPath(`/shelf/covers/${name}`)).toBe(SAFE_COVER_FILENAME.test(name));
    }
  });
});

describe("isPublicRequest", () => {
  it("allows GET and HEAD on a public path", () => {
    expect(isPublicRequest("/shelf", "GET", headers())).toBe(true);
    expect(isPublicRequest("/shelf/tbr", "HEAD", headers())).toBe(true);
    expect(isPublicRequest(COVER, "get", headers())).toBe(true);
  });

  it.each(["POST", "PUT", "PATCH", "DELETE", "OPTIONS"])(
    "refuses %s on a public path",
    (method) => {
      expect(isPublicRequest("/shelf", method, headers())).toBe(false);
    },
  );

  it("refuses a server-action request even as a GET", () => {
    expect(isPublicRequest("/shelf", "GET", headers({ "Next-Action": "abc123" }))).toBe(false);
    expect(isPublicRequest("/shelf", "POST", headers({ "next-action": "abc123" }))).toBe(false);
  });

  it("refuses GET on a private path", () => {
    expect(isPublicRequest("/books", "GET", headers())).toBe(false);
  });
});
