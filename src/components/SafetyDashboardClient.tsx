"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "./StatusBadge";
import { formatIST, formatWaitingDuration } from "@/lib/timezone";
import { WORK_TYPES } from "@/lib/permit-config";
import { Search, ShieldCheck, Clock, Flame } from "lucide-react";

interface SafetyPermitItem {
  id: string;
  permitNo: string;
  status: string;
  areaOfWork: string;
  validFrom: string;
  validTo: string;
  submittedAt: string | null;
  workTypes: string[];
  createdBy: { name: string };
  assignedManager: { id: string; name: string };
  extensionPendingSafety: boolean;
}

export function SafetyDashboardClient({
  permits,
  areas,
  managers,
}: {
  permits: SafetyPermitItem[];
  areas: string[];
  managers: Array<{ id: string; name: string }>;
}) {
  const [tab, setTab] = useState<"READY" | "AWAITING_MANAGER" | "ACTIVE" | "ALL">("READY");
  const [q, setQ] = useState("");
  const [areaFilter, setAreaFilter] = useState("");
  const [workTypeFilter, setWorkTypeFilter] = useState("");
  const [managerFilter, setManagerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");

  const readyList = permits.filter(
    (p) => p.status === "PENDING_SAFETY" || p.extensionPendingSafety
  );
  const awaitingManagerList = permits.filter((p) => p.status === "PENDING_MANAGER");
  const activeList = permits.filter((p) => p.status === "APPROVED");

  const filteredList = useMemo(() => {
    const base =
      tab === "READY"
        ? readyList
        : tab === "AWAITING_MANAGER"
        ? awaitingManagerList
        : tab === "ACTIVE"
        ? activeList
        : permits;

    return base.filter((p) => {
      if (q) {
        const needle = q.toLowerCase();
        const match =
          p.permitNo.toLowerCase().includes(needle) ||
          p.areaOfWork.toLowerCase().includes(needle) ||
          p.createdBy.name.toLowerCase().includes(needle) ||
          p.assignedManager.name.toLowerCase().includes(needle);
        if (!match) return false;
      }
      if (areaFilter && p.areaOfWork !== areaFilter) return false;
      if (workTypeFilter && !p.workTypes.includes(workTypeFilter)) return false;
      if (managerFilter && p.assignedManager.id !== managerFilter) return false;
      if (statusFilter && p.status !== statusFilter) return false;
      if (dateFilter && !p.validFrom.slice(0, 10).includes(dateFilter)) return false;
      return true;
    });
  }, [
    tab,
    readyList,
    awaitingManagerList,
    activeList,
    permits,
    q,
    areaFilter,
    workTypeFilter,
    managerFilter,
    statusFilter,
    dateFilter,
  ]);

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h1 className="text-xl font-bold text-slate-900">Safety (ESH) Permit Dashboard</h1>
        <p className="text-sm text-slate-600">
          Monitor incoming permits, grant final ESH approval after manager sign-off, and track active permits.
        </p>

        <div className="mt-4 flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setTab("READY")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold ${
              tab === "READY"
                ? "border-blue-600 bg-blue-50 text-blue-950 ring-2 ring-blue-200"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <ShieldCheck className="h-4 w-4 text-blue-600" />
            Ready for my approval
            <span className="rounded-full bg-blue-700 px-2 py-0.5 text-xs text-white">
              {readyList.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => setTab("AWAITING_MANAGER")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold ${
              tab === "AWAITING_MANAGER"
                ? "border-amber-500 bg-amber-50 text-amber-950"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <Clock className="h-4 w-4 text-amber-600" />
            Awaiting manager (Read-Only) ({awaitingManagerList.length})
          </button>

          <button
            type="button"
            onClick={() => setTab("ACTIVE")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold ${
              tab === "ACTIVE"
                ? "border-emerald-600 bg-emerald-50 text-emerald-950"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <Flame className="h-4 w-4 text-emerald-600" />
            Active permits now ({activeList.length})
          </button>

          <button
            type="button"
            onClick={() => setTab("ALL")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold ${
              tab === "ALL"
                ? "border-slate-900 bg-slate-900 text-white"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            All Permits ({permits.length})
          </button>
        </div>

        {/* Search & Filters */}
        <div className="mt-4 grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-3 h-4 w-4 text-slate-400" />
            <input
              type="text"
              placeholder="Search permit no, worker, area..."
              value={q}
              onChange={(e) => setQ(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
            />
          </div>
          <select
            value={areaFilter}
            onChange={(e) => setAreaFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="">All Areas</option>
            {areas.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <select
            value={workTypeFilter}
            onChange={(e) => setWorkTypeFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="">All Work Types</option>
            {WORK_TYPES.map((w) => (
              <option key={w.key} value={w.key}>
                {w.label}
              </option>
            ))}
          </select>
          <select
            value={managerFilter}
            onChange={(e) => setManagerFilter(e.target.value)}
            className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-2.5 text-xs"
          >
            <option value="">All Managers</option>
            {managers.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <div className="flex gap-2">
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 px-2 text-xs"
            />
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-2 text-xs"
            >
              <option value="">Any Status</option>
              <option value="PENDING_MANAGER">Pending Manager</option>
              <option value="PENDING_SAFETY">Pending Safety</option>
              <option value="APPROVED">Approved</option>
              <option value="CLOSED">Closed</option>
              <option value="REJECTED">Rejected</option>
              <option value="EXPIRED">Expired</option>
            </select>
          </div>
        </div>
      </div>

      {filteredList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-slate-300 bg-white p-10 text-center text-sm text-slate-500">
          No matching permits found.
        </div>
      ) : (
        <div className="space-y-3">
          {filteredList.map((p) => (
            <div
              key={p.id}
              className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono text-base font-bold text-slate-900">
                      {p.permitNo}
                    </span>
                    <StatusBadge status={p.status} />
                    {p.status === "PENDING_MANAGER" && (
                      <span className="rounded bg-amber-100 px-2 py-0.5 text-xs font-semibold text-amber-900">
                        Waiting on {p.assignedManager.name} (
                        {formatWaitingDuration(p.submittedAt)})
                      </span>
                    )}
                  </div>
                  <div className="mt-1 text-sm font-semibold text-slate-700">
                    {p.areaOfWork} • {p.workTypes.join(", ")}
                  </div>
                  <div className="mt-1 text-xs text-slate-500">
                    Worker: {p.createdBy.name} | Manager: {p.assignedManager.name} | Valid:{" "}
                    {formatIST(p.validFrom)} → {formatIST(p.validTo)}
                  </div>
                </div>

                <Link
                  href={`/permits/${p.id}`}
                  className="inline-flex min-h-[42px] items-center rounded-lg bg-slate-900 px-4 py-2 text-xs font-bold text-white hover:bg-slate-800"
                >
                  {tab === "READY"
                    ? "Review & Approve"
                    : tab === "AWAITING_MANAGER"
                    ? "View (Read-Only)"
                    : "Open Permit"}
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
