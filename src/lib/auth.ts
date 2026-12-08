import bcrypt from "bcryptjs";
import crypto from "crypto";
import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";
import { prisma } from "./prisma";
import { PERMIT_CONFIG } from "./permit-config";
import type { UserRole } from "./validation";

export const SESSION_COOKIE_NAME = "swp_session";

function getSecretKey(): Uint8Array {
  const secret = process.env.AUTH_SECRET;
  if (secret && secret.length >= 16) {
    return new TextEncoder().encode(secret);
  }
  const fallback = process.env.DATABASE_URL
    ? `swp-${process.env.DATABASE_URL.slice(0, 48)}`
    : "dev-only-fallback-secret-do-not-use-in-prod";
  if (process.env.NODE_ENV === "production" && !secret) {
    console.warn("[AUTH] AUTH_SECRET is not set; using fallback derived secret. Set AUTH_SECRET in production.");
  }
  return new TextEncoder().encode(fallback);
}

export async function hashPassword(password: string): Promise<string> {
  return bcrypt.hash(password, 10);
}

export async function verifyPassword(password: string, hash: string): Promise<boolean> {
  return bcrypt.compare(password, hash);
}

export function sha256(input: string): string {
  return crypto.createHash("sha256").update(input).digest("hex");
}

export function generateNumericOtp(): string {
  return String(crypto.randomInt(100000, 1000000));
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString("hex");
}

export async function signChallengeToken(payload: {
  userId: string;
  purpose: string;
}): Promise<string> {
  return new SignJWT(payload)
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(getSecretKey());
}

export async function verifyChallengeToken(
  token: string
): Promise<{ userId: string; purpose: string } | null> {
  try {
    const { payload } = await jwtVerify(token, getSecretKey());
    if (typeof payload.userId === "string" && typeof payload.purpose === "string") {
      return { userId: payload.userId, purpose: payload.purpose };
    }
    return null;
  } catch {
    return null;
  }
}

export interface SessionUser {
  id: string;
  name: string;
  loginId: string;
  email: string | null;
  role: UserRole;
  isActive: boolean;
  mobile: string | null;
  employeeId: string | null;
  managerId: string | null;
  mustChangePassword: boolean;
  sessionId: string;
}

export async function createUserSession(params: {
  userId: string;
  ip?: string;
  userAgent?: string;
}): Promise<{ rawToken: string; jwt: string; expiresAt: Date }> {
  const rawToken = generateRandomToken(32);
  const tokenHash = sha256(rawToken);
  const now = new Date();
  const expiresAt = new Date(
    now.getTime() + PERMIT_CONFIG.sessionMaxHours * 60 * 60 * 1000
  );

  const session = await prisma.userSession.create({
    data: {
      userId: params.userId,
      tokenHash,
      expiresAt,
      lastActiveAt: now,
      ip: params.ip ?? null,
      userAgent: params.userAgent ?? null,
    },
  });

  const jwt = await new SignJWT({ sid: session.id, tok: rawToken })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(expiresAt)
    .sign(getSecretKey());

  return { rawToken, jwt, expiresAt };
}

export async function setSessionCookie(jwt: string, expiresAt: Date) {
  const cookieStore = await cookies();
  cookieStore.set(SESSION_COOKIE_NAME, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
}

export async function clearSessionCookie() {
  const cookieStore = await cookies();
  cookieStore.delete(SESSION_COOKIE_NAME);
}

export async function getSessionUserFromJwt(jwt: string | undefined): Promise<SessionUser | null> {
  if (!jwt) return null;

  let rawToken: string;
  try {
    const { payload } = await jwtVerify(jwt, getSecretKey());
    if (typeof payload.tok !== "string") return null;
    rawToken = payload.tok;
  } catch {
    return null;
  }

  const tokenHash = sha256(rawToken);
  const session = await prisma.userSession.findUnique({
    where: { tokenHash },
    include: { user: true },
  });

  if (!session || session.revokedAt) return null;

  const now = new Date();
  if (session.expiresAt <= now) {
    return null;
  }

  // Enforce 30-minute inactivity timeout
  const inactivityLimitMs = PERMIT_CONFIG.sessionInactivityMinutes * 60 * 1000;
  if (now.getTime() - session.lastActiveAt.getTime() > inactivityLimitMs) {
    await prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: now },
    });
    return null;
  }

  if (!session.user.isActive) {
    await prisma.userSession.update({
      where: { id: session.id },
      data: { revokedAt: now },
    });
    return null;
  }

  // Throttle activity timestamp updates to at most once every 30s
  if (now.getTime() - session.lastActiveAt.getTime() > 30000) {
    await prisma.userSession.update({
      where: { id: session.id },
      data: { lastActiveAt: now },
    });
  }

  return {
    id: session.user.id,
    name: session.user.name,
    loginId: session.user.loginId,
    email: session.user.email,
    role: session.user.role as UserRole,
    isActive: session.user.isActive,
    mobile: session.user.mobile,
    employeeId: session.user.employeeId,
    managerId: session.user.managerId,
    mustChangePassword: session.user.mustChangePassword,
    sessionId: session.id,
  };
}

function extractSessionCookieFromHeader(cookieHeader: string | null): string | undefined {
  if (!cookieHeader) return undefined;
  const parts = cookieHeader.split(";");
  for (const part of parts) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(part.slice(idx + 1).trim());
    }
  }
  return undefined;
}

export async function getCurrentUser(req?: Request): Promise<SessionUser | null> {
  if (req) {
    const jwt = extractSessionCookieFromHeader(req.headers.get("cookie"));
    return getSessionUserFromJwt(jwt);
  }
  const cookieStore = await cookies();
  const jwt = cookieStore.get(SESSION_COOKIE_NAME)?.value;
  return getSessionUserFromJwt(jwt);
}

export async function revokeAllUserSessions(userId: string) {
  await prisma.userSession.updateMany({
    where: { userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

export function canAccessPermit(
  user: Pick<SessionUser, "id" | "role">,
  permit: { createdById: string; assignedManagerId: string }
): boolean {
  if (user.role === "ADMIN" || user.role === "SAFETY") {
    return true;
  }
  if (user.role === "MANAGER") {
    return permit.assignedManagerId === user.id;
  }
  if (user.role === "WORKER") {
    return permit.createdById === user.id;
  }
  return false;
}

export function verifyCsrfOrigin(req: Request): boolean {
  const secFetchSite = req.headers.get("sec-fetch-site");
  if (secFetchSite && secFetchSite === "cross-site") {
    return false;
  }
  const origin = req.headers.get("origin");
  if (!origin) return true;

  const host = req.headers.get("x-forwarded-host") || req.headers.get("host");
  if (!host) return true;

  try {
    const originUrl = new URL(origin);
    return originUrl.host === host;
  } catch {
    return false;
  }
}

export function getRoleHomePath(role: UserRole): string {
  switch (role) {
    case "WORKER":
      return "/worker";
    case "MANAGER":
      return "/manager";
    case "SAFETY":
      return "/safety";
    case "ADMIN":
      return "/admin";
  }
}
