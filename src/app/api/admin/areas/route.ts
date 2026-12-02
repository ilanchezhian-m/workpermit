import { NextResponse } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { requireApiUser, jsonError } from "@/lib/api-helpers";
import { getClientIp, recordAuditLog } from "@/lib/audit";

const areaSchema = z.object({
  name: z.string().trim().min(2).max(120),
});

const patchAreaSchema = z.object({
  id: z.string().min(1),
  isActive: z.boolean(),
});

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN", "SAFETY"]);
  if ("response" in auth) return auth.response;

  const areas = await prisma.area.findMany({ orderBy: { name: "asc" } });
  return NextResponse.json({ areas });
}

export async function POST(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => null);
  const parsed = areaSchema.safeParse(body);
  if (!parsed.success) {
    return jsonError("Area name must be at least 2 characters.", 400);
  }

  const existing = await prisma.area.findUnique({ where: { name: parsed.data.name } });
  if (existing) return jsonError("Area already exists.", 409);

  const area = await prisma.area.create({
    data: { name: parsed.data.name, isActive: true },
  });

  await recordAuditLog({
    userId: auth.user.id,
    action: "ADMIN_AREA_CREATED",
    details: { areaId: area.id, name: area.name },
    ip: getClientIp(req),
  });

  return NextResponse.json({ area }, { status: 201 });
}

export async function PATCH(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const body = await req.json().catch(() => null);
  const parsed = patchAreaSchema.safeParse(body);
  if (!parsed.success) return jsonError("Invalid area update.", 400);

  const area = await prisma.area.update({
    where: { id: parsed.data.id },
    data: { isActive: parsed.data.isActive },
  });

  return NextResponse.json({ area });
}
