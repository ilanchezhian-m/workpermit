"use client";

import { useState } from "react";
import Link from "next/link";
import { StatusBadge } from "./StatusBadge";
import { formatIST, formatWaitingDuration } from "@/lib/timezone";
import { AlertCircle, CheckCircle2, XCircle } from "lucide-react";

interface ManagerPermitItem {
  id: string;
  permitNo: string;
  status: string;
  areaOfWork: string;
  validFrom: string;
  validTo: string;
  submittedAt: string | null;
  workTypes: string[];
  createdBy: { name: string };
  extensionPendingManager: boolean;
}

export function ManagerDashboardClient({ permits }: { permits: ManagerPermitItem[] }) {
  const [tab, setTab] = useState<"PENDING" | "APPROVED" | "REJECTED">("PENDING");

  const pendingList = permits.filter(
    (p) => p.status === "PENDING_MANAGER" || p.extensionPendingManager
  );
  const approvedList = permits.filter((p) =>
    ["PENDING_SAFETY", "PENDING_HR", "APPROVED", "CLOSED", "EXPIRED"].includes(p.status)
  );
  const rejectedList = permits.filter((p) =>
    ["REJECTED", "SENT_BACK", "CANCELLED"].includes(p.status)
  );

  const activeList =
    tab === "PENDING" ? pendingList : tab === "APPROVED" ? approvedList : rejectedList;

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h1 className="text-xl font-bold text-slate-900">Manager Permit Dashboard</h1>
        <p className="text-sm text-slate-600">
          Review and digitally sign permits assigned to you.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("PENDING")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold transition ${
              tab === "PENDING"
                ? "border-amber-500 bg-amber-50 text-amber-950 ring-2 ring-amber-200"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <AlertCircle className="h-4 w-4 text-amber-600" />
            Pending my approval
            <span className="rounded-full bg-amber-600 px-2 py-0.5 text-xs font-bold text-white">
              {pendingList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab("APPROVED")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold transition ${
              tab === "APPROVED"
                ? "border-emerald-600 bg-emerald-50 text-emerald-950"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Approved by me ({approvedList.length})
          </button>

          <button
            type="button"
            onClick={() => setTab("REJECTED")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold transition ${
              tab === "REJECTED"
                ? "border-red-500 bg-red-50 text-red-950"
                : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
            }`}
          >
            <XCircle className="h-4 w-4 text-red-600" />
            Rejected / Sent back / Cancelled ({rejectedList.length})
          </button>
        </div>
      </div>

      {activeList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No permits in this category.
        </div>
      ) : (
        <div className="space-y-3">
          {activeList.map((p) => (
            <div
              key={p.id}
              className={`rounded-xl border bg-white p-4 shadow-sm ${
                tab === "PENDING" ? "border-amber-300 bg-amber-50/20" : "border-slate-200"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold text-slate-900">
                      {p.permitNo}
                    </span>
                    <StatusBadge status={p.status} />
                    {p.submittedAt && tab === "PENDING" && (
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                        Waiting {formatWaitingDuration(p.submittedAt)}
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-700">
                    {p.areaOfWork} • {p.workTypes.join(", ")}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Worker: {p.createdBy.name} | Valid: {formatIST(p.validFrom)} →{" "}
                    {formatIST(p.validTo)}
                  </div>
                </div>

                <Link
                  href={`/permits/${p.id}`}
                  className="inline-flex min-h-[42px] items-center rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  {tab === "PENDING" ? "Review & Act" : "View Permit"}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
