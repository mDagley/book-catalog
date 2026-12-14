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

  const isLoginPage = request.nextUrl.pathname === "/login";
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
