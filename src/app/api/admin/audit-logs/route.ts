import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";
import { rowsToCsv } from "@/lib/backup";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN"]);
  if ("response" in auth) return auth.response;

  const url = new URL(req.url);
  const actionFilter = url.searchParams.get("action")?.trim();
  const permitIdFilter = url.searchParams.get("permitId")?.trim();
  const format = url.searchParams.get("format")?.trim();

  const where: Record<string, unknown> = {};
  if (actionFilter) where.action = { contains: actionFilter };
  if (permitIdFilter) where.permitId = permitIdFilter;

  const logs = await prisma.auditLog.findMany({
    where,
    include: {
      user: { select: { id: true, name: true, loginId: true, email: true, role: true } },
      permit: { select: { id: true, permitNo: true } },
    },
    orderBy: { createdAt: "desc" },
    take: 300,
  });

  if (format === "csv") {
    const csv = rowsToCsv(
      ["id", "createdAt", "action", "userName", "userLoginId", "userEmail", "permitNo", "ip", "details"],
      logs.map((l) => ({
        id: l.id,
        createdAt: l.createdAt.toISOString(),
        action: l.action,
        userName: l.user?.name ?? "System",
        userLoginId: l.user?.loginId ?? "-",
        userEmail: l.user?.email ?? "-",
        permitNo: l.permit?.permitNo ?? "-",
        ip: l.ip ?? "-",
        details: l.details,
      }))
    );

    return new NextResponse(csv, {
      status: 200,
      headers: {
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="audit-logs.csv"`,
      },
    });
  }

  return NextResponse.json({ logs });
}
