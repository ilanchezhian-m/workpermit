import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { canAccessPermit } from "@/lib/auth";
import { permitPayloadSchema } from "@/lib/validation";
import { parseISTInputToUTC } from "@/lib/timezone";
import { getClientIp, recordAuditLog } from "@/lib/audit";
import { parseFormData, parseWorkTypes, submitPermitWorkflow } from "@/lib/permit-service";

export async function GET(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const permit = await prisma.permit.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true, email: true, mobile: true } },
      assignedManager: { select: { id: true, name: true, email: true, mobile: true } },
      cancelledBy: { select: { id: true, name: true, role: true } },
      persons: true,
      approvals: {
        include: { user: { select: { id: true, name: true, role: true } } },
        orderBy: { signedAt: "asc" },
      },
      cancellationAcks: {
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      versions: { orderBy: { version: "desc" } },
      extensions: {
        include: { requestedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!permit) {
    return jsonError("Permit not found.", 404);
  }

  if (!canAccessPermit(auth.user, permit)) {
    return jsonError("Access denied. You are not authorized to view this permit.", 403);
  }

  return NextResponse.json({
    permit: {
      ...permit,
      workTypes: parseWorkTypes(permit.workTypes),
      formData: parseFormData(permit.formData),
    },
  });
}

export async function PATCH(
  req: Request,
  context: { params: Promise<{ id: string }> }
) {
  const auth = await requireApiUser(req, ["WORKER"]);
  if ("response" in auth) return auth.response;

  const { id } = await context.params;
  const existing = await prisma.permit.findUnique({ where: { id } });
  if (!existing) {
    return jsonError("Permit not found.", 404);
  }

  if (existing.createdById !== auth.user.id) {
    return jsonError("Access denied.", 403);
  }

  if (existing.status !== "DRAFT" && existing.status !== "SENT_BACK") {
    return jsonError(
      `Permits in status ${existing.status} cannot be edited. Only DRAFT or SENT_BACK permits are editable.`,
      400
    );
  }

  const body = await req.json().catch(() => null);
  const parsed = permitPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid permit payload.", 400);
  }

  const data = parsed.data;
  if (auth.user.managerId && data.assignedManagerId !== auth.user.managerId) {
    return jsonError("You can only select your assigned manager.", 403);
  }

  const validFrom = parseISTInputToUTC(data.validFrom);
  const validTo = parseISTInputToUTC(data.validTo);
  if (Number.isNaN(validFrom.getTime()) || Number.isNaN(validTo.getTime())) {
    return jsonError("Invalid validity dates provided.", 400);
  }

  const now = new Date();
  const formDataWithTimestamp = {
    ...data.formData,
    contractorDeclaration: {
      ...data.formData.contractorDeclaration,
      timestamp:
        data.formData.contractorDeclaration.accepted &&
        !data.formData.contractorDeclaration.timestamp
          ? now.toISOString()
          : data.formData.contractorDeclaration.timestamp,
    },
  };

  const updated = await prisma.$transaction(async (tx) => {
    await tx.permitPerson.deleteMany({ where: { permitId: existing.id } });
    return tx.permit.update({
      where: { id: existing.id },
      data: {
        assignedManagerId: data.assignedManagerId,
        areaOfWork: data.areaOfWork,
        validFrom,
        validTo,
        workTypes: JSON.stringify(data.workTypes),
        formData: JSON.stringify(formDataWithTimestamp),
        persons: {
          create: data.persons.map((person) => ({
            name: person.name,
            age: person.age,
            signature: person.signature,
          })),
        },
      },
      include: { persons: true },
    });
  });

  const ip = getClientIp(req);
  await recordAuditLog({
    userId: auth.user.id,
    action: "PERMIT_UPDATED",
    permitId: updated.id,
    details: { permitNo: updated.permitNo, status: updated.status },
    ip,
  });

  if (data.action === "SUBMIT") {
    const submitted = await submitPermitWorkflow({
      permitId: updated.id,
      actorId: auth.user.id,
      ip,
    });
    if (!submitted.ok) {
      return jsonError(submitted.error, submitted.status, {
        validationErrors: "validationErrors" in submitted ? submitted.validationErrors : undefined,
      });
    }
    return NextResponse.json({ permit: submitted.permit });
  }

  return NextResponse.json({ permit: updated });
}
