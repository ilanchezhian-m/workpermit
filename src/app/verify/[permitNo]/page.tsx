import { prisma } from "@/lib/prisma";
import { formatIST } from "@/lib/timezone";
import { StatusBadge } from "@/components/StatusBadge";
import { ShieldCheck, AlertTriangle } from "lucide-react";

export const dynamic = "force-dynamic";

export default async function PublicVerifyPermitPage({
  params,
}: {
  params: Promise<{ permitNo: string }>;
}) {
  const { permitNo } = await params;
  const decoded = decodeURIComponent(permitNo);

  const permit = await prisma.permit.findUnique({
    where: { permitNo: decoded },
    select: {
      permitNo: true,
      status: true,
      areaOfWork: true,
      validFrom: true,
      validTo: true,
      approvals: {
        where: { action: "APPROVE" },
        select: {
          stage: true,
          signedAt: true,
          user: { select: { name: true } },
        },
        orderBy: { signedAt: "asc" },
      },
    },
  });

  if (!permit) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4">
        <div className="w-full max-w-md rounded-2xl border border-red-200 bg-white p-6 text-center shadow-sm">
          <AlertTriangle className="mx-auto mb-3 h-10 w-10 text-red-600" />
          <h1 className="text-xl font-bold text-slate-900">Permit Not Found</h1>
          <p className="mt-2 text-sm text-slate-600">
            No Safe Work Permit matches <span className="font-mono font-semibold">{decoded}</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 px-4 py-8">
      <div className="w-full max-w-lg rounded-2xl border border-slate-200 bg-white p-6 shadow-md">
        <div className="flex items-center justify-between border-b border-slate-200 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-slate-900 text-white">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                HL Mando • Anand
              </div>
              <div className="text-base font-bold text-slate-900">
                Permit Verification
              </div>
            </div>
          </div>
          <StatusBadge status={permit.status} />
        </div>

        <dl className="mt-5 space-y-3 text-sm">
          <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
            <dt className="font-semibold text-slate-500">Permit Number</dt>
            <dd className="font-mono font-bold text-slate-900">{permit.permitNo}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
            <dt className="font-semibold text-slate-500">Area of Work</dt>
            <dd className="text-right font-semibold text-slate-900">{permit.areaOfWork}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
            <dt className="font-semibold text-slate-500">Valid From</dt>
            <dd className="text-right text-slate-900">{formatIST(permit.validFrom)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-b border-slate-100 pb-2">
            <dt className="font-semibold text-slate-500">Valid To</dt>
            <dd className="text-right text-slate-900">{formatIST(permit.validTo)}</dd>
          </div>
        </dl>

        <div className="mt-5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
            Approved By
          </h2>
          {permit.approvals.length === 0 ? (
            <p className="mt-2 text-sm text-slate-500">No approvals recorded yet.</p>
          ) : (
            <ul className="mt-2 space-y-2">
              {permit.approvals.map((ap, idx) => (
                <li
                  key={idx}
                  className="flex items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-900">{ap.user.name}</span>
                    <span className="ml-2 rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold text-slate-700">
                      {ap.stage}
                    </span>
                  </div>
                  <span className="text-slate-600">{formatIST(ap.signedAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
