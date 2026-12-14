// The only routes a visitor without the owner's password may load: the
// read-only public shelf. Everything else stays behind the login in
// src/middleware.ts.
//
// This module deliberately imports nothing, so middleware can use it without
// pulling Node-only code (fs, Prisma) into its bundle, and so it can be unit
// tested on its own.
//
// Exact patterns, not a prefix: "/shelf" must not also open "/shelfish", and
// a later route added under /shelf/ stays private until it is added here on
// purpose.
const PUBLIC_PATH_PATTERNS: readonly RegExp[] = [
  /^\/shelf$/,
  /^\/shelf\/tbr$/,
  // Same shape as SAFE_COVER_FILENAME in src/lib/coverStorage.ts (a UUID plus
  // a known image extension). The route itself also checks that a listed
  // book or TBR item uses the file before serving it.
  /^\/shelf\/covers\/[a-f0-9-]+\.(png|jpg|webp)$/,
];

// Only reads. A POST to a public page could otherwise carry a Next-Action
// header: Next.js runs a server action by its id from whatever page the POST
// is sent to, and the app's server actions (edit, delete, sync) rely on this
// middleware rather than checking the session themselves. So a public path
// is public only for GET/HEAD requests with no Next-Action header.
const READ_METHODS = new Set(["GET", "HEAD"]);

export function isPublicPath(pathname: string): boolean {
  return PUBLIC_PATH_PATTERNS.some((pattern) => pattern.test(pathname));
}

export function isPublicRequest(
  pathname: string,
  method: string,
  headers: Pick<Headers, "has">,
): boolean {
  if (!READ_METHODS.has(method.toUpperCase())) return false;
  if (headers.has("next-action")) return false;
  return isPublicPath(pathname);
}
