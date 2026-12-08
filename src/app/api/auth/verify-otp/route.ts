import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  createUserSession,
  getRoleHomePath,
  setSessionCookie,
  sha256,
  verifyChallengeToken,
  verifyCsrfOrigin,
} from "@/lib/auth";
import { UserRole, verifyOtpSchema } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = verifyOtpSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid OTP payload." },
      { status: 400 }
    );
  }

  const challenge = await verifyChallengeToken(parsed.data.challengeToken);
  if (!challenge || challenge.purpose !== "LOGIN_2FA") {
    return NextResponse.json(
      { error: "Login challenge expired. Please sign in again." },
      { status: 401 }
    );
  }

  const codeHash = sha256(parsed.data.code);
  const otpRecord = await prisma.otpToken.findFirst({
    where: {
      userId: challenge.userId,
      purpose: "LOGIN_2FA",
      codeHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!otpRecord) {
    return NextResponse.json({ error: "Invalid or expired OTP code." }, { status: 401 });
  }

  const user = await prisma.user.findUnique({ where: { id: challenge.userId } });
  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Account is inactive." }, { status: 403 });
  }

  await prisma.otpToken.update({
    where: { id: otpRecord.id },
    data: { usedAt: new Date() },
  });

  const ip = getClientIp(req);
  const { jwt, expiresAt } = await createUserSession({
    userId: user.id,
    ip,
    userAgent: req.headers.get("user-agent") || undefined,
  });
  await setSessionCookie(jwt, expiresAt);

  await recordAuditLog({
    userId: user.id,
    action: "LOGIN_2FA_VERIFIED",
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
}
