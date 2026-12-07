import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { canAccessPermit } from "@/lib/auth";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { PermitDetailClient } from "@/components/PermitDetailClient";
import { parseFormData, parseWorkTypes } from "@/lib/permit-service";

export const dynamic = "force-dynamic";

export default async function PermitDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const guard = await requirePageUser(undefined, {
    currentPath: `/permits/${id}`,
  });

  const permit = await prisma.permit.findUnique({
    where: { id },
    include: {
      createdBy: { select: { id: true, name: true, email: true, mobile: true } },
      assignedManager: { select: { id: true, name: true, email: true, mobile: true } },
      cancelledBy: { select: { id: true, name: true, role: true } },
      persons: true,
      approvals: {
        include: { user: { select: { id: true, name: true, role: true } } },
        orderBy: { signedAt: "asc" },
      },
      cancellationAcks: {
        include: { user: { select: { id: true, name: true, email: true, role: true } } },
        orderBy: { createdAt: "asc" },
      },
      versions: {
        select: { id: true, version: true, createdAt: true },
        orderBy: { version: "desc" },
      },
      extensions: {
        include: { requestedBy: { select: { id: true, name: true } } },
        orderBy: { createdAt: "desc" },
      },
    },
  });

  if (!permit) {
    notFound();
  }

  if (!canAccessPermit(guard.user, permit)) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied
          role={guard.user.role}
          message="Access denied. This permit is not assigned to you."
        />
      </AppShell>
    );
  }

  const managersList =
    guard.user.role === "ADMIN"
      ? await prisma.user.findMany({
          where: { role: "MANAGER", isActive: true },
          select: { id: true, name: true },
          orderBy: { name: "asc" },
        })
      : [];

  return (
    <AppShell user={guard.user}>
      <PermitDetailClient
        currentUser={guard.user}
        managersList={managersList}
        permit={{
          id: permit.id,
          permitNo: permit.permitNo,
          status: permit.status,
          areaOfWork: permit.areaOfWork,
          validFrom: permit.validFrom.toISOString(),
          validTo: permit.validTo.toISOString(),
          submittedAt: permit.submittedAt?.toISOString() ?? null,
          managerApprovedAt: permit.managerApprovedAt?.toISOString() ?? null,
          safetyApprovedAt: permit.safetyApprovedAt?.toISOString() ?? null,
          closedAt: permit.closedAt?.toISOString() ?? null,
          expiredAt: permit.expiredAt?.toISOString() ?? null,
          cancelledAt: permit.cancelledAt?.toISOString() ?? null,
          cancelledBy: permit.cancelledBy ?? null,
          cancellationReason: permit.cancellationReason ?? null,
          cancellationCategory: permit.cancellationCategory ?? null,
          version: permit.version,
          lastActionComment: permit.lastActionComment,
          workTypes: parseWorkTypes(permit.workTypes),
          formData: parseFormData(permit.formData),
          createdBy: permit.createdBy,
          assignedManager: permit.assignedManager,
          persons: permit.persons,
          approvals: permit.approvals.map((a) => ({
            id: a.id,
            stage: a.stage,
            action: a.action,
            comment: a.comment,
            signedAt: a.signedAt.toISOString(),
            ip: a.ip,
            user: a.user,
          })),
          cancellationAcks: permit.cancellationAcks.map((ack) => ({
            id: ack.id,
            userId: ack.userId,
            recipientRole: ack.recipientRole,
            status: ack.status,
            acknowledgedAt: ack.acknowledgedAt?.toISOString() ?? null,
            ackIp: ack.ackIp ?? null,
            ackDevice: ack.ackDevice ?? null,
            user: ack.user,
          })),
          versions: permit.versions.map((v) => ({
            id: v.id,
            version: v.version,
            createdAt: v.createdAt.toISOString(),
          })),
          extensions: permit.extensions.map((e) => ({
            id: e.id,
            previousValidTo: e.previousValidTo.toISOString(),
            newValidTo: e.newValidTo.toISOString(),
            reason: e.reason,
            status: e.status,
            mandoSupervisorName: e.mandoSupervisorName,
            supervisorMobile: e.supervisorMobile,
            createdAt: e.createdAt.toISOString(),
            requestedBy: e.requestedBy,
          })),
        }}
      />
    </AppShell>
  );
}
