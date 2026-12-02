import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { hashPassword, verifyPassword, getRoleHomePath } from "@/lib/auth";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { changePasswordSchema } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function POST(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => null);
  const parsed = changePasswordSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid password input.", 400);
  }

  const user = await prisma.user.findUnique({ where: { id: auth.user.id } });
  if (!user) return jsonError("User not found.", 404);

  const ok = await verifyPassword(parsed.data.currentPassword, user.passwordHash);
  if (!ok) {
    return jsonError("Current password is incorrect.", 400);
  }

  if (parsed.data.currentPassword === parsed.data.newPassword) {
    return jsonError("New password must be different from current password.", 400);
  }

  const newHash = await hashPassword(parsed.data.newPassword);
  await prisma.user.update({
    where: { id: user.id },
    data: { passwordHash: newHash, mustChangePassword: false },
  });

  await recordAuditLog({
    userId: user.id,
    action: "PASSWORD_CHANGED",
    ip: getClientIp(req),
  });

  return NextResponse.json({
    ok: true,
    redirectTo: getRoleHomePath(auth.user.role),
  });
}
