import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";

export async function GET(req: Request) {
  const auth = await requireApiUser(req);
  if ("response" in auth) return auth.response;

  const areas = await prisma.area.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });

  // For workers assigned to a specific manager, return only that allowed manager (unless unassigned)
  const managerWhere =
    auth.user.role === "WORKER" && auth.user.managerId
      ? { id: auth.user.managerId, role: "MANAGER", isActive: true }
      : { role: "MANAGER", isActive: true };

  const managers = await prisma.user.findMany({
    where: managerWhere,
    select: { id: true, name: true, email: true, mobile: true },
    orderBy: { name: "asc" },
  });

  return NextResponse.json({
    areas,
    managers,
    defaultManagerId: auth.user.managerId ?? managers[0]?.id ?? "",
  });
}
