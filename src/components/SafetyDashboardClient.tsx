"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { StatusBadge } from "./StatusBadge";
import { formatIST, formatWaitingDuration } from "@/lib/timezone";
import { WORK_TYPES } from "@/lib/permit-config";
import {
  Search,
  ShieldCheck,
  Clock,
  Flame,
  OctagonAlert,
  BellRing,
  CheckCircle2,
} from "lucide-react";

interface SafetyPermitItem {
  id: string;
  permitNo: string;
  status: string;
  areaOfWork: string;
  validFrom: string;
  validTo: string;
  submittedAt: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  workTypes: string[];
  createdBy: { name: string };
  assignedManager: { id: string; name: string };
  extensionPendingSafety: boolean;
  cancellationAcks: Array<{
    id: string;
    recipientRole: string;
    status: string;
    acknowledgedAt: string | null;
    userName: string;
  }>;
}

export function SafetyDashboardClient({
  permits,
  areas,
  managers,
  ackReminderMinutes,
}: {
  permits: SafetyPermitItem[];
  areas: string[];
  managers: Array<{ id: string; name: string }>;
  ackReminderMinutes: number;
}) {
  const router = useRouter();
  const [tab, setTab] = useState<
    "READY" | "AWAITING_MANAGER" | "ACTIVE" | "CANCELLED" | "ALL"
  >("READY");
  const [q, setQ] = useState("");
  const [areaFilter, setAreaFilter] = useState("");
  const [workTypeFilter, setWorkTypeFilter] = useState("");
  const [managerFilter, setManagerFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");
  const [dateFilter, setDateFilter] = useState("");
  const [remindingId, setRemindingId] = useState<string | null>(null);
  const [reminderNotice, setReminderNotice] = useState("");

  const readyList = permits.filter(
    (p) => p.status === "PENDING_SAFETY" || p.extensionPendingSafety
  );
  const awaitingManagerList = permits.filter((p) => p.status === "PENDING_MANAGER");
  const activeList = permits.filter((p) => p.status === "APPROVED");
  const cancelledList = permits.filter((p) => p.status === "CANCELLED");

  const awaitingAckCancelled = cancelledList.filter((p) =>
    p.cancellationAcks.some((a) => a.status === "PENDING")
  );

  const nowMs = Date.now();
  const overdueThresholdMs = ackReminderMinutes * 60 * 1000;

  const filteredList = useMemo(() => {
    const base =
      tab === "READY"
        ? readyList
        : tab === "AWAITING_MANAGER"
        ? awaitingManagerList
        : tab === "ACTIVE"
        ? activeList
        : tab === "CANCELLED"
        ? cancelledList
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
    cancelledList,
    permits,
    q,
    areaFilter,
    workTypeFilter,
    managerFilter,
    statusFilter,
    dateFilter,
  ]);

  const handleSendReminder = async (permitId: string, permitNo: string) => {
    setRemindingId(permitId);
    setReminderNotice("");
    try {
      const res = await fetch(`/api/permits/${permitId}/remind-ack`, {
        method: "POST",
      });
      const data = await res.json();
      if (res.ok) {
        setReminderNotice(`Reminder emailed for ${permitNo} (${data.pendingCount} pending).`);
        router.refresh();
      } else {
        setReminderNotice(data.error || "Could not send reminder.");
      }
    } finally {
      setRemindingId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Top Panel: Cancelled permits awaiting acknowledgement */}
      {awaitingAckCancelled.length > 0 && (
        <div className="rounded-xl border-2 border-red-400 bg-red-50/70 p-4 shadow-sm sm:p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-red-900">
              <OctagonAlert className="h-5 w-5 text-red-700" />
              <h2 className="text-base font-bold">
                Cancelled permits awaiting acknowledgement ({awaitingAckCancelled.length})
              </h2>
            </div>
            <span className="text-xs font-semibold text-red-800">
              Highlighted red if unacknowledged &gt; {ackReminderMinutes} min
            </span>
          </div>

          {reminderNotice && (
            <div className="mt-2 flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-900">
              <CheckCircle2 className="h-4 w-4" />
              <span>{reminderNotice}</span>
            </div>
          )}

          <div className="mt-3 space-y-2.5">
            {awaitingAckCancelled.map((p) => {
              const cancelledMs = p.cancelledAt ? new Date(p.cancelledAt).getTime() : nowMs;
              const isOverdue = nowMs - cancelledMs >= overdueThresholdMs;
              const ackedCount = p.cancellationAcks.filter(
                (a) => a.status === "ACKNOWLEDGED"
              ).length;
              const totalCount = p.cancellationAcks.length;
              return (
                <div
                  key={p.id}
                  className={`rounded-xl border p-3.5 ${
                    isOverdue
                      ? "border-red-600 bg-red-100/90"
                      : "border-amber-300 bg-white"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-bold text-slate-900">
                          {p.permitNo}
                        </span>
                        <span className="rounded bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-white">
                          Ack: {ackedCount} / {totalCount}
                        </span>
                        {isOverdue && (
                          <span className="rounded bg-red-700 px-2 py-0.5 text-[11px] font-bold text-white">
                            OVERDUE ({formatWaitingDuration(p.cancelledAt)})
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-700">
                        {p.areaOfWork} • Reason: {p.cancellationReason || "-"}
                      </div>
                      <div className="flex flex-wrap gap-2 pt-0.5 text-[11px]">
                        {p.cancellationAcks.map((ack) => (
                          <span
                            key={ack.id}
                            className={`rounded-full px-2 py-0.5 font-semibold ${
                              ack.status === "ACKNOWLEDGED"
                                ? "bg-emerald-100 text-emerald-800"
                                : "bg-red-200 text-red-900"
                            }`}
                          >
                            {ack.recipientRole}: {ack.userName} ({ack.status})
                          </span>
                        ))}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={remindingId === p.id}
                        onClick={() => handleSendReminder(p.id, p.permitNo)}
                        className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                      >
                        <BellRing className="h-3.5 w-3.5" />
                        {remindingId === p.id ? "Sending..." : "Send reminder now"}
                      </button>
                      <Link
                        href={`/permits/${p.id}`}
                        className="inline-flex min-h-[38px] items-center rounded-lg bg-slate-900 px-3.5 py-1.5 text-xs font-bold text-white hover:bg-slate-800"
                      >
                        Open
                      </Link>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <h1 className="text-xl font-bold text-slate-900">Safety (ESH) Permit Dashboard</h1>
        <p className="text-sm text-slate-600">
          Monitor incoming permits, grant final ESH approval after manager sign-off, cancel unsafe permits, and track acknowledgements.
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
            onClick={() => setTab("CANCELLED")}
            className={`inline-flex min-h-[44px] items-center gap-2 rounded-lg border px-4 py-2 text-sm font-bold ${
              tab === "CANCELLED"
                ? "border-red-600 bg-red-50 text-red-950"
                : "border-slate-200 bg-white text-slate-700"
            }`}
          >
            <OctagonAlert className="h-4 w-4 text-red-600" />
            Cancelled ({cancelledList.length})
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
              <option value="CANCELLED">Cancelled</option>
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
          {filteredList.map((p) => {
            const canCancelQuick = [
              "PENDING_MANAGER",
              "PENDING_SAFETY",
              "PENDING_HR",
              "APPROVED",
              "EXTENSION_PENDING",
            ].includes(p.status);
            return (
              <div
                key={p.id}
                className={`rounded-xl border bg-white p-4 shadow-sm ${
                  p.status === "CANCELLED" ? "border-red-300 bg-red-50/30" : "border-slate-200"
                }`}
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
                      {p.status === "CANCELLED" && p.cancellationAcks.length > 0 && (
                        <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-800">
                          Ack:{" "}
                          {
                            p.cancellationAcks.filter((a) => a.status === "ACKNOWLEDGED")
                              .length
                          }
                          /{p.cancellationAcks.length}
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

                  <div className="flex flex-wrap gap-2">
                    <Link
                      href={`/permits/${p.id}`}
                      className={`inline-flex min-h-[42px] items-center rounded-lg px-4 py-2 text-xs font-bold text-white ${
                        canCancelQuick
                          ? "bg-slate-900 hover:bg-slate-800"
                          : "bg-slate-800 hover:bg-slate-700"
                      }`}
                    >
                      {tab === "READY"
                        ? "Review & Approve"
                        : tab === "AWAITING_MANAGER"
                        ? "View / Cancel"
                        : "Open Permit"}
                    </Link>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
