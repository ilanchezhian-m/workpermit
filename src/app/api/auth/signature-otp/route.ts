import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";
import { generateNumericOtp, sha256 } from "@/lib/auth";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { sendOtpEmail } from "@/lib/email";

export async function POST(req: Request) {
  const auth = await requireApiUser(req, ["MANAGER", "SAFETY", "ADMIN"]);
  if ("response" in auth) return auth.response;

  if (!auth.user.email) {
    return NextResponse.json(
      { error: "No email address is configured on your account. Please sign using your password." },
      { status: 400 }
    );
  }

  const code = generateNumericOtp();
  await prisma.otpToken.create({
    data: {
      userId: auth.user.id,
      purpose: "SIGNATURE_OTP",
      codeHash: sha256(code),
      expiresAt: new Date(Date.now() + PERMIT_CONFIG.otpExpiryMinutes * 60 * 1000),
    },
  });

  await sendOtpEmail({
    to: auth.user.email,
    name: auth.user.name,
    code,
    purposeLabel: "Digital Signature Approval",
  });

  return NextResponse.json({
    ok: true,
    message: "6-digit signature OTP sent to your email.",
  });
}
