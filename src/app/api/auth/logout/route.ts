import { NextResponse } from "next/server";
import { clearSessionCookie, getCurrentUser, verifyCsrfOrigin } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  if (!verifyCsrfOrigin(req)) {
    return NextResponse.json({ error: "CSRF check failed." }, { status: 403 });
  }

  const user = await getCurrentUser(req);
  if (user) {
    await prisma.userSession.update({
      where: { id: user.sessionId },
      data: { revokedAt: new Date() },
    });
    await recordAuditLog({
      userId: user.id,
      action: "LOGOUT",
      ip: getClientIp(req),
    });
  }

  await clearSessionCookie();
  return NextResponse.json({ ok: true });
}
