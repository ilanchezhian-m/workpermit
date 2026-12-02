import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { PermitWizardForm } from "@/components/PermitWizardForm";

export const dynamic = "force-dynamic";

export default async function NewPermitPage() {
  const guard = await requirePageUser(["WORKER"], { currentPath: "/worker/new" });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const areas = await prisma.area.findMany({
    where: { isActive: true },
    orderBy: { name: "asc" },
  });

  const managerWhere = guard.user.managerId
    ? { id: guard.user.managerId, role: "MANAGER", isActive: true }
    : { role: "MANAGER", isActive: true };

  const managers = await prisma.user.findMany({
    where: managerWhere,
    select: { id: true, name: true, email: true, mobile: true },
    orderBy: { name: "asc" },
  });

  return (
    <AppShell user={guard.user}>
      <PermitWizardForm
        areas={areas}
        managers={managers}
        defaultManagerId={guard.user.managerId || managers[0]?.id || ""}
        workerName={guard.user.name}
      />
    </AppShell>
  );
}
