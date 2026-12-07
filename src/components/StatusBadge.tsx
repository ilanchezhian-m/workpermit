import { PERMIT_STATUS_META } from "@/lib/permit-config";

export function StatusBadge({ status }: { status: string }) {
  const meta = PERMIT_STATUS_META[status] ?? {
    label: status,
    color: "text-slate-800",
    bg: "bg-slate-100",
    border: "border-slate-300",
  };
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-semibold ${meta.bg} ${meta.color} ${meta.border}`}
    >
      {meta.label}
    </span>
  );
}

const STEPS = [
  { key: "SUBMITTED", label: "Submitted" },
  { key: "MANAGER", label: "Manager Approved" },
  { key: "SAFETY", label: "Safety Approved" },
  { key: "ACTIVE", label: "Active" },
  { key: "CLOSED", label: "Closed" },
];

export function PermitProgressLine({
  status,
  submittedAt,
  managerApprovedAt,
  safetyApprovedAt,
  closedAt,
}: {
  status: string;
  submittedAt?: string | Date | null;
  managerApprovedAt?: string | Date | null;
  safetyApprovedAt?: string | Date | null;
  closedAt?: string | Date | null;
}) {
  const isRejected = status === "REJECTED";
  const isSentBack = status === "SENT_BACK";
  const isExpired = status === "EXPIRED";
  const isCancelled = status === "CANCELLED";

  const reached: Record<string, boolean> = {
    SUBMITTED: Boolean(submittedAt) && status !== "DRAFT",
    MANAGER: Boolean(managerApprovedAt),
    SAFETY: Boolean(safetyApprovedAt),
    ACTIVE: status === "APPROVED" || status === "EXTENSION_PENDING" || status === "CLOSED" || status === "EXPIRED",
    CLOSED: status === "CLOSED" || Boolean(closedAt),
  };

  return (
    <div className="mt-2">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {STEPS.map((step, idx) => {
          const done = reached[step.key];
          return (
            <div key={step.key} className="flex items-center gap-1.5">
              <span
                className={`inline-flex items-center gap-1 rounded-md px-2 py-0.5 font-medium ${
                  done
                    ? "bg-emerald-100 text-emerald-800"
                    : "bg-slate-100 text-slate-500"
                }`}
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    done ? "bg-emerald-600" : "bg-slate-300"
                  }`}
                />
                {step.label}
              </span>
              {idx < STEPS.length - 1 && <span className="text-slate-300">→</span>}
            </div>
          );
        })}
        {isRejected && (
          <span className="rounded-md bg-red-100 px-2 py-0.5 font-semibold text-red-800">
            Rejected
          </span>
        )}
        {isSentBack && (
          <span className="rounded-md bg-orange-100 px-2 py-0.5 font-semibold text-orange-800">
            Sent Back for Correction
          </span>
        )}
        {isExpired && (
          <span className="rounded-md bg-rose-100 px-2 py-0.5 font-semibold text-rose-900">
            Expired
          </span>
        )}
        {isCancelled && (
          <span className="rounded-md bg-red-600 px-2 py-0.5 font-bold text-white">
            Cancelled (Safety Stop)
          </span>
        )}
      </div>
    </div>
  );
}
