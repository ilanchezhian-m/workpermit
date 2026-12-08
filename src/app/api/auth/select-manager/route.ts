import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createUserSession,
  generateNumericOtp,
  getRoleHomePath,
  SESSION_COOKIE_NAME,
  sha256,
  signChallengeToken,
  verifyChallengeToken,
  verifyCsrfOrigin,
} from "@/lib/auth";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { selectCommonManagerSchema, UserRole } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { sendOtpEmail } from "@/lib/email";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = selectCommonManagerSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid manager selection." },
      { status: 400 }
    );
  }

  const challenge = await verifyChallengeToken(parsed.data.challengeToken);
  if (!challenge || challenge.purpose !== "SELECT_MANAGER") {
    return NextResponse.json(
      { error: "Manager login session expired. Please sign in again." },
      { status: 401 }
    );
  }

  const manager = await prisma.user.findUnique({
    where: { id: parsed.data.managerId },
  });
  if (!manager || manager.role !== "MANAGER" || !manager.isActive) {
    return NextResponse.json(
      { error: "Selected manager account is invalid or inactive." },
      { status: 400 }
    );
  }

  const ip = getClientIp(req);
  const now = new Date();

  if (PERMIT_CONFIG.enableOtp2fa && manager.email) {
    const code = generateNumericOtp();
    await prisma.otpToken.create({
      data: {
        userId: manager.id,
        purpose: "LOGIN_2FA",
        codeHash: sha256(code),
        expiresAt: new Date(now.getTime() + PERMIT_CONFIG.otpExpiryMinutes * 60 * 1000),
      },
    });
    await sendOtpEmail({
      to: manager.email,
      name: manager.name,
      code,
      purposeLabel: "2-Step Login Verification",
    });
    const nextChallenge = await signChallengeToken({
      userId: manager.id,
      purpose: "LOGIN_2FA",
    });
    return NextResponse.json({
      requiresOtp: true,
      challengeToken: nextChallenge,
      message: `A 6-digit OTP was sent to ${manager.email}.`,
    });
  }

  const { jwt, expiresAt } = await createUserSession({
    userId: manager.id,
    ip,
    userAgent: req.headers.get("user-agent") || undefined,
  });

  await recordAuditLog({
    userId: manager.id,
    action: "LOGIN_COMMON_MANAGER_SUCCESS",
    details: { role: manager.role, managerLoginId: manager.loginId, managerEmail: manager.email },
    ip,
  });

  const res = NextResponse.json({
    ok: true,
    mustChangePassword: manager.mustChangePassword,
    redirectTo: manager.mustChangePassword
      ? "/change-password"
      : getRoleHomePath(manager.role as UserRole),
    user: {
      id: manager.id,
      name: manager.name,
      loginId: manager.loginId,
      email: manager.email,
      role: manager.role,
    },
  });
  res.cookies.set(SESSION_COOKIE_NAME, jwt, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    expires: expiresAt,
  });
  return res;
}
