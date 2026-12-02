import { NextResponse } from "next/server";
import { getCurrentUser, SessionUser, verifyCsrfOrigin } from "./auth";
import type { UserRole } from "./validation";

export function jsonError(message: string, status = 400, extra?: Record<string, unknown>) {
  return NextResponse.json({ error: message, ...extra }, { status });
}

export async function requireApiUser(
  req: Request,
  allowedRoles?: UserRole[]
): Promise<{ user: SessionUser } | { response: NextResponse }> {
  if (req.method !== "GET" && req.method !== "HEAD" && !verifyCsrfOrigin(req)) {
    return { response: jsonError("CSRF origin check failed.", 403) };
  }

  const user = await getCurrentUser(req);
  if (!user) {
    return { response: jsonError("Unauthorized. Please sign in.", 401) };
  }

  if (allowedRoles && !allowedRoles.includes(user.role)) {
    return { response: jsonError("Access denied for your role.", 403) };
  }

  return { user };
}
