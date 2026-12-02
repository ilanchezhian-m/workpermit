import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import {
  hashPassword,
  revokeAllUserSessions,
  sha256,
  verifyCsrfOrigin,
} from "@/lib/auth";
import { resetPasswordSchema } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
  }

  const body = await req.json().catch(() => null);
  const parsed = resetPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Invalid reset request." },
      { status: 400 }
    );
  }

  const user = await prisma.user.findUnique({ where: { email: parsed.data.email } });
  if (!user || !user.isActive) {
    return NextResponse.json({ error: "Invalid or expired reset link." }, { status: 400 });
  }

  const tokenHash = sha256(parsed.data.token);
  const tokenRecord = await prisma.otpToken.findFirst({
    where: {
      userId: user.id,
      purpose: "PASSWORD_RESET",
      codeHash: tokenHash,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: "desc" },
  });

  if (!tokenRecord) {
    return NextResponse.json({ error: "Invalid or expired reset link." }, { status: 400 });
  }

  const passwordHash = await hashPassword(parsed.data.newPassword);
  await prisma.$transaction([
    prisma.otpToken.update({
      where: { id: tokenRecord.id },
      data: { usedAt: new Date() },
    }),
    prisma.user.update({
      where: { id: user.id },
      data: {
        passwordHash,
        mustChangePassword: false,
        failedLogins: 0,
        lockedUntil: null,
      },
    }),
  ]);

  await revokeAllUserSessions(user.id);
  await recordAuditLog({
    userId: user.id,
    action: "PASSWORD_RESET_COMPLETED",
    ip: getClientIp(req),
  });

  return NextResponse.json({ ok: true, message: "Password updated. You can now sign in." });
}
