import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { generateRandomToken, sha256, verifyCsrfOrigin } from "@/lib/auth";
import { forgotPasswordSchema } from "@/lib/validation";
import { normalizeLoginIdForLookup } from "@/lib/login-id";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { checkRateLimit } from "@/lib/rate-limit";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { sendPasswordResetEmail } from "@/lib/email";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
  }

  const ip = getClientIp(req);
  const rl = checkRateLimit(`forgot:${ip}`, 10, 10 * 60 * 1000);
  if (!rl.allowed) {
    return NextResponse.json(
      { error: "Too many reset requests. Please try again later." },
      { status: 429 }
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = forgotPasswordSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: parsed.error.issues[0]?.message || "Login ID or email is required." },
      { status: 400 }
    );
  }

  const rawInput = parsed.data.loginIdOrEmail;
  const user = rawInput.includes("@")
    ? await prisma.user.findUnique({ where: { email: rawInput.toLowerCase() } })
    : await prisma.user.findUnique({
        where: { loginIdLower: normalizeLoginIdForLookup(rawInput) },
      });

  if (user && user.isActive && user.email) {
    const rawToken = generateRandomToken(24);
    await prisma.otpToken.create({
      data: {
        userId: user.id,
        purpose: "PASSWORD_RESET",
        codeHash: sha256(rawToken),
        expiresAt: new Date(
          Date.now() + PERMIT_CONFIG.passwordResetExpiryMinutes * 60 * 1000
        ),
      },
    });

    const reqOrigin = req.headers.get("origin") || undefined;
    await sendPasswordResetEmail({
      to: user.email,
      name: user.name,
      resetToken: rawToken,
      baseUrl: process.env.APP_BASE_URL || reqOrigin,
    });

    await recordAuditLog({
      userId: user.id,
      action: "PASSWORD_RESET_REQUESTED",
      ip,
    });
  }

  // Always return generic success to prevent user enumeration
  return NextResponse.json({
    ok: true,
    message:
      "If an active account with a registered email exists, a password reset link (valid for 30 minutes) has been sent.",
  });
}
