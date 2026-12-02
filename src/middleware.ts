import { NextResponse } from "next/server";
import { jwtVerify } from "jose";
import type { NextRequest } from "next/server";

const PROTECTED_PREFIXES = [
  "/worker",
  "/manager",
  "/safety",
  "/admin",
  "/permits",
  "/change-password",
];

function getMiddlewareSecret(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) {
    return new TextEncoder().encode(secret);
  }
  const fallback = process.env.DATABASE_URL
    ? `swp-${process.env.DATABASE_URL.slice(0, 48)}`
    : "dev-only-fallback-secret-do-not-use-in-prod";
  return new TextEncoder().encode(fallback);
}

export async function middleware(request: NextRequest) {
  const { pathname, search } = request.nextUrl;
  const isProtected = PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`)
  );

  if (!isProtected) {
    return NextResponse.next();
  }

  const token = request.cookies.get("swp_session")?.value;
  if (!token) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    return NextResponse.redirect(loginUrl);
  }

  try {
    await jwtVerify(token, getMiddlewareSecret());
    return NextResponse.next();
  } catch {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${search}`);
    const res = NextResponse.redirect(loginUrl);
    res.cookies.delete("swp_session");
    return res;
  }
}

export const config = {
  matcher: [
    "/worker/:path*",
    "/manager/:path*",
    "/safety/:path*",
    "/admin/:path*",
    "/permits/:path*",
    "/change-password",
  ],
};
