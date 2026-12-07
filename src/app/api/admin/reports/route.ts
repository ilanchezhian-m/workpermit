import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { requireApiUser } from "@/lib/api-helpers";
import { parseWorkTypes } from "@/lib/permit-service";
import { DISPLAY_TIMEZONE, formatIST } from "@/lib/timezone";

export async function GET(req: Request) {
  const auth = await requireApiUser(req, ["ADMIN", "SAFETY"]);
  if ("response" in auth) return auth.response;

  const permits = await prisma.permit.findMany({
    include: {
      assignedManager: { select: { id: true, name: true } },
    },
    orderBy: { createdAt: "desc" },
  });

  const byDayMap = new Map<string, number>();
  const byManagerMap = new Map<string, { managerName: string; count: number }>();
  const byWorkTypeMap = new Map<string, number>();
  const byStatusMap = new Map<string, number>();

  const cancelledByCategoryMap = new Map<string, number>();
  const cancelledByAreaMap = new Map<string, number>();
  const cancelledByMonthMap = new Map<string, number>();

  let totalManagerApprovalMs = 0;
  let countManagerApproved = 0;
  let totalFinalApprovalMs = 0;
  let countFinalApproved = 0;
  let cancelledCount = 0;

  for (const p of permits) {
    const dayKey = formatIST(p.createdAt, { dateOnly: true });
    byDayMap.set(dayKey, (byDayMap.get(dayKey) ?? 0) + 1);

    byStatusMap.set(p.status, (byStatusMap.get(p.status) ?? 0) + 1);

    const mgrEntry = byManagerMap.get(p.assignedManagerId) ?? {
      managerName: p.assignedManager.name,
      count: 0,
    };
    mgrEntry.count += 1;
    byManagerMap.set(p.assignedManagerId, mgrEntry);

    for (const wt of parseWorkTypes(p.workTypes)) {
      byWorkTypeMap.set(wt, (byWorkTypeMap.get(wt) ?? 0) + 1);
    }

    if (p.submittedAt && p.managerApprovedAt) {
      totalManagerApprovalMs += Math.max(
        0,
        p.managerApprovedAt.getTime() - p.submittedAt.getTime()
      );
      countManagerApproved += 1;
    }

    if (p.submittedAt && p.safetyApprovedAt) {
      totalFinalApprovalMs += Math.max(
        0,
        p.safetyApprovedAt.getTime() - p.submittedAt.getTime()
      );
      countFinalApproved += 1;
    }

    if (p.status === "CANCELLED") {
      cancelledCount += 1;
      const cat = p.cancellationCategory || "Uncategorized";
      cancelledByCategoryMap.set(cat, (cancelledByCategoryMap.get(cat) ?? 0) + 1);

      cancelledByAreaMap.set(p.areaOfWork, (cancelledByAreaMap.get(p.areaOfWork) ?? 0) + 1);

      const monthSource = p.cancelledAt ?? p.updatedAt;
      const monthKey = new Intl.DateTimeFormat("en-IN", {
        timeZone: DISPLAY_TIMEZONE,
        month: "short",
        year: "numeric",
      }).format(monthSource);
      cancelledByMonthMap.set(monthKey, (cancelledByMonthMap.get(monthKey) ?? 0) + 1);
    }
  }

  return NextResponse.json({
    totalPermits: permits.length,
    cancelledCount,
    avgManagerApprovalMinutes:
      countManagerApproved > 0
        ? Math.round(totalManagerApprovalMs / countManagerApproved / 60000)
        : 0,
    avgFinalApprovalMinutes:
      countFinalApproved > 0
        ? Math.round(totalFinalApprovalMs / countFinalApproved / 60000)
        : 0,
    perDay: Array.from(byDayMap.entries()).map(([date, count]) => ({ date, count })),
    perManager: Array.from(byManagerMap.values()),
    perWorkType: Array.from(byWorkTypeMap.entries()).map(([workType, count]) => ({
      workType,
      count,
    })),
    perStatus: Array.from(byStatusMap.entries()).map(([status, count]) => ({ status, count })),
    cancelledByCategory: Array.from(cancelledByCategoryMap.entries()).map(
      ([category, count]) => ({ category, count })
    ),
    cancelledByArea: Array.from(cancelledByAreaMap.entries()).map(([area, count]) => ({
      area,
      count,
    })),
    cancelledByMonth: Array.from(cancelledByMonthMap.entries()).map(([month, count]) => ({
      month,
      count,
    })),
  });
}
