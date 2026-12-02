import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { PermitWizardForm } from "@/components/PermitWizardForm";
import { parseFormData, parseWorkTypes } from "@/lib/permit-service";
import { toISTDateTimeLocalValue } from "@/lib/timezone";

export const dynamic = "force-dynamic";

export default async function EditPermitPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const guard = await requirePageUser(["WORKER"], {
    currentPath: `/worker/permits/${id}/edit`,
  });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const permit = await prisma.permit.findUnique({
    where: { id },
    include: { persons: true },
  });
  if (!permit) notFound();

  if (permit.createdById !== guard.user.id) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} message="You can only edit your own permits." />
      </AppShell>
    );
  }

  if (permit.status !== "DRAFT" && permit.status !== "SENT_BACK") {
    return (
      <AppShell user={guard.user}>
        <AccessDenied
          role={guard.user.role}
          message={`Permit ${permit.permitNo} is in ${permit.status} status and cannot be edited.`}
        />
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
        initial={{
          id: permit.id,
          permitNo: permit.permitNo,
          assignedManagerId: permit.assignedManagerId,
          areaOfWork: permit.areaOfWork,
          validFrom: toISTDateTimeLocalValue(permit.validFrom),
          validTo: toISTDateTimeLocalValue(permit.validTo),
          workTypes: parseWorkTypes(permit.workTypes),
          formData: parseFormData(permit.formData),
          persons: permit.persons.map((p) => ({
            name: p.name,
            age: p.age,
            signature: p.signature,
          })),
        }}
      />
    </AppShell>
  );
}
