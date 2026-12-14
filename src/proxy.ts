import NextAuth from "next-auth";
import { authConfig } from "@/lib/auth.config";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";

export interface ProxyRequestLike {
  auth?: unknown;
  nextUrl: {
    pathname: string;
    search?: string;
    origin: string;
  };
  url: string;
  headers?: { get(name: string): string | null };
}

/**
 * Routes a paired browser extension may call with its own token instead of a
 * sign-in cookie. Each verifies the token itself; the proxy only lets the
 * request through to it.
 */
export const DEVICE_TOKEN_ROUTES = new Set([
  "/api/extension/sources",
  "/api/sessions",
  "/api/sessions/heartbeat",
  "/api/sessions/offline",
  "/api/local-sync/push",
  "/api/local-sync/pull",
  "/api/local-sync/events",
]);
/** Routes a device calls before it has a token (pairing code or non-data status). */
export const DEVICE_PUBLIC_ROUTES = new Set([
  "/api/devices/pair",
  "/api/local-sync/status",
  "/api/local-sync/pair",
]);

/**
 * Pure handler for route authorization and unauthenticated redirects (S-5)
 */
export function handleProxyRequest(req: ProxyRequestLike): NextResponse {
  const isLoggedIn = Boolean(req.auth);
  const { pathname } = req.nextUrl;

  const hasDeviceToken = /^Bearer mlk_[A-Za-z0-9_-]{20,}$/.test(req.headers?.get("authorization") ?? "");
  const hasLanBridgeHeader = Boolean(req.headers?.get("x-mlocker-lan-bridge"));
  const isPublicRoute =
    pathname.startsWith("/login") ||
    pathname.startsWith("/api/auth") ||
    DEVICE_PUBLIC_ROUTES.has(pathname) ||
    (pathname === "/api/local-sync/folder-tick" && hasLanBridgeHeader) ||
    (hasDeviceToken && DEVICE_TOKEN_ROUTES.has(pathname));

  if (!isLoggedIn && !isPublicRoute) {
    if (pathname.startsWith("/api/")) {
      return NextResponse.json(
        { error: "Unauthorized", code: "UNAUTHORIZED" },
        { status: 401 }
      );
    }
    const loginUrl = new URL("/login", req.nextUrl.origin);
    const callback = `${pathname}${req.nextUrl.search || ""}`;
    loginUrl.searchParams.set("callbackUrl", callback);
    return NextResponse.redirect(loginUrl);
  }

  if (isLoggedIn && pathname === "/login") {
    return NextResponse.redirect(new URL("/", req.nextUrl.origin));
  }

  return NextResponse.next();
}

/**
 * Next.js 16 Proxy entrypoint wrapping NextAuth v5 session resolution
 * Uses edge-compatible authConfig to avoid bundling Node-only Prisma dependencies.
 */
const { auth: proxyAuth } = NextAuth(authConfig);

export const proxy = proxyAuth((req: NextRequest & { auth?: unknown }) => {
  return handleProxyRequest(req);
});

export default proxy;

export const config = {
  matcher: [
    "/((?!_next/static|_next/image|favicon.ico|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
