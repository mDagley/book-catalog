import { describe, it, expect, beforeAll, vi } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { NextRequest } from "next/server";

// Checks the login gate against every page and API route that actually
// exists under src/app, so a route added later is covered automatically:
// without a session, everything except the login page, the login API and
// the read-only public shelf must redirect to /login, for reads and writes.

const COVER_FILE = "0f8e1c2a-1111-4c3b-9d2e-abcdef012345.jpg";
const PUBLIC_PATHS = ["/shelf", "/shelf/tbr", `/shelf/covers/${COVER_FILE}`];
const OPEN_FOR_LOGIN = ["/login", "/api/login"];

type Middleware = (request: NextRequest) => Promise<Response>;
let middleware: Middleware;

beforeAll(async () => {
  // sessionOptions reads SESSION_SECRET when its module loads, and
  // iron-session needs at least 32 characters.
  vi.stubEnv("SESSION_SECRET", "test-secret-test-secret-test-secret-123");
  ({ middleware } = await import("@/middleware"));
});

// Every page.tsx / route.ts under src/app, as a URL path with each dynamic
// segment filled in.
function appRoutePaths(): string[] {
  const appDir = path.resolve(__dirname, "app");
  const found: string[] = [];
  const walk = (dir: string, segments: string[]) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        walk(path.join(dir, entry.name), [...segments, entry.name]);
      } else if (/^(page|route)\.(t|j)sx?$/.test(entry.name)) {
        const urlSegments = segments
          .filter((s) => !(s.startsWith("(") && s.endsWith(")")))
          .map((s) => {
            if (s === "[filename]") return COVER_FILE;
            if (s.startsWith("[[...") || s.startsWith("[...")) return "a/b";
            if (s.startsWith("[")) return "test-id";
            return s;
          });
        found.push("/" + urlSegments.join("/"));
      }
    }
  };
  walk(appDir, []);
  return [...new Set(found.map((p) => (p === "/" ? "/" : p.replace(/\/$/, ""))))];
}

function request(pathname: string, init: { method?: string; headers?: Record<string, string> } = {}) {
  return new NextRequest(new URL(pathname, "http://localhost"), {
    method: init.method ?? "GET",
    headers: init.headers,
  });
}

function isLoginRedirect(response: Response): boolean {
  const location = response.headers.get("location");
  return response.status >= 300 && response.status < 400 && location !== null && new URL(location).pathname === "/login";
}

describe("middleware without a session", () => {
  const routes = appRoutePaths();

  it("finds the app's routes, including the public shelf", () => {
    expect(routes).toEqual(expect.arrayContaining([...PUBLIC_PATHS, "/", "/books", "/tbr"]));
  });

  it("redirects every private route to /login, for GET and POST", async () => {
    const privateRoutes = routes.filter(
      (route) => !PUBLIC_PATHS.includes(route) && !OPEN_FOR_LOGIN.includes(route),
    );
    expect(privateRoutes.length).toBeGreaterThan(10);
    for (const route of privateRoutes) {
      for (const method of ["GET", "POST"]) {
        const response = await middleware(request(route, { method }));
        expect(isLoginRedirect(response), `${method} ${route}`).toBe(true);
      }
    }
  });

  it("lets GET through on the public shelf paths", async () => {
    for (const route of PUBLIC_PATHS) {
      const response = await middleware(request(route));
      expect(isLoginRedirect(response), `GET ${route}`).toBe(false);
      expect(response.headers.get("x-middleware-next")).toBe("1");
    }
  });

  it("redirects writes and server-action calls on the public shelf paths", async () => {
    for (const route of PUBLIC_PATHS) {
      for (const method of ["POST", "PUT", "DELETE"]) {
        const response = await middleware(request(route, { method }));
        expect(isLoginRedirect(response), `${method} ${route}`).toBe(true);
      }
      const action = await middleware(
        request(route, { method: "POST", headers: { "Next-Action": "0123456789abcdef" } }),
      );
      expect(isLoginRedirect(action), `server action on ${route}`).toBe(true);
      const getAction = await middleware(
        request(route, { headers: { "Next-Action": "0123456789abcdef" } }),
      );
      expect(isLoginRedirect(getAction), `GET with Next-Action on ${route}`).toBe(true);
    }
  });

  it("opens the login page for reads only", async () => {
    const read = await middleware(request("/login"));
    expect(isLoginRedirect(read)).toBe(false);
    expect(read.headers.get("x-middleware-next")).toBe("1");

    // A plain post goes back to the login form as a GET (303), never
    // through to the page.
    const post = await middleware(request("/login", { method: "POST" }));
    expect(isLoginRedirect(post)).toBe(true);
    expect(post.status).toBe(303);

    // A server-action call is refused outright: fetch keeps the Next-Action
    // header across redirects, so a redirect would loop.
    for (const method of ["POST", "GET"]) {
      const response = await middleware(
        request("/login", { method, headers: { "Next-Action": "0123456789abcdef" } }),
      );
      expect(response.status, `${method} with Next-Action`).toBe(401);
      expect(response.headers.get("x-middleware-next")).toBeNull();
    }

    // The login API itself still takes its POST.
    const api = await middleware(request("/api/login", { method: "POST" }));
    expect(isLoginRedirect(api)).toBe(false);
  });

  it.each([
    "/shelfx",
    "/shelf/tbr/new",
    "/shelf/covers/notes.txt",
    "/shelf/../books",
    "/shelf/%2e%2e/books",
    "/shelf/covers/..%2F..%2Fapi%2Fcovers%2Fx.jpg",
  ])("keeps look-alike path %s private", async (route) => {
    const response = await middleware(request(route));
    expect(isLoginRedirect(response)).toBe(true);
  });
});
