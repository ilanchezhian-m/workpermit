"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  CANCELLATION_CATEGORIES,
  WORK_TYPES,
  PERMIT_CONFIG,
} from "@/lib/permit-config";
import type { PermitFormData, UserRole } from "@/lib/validation";
import { formatIST, toISTDateTimeLocalValue } from "@/lib/timezone";
import { PermitProgressLine, StatusBadge } from "./StatusBadge";
import { SignaturePad } from "./SignaturePad";
import {
  FileDown,
  QrCode,
  CheckCircle2,
  XCircle,
  RotateCcw,
  Clock,
  Lock,
  AlertCircle,
  Edit3,
  RefreshCw,
  OctagonAlert,
  BellRing,
} from "lucide-react";

interface CancellationAckItem {
  id: string;
  userId: string;
  recipientRole: string;
  status: string;
  acknowledgedAt: string | null;
  ackIp: string | null;
  ackDevice: string | null;
  user: { id: string; name: string; email: string; role: string };
}

interface ApprovalItem {
  id: string;
  stage: string;
  action: string;
  comment: string | null;
  signedAt: string;
  ip: string | null;
  user: { id: string; name: string; role: string };
}

interface ExtensionItem {
  id: string;
  previousValidTo: string;
  newValidTo: string;
  reason: string;
  status: string;
  mandoSupervisorName: string | null;
  supervisorMobile: string | null;
  createdAt: string;
  requestedBy: { id: string; name: string };
}

interface PermitDetailProps {
  currentUser: { id: string; name: string; role: UserRole };
  managersList: Array<{ id: string; name: string }>;
  permit: {
    id: string;
    permitNo: string;
    status: string;
    areaOfWork: string;
    validFrom: string;
    validTo: string;
    submittedAt: string | null;
    managerApprovedAt: string | null;
    safetyApprovedAt: string | null;
    closedAt: string | null;
    expiredAt: string | null;
    cancelledAt: string | null;
    cancelledBy: { id: string; name: string; role: string } | null;
    cancellationReason: string | null;
    cancellationCategory: string | null;
    version: number;
    lastActionComment: string | null;
    workTypes: string[];
    formData: PermitFormData;
    createdBy: { id: string; name: string; email: string; mobile: string | null };
    assignedManager: { id: string; name: string; email: string; mobile: string | null };
    persons: Array<{ id: string; name: string; age: number; signature: string }>;
    approvals: ApprovalItem[];
    cancellationAcks: CancellationAckItem[];
    versions: Array<{ id: string; version: number; createdAt: string }>;
    extensions: ExtensionItem[];
  };
}

export function PermitDetailClient({
  currentUser,
  managersList,
  permit,
}: PermitDetailProps) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Decision modal / form state
  const [decisionAction, setDecisionAction] = useState<"APPROVE" | "REJECT" | "SEND_BACK" | null>(null);
  const [comment, setComment] = useState("");
  const [extraSafetyNotes, setExtraSafetyNotes] = useState("");
  const [sigMode, setSigMode] = useState<"password" | "otp">("password");
  const [sigPassword, setSigPassword] = useState("");
  const [sigOtp, setSigOtp] = useState("");
  const [otpSentMsg, setOtpSentMsg] = useState("");
  const [electricalChecklistConfirmed, setElectricalChecklistConfirmed] = useState(false);

  // Closeout state
  const [showCloseout, setShowCloseout] = useState(false);
  const [closeoutReady, setCloseoutReady] = useState(false);
  const [engineerName, setEngineerName] = useState(currentUser.name);
  const [closeoutSig, setCloseoutSig] = useState("");

  // Extension state
  const [showExtend, setShowExtend] = useState(false);
  const [newValidTo, setNewValidTo] = useState(
    toISTDateTimeLocalValue(new Date(new Date(permit.validTo).getTime() + 2 * 3600 * 1000))
  );
  const [extReason, setExtReason] = useState("");
  const [eshConfirmed, setEshConfirmed] = useState(false);
  const [mandoSupName, setMandoSupName] = useState(permit.formData.mandoSupervisorName || "");
  const [supMobile, setSupMobile] = useState(permit.formData.supervisorMobileNo || "");

  // Admin reassign state
  const [newManagerId, setNewManagerId] = useState(permit.assignedManager.id);
  const [reassignReason, setReassignReason] = useState("");

  // Cancel permit modal state (SAFETY / ADMIN)
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelCategory, setCancelCategory] = useState<string>("Unsafe condition found");
  const [cancelSigMode, setCancelSigMode] = useState<"password" | "otp">("password");
  const [cancelPassword, setCancelPassword] = useState("");
  const [cancelOtp, setCancelOtp] = useState("");

  // Cancellation acknowledgement confirm state (listed Worker / Assigned Manager)
  const [showAckConfirm, setShowAckConfirm] = useState(false);
  const [ackChecked, setAckChecked] = useState(false);

  const canCancelPermit =
    (currentUser.role === "SAFETY" || currentUser.role === "ADMIN") &&
    ["PENDING_MANAGER", "PENDING_SAFETY", "PENDING_HR", "APPROVED", "EXTENSION_PENDING"].includes(
      permit.status
    );

  const myCancelAck = permit.cancellationAcks.find((a) => a.userId === currentUser.id);
  const canAcknowledgeCancellation =
    permit.status === "CANCELLED" &&
    Boolean(myCancelAck) &&
    myCancelAck?.status === "PENDING";

  const hasPendingAcks = permit.cancellationAcks.some((a) => a.status === "PENDING");

  const activeExtension = permit.extensions.find(
    (e) => e.status === "PENDING_MANAGER" || e.status === "PENDING_SAFETY"
  );

  const canManagerAct =
    currentUser.role === "MANAGER" &&
    permit.assignedManager.id === currentUser.id &&
    (permit.status === "PENDING_MANAGER" ||
      (permit.status === "EXTENSION_PENDING" && activeExtension?.status === "PENDING_MANAGER"));

  const canSafetyAct =
    currentUser.role === "SAFETY" &&
    (permit.status === "PENDING_SAFETY" ||
      (permit.status === "EXTENSION_PENDING" && activeExtension?.status === "PENDING_SAFETY"));

  const canHrAct = currentUser.role === "ADMIN" && permit.status === "PENDING_HR";

  const canActDecision = canManagerAct || canSafetyAct || canHrAct;
  const canWorkerEdit =
    currentUser.role === "WORKER" &&
    permit.createdBy.id === currentUser.id &&
    (permit.status === "DRAFT" || permit.status === "SENT_BACK");

  const canCloseout =
    (permit.status === "APPROVED" || permit.status === "EXPIRED") &&
    (currentUser.role === "ADMIN" ||
      currentUser.role === "SAFETY" ||
      (currentUser.role === "MANAGER" && permit.assignedManager.id === currentUser.id) ||
      (currentUser.role === "WORKER" && permit.createdBy.id === currentUser.id));

  const canRequestExtend =
    currentUser.role === "WORKER" &&
    permit.createdBy.id === currentUser.id &&
    permit.status === "APPROVED";

  const canSubmitDraft =
    currentUser.role === "WORKER" &&
    permit.createdBy.id === currentUser.id &&
    (permit.status === "DRAFT" || permit.status === "SENT_BACK");

  const handleRequestSignatureOtp = async () => {
    setError("");
    setOtpSentMsg("");
    const res = await fetch("/api/auth/signature-otp", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to send OTP.");
      return;
    }
    setOtpSentMsg(data.message);
  };

  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!decisionAction) return;
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: decisionAction,
          comment,
          password: sigMode === "password" ? sigPassword : undefined,
          otpCode: sigMode === "otp" ? sigOtp : undefined,
          electricalChecklistConfirmed,
          extraSafetyNotes,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Action failed.");
        return;
      }
      setDecisionAction(null);
      setSigPassword("");
      setSigOtp("");
      setComment("");
      setSuccessMsg(`Action ${decisionAction} recorded successfully.`);
      router.refresh();
    } catch {
      setError("Network error while submitting decision.");
    } finally {
      setBusy(false);
    }
  };

  const handleSubmitDraftNow = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/submit`, { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not submit permit.");
        return;
      }
      setSuccessMsg("Permit submitted for manager approval.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  const handleCloseout = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/closeout`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          cancelledAndReady: closeoutReady,
          engineerName,
          signature: closeoutSig,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Close-out failed.");
        return;
      }
      setShowCloseout(false);
      setSuccessMsg("Permit closed out successfully.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  const handleExtension = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/extend`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          newValidTo,
          reason: extReason,
          eshInformedConfirmed: eshConfirmed,
          mandoSupervisorName: mandoSupName,
          supervisorMobile: supMobile,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Extension request failed.");
        return;
      }
      setShowExtend(false);
      setSuccessMsg("Extension request submitted to Manager and Safety.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/reassign`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ newManagerId, reason: reassignReason }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Reassignment failed.");
        return;
      }
      setReassignReason("");
      setSuccessMsg("Permit reassigned to new manager.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  const handleCancelPermitSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          reason: cancelReason,
          category: cancelCategory,
          password: cancelSigMode === "password" ? cancelPassword : undefined,
          otpCode: cancelSigMode === "otp" ? cancelOtp : undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not cancel permit.");
        return;
      }
      setShowCancelModal(false);
      setCancelReason("");
      setCancelPassword("");
      setCancelOtp("");
      setSuccessMsg("Permit cancelled (Safety Stop). Notifications have been sent.");
      router.refresh();
    } catch {
      setError("Network error while cancelling permit.");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmAcknowledge = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/acknowledge`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: ackChecked }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Acknowledgement failed.");
        return;
      }
      setShowAckConfirm(false);
      setSuccessMsg("Stop-work acknowledgement recorded.");
      router.refresh();
    } catch {
      setError("Network error while recording acknowledgement.");
    } finally {
      setBusy(false);
    }
  };

  const handleSendManualReminder = async () => {
    setError("");
    setBusy(true);
    try {
      const res = await fetch(`/api/permits/${permit.id}/remind-ack`, {
        method: "POST",
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to send reminder.");
        return;
      }
      setSuccessMsg("Reminder sent to manager and safety team.");
      router.refresh();
    } catch {
      setError("Network error.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      {/* Top Action Header */}
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-blue-700">
              HL Mando • Contractor: {permit.formData.contractorName || "Anand"}
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-2.5">
              <h1 className="font-mono text-2xl font-bold text-slate-900">
                {permit.permitNo}
              </h1>
              <StatusBadge status={permit.status} />
              <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-600">
                v{permit.version}
              </span>
            </div>
            <p className="mt-1 text-sm text-slate-600">
              Area: <strong className="text-slate-900">{permit.areaOfWork}</strong> • Assigned Manager:{" "}
              <strong className="text-slate-900">{permit.assignedManager.name}</strong>
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            {canWorkerEdit && (
              <Link
                href={`/worker/permits/${permit.id}/edit`}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2 text-xs font-bold text-amber-900 hover:bg-amber-100"
              >
                <Edit3 className="h-4 w-4" /> Edit Form
              </Link>
            )}
            {canSubmitDraft && (
              <button
                type="button"
                disabled={busy}
                onClick={handleSubmitDraftNow}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-emerald-700 px-4 py-2 text-xs font-bold text-white hover:bg-emerald-800"
              >
                Submit Now
              </button>
            )}
            <a
              href={`/api/permits/${permit.id}/pdf`}
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <FileDown className="h-4 w-4" /> Export PDF
            </a>
            <Link
              href={`/verify/${encodeURIComponent(permit.permitNo)}`}
              target="_blank"
              className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <QrCode className="h-4 w-4" /> Public Verify
            </Link>
            {canCancelPermit && (
              <button
                type="button"
                onClick={() => setShowCancelModal(true)}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-lg bg-red-700 px-4 py-2 text-xs font-bold text-white shadow-sm hover:bg-red-800"
              >
                <OctagonAlert className="h-4 w-4" /> Cancel Permit
              </button>
            )}
          </div>
        </div>

        <PermitProgressLine
          status={permit.status}
          submittedAt={permit.submittedAt}
          managerApprovedAt={permit.managerApprovedAt}
          safetyApprovedAt={permit.safetyApprovedAt}
          closedAt={permit.closedAt}
        />

        {permit.lastActionComment && (
          <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-950">
            <strong>Latest Comment / Reason:</strong> {permit.lastActionComment}
          </div>
        )}
      </div>

      {error && (
        <div className="flex items-start gap-2 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-900">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <span>{error}</span>
        </div>
      )}
      {successMsg && (
        <div className="flex items-start gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          <span>{successMsg}</span>
        </div>
      )}

      {/* CANCELLED PERMIT SAFETY STOP BANNER + ACKNOWLEDGEMENT */}
      {permit.status === "CANCELLED" && (
        <div className="space-y-4 rounded-xl border-2 border-red-600 bg-red-50 p-5 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-start gap-3">
              <OctagonAlert className="mt-0.5 h-7 w-7 shrink-0 text-red-700" />
              <div className="space-y-1">
                <div className="text-lg font-extrabold text-red-900">
                  PERMIT CANCELLED — STOP WORK IMMEDIATELY
                </div>
                <p className="text-sm font-semibold text-red-800">
                  Reason: {permit.cancellationReason || "-"}
                </p>
                <div className="text-xs text-red-900">
                  Cancelled by{" "}
                  <strong>{permit.cancelledBy?.name ?? "Safety"}</strong> at{" "}
                  <strong>{formatIST(permit.cancelledAt)}</strong>
                  {permit.cancellationCategory
                    ? ` • Category: ${permit.cancellationCategory}`
                    : ""}
                </div>
                <div className="text-xs text-red-700">
                  This cancellation is final and cannot be reopened. A new permit must be raised to resume work.
                </div>
              </div>
            </div>

            {canAcknowledgeCancellation && (
              <button
                type="button"
                onClick={() => {
                  setAckChecked(false);
                  setShowAckConfirm(true);
                }}
                className="min-h-[52px] rounded-xl bg-red-700 px-6 py-3 text-sm font-extrabold text-white shadow-md hover:bg-red-800"
              >
                Received, work stopped
              </button>
            )}

            {myCancelAck && myCancelAck.status === "ACKNOWLEDGED" && (
              <div className="inline-flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-100 px-4 py-2.5 text-xs font-bold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                Work-stop acknowledged at {formatIST(myCancelAck.acknowledgedAt)}
              </div>
            )}
          </div>

          {showAckConfirm && (
            <form
              onSubmit={handleConfirmAcknowledge}
              className="space-y-3 rounded-xl border border-red-300 bg-white p-4"
            >
              <div className="text-sm font-bold text-slate-900">
                Confirm Stop Work Acknowledgement
              </div>
              <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-red-200 bg-red-50/70 p-3 text-sm font-semibold text-red-950">
                <input
                  type="checkbox"
                  checked={ackChecked}
                  onChange={(e) => setAckChecked(e.target.checked)}
                  className="mt-0.5 h-5 w-5 accent-red-700"
                />
                <span>I confirm all work under this permit has stopped</span>
              </label>
              <div className="flex gap-2">
                <button
                  type="submit"
                  disabled={busy || !ackChecked}
                  className="min-h-[44px] rounded-lg bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-50"
                >
                  {busy ? "Recording..." : "Confirm & Record Acknowledgement"}
                </button>
                <button
                  type="button"
                  onClick={() => setShowAckConfirm(false)}
                  className="min-h-[44px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          {/* Acknowledgements Panel */}
          <div className="rounded-xl border border-red-200 bg-white p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900">
                Acknowledgements ({permit.cancellationAcks.filter((a) => a.status === "ACKNOWLEDGED").length} /{" "}
                {permit.cancellationAcks.length})
              </h3>
              {(currentUser.role === "SAFETY" || currentUser.role === "ADMIN") &&
                hasPendingAcks && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={handleSendManualReminder}
                    className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-amber-700 disabled:opacity-60"
                  >
                    <BellRing className="h-3.5 w-3.5" /> Send reminder now
                  </button>
                )}
            </div>
            <div className="mt-3 divide-y divide-slate-200 text-xs">
              {permit.cancellationAcks.map((ack) => (
                <div
                  key={ack.id}
                  className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                >
                  <div>
                    <span className="font-bold text-slate-900">{ack.user.name}</span>{" "}
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold text-slate-700">
                      {ack.recipientRole}
                    </span>
                    {ack.recipientRole === "WORKER" && (
                      <span className="ml-2 text-[11px] text-slate-500">
                        (Counts for all listed workers on permit)
                      </span>
                    )}
                  </div>
                  <div className="text-right">
                    {ack.status === "ACKNOWLEDGED" ? (
                      <div>
                        <span className="rounded-full bg-emerald-100 px-2.5 py-0.5 font-bold text-emerald-800">
                          Acknowledged
                        </span>
                        <div className="mt-0.5 text-[11px] text-slate-600">
                          {formatIST(ack.acknowledgedAt)}
                          {ack.ackIp ? ` • IP: ${ack.ackIp}` : ""}
                        </div>
                      </div>
                    ) : (
                      <span className="rounded-full bg-red-100 px-2.5 py-0.5 font-bold text-red-800">
                        Pending
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* Cancel Permit Modal (SAFETY / ADMIN) */}
      {showCancelModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4">
          <form
            onSubmit={handleCancelPermitSubmit}
            className="w-full max-w-lg space-y-4 rounded-2xl border-2 border-red-600 bg-white p-5 shadow-2xl"
          >
            <div className="flex items-center gap-2 border-b border-slate-200 pb-3 text-red-800">
              <OctagonAlert className="h-5 w-5" />
              <h3 className="text-base font-bold">
                Cancel Permit {permit.permitNo} (Safety Stop)
              </h3>
            </div>

            <p className="text-xs text-slate-600">
              Cancelling is final and cannot be undone. The worker and assigned manager will be alerted to stop work immediately.
            </p>

            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700">
                Category (Optional)
              </label>
              <select
                value={cancelCategory}
                onChange={(e) => setCancelCategory(e.target.value)}
                className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                {CANCELLATION_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-700">
                Reason for Cancellation (Minimum 10 characters) *
              </label>
              <textarea
                rows={3}
                required
                minLength={10}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Describe the safety issue requiring immediate work stoppage..."
                className="w-full rounded-lg border border-slate-300 p-2.5 text-sm"
              />
            </div>

            <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
              <div className="flex items-center justify-between">
                <span className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                  <Lock className="h-3.5 w-3.5 text-red-700" /> Personal Verification Required
                </span>
                <div className="flex gap-1 rounded bg-slate-200 p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setCancelSigMode("password")}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      cancelSigMode === "password" ? "bg-white" : ""
                    }`}
                  >
                    Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setCancelSigMode("otp")}
                    className={`rounded px-2 py-0.5 font-semibold ${
                      cancelSigMode === "otp" ? "bg-white" : ""
                    }`}
                  >
                    Email OTP
                  </button>
                </div>
              </div>
              {cancelSigMode === "password" ? (
                <input
                  type="password"
                  required
                  value={cancelPassword}
                  onChange={(e) => setCancelPassword(e.target.value)}
                  placeholder="Re-enter your password to confirm cancellation"
                  className="min-h-[42px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                />
              ) : (
                <div className="flex gap-2">
                  <input
                    type="text"
                    required
                    value={cancelOtp}
                    onChange={(e) => setCancelOtp(e.target.value)}
                    placeholder="6-digit OTP"
                    className="min-h-[42px] flex-1 rounded-lg border border-slate-300 bg-white px-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={handleRequestSignatureOtp}
                    className="rounded-lg bg-slate-900 px-3 text-xs font-bold text-white"
                  >
                    Send OTP
                  </button>
                </div>
              )}
              {otpSentMsg && <p className="text-xs text-emerald-700">{otpSentMsg}</p>}
            </div>

            <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
              <button
                type="button"
                onClick={() => setShowCancelModal(false)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
              >
                Back
              </button>
              <button
                type="submit"
                disabled={busy}
                className="min-h-[42px] rounded-lg bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
              >
                {busy ? "Cancelling..." : "Confirm Cancel Permit"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Safety Read-Only Notice while PENDING_MANAGER */}
      {currentUser.role === "SAFETY" && permit.status === "PENDING_MANAGER" && (
        <div className="rounded-xl border border-blue-200 bg-blue-50 p-4 text-sm text-blue-900">
          <strong>Read-Only View:</strong> This permit is currently awaiting approval from{" "}
          <strong>{permit.assignedManager.name}</strong>. Safety (ESH) approval unlocks after the manager approves.
        </div>
      )}

      {/* Manager / Safety / HR Action Bar */}
      {canActDecision && (
        <div className="rounded-xl border-2 border-blue-600 bg-white p-4 shadow-sm sm:p-5">
          <h2 className="text-base font-bold text-slate-900">
            {permit.status === "EXTENSION_PENDING"
              ? "Extension Approval Action Required"
              : "Approval Decision Required"}
          </h2>
          {activeExtension && (
            <div className="mt-2 rounded-lg bg-purple-50 p-3 text-xs text-purple-900">
              <strong>Extension Request:</strong> New Valid To:{" "}
              {formatIST(activeExtension.newValidTo)} • Reason: {activeExtension.reason} •
              ESH Informed: Yes
            </div>
          )}

          {!decisionAction ? (
            <div className="mt-4 flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setDecisionAction("APPROVE")}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-emerald-700 px-5 py-2 text-sm font-bold text-white hover:bg-emerald-800"
              >
                <CheckCircle2 className="h-4 w-4" /> Approve (Digital Signature)
              </button>
              <button
                type="button"
                onClick={() => setDecisionAction("SEND_BACK")}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-amber-600 px-5 py-2 text-sm font-bold text-white hover:bg-amber-700"
              >
                <RotateCcw className="h-4 w-4" /> Send Back for Correction
              </button>
              <button
                type="button"
                onClick={() => setDecisionAction("REJECT")}
                className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-red-700 px-5 py-2 text-sm font-bold text-white hover:bg-red-800"
              >
                <XCircle className="h-4 w-4" /> Reject
              </button>
            </div>
          ) : (
            <form onSubmit={handleDecisionSubmit} className="mt-4 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900">
                  Confirm Action: {decisionAction.replace("_", " ")}
                </span>
                <button
                  type="button"
                  onClick={() => setDecisionAction(null)}
                  className="text-xs font-semibold text-slate-600 hover:underline"
                >
                  Cancel
                </button>
              </div>

              {decisionAction === "APPROVE" &&
                permit.workTypes.includes("ELECTRICAL_WORK") &&
                permit.status !== "EXTENSION_PENDING" && (
                  <label className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-yellow-300 bg-yellow-50 p-3 text-xs font-semibold text-yellow-950">
                    <input
                      type="checkbox"
                      checked={electricalChecklistConfirmed}
                      onChange={(e) => setElectricalChecklistConfirmed(e.target.checked)}
                      className="mt-0.5 h-4 w-4 accent-blue-700"
                    />
                    <span>
                      I confirm the Electrical Work isolation/LOTO/earthing checklist has been verified ({currentUser.role === "SAFETY" ? "ESH Verification" : "Maintenance Engineer / Manager Confirmation"}).
                    </span>
                  </label>
                )}

              {currentUser.role === "SAFETY" && decisionAction === "APPROVE" && (
                <div>
                  <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                    Extra Safety Controls / ESH Comments (Optional)
                  </label>
                  <textarea
                    rows={2}
                    value={extraSafetyNotes}
                    onChange={(e) => setExtraSafetyNotes(e.target.value)}
                    placeholder="Add additional safety controls or instructions..."
                    className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
                  />
                </div>
              )}

              <div>
                <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                  {decisionAction === "APPROVE"
                    ? "Approval Comment (Optional)"
                    : decisionAction === "REJECT"
                    ? "Rejection Reason (Mandatory) *"
                    : "Correction Instructions (Mandatory) *"}
                </label>
                <textarea
                  rows={2}
                  required={decisionAction !== "APPROVE"}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  className="w-full rounded-lg border border-slate-300 bg-white p-2.5 text-sm"
                />
              </div>

              {decisionAction === "APPROVE" && (
                <div className="space-y-3 rounded-lg border border-slate-300 bg-white p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 text-xs font-bold text-slate-800">
                      <Lock className="h-4 w-4 text-blue-700" />
                      Digital Signature Verification
                    </div>
                    <div className="flex gap-1 rounded-md bg-slate-100 p-0.5 text-xs">
                      <button
                        type="button"
                        onClick={() => setSigMode("password")}
                        className={`rounded px-2.5 py-1 font-semibold ${
                          sigMode === "password" ? "bg-white shadow-sm" : "text-slate-600"
                        }`}
                      >
                        Password
                      </button>
                      <button
                        type="button"
                        onClick={() => setSigMode("otp")}
                        className={`rounded px-2.5 py-1 font-semibold ${
                          sigMode === "otp" ? "bg-white shadow-sm" : "text-slate-600"
                        }`}
                      >
                        Email OTP
                      </button>
                    </div>
                  </div>

                  {sigMode === "password" ? (
                    <input
                      type="password"
                      required
                      value={sigPassword}
                      onChange={(e) => setSigPassword(e.target.value)}
                      placeholder="Re-enter your login password to sign"
                      className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  ) : (
                    <div className="space-y-2">
                      <div className="flex gap-2">
                        <input
                          type="text"
                          required
                          value={sigOtp}
                          onChange={(e) => setSigOtp(e.target.value)}
                          placeholder="6-digit OTP"
                          className="min-h-[44px] flex-1 rounded-lg border border-slate-300 px-3 text-sm"
                        />
                        <button
                          type="button"
                          onClick={handleRequestSignatureOtp}
                          className="rounded-lg bg-slate-800 px-3 text-xs font-bold text-white hover:bg-slate-700"
                        >
                          Send OTP
                        </button>
                      </div>
                      {otpSentMsg && <p className="text-xs text-emerald-700">{otpSentMsg}</p>}
                    </div>
                  )}
                </div>
              )}

              <button
                type="submit"
                disabled={busy}
                className="min-h-[46px] rounded-lg bg-slate-900 px-6 py-2 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
              >
                {busy ? "Processing..." : `Confirm ${decisionAction.replace("_", " ")}`}
              </button>
            </form>
          )}
        </div>
      )}

      {/* Worker Extension & Closeout Buttons */}
      {(canRequestExtend || canCloseout) && (
        <div className="flex flex-wrap gap-3">
          {canRequestExtend && (
            <button
              type="button"
              onClick={() => {
                setShowExtend((v) => !v);
                setShowCloseout(false);
              }}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-lg border border-purple-300 bg-purple-50 px-5 py-2 text-sm font-bold text-purple-900 hover:bg-purple-100"
            >
              <Clock className="h-4 w-4" /> Request Validity Extension
            </button>
          )}
          {canCloseout && (
            <button
              type="button"
              onClick={() => {
                setShowCloseout((v) => !v);
                setShowExtend(false);
              }}
              className="inline-flex min-h-[46px] items-center gap-2 rounded-lg bg-teal-700 px-5 py-2 text-sm font-bold text-white hover:bg-teal-800"
            >
              <CheckCircle2 className="h-4 w-4" /> After Work Completion (Close Permit)
            </button>
          )}
        </div>
      )}

      {/* Extension Form */}
      {showExtend && (
        <form
          onSubmit={handleExtension}
          className="space-y-4 rounded-xl border border-purple-200 bg-white p-5 shadow-sm"
        >
          <h3 className="text-base font-bold text-slate-900">Permit Extension Request</h3>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                New Validity End Time (IST) *
              </label>
              <input
                type="datetime-local"
                required
                value={newValidTo}
                onChange={(e) => setNewValidTo(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                Mando Supervisor Name *
              </label>
              <input
                type="text"
                required
                value={mandoSupName}
                onChange={(e) => setMandoSupName(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                Supervisor Mobile *
              </label>
              <input
                type="text"
                required
                value={supMobile}
                onChange={(e) => setSupMobile(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
                Reason for Extension *
              </label>
              <input
                type="text"
                required
                value={extReason}
                onChange={(e) => setExtReason(e.target.value)}
                className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
              />
            </div>
          </div>
          <label className="flex items-center gap-2.5 text-sm font-semibold text-slate-800">
            <input
              type="checkbox"
              checked={eshConfirmed}
              onChange={(e) => setEshConfirmed(e.target.checked)}
              className="h-4 w-4 accent-purple-700"
            />
            <span>Extension process satisfactory informed to and confirmed by ESH *</span>
          </label>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[44px] rounded-lg bg-purple-700 px-5 text-sm font-bold text-white hover:bg-purple-800"
          >
            Submit Extension Request
          </button>
        </form>
      )}

      {/* Close-out Form */}
      {showCloseout && (
        <form
          onSubmit={handleCloseout}
          className="space-y-4 rounded-xl border border-teal-200 bg-white p-5 shadow-sm"
        >
          <h3 className="text-base font-bold text-slate-900">K. After Work Completion</h3>
          <label className="flex items-start gap-2.5 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm font-semibold text-teal-950">
            <input
              type="checkbox"
              checked={closeoutReady}
              onChange={(e) => setCloseoutReady(e.target.checked)}
              className="mt-0.5 h-4 w-4 accent-teal-700"
            />
            <span>
              I declare that permit is cancelled and equipment / system / process is ready for use or for recommissioning.
            </span>
          </label>
          <div>
            <label className="mb-1 block text-xs font-bold uppercase text-slate-600">
              Maintenance / TSG Engineer / Concerned Process Owner Name *
            </label>
            <input
              type="text"
              required
              value={engineerName}
              onChange={(e) => setEngineerName(e.target.value)}
              className="min-h-[44px] w-full rounded-lg border border-slate-300 px-3 text-sm"
            />
          </div>
          <SignaturePad label="Completion Signature *" value={closeoutSig} onChange={setCloseoutSig} />
          <button
            type="submit"
            disabled={busy}
            className="min-h-[46px] rounded-lg bg-teal-700 px-6 text-sm font-bold text-white hover:bg-teal-800"
          >
            Complete & Close Permit
          </button>
        </form>
      )}

      {/* Admin Reassign Box */}
      {currentUser.role === "ADMIN" && permit.status === "PENDING_MANAGER" && (
        <form
          onSubmit={handleReassign}
          className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50/60 p-4"
        >
          <div className="flex items-center gap-2 text-sm font-bold text-indigo-950">
            <RefreshCw className="h-4 w-4" /> Admin: Reassign Manager
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <select
              value={newManagerId}
              onChange={(e) => setNewManagerId(e.target.value)}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
            >
              {managersList.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
            </select>
            <input
              type="text"
              required
              placeholder="Reason for reassignment (mandatory)"
              value={reassignReason}
              onChange={(e) => setReassignReason(e.target.value)}
              className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm sm:col-span-2"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="min-h-[40px] rounded-lg bg-indigo-700 px-4 text-xs font-bold text-white hover:bg-indigo-800"
          >
            Reassign Permit
          </button>
        </form>
      )}

      {/* Full Digitized Permit View */}
      <div className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-6">
        <div className="grid grid-cols-1 gap-4 border-b border-slate-200 pb-4 text-sm sm:grid-cols-3">
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Issue Date / Time</span>
            <div className="font-semibold text-slate-900">{formatIST(permit.submittedAt)}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Validity From</span>
            <div className="font-semibold text-slate-900">{formatIST(permit.validFrom)}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Validity To</span>
            <div className="font-semibold text-slate-900">{formatIST(permit.validTo)}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Emergency Contact</span>
            <div>{permit.formData.emergencyContactNo || "-"}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Main Gate</span>
            <div>{permit.formData.mainGate || "-"}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Supervisor Mobile</span>
            <div>{permit.formData.supervisorMobileNo || "-"}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Mando Concerned Person</span>
            <div>{permit.formData.mandoConcernedPerson || "-"}</div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Contractor&apos;s Person</span>
            <div>
              {permit.formData.contractorsPerson || "-"} ({permit.formData.contactNumberMobile || "-"})
            </div>
          </div>
          <div>
            <span className="text-xs font-bold uppercase text-slate-500">Mando Supervisor</span>
            <div>{permit.formData.mandoSupervisorName || "-"}</div>
          </div>
        </div>

        {/* Work Types & Checklists */}
        <div className="space-y-4">
          <div>
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              Work Types Involved
            </h3>
            <div className="mt-2 flex flex-wrap gap-2">
              {permit.workTypes.map((wt) => {
                const label = WORK_TYPES.find((w) => w.key === wt)?.label ?? wt;
                return (
                  <span
                    key={wt}
                    className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold text-blue-900"
                  >
                    {label}
                    {wt === "OTHER" && permit.formData.otherWorkTypeText
                      ? `: ${permit.formData.otherWorkTypeText}`
                      : ""}
                  </span>
                );
              })}
            </div>
          </div>

          {permit.workTypes.includes("WORKING_AT_HEIGHT") && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="font-bold text-slate-900">
                WORKING AT HEIGHT (Approx {permit.formData.workingAtHeight.approxHeightMeters || "-"} m)
              </div>
              <div>
                <strong>Hazards:</strong>{" "}
                {permit.formData.workingAtHeight.hazards.join(", ") || "None"}
                {permit.formData.workingAtHeight.otherHazard
                  ? ` (Other: ${permit.formData.workingAtHeight.otherHazard})`
                  : ""}
              </div>
              <div>
                <strong>Controls:</strong>{" "}
                {permit.formData.workingAtHeight.controls.join(", ") || "None"}
                {permit.formData.workingAtHeight.otherControl
                  ? ` (Other: ${permit.formData.workingAtHeight.otherControl})`
                  : ""}
              </div>
            </div>
          )}

          {permit.workTypes.includes("EXCAVATION_WORK") && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="font-bold text-slate-900">
                EXCAVATION WORK (Approx {permit.formData.excavationWork.approxDepthMeters || "-"} m)
              </div>
              <div>
                <strong>Hazards:</strong>{" "}
                {permit.formData.excavationWork.hazards.join(", ") || "None"}
              </div>
              <div>
                <strong>Controls:</strong>{" "}
                {permit.formData.excavationWork.controls.join(", ") || "None"}
              </div>
            </div>
          )}

          {permit.workTypes.includes("ELECTRICAL_WORK") && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1.5">
              <div className="font-bold text-slate-900">ELECTRICAL WORK CONTROLS</div>
              <div>{permit.formData.electricalWork.controls.join(", ") || "None"}</div>
              {permit.formData.electricalWork.maintenanceChecklistConfirmedBy && (
                <div className="text-emerald-800">
                  <strong>Maintenance Checklist Confirmed By:</strong>{" "}
                  {permit.formData.electricalWork.maintenanceChecklistConfirmedBy} (
                  {formatIST(permit.formData.electricalWork.maintenanceChecklistConfirmedAt)})
                </div>
              )}
            </div>
          )}

          {permit.workTypes.includes("HOT_WORK") && (
            <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
              <div className="font-bold text-slate-900">HOT WORK CONTROLS</div>
              <div>{permit.formData.hotWork.controls.join(", ") || "None"}</div>
            </div>
          )}

          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs space-y-1">
            <div className="font-bold text-slate-900">PPE TO BE USED</div>
            <div>{permit.formData.ppe.items.join(", ") || "None"}</div>
            {(permit.formData.ppe.handGlovesTypes.length > 0 ||
              permit.formData.ppe.handGlovesOther) && (
              <div>
                <strong>Hand Gloves:</strong>{" "}
                {permit.formData.ppe.handGlovesTypes.join(", ")}{" "}
                {permit.formData.ppe.handGlovesOther
                  ? `(${permit.formData.ppe.handGlovesOther})`
                  : ""}
              </div>
            )}
          </div>
        </div>

        {/* Persons Allowed */}
        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            Persons Allowed for Work ({permit.persons.length})
          </h3>
          <div className="overflow-x-auto rounded-lg border border-slate-200">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-3 py-2">Name</th>
                  <th className="px-3 py-2">Age</th>
                  <th className="px-3 py-2">Signature</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {permit.persons.map((person) => (
                  <tr key={person.id}>
                    <td className="px-3 py-2 font-medium text-slate-900">{person.name}</td>
                    <td className="px-3 py-2">{person.age}</td>
                    <td className="px-3 py-2">
                      {person.signature.startsWith("data:image/png;base64,") ? (
                        <img
                          src={person.signature}
                          alt={person.name}
                          className="h-8 rounded border border-slate-200 bg-white"
                        />
                      ) : (
                        <span>{person.signature}</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Approval Signatures & Audit Trail */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
            <div className="font-bold text-slate-900">Contractor&apos;s Declaration</div>
            <p className="text-slate-600">
              &ldquo;I have understood all the instructions and procedures to be followed during work.&rdquo;
            </p>
            <div>
              <strong>Accepted:</strong>{" "}
              {permit.formData.contractorDeclaration.accepted ? "Yes" : "No"} |{" "}
              <strong>Name:</strong> {permit.formData.contractorDeclaration.name || "-"}
            </div>
            <div>
              <strong>Timestamp:</strong> {formatIST(permit.formData.contractorDeclaration.timestamp)}
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 p-3 text-xs space-y-1">
            <div className="font-bold text-slate-900">After Work Completion</div>
            {permit.formData.afterWorkCompletion?.cancelledAndReady ? (
              <>
                <div className="text-teal-800 font-semibold">
                  Permit cancelled & equipment/system ready for use or recommissioning.
                </div>
                <div>
                  <strong>Engineer:</strong> {permit.formData.afterWorkCompletion.engineerName}
                </div>
                <div>
                  <strong>Completed At:</strong>{" "}
                  {formatIST(permit.closedAt || permit.formData.afterWorkCompletion.completedAt)}
                </div>
              </>
            ) : (
              <div className="text-slate-500">Pending completion close-out.</div>
            )}
          </div>
        </div>

        <div>
          <h3 className="mb-2 text-xs font-bold uppercase tracking-wider text-slate-500">
            Approval Signatures & Workflow History (HR & Admin Switch:{" "}
            {PERMIT_CONFIG.enableHrApproval ? "ON" : "OFF"})
          </h3>
          {permit.approvals.length === 0 ? (
            <p className="text-xs text-slate-500">No approval actions recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {permit.approvals.map((ap) => (
                <div
                  key={ap.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-bold text-slate-900">{ap.user.name}</span>{" "}
                    <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[10px] font-bold">
                      {ap.stage} • {ap.action}
                    </span>
                    {ap.comment && (
                      <div className="mt-1 text-slate-700">Note: {ap.comment}</div>
                    )}
                  </div>
                  <div className="text-right text-slate-500">
                    <div>{formatIST(ap.signedAt)}</div>
                    {ap.ip && <div className="text-[10px]">IP: {ap.ip}</div>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
