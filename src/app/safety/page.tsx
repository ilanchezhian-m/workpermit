import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { SafetyDashboardClient } from "@/components/SafetyDashboardClient";
import { parseWorkTypes } from "@/lib/permit-service";

export const dynamic = "force-dynamic";

export default async function SafetyDashboardPage() {
  const guard = await requirePageUser(["SAFETY"], { currentPath: "/safety" });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const [permits, areas, managers] = await Promise.all([
    prisma.permit.findMany({
      include: {
        createdBy: { select: { name: true } },
        assignedManager: { select: { id: true, name: true } },
        extensions: { where: { status: "PENDING_SAFETY" }, select: { id: true } },
      },
      orderBy: { updatedAt: "desc" },
    }),
    prisma.area.findMany({ where: { isActive: true }, orderBy: { name: "asc" } }),
    prisma.user.findMany({
      where: { role: "MANAGER", isActive: true },
      select: { id: true, name: true },
      orderBy: { name: "asc" },
    }),
  ]);

  return (
    <AppShell user={guard.user}>
      <SafetyDashboardClient
        areas={areas.map((a) => a.name)}
        managers={managers}
        permits={permits.map((p) => ({
          id: p.id,
          permitNo: p.permitNo,
          status: p.status,
          areaOfWork: p.areaOfWork,
          validFrom: p.validFrom.toISOString(),
          validTo: p.validTo.toISOString(),
          submittedAt: p.submittedAt?.toISOString() ?? null,
          workTypes: parseWorkTypes(p.workTypes),
          createdBy: p.createdBy,
          assignedManager: p.assignedManager,
          extensionPendingSafety:
            p.status === "EXTENSION_PENDING" && p.extensions.length > 0,
        }))}
      />
    </AppShell>
  );
}
