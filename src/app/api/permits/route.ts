import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { canAccessPermit, generateRandomToken } from "@/lib/auth";
import { permitPayloadSchema } from "@/lib/validation";
import { parseISTInputToUTC } from "@/lib/timezone";
import { recordAuditLog, getClientIp } from "@/lib/audit";
import { parseFormData, parseWorkTypes, submitPermitWorkflow } from "@/lib/permit-service";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const { user } = auth;
  const url = new URL(req.url);
  const statusFilter = url.searchParams.get("status")?.trim();
  const areaFilter = url.searchParams.get("area")?.trim();
  const workTypeFilter = url.searchParams.get("workType")?.trim();
  const managerFilter = url.searchParams.get("managerId")?.trim();
  const query = url.searchParams.get("q")?.trim();
  const fromDate = url.searchParams.get("fromDate")?.trim();
  const toDate = url.searchParams.get("toDate")?.trim();

  const where: Record<string, unknown> = {};

  if (user.role === "WORKER") {
    where.createdById = user.id;
  } else if (user.role === "MANAGER") {
    where.assignedManagerId = user.id;
  }

  if (statusFilter) {
    where.status = statusFilter;
  }
  if (areaFilter) {
    where.areaOfWork = areaFilter;
  }
  if (managerFilter && (user.role === "SAFETY" || user.role === "ADMIN")) {
    where.assignedManagerId = managerFilter;
  }
  if (workTypeFilter) {
    where.workTypes = { contains: workTypeFilter };
  }
  if (fromDate || toDate) {
    where.createdAt = {
      ...(fromDate ? { gte: new Date(fromDate) } : {}),
      ...(toDate ? { lte: new Date(`${toDate}T23:59:59.999Z`) } : {}),
    };
  }
  if (query) {
    where.OR = [
      { permitNo: { contains: query } },
      { areaOfWork: { contains: query } },
      { createdBy: { name: { contains: query } } },
    ];
  }

  const permits = await prisma.permit.findMany({
    where,
    include: {
      createdBy: { select: { id: true, name: true, email: true, mobile: true } },
      assignedManager: { select: { id: true, name: true, email: true } },
      persons: true,
      approvals: {
        include: { user: { select: { id: true, name: true, role: true } } },
        orderBy: { signedAt: "asc" },
      },
      extensions: { orderBy: { createdAt: "desc" } },
    },
    orderBy: { updatedAt: "desc" },
  });

  const formatted = permits
    .filter((p) => canAccessPermit(user, p))
    .map((p) => ({
      ...p,
      workTypes: parseWorkTypes(p.workTypes),
      formData: parseFormData(p.formData),
    }));

  return NextResponse.json({ permits: formatted });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req, ["WORKER"]);
  if ("response" in auth) return auth.response;

  const { user } = auth;
  const body = await req.json().catch(() => null);
  const parsed = permitPayloadSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid permit payload.", 400);
  }

  const data = parsed.data;

  // Enforce worker-to-manager assignment rule
  if (user.managerId && data.assignedManagerId !== user.managerId) {
    return jsonError(
      "You can only select your assigned manager.",
      403
    );
  }

  const manager = await prisma.user.findUnique({
    where: { id: data.assignedManagerId },
    select: { id: true, role: true, isActive: true },
  });
  if (!manager || manager.role !== "MANAGER" || !manager.isActive) {
    return jsonError("Selected manager is invalid or inactive.", 400);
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

  const draftNo = `DRAFT-${now.getFullYear()}-${generateRandomToken(4).toUpperCase()}`;

  const created = await prisma.permit.create({
    data: {
      permitNo: draftNo,
      status: "DRAFT",
      createdById: user.id,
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

  const ip = getClientIp(req);
  await recordAuditLog({
    userId: user.id,
    action: "PERMIT_DRAFT_CREATED",
    permitId: created.id,
    details: { permitNo: created.permitNo },
    ip,
  });

  if (data.action === "SUBMIT") {
    const submitted = await submitPermitWorkflow({
      permitId: created.id,
      actorId: user.id,
      ip,
    });
    if (!submitted.ok) {
      return jsonError(submitted.error, submitted.status, {
        permitId: created.id,
        validationErrors: "validationErrors" in submitted ? submitted.validationErrors : undefined,
      });
    }
    return NextResponse.json({ permit: submitted.permit }, { status: 201 });
  }

  return NextResponse.json({ permit: created }, { status: 201 });
}
