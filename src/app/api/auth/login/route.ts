import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createUserSession,
  generateNumericOtp,
  getRoleHomePath,
  setSessionCookie,
  sha256,
  signChallengeToken,
  verifyCsrfOrigin,
  verifyPassword,
} from "@/lib/auth";
import { loginSchema, UserRole } from "@/lib/validation";
import { normalizeLoginIdForLookup } from "@/lib/login-id";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { sendOtpEmail } from "@/lib/email";
import { getCommonManagerAuthConfig } from "@/lib/common-manager";

export async function POST(req: Request) {
  try {
    if (!verifyCsrfOrigin(req)) {
      return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
    }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`login:${ip}`, 25, 5 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: `Too many login attempts from this IP. Try again in ${rl.retryAfterSeconds}s.`,
      },
      { status: 429 }
    );
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON payload." }, { status: 400 });
  }

  const parsed = loginSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid credentials format." },
      { status: 400 }
    );
  }

  const rawIdentifier = (parsed.data.loginId || parsed.data.email || "").trim();
  const identifierLower = normalizeLoginIdForLookup(rawIdentifier);

  // Check Common Shared Manager Login first (if enabled by Admin)
  const commonMgr = await getCommonManagerAuthConfig();
  if (
    commonMgr &&
    commonMgr.enabled &&
    identifierLower === normalizeLoginIdForLookup(commonMgr.loginId)
  ) {
    const commonOk = await verifyPassword(parsed.data.password, commonMgr.passwordHash);
    if (!commonOk) {
      await recordAuditLog({
        action: "LOGIN_COMMON_MANAGER_FAILED",
        details: { loginId: rawIdentifier },
        ip,
      });
      return NextResponse.json({ error: "Invalid Login ID/email or password." }, { status: 401 });
    }

    const activeManagers = await prisma.user.findMany({
      where: { role: "MANAGER", isActive: true },
      select: { id: true, name: true, loginId: true, email: true, employeeId: true },
      orderBy: { name: "asc" },
    });

    if (activeManagers.length === 0) {
      return NextResponse.json(
        { error: "No active managers are configured. Contact Admin." },
        { status: 403 }
      );
    }

    const challengeToken = await signChallengeToken({
      userId: "COMMON_MANAGER",
      purpose: "SELECT_MANAGER",
    });

    return NextResponse.json({
      requiresManagerSelect: true,
      challengeToken,
      managers: activeManagers,
    });
  }

  const password = parsed.data.password;
  const user = await prisma.user.findFirst({
    where: {
      OR: [{ loginIdLower: identifierLower }, { email: identifierLower }],
    },
  });

  if (!user) {
    await recordAuditLog({
      action: "LOGIN_FAILED_UNKNOWN_ID",
      details: { loginId: rawIdentifier },
      ip,
    });
    return NextResponse.json({ error: "Invalid Login ID/email or password." }, { status: 401 });
  }

  if (!user.isActive) {
    await recordAuditLog({
      userId: user.id,
      action: "LOGIN_BLOCKED_INACTIVE",
      details: { loginId: user.loginId },
      ip,
    });
    return NextResponse.json(
      { error: "Your account has been deactivated. Contact Admin." },
      { status: 403 }
    );
  }

  const now = new Date();
  if (user.lockedUntil && user.lockedUntil > now) {
    const minsLeft = Math.ceil((user.lockedUntil.getTime() - now.getTime()) / 60000);
    return NextResponse.json(
      {
        error: `Account temporarily locked due to failed attempts. Try again in ${minsLeft} minute(s).`,
      },
      { status: 423 }
    );
  }

  const valid = await verifyPassword(password, user.passwordHash);
  if (!valid) {
    const nextFailed = user.failedLogins + 1;
    const shouldLock = nextFailed >= PERMIT_CONFIG.maxFailedLogins;
    const lockedUntil = shouldLock
      ? new Date(now.getTime() + PERMIT_CONFIG.lockoutMinutes * 60 * 1000)
      : null;

    await prisma.user.update({
      where: { id: user.id },
      data: {
        failedLogins: shouldLock ? 0 : nextFailed,
        lockedUntil,
      },
    });

    await recordAuditLog({
      userId: user.id,
      action: shouldLock ? "ACCOUNT_LOCKED" : "LOGIN_FAILED",
      details: { failedAttempts: nextFailed, locked: shouldLock },
      ip,
    });

    return NextResponse.json(
      {
        error: shouldLock
          ? `Too many failed attempts. Account locked for ${PERMIT_CONFIG.lockoutMinutes} minutes.`
          : `Invalid Login ID/email or password. (${PERMIT_CONFIG.maxFailedLogins - nextFailed} attempts left before lockout)`,
      },
      { status: shouldLock ? 423 : 401 }
    );
  }

  // Password valid -> clear failure counter
  if (user.failedLogins > 0 || user.lockedUntil) {
    await prisma.user.update({
      where: { id: user.id },
      data: { failedLogins: 0, lockedUntil: null },
    });
  }

  // Optional 2-step OTP for MANAGER, SAFETY, ADMIN (skipped if user has no email)
  if (
    PERMIT_CONFIG.enableOtp2fa &&
    user.email &&
    (user.role === "MANAGER" || user.role === "SAFETY" || user.role === "ADMIN")
  ) {
    const code = generateNumericOtp();
    await prisma.otpToken.create({
      data: {
        userId: user.id,
        purpose: "LOGIN_2FA",
        codeHash: sha256(code),
        expiresAt: new Date(now.getTime() + PERMIT_CONFIG.otpExpiryMinutes * 60 * 1000),
      },
    });
    await sendOtpEmail({
      to: user.email,
      name: user.name,
      code,
      purposeLabel: "2-Step Login Verification",
    });
    const challengeToken = await signChallengeToken({
      userId: user.id,
      purpose: "LOGIN_2FA",
    });

    await recordAuditLog({
      userId: user.id,
      action: "LOGIN_OTP_SENT",
      details: { email: user.email },
      ip,
    });

    return NextResponse.json({
      requiresOtp: true,
      challengeToken,
      message: "A 6-digit verification OTP has been sent to your email.",
    });
  }

  const { jwt, expiresAt } = await createUserSession({
    userId: user.id,
    ip,
    userAgent: req.headers.get("user-agent") || undefined,
  });
  await setSessionCookie(jwt, expiresAt);

  await recordAuditLog({
    userId: user.id,
    action: "LOGIN_SUCCESS",
    details: { role: user.role },
    ip,
  });

  return NextResponse.json({
    ok: true,
    mustChangePassword: user.mustChangePassword,
    redirectTo: user.mustChangePassword
      ? "/change-password"
      : getRoleHomePath(user.role as UserRole),
    user: {
      id: user.id,
      name: user.name,
      loginId: user.loginId,
      email: user.email,
      role: user.role,
    },
  });
  } catch (err) {
    console.error("[LOGIN_API_ERROR]", err);
    const msg = err instanceof Error ? err.message : "Internal server error";
    return NextResponse.json(
      { error: `Authentication service error: ${msg}` },
      { status: 500 }
    );
  }
}
