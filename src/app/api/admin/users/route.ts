import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { createUserSchema } from "@/lib/validation";
import { hashPassword } from "@/lib/auth";
import { MAX_MANAGERS } from "@/lib/permit-config";
import { normalizeLoginIdForLookup } from "@/lib/login-id";
import { generateUniqueLoginIdForUser } from "@/lib/login-id-server";
import { getCommonManagerAuthConfig } from "@/lib/common-manager";
import { getClientIp, recordAuditLog } from "@/lib/audit";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN", "SAFETY"]);
  if ("response" in auth) return auth.response;

  const users = await prisma.user.findMany({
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
  const email = data.email ?? null;

  if (email) {
    const existingEmail = await prisma.user.findUnique({ where: { email } });
    if (existingEmail) {
      return jsonError("A user with this email already exists.", 409);
    }
  }

  const commonMgr = await getCommonManagerAuthConfig();
  const reservedLowerIds =
    commonMgr && commonMgr.enabled ? [normalizeLoginIdForLookup(commonMgr.loginId)] : [];

  let loginId: string;
  let loginIdLower: string;

  if (data.loginId) {
    loginId = data.loginId.trim();
    loginIdLower = normalizeLoginIdForLookup(loginId);

    if (reservedLowerIds.includes(loginIdLower)) {
      return jsonError("This Login ID is reserved for Common Manager Login.", 409);
    }

    const existingLogin = await prisma.user.findUnique({
      where: { loginIdLower },
    });
    if (existingLogin) {
      return jsonError("A user with this Login ID already exists.", 409);
    }
  } else {
    const generated = await generateUniqueLoginIdForUser(data.name, { reservedLowerIds });
    loginId = generated.loginId;
    loginIdLower = generated.loginIdLower;
  }

  if (data.role === "MANAGER") {
    const activeManagersCount = await prisma.user.count({
      where: { role: "MANAGER", isActive: true },
    });
    if (activeManagersCount >= MAX_MANAGERS) {
      return jsonError(
        `Maximum of ${MAX_MANAGERS} active managers reached. Deactivate an existing manager first.`,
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
      loginId,
      loginIdLower,
      email,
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
      loginId: true,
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
    details: {
      createdUserId: created.id,
      loginId: created.loginId,
      email: created.email,
      role: created.role,
    },
    ip: getClientIp(req),
  });

  return NextResponse.json({ user: created }, { status: 201 });
}
