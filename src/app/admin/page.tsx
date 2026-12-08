import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { AdminConsole } from "@/components/AdminConsole";

export const dynamic = "force-dynamic";

export default async function AdminPage() {
  const guard = await requirePageUser(["ADMIN"], { currentPath: "/admin" });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const [users, areas, permits] = await Promise.all([
    prisma.user.findMany({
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
        manager: { select: { id: true, name: true } },
      },
      orderBy: [{ role: "asc" }, { name: "asc" }],
    }),
    prisma.area.findMany({ orderBy: { name: "asc" } }),
    prisma.permit.findMany({
      include: {
        createdBy: { select: { name: true } },
        assignedManager: { select: { id: true, name: true } },
      },
      orderBy: { updatedAt: "desc" },
      take: 100,
    }),
  ]);

  return (
    <AppShell user={guard.user}>
      <AdminConsole
        currentUserId={guard.user.id}
        initialUsers={users.map((u) => ({
          ...u,
          role: u.role as "WORKER" | "MANAGER" | "SAFETY" | "ADMIN",
        }))}
        initialAreas={areas}
        initialPermits={permits.map((p) => ({
          id: p.id,
          permitNo: p.permitNo,
          status: p.status,
          areaOfWork: p.areaOfWork,
          createdBy: p.createdBy,
          assignedManager: p.assignedManager,
          validFrom: p.validFrom.toISOString(),
          validTo: p.validTo.toISOString(),
        }))}
      />
    </AppShell>
  );
}
