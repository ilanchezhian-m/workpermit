import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { updateUserSchema } from "@/lib/validation";
import { hashPassword, revokeAllUserSessions } from "@/lib/auth";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) return jsonError("User not found.", 404);

  const body = await req.json().catch(() => null);
  const parsed = updateUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid update input.", 400);
  }

  const data = parsed.data;
  const targetRole = data.role ?? target.role;
  const targetActive = data.isActive ?? target.isActive;

  if (
    targetRole === "MANAGER" &&
    targetActive &&
    (target.role !== "MANAGER" || !target.isActive)
  ) {
    const activeManagers = await prisma.user.count({
      where: { role: "MANAGER", isActive: true, id: { not: target.id } },
    });
    if (activeManagers >= PERMIT_CONFIG.maxManagersCount) {
      return jsonError(
        `Maximum of ${PERMIT_CONFIG.maxManagersCount} active managers allowed.`,
        400
      );
    }
  }

  const updatePayload: Record<string, unknown> = {};
  if (data.name !== undefined) updatePayload.name = data.name;
  if (data.role !== undefined) updatePayload.role = data.role;
  if (data.isActive !== undefined) updatePayload.isActive = data.isActive;
  if (data.mobile !== undefined) updatePayload.mobile = data.mobile;
  if (data.employeeId !== undefined) updatePayload.employeeId = data.employeeId;
  if (data.managerId !== undefined) updatePayload.managerId = data.managerId;
  if (data.resetPassword) {
    updatePayload.passwordHash = await hashPassword(data.resetPassword);
    updatePayload.mustChangePassword = true;
    updatePayload.failedLogins = 0;
    updatePayload.lockedUntil = null;
  }

  const updated = await prisma.user.update({
    where: { id: target.id },
    data: updatePayload,
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      isActive: true,
      mobile: true,
      employeeId: true,
      managerId: true,
      mustChangePassword: true,
    },
  });

  if (data.isActive === false || data.resetPassword) {
    await revokeAllUserSessions(target.id);
  }

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_USER_UPDATED",
    details: {
      targetUserId: target.id,
      changes: Object.keys(updatePayload).filter((k) => k !== "passwordHash"),
    },
    ip: getClientIp(req),
  });

  return NextResponse.json({ user: updated });
}
