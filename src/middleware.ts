import { NextRequest, NextResponse } from "next/server";
import { getIronSession } from "iron-session";
import { sessionOptions, SessionData } from "@/lib/session";
import { isPublicRequest } from "@/lib/publicRoutes";

export async function middleware(request: NextRequest) {
  const response = NextResponse.next();
  const session = await getIronSession<SessionData>(
    request,
    response,
    sessionOptions,
  );

  // The login page is open to reads only. Its form posts to /api/login, so
  // nothing needs a POST to /login, and refusing one (or any request with a
  // Next-Action header) keeps a server action from ever being dispatched
  // through this page without a session, whatever Next.js does with action
  // ids. Such a request is sent back to the login form as a plain GET (303),
  // so it can't loop by re-posting.
  const onLoginPath = request.nextUrl.pathname === "/login";
  const isLoginRead =
    onLoginPath && ["GET", "HEAD"].includes(request.method.toUpperCase()) && !request.headers.has("next-action");
  if (!session.authenticated && onLoginPath && !isLoginRead) {
    return NextResponse.redirect(new URL("/login", request.url), 303);
  }
  const isLoginPage = isLoginRead;
  const isLoginApi = request.nextUrl.pathname === "/api/login";
  // The read-only public shelf (see src/lib/publicRoutes.ts): GET/HEAD only,
  // exact paths only, never a server-action POST.
  const isPublic = isPublicRequest(request.nextUrl.pathname, request.method, request.headers);

  if (!session.authenticated && !isLoginPage && !isLoginApi && !isPublic) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (session.authenticated && isLoginPage) {
    return NextResponse.redirect(new URL("/", request.url));
  }

  return response;
}

export const config = {
  matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"],
};
