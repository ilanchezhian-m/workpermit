import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { SafetyDashboardClient } from "@/components/SafetyDashboardClient";
import { parseWorkTypes } from "@/lib/permit-service";
import { PERMIT_CONFIG } from "@/lib/permit-config";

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
        cancellationAcks: {
          include: { user: { select: { id: true, name: true } } },
          orderBy: { createdAt: "asc" },
        },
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
        ackReminderMinutes={PERMIT_CONFIG.cancellationAckReminderMinutes}
        permits={permits.map((p) => ({
          id: p.id,
          permitNo: p.permitNo,
          status: p.status,
          areaOfWork: p.areaOfWork,
          validFrom: p.validFrom.toISOString(),
          validTo: p.validTo.toISOString(),
          submittedAt: p.submittedAt?.toISOString() ?? null,
          cancelledAt: p.cancelledAt?.toISOString() ?? null,
          cancellationReason: p.cancellationReason ?? null,
          workTypes: parseWorkTypes(p.workTypes),
          createdBy: p.createdBy,
          assignedManager: p.assignedManager,
          extensionPendingSafety:
            p.status === "EXTENSION_PENDING" && p.extensions.length > 0,
          cancellationAcks: p.cancellationAcks.map((a) => ({
            id: a.id,
            recipientRole: a.recipientRole,
            status: a.status,
            acknowledgedAt: a.acknowledgedAt?.toISOString() ?? null,
            userName: a.user.name,
          })),
        }))}
      />
    </AppShell>
  );
}
