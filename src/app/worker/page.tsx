import Link from "next/link";
import { prisma } from "@/lib/prisma";
import { requirePageUser } from "@/lib/server-guards";
import { AppShell } from "@/components/AppShell";
import { AccessDenied } from "@/components/AccessDenied";
import { PermitProgressLine, StatusBadge } from "@/components/StatusBadge";
import { formatIST } from "@/lib/timezone";
import { parseWorkTypes } from "@/lib/permit-service";
import { PlusCircle, FileText, Edit3 } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function WorkerDashboardPage() {
  const guard = await requirePageUser(["WORKER"], { currentPath: "/worker" });
  if (guard.forbidden) {
    return (
      <AppShell user={guard.user}>
        <AccessDenied role={guard.user.role} />
      </AppShell>
    );
  }

  const permits = await prisma.permit.findMany({
    where: { createdById: guard.user.id },
    include: {
      assignedManager: { select: { name: true } },
    },
    orderBy: { updatedAt: "desc" },
  });

  return (
    <AppShell user={guard.user}>
      <div className="space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
          <div>
            <h1 className="text-xl font-bold text-slate-900">My Safe Work Permits</h1>
            <p className="text-sm text-slate-600">
              Create permits, track approvals, extend active permits, and complete close-out.
            </p>
          </div>
          <Link
            href="/worker/new"
            className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-blue-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm hover:bg-blue-800"
          >
            <PlusCircle className="h-5 w-5" /> New Permit
          </Link>
        </div>

        {permits.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center">
            <FileText className="mx-auto mb-3 h-10 w-10 text-slate-400" />
            <h2 className="text-base font-bold text-slate-800">No permits yet</h2>
            <p className="mt-1 text-sm text-slate-500">
              Tap &ldquo;New Permit&rdquo; to create your first Safe Work Permit.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {permits.map((p) => {
              const workTypes = parseWorkTypes(p.workTypes);
              const canEdit = p.status === "DRAFT" || p.status === "SENT_BACK";
              return (
                <div
                  key={p.id}
                  className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition hover:border-slate-300"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-base font-bold text-slate-900">
                          {p.permitNo}
                        </span>
                        <StatusBadge status={p.status} />
                      </div>
                      <div className="mt-1 text-sm font-semibold text-slate-700">
                        {p.areaOfWork} • {workTypes.join(", ") || "No work types"}
                      </div>
                      <div className="mt-1 text-xs text-slate-500">
                        Manager: {p.assignedManager.name} | Validity: {formatIST(p.validFrom)} →{" "}
                        {formatIST(p.validTo)}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {canEdit && (
                        <Link
                          href={`/worker/permits/${p.id}/edit`}
                          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-3.5 py-1.5 text-xs font-bold text-amber-900 hover:bg-amber-100"
                        >
                          <Edit3 className="h-3.5 w-3.5" /> Edit
                        </Link>
                      )}
                      <Link
                        href={`/permits/${p.id}`}
                        className="inline-flex min-h-[40px] items-center rounded-lg bg-slate-900 px-4 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        Open Permit
                      </Link>
                    </div>
                  </div>

                  {p.lastActionComment && (
                    <div className="mt-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-900">
                      <strong>Reviewer Note:</strong> {p.lastActionComment}
                    </div>
                  )}

                  <PermitProgressLine
                    status={p.status}
                    submittedAt={p.submittedAt}
                    managerApprovedAt={p.managerApprovedAt}
                    safetyApprovedAt={p.safetyApprovedAt}
                    closedAt={p.closedAt}
                  />
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
