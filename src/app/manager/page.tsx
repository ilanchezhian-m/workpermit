import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { ManagerDashboardClient } from "@/components/ManagerDashboardClient";
import { parseWorkTypes } from "@/lib/permit-service";

export const dynamic = "force-dynamic";

export default async function ManagerDashboardPage() {
  const guard = await requirePageUser(["MANAGER"], { currentPath: "/manager" });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const permits = await prisma.permit.findMany({
    where: { assignedManagerId: guard.user.id },
    include: {
      createdBy: { select: { name: true } },
      extensions: { where: { status: "PENDING_MANAGER" }, select: { id: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <AppShell user={guard.user}>
      <ManagerDashboardClient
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
          extensionPendingManager:
            p.status === "EXTENSION_PENDING" && p.extensions.length > 0,
        }))}
      />
    </AppShell>
  );
}
