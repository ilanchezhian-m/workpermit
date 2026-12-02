import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { createUserSchema } from "@/lib/validation";
import { hashPassword } from "@/lib/auth";
import { PERMIT_CONFIG } from "@/lib/permit-config";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN", "SAFETY"]);
  if ("response" in auth) return auth.response;

  const users = await prisma.user.findMany({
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
      failedLogins: true,
      lockedUntil: true,
      createdAt: true,
      manager: { select: { id: true, name: true } },
    },
    orderBy: [{ role: "asc" }, { name: "asc" }],
  });

  return NextResponse.json({ users });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => null);
  const parsed = createUserSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message || "Invalid user input.", 400);
  }

  const data = parsed.data;
  const existing = await prisma.user.findUnique({ where: { email: data.email } });
  if (existing) {
    return jsonError("A user with this email already exists.", 409);
  }

  if (data.role === "MANAGER") {
    const activeManagersCount = await prisma.user.count({
      where: { role: "MANAGER", isActive: true },
    });
    if (activeManagersCount >= PERMIT_CONFIG.maxManagersCount) {
      return jsonError(
        `Maximum of ${PERMIT_CONFIG.maxManagersCount} active managers reached. Deactivate an existing manager first.`,
        400
      );
    }
  }

  if (data.role === "WORKER" && data.managerId) {
    const mgr = await prisma.user.findUnique({ where: { id: data.managerId } });
    if (!mgr || mgr.role !== "MANAGER" || !mgr.isActive) {
      return jsonError("Assigned manager is invalid or inactive.", 400);
    }
  }

  const passwordHash = await hashPassword(data.password);
  const created = await prisma.user.create({
    data: {
      name: data.name,
      email: data.email,
      passwordHash,
      role: data.role,
      mobile: data.mobile || null,
      employeeId: data.employeeId || null,
      managerId: data.role === "WORKER" ? data.managerId || null : null,
      mustChangePassword: true,
      isActive: true,
    },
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
      createdAt: true,
    },
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_USER_CREATED",
    details: { createdUserId: created.id, email: created.email, role: created.role },
    ip: getClientIp(req),
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
