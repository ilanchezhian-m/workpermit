import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { reassignPermitSchema } from "@/lib/validation";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { createInAppNotifications, parseWorkTypes } from "@/lib/permit-service";
import { sendPermitTemplateEmail } from "@/lib/email";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const body = await req.json().catch(() => null);
  const parsed = reassignPermitSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid reassignment payload.", 400);
  }

  const permit = await prisma.permit.findUnique({
    where: { id },
    include: { createdBy: true, assignedManager: true },
  });
  if (!permit) return jsonError("Permit not found.", 404);
  if (permit.status !== "PENDING_MANAGER") {
    return jsonError("Only PENDING_MANAGER permits can be reassigned.", 400);
  }

  const newManager = await prisma.user.findUnique({
    where: { id: parsed.data.newManagerId },
  });
  if (!newManager || newManager.role !== "MANAGER" || !newManager.isActive) {
    return jsonError("Target manager is invalid or inactive.", 400);
  }
  if (newManager.id === permit.assignedManagerId) {
    return jsonError("Permit is already assigned to this manager.", 400);
  }

  const oldManager = permit.assignedManager;

  const updated = await prisma.$transaction(async (tx) => {
    await tx.approval.create({
      data: {
        permitId: permit.id,
        stage: "MANAGER",
        action: "REASSIGN",
        userId: auth.user.id,
        comment: `Reassigned from ${oldManager.name} to ${newManager.name}. Reason: ${parsed.data.reason}`,
        ip: getClientIp(req),
      },
    });
    return tx.permit.update({
      where: { id: permit.id },
      data: {
        assignedManagerId: newManager.id,
        managerReminder4hSentAt: null,
        managerReminder8hSentAt: null,
      },
    });
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "PERMIT_REASSIGNED",
    permitId: permit.id,
    details: {
      permitNo: permit.permitNo,
      oldManagerId: oldManager.id,
      newManagerId: newManager.id,
      reason: parsed.data.reason,
    },
    ip: getClientIp(req),
  });

  await createInAppNotifications(
    [newManager.id],
    permit.id,
    "REASSIGNED",
    `Permit ${permit.permitNo} has been reassigned to you by Admin.`
  );
  await createInAppNotifications(
    [oldManager.id],
    permit.id,
    "REASSIGNED",
    `Permit ${permit.permitNo} has been reassigned to ${newManager.name}.`
  );

  await sendPermitTemplateEmail({
    template: "reassigned",
    to: [oldManager.email, newManager.email],
    permit: {
      permitId: permit.id,
      permitNo: permit.permitNo,
      workerName: permit.createdBy.name,
      areaOfWork: permit.areaOfWork,
      workTypes: parseWorkTypes(permit.workTypes),
      validFrom: permit.validFrom,
      validTo: permit.validTo,
    },
    managerName: newManager.name,
    comment: `Reassigned from ${oldManager.name} to ${newManager.name}. Reason: ${parsed.data.reason}`,
  });

  return NextResponse.json({ permit: updated });
}
