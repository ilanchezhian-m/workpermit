import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { updateUserSchema } from "@/lib/validation";
import { hashPassword, revokeAllUserSessions } from "@/lib/auth";
import { MAX_MANAGERS } from "@/lib/permit-config";
import { normalizeLoginIdForLookup } from "@/lib/login-id";
import { getCommonManagerAuthConfig } from "@/lib/common-manager";
import { getClientIp, recordAuditLog } from "@/lib/audit";

const deleteUserBodySchema = z
  .object({
    replacementManagerId: z.string().trim().optional().nullable(),
  })
  .optional();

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

  if (target.id === auth.user.id) {
    if (data.isActive === false) {
      return jsonError("You cannot deactivate your own admin account.", 400);
    }
    if (data.role && data.role !== "ADMIN") {
      return jsonError("You cannot remove your own ADMIN role.", 400);
    }
  }

  if (data.email !== undefined && data.email !== null && data.email !== target.email) {
    const conflict = await prisma.user.findUnique({ where: { email: data.email } });
    if (conflict && conflict.id !== target.id) {
      return jsonError("Another user already uses this email address.", 409);
    }
  }

  let nextLoginId: string | undefined;
  let nextLoginIdLower: string | undefined;
  if (data.loginId !== undefined) {
    nextLoginId = data.loginId.trim();
    nextLoginIdLower = normalizeLoginIdForLookup(nextLoginId);

    const commonMgr = await getCommonManagerAuthConfig();
    if (
      commonMgr &&
      commonMgr.enabled &&
      nextLoginIdLower === normalizeLoginIdForLookup(commonMgr.loginId)
    ) {
      return jsonError("This Login ID is reserved for Common Manager Login.", 409);
    }

    const loginConflict = await prisma.user.findFirst({
      where: { loginIdLower: nextLoginIdLower, id: { not: target.id } },
    });
    if (loginConflict) {
      return jsonError("Another user already uses this Login ID.", 409);
    }
  }

  if (
    targetRole === "MANAGER" &&
    targetActive &&
    (target.role !== "MANAGER" || !target.isActive)
  ) {
    const activeManagers = await prisma.user.count({
      where: { role: "MANAGER", isActive: true, id: { not: target.id } },
    });
    if (activeManagers >= MAX_MANAGERS) {
      return jsonError(
        `Maximum of ${MAX_MANAGERS} active managers allowed.`,
        400
      );
    }
  }

  if (targetRole === "WORKER" && data.managerId) {
    const mgr = await prisma.user.findUnique({ where: { id: data.managerId } });
    if (!mgr || mgr.role !== "MANAGER" || !mgr.isActive) {
      return jsonError("Assigned manager is invalid or inactive.", 400);
    }
  }

  const updatePayload: Record<string, unknown> = {};
  if (data.name !== undefined) updatePayload.name = data.name;
  if (nextLoginId !== undefined && nextLoginIdLower !== undefined) {
    updatePayload.loginId = nextLoginId;
    updatePayload.loginIdLower = nextLoginIdLower;
  }
  if (data.email !== undefined) updatePayload.email = data.email ?? null;
  if (data.role !== undefined) updatePayload.role = data.role;
  if (data.isActive !== undefined) updatePayload.isActive = data.isActive;
  if (data.mobile !== undefined) updatePayload.mobile = data.mobile || null;
  if (data.employeeId !== undefined) updatePayload.employeeId = data.employeeId || null;
  if (targetRole !== "WORKER") {
    updatePayload.managerId = null;
  } else if (data.managerId !== undefined) {
    updatePayload.managerId = data.managerId || null;
  }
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
      loginId: true,
      email: true,
      role: true,
      isActive: true,
      mobile: true,
      employeeId: true,
      managerId: true,
      mustChangePassword: true,
      manager: { select: { id: true, name: true } },
    },
  });

  if (
    data.isActive === false ||
    data.resetPassword ||
    (data.role && data.role !== target.role) ||
    (data.email !== undefined && (data.email ?? null) !== target.email) ||
    (nextLoginIdLower !== undefined && nextLoginIdLower !== target.loginIdLower)
  ) {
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

export async function DELETE(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  if (id === auth.user.id) {
    return jsonError("You cannot delete your own admin account.", 400);
  }

  const target = await prisma.user.findUnique({ where: { id } });
  if (!target) return jsonError("User not found.", 404);

  const rawBody = await req.json().catch(() => undefined);
  const parsedBody = deleteUserBodySchema.safeParse(rawBody);
  const replacementManagerId = parsedBody.success
    ? parsedBody.data?.replacementManagerId || null
    : null;

  if (replacementManagerId) {
    if (replacementManagerId === target.id) {
      return jsonError("Replacement manager must be a different manager.", 400);
    }
    const replacement = await prisma.user.findUnique({
      where: { id: replacementManagerId },
    });
    if (!replacement || replacement.role !== "MANAGER" || !replacement.isActive) {
      return jsonError("Replacement manager must be an active MANAGER.", 400);
    }
  }

  const [createdCount, assignedCount, approvalCount, extensionCount] =
    await Promise.all([
      prisma.permit.count({ where: { createdById: target.id } }),
      prisma.permit.count({ where: { assignedManagerId: target.id } }),
      prisma.approval.count({ where: { userId: target.id } }),
      prisma.extension.count({ where: { requestedById: target.id } }),
    ]);

  if (createdCount > 0 || approvalCount > 0 || extensionCount > 0) {
    return jsonError(
      `Cannot permanently delete ${target.name} because they have historical records (${createdCount} created permits, ${approvalCount} signed approvals, ${extensionCount} extensions) needed for safety audit compliance. Deactivate the account instead.`,
      409,
      { canDeactivate: true, createdCount, assignedCount, approvalCount, extensionCount }
    );
  }

  if (assignedCount > 0 && !replacementManagerId) {
    return jsonError(
      `${target.name} currently has ${assignedCount} assigned permit(s). Select a replacement manager to transfer them before deleting.`,
      409,
      { requiresReplacementManager: true, assignedCount }
    );
  }

  await prisma.$transaction(async (tx) => {
    // Reassign or unassign workers reporting to this user
    await tx.user.updateMany({
      where: { managerId: target.id },
      data: { managerId: replacementManagerId },
    });

    // Transfer assigned permits to replacement manager if provided
    if (assignedCount > 0 && replacementManagerId) {
      await tx.permit.updateMany({
        where: { assignedManagerId: target.id },
        data: { assignedManagerId: replacementManagerId },
      });
    }

    // Preserve audit logs by detaching userId before deleting user
    await tx.auditLog.updateMany({
      where: { userId: target.id },
      data: { userId: null },
    });

    await tx.user.delete({ where: { id: target.id } });
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_USER_DELETED",
    details: {
      deletedUserId: target.id,
      deletedLoginId: target.loginId,
      deletedEmail: target.email,
      deletedRole: target.role,
      replacementManagerId,
      transferredAssignedPermits: assignedCount,
    },
    ip: getClientIp(req),
  });

  return NextResponse.json({
    ok: true,
    deletedId: target.id,
    transferredAssignedPermits: assignedCount,
  });
}
