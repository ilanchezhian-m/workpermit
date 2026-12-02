import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { extensionRequestSchema } from "@/lib/validation";
import { parseISTInputToUTC } from "@/lib/timezone";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { createInAppNotifications, parseWorkTypes } from "@/lib/permit-service";
import { sendPermitTemplateEmail } from "@/lib/email";

export async function POST(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["WORKER"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const permit = await prisma.permit.findUnique({
    where: { id },
    include: { createdBy: true, assignedManager: true },
  });
  if (!permit) return jsonError("Permit not found.", 404);
  if (permit.createdById !== auth.user.id) return jsonError("Access denied.", 403);
  if (permit.status !== "APPROVED") {
    return jsonError("Only APPROVED (active) permits can request an extension.", 400);
  }

  const body = await req.json().catch(() => null);
  const parsed = extensionRequestSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid extension request.", 400);
  }

  const newValidTo = parseISTInputToUTC(parsed.data.newValidTo);
  if (Number.isNaN(newValidTo.getTime()) || newValidTo <= permit.validTo) {
    return jsonError("New validity end time must be after the current validity end time.", 400);
  }

  const result = await prisma.$transaction(async (tx) => {
    const ext = await tx.extension.create({
      data: {
        permitId: permit.id,
        previousValidTo: permit.validTo,
        newValidTo,
        reason: parsed.data.reason,
        eshInformedConfirmed: parsed.data.eshInformedConfirmed,
        mandoSupervisorName: parsed.data.mandoSupervisorName,
        supervisorMobile: parsed.data.supervisorMobile,
        status: "PENDING_MANAGER",
        requestedById: auth.user.id,
      },
    });

    const updatedPermit = await tx.permit.update({
      where: { id: permit.id },
      data: { status: "EXTENSION_PENDING" },
    });

    return { ext, updatedPermit };
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "EXTENSION_REQUESTED",
    permitId: permit.id,
    details: {
      permitNo: permit.permitNo,
      newValidTo: newValidTo.toISOString(),
      reason: parsed.data.reason,
    },
    ip: getClientIp(req),
  });

  await createInAppNotifications(
    [permit.assignedManagerId],
    permit.id,
    "EXTENSION_REQUESTED",
    `Extension requested for permit ${permit.permitNo}. Manager approval required.`
  );

  await sendPermitTemplateEmail({
    template: "submitted-to-manager",
    to: permit.assignedManager.email,
    permit: {
      permitId: permit.id,
      permitNo: permit.permitNo,
      workerName: permit.createdBy.name,
      areaOfWork: permit.areaOfWork,
      workTypes: parseWorkTypes(permit.workTypes),
      validFrom: permit.validFrom,
      validTo: newValidTo,
    },
    managerName: permit.assignedManager.name,
    comment: `Extension requested: ${parsed.data.reason}`,
  });

  return NextResponse.json(result, { status: 201 });
}
