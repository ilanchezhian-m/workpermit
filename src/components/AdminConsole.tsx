"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { StatusBadge } from "./StatusBadge";
import { formatIST } from "@/lib/timezone";
import { MAX_MANAGERS } from "@/lib/permit-config";
import { generateBaseLoginId, resolveUniqueLoginIdFromSet } from "@/lib/login-id";
import {
  Users,
  MapPin,
  BarChart3,
  FileSpreadsheet,
  DatabaseBackup,
  Mail,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Download,
  Pencil,
  Trash2,
  X,
  Search,
} from "lucide-react";

interface AdminUser {
  id: string;
  name: string;
  loginId: string;
  email: string | null;
  role: "WORKER" | "MANAGER" | "SAFETY" | "ADMIN";
  isActive: boolean;
  mobile: string | null;
  employeeId: string | null;
  managerId: string | null;
  mustChangePassword: boolean;
  manager?: { id: string; name: string } | null;
}

interface AdminArea {
  id: string;
  name: string;
  isActive: boolean;
}

interface AdminPermitSummary {
  id: string;
  permitNo: string;
  status: string;
  areaOfWork: string;
  createdBy: { name: string };
  assignedManager: { id: string; name: string };
  validFrom: string;
  validTo: string;
}

interface AuditLogRow {
  id: string;
  createdAt: string;
  action: string;
  ip: string | null;
  details: string;
  user: { name: string; loginId?: string; email: string | null } | null;
  permit: { id: string; permitNo: string } | null;
}

interface OutboxRow {
  id: string;
  to: string;
  subject: string;
  textBody: string;
  status: string;
  attachmentNames: string | null;
  createdAt: string;
}

interface ReportsData {
  totalPermits: number;
  cancelledCount: number;
  avgManagerApprovalMinutes: number;
  avgFinalApprovalMinutes: number;
  perDay: Array<{ date: string; count: number }>;
  perManager: Array<{ managerName: string; count: number }>;
  perWorkType: Array<{ workType: string; count: number }>;
  perStatus: Array<{ status: string; count: number }>;
  cancelledByCategory: Array<{ category: string; count: number }>;
  cancelledByArea: Array<{ area: string; count: number }>;
  cancelledByMonth: Array<{ month: string; count: number }>;
}

export function AdminConsole({
  currentUserId,
  initialUsers,
  initialAreas,
  initialPermits,
}: {
  currentUserId: string;
  initialUsers: AdminUser[];
  initialAreas: AdminArea[];
  initialPermits: AdminPermitSummary[];
}) {
  const [tab, setTab] = useState<
    "USERS" | "AREAS" | "PERMITS" | "REPORTS" | "AUDIT" | "BACKUP"
  >("USERS");
  const [users, setUsers] = useState<AdminUser[]>(initialUsers);
  const [areas, setAreas] = useState<AdminArea[]>(initialAreas);
  const [permits, setPermits] = useState<AdminPermitSummary[]>(initialPermits);
  const [reports, setReports] = useState<ReportsData | null>(null);
  const [auditLogs, setAuditLogs] = useState<AuditLogRow[]>([]);
  const [auditFilter, setAuditFilter] = useState("");
  const [outbox, setOutbox] = useState<OutboxRow[]>([]);

  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  // Create User form
  const [newName, setNewName] = useState("");
  const [newLoginId, setNewLoginId] = useState("");
  const [newLoginIdEdited, setNewLoginIdEdited] = useState(false);
  const [newEmail, setNewEmail] = useState("");
  const [newPassword, setNewPassword] = useState("TempPass@123");
  const [newRole, setNewRole] = useState<"WORKER" | "MANAGER" | "SAFETY" | "ADMIN">("WORKER");
  const [newMobile, setNewMobile] = useState("");
  const [newEmployeeId, setNewEmployeeId] = useState("");
  const [newManagerId, setNewManagerId] = useState("");

  // Users CRUD filter, Edit modal, Delete modal state
  const [roleFilter, setRoleFilter] = useState<"ALL" | "MANAGER" | "WORKER" | "SAFETY" | "ADMIN">("ALL");
  const [userSearch, setUserSearch] = useState("");
  const [editingUser, setEditingUser] = useState<AdminUser | null>(null);
  const [editName, setEditName] = useState("");
  const [editLoginId, setEditLoginId] = useState("");
  const [editEmail, setEditEmail] = useState("");
  const [editRole, setEditRole] = useState<"WORKER" | "MANAGER" | "SAFETY" | "ADMIN">("WORKER");
  const [editMobile, setEditMobile] = useState("");
  const [editEmployeeId, setEditEmployeeId] = useState("");
  const [editManagerId, setEditManagerId] = useState("");
  const [editIsActive, setEditIsActive] = useState(true);
  const [editNewPassword, setEditNewPassword] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);

  const [deletingUser, setDeletingUser] = useState<AdminUser | null>(null);
  const [replacementManagerId, setReplacementManagerId] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [canDeactivateInstead, setCanDeactivateInstead] = useState(false);
  const [deletingBusy, setDeletingBusy] = useState(false);

  // Area form
  const [areaName, setAreaName] = useState("");

  // Reassign state
  const [reassignTargetId, setReassignTargetId] = useState("");
  const [reassignManagerId, setReassignManagerId] = useState("");
  const [reassignReason, setReassignReason] = useState("");

  // Common Manager Shared Login Settings
  const [commonMgrEnabled, setCommonMgrEnabled] = useState(true);
  const [commonMgrLoginId, setCommonMgrLoginId] = useState("Manager");
  const [commonMgrPassword, setCommonMgrPassword] = useState("");
  const [savingCommonMgr, setSavingCommonMgr] = useState(false);

  const managers = users.filter((u) => u.role === "MANAGER" && u.isActive);
  const allManagersCount = users.filter((u) => u.role === "MANAGER").length;
  const usersWithoutEmail = users.filter((u) => !u.email);

  const suggestLoginIdForName = (fullName: string) => {
    if (!fullName.trim()) return "";
    const base = generateBaseLoginId(fullName);
    const taken = new Set(users.map((u) => u.loginId.toLowerCase()));
    if (commonMgrEnabled && commonMgrLoginId.trim()) {
      taken.add(commonMgrLoginId.trim().toLowerCase());
    }
    return resolveUniqueLoginIdFromSet(base, taken);
  };

  const handleNewNameChange = (val: string) => {
    setNewName(val);
    if (!newLoginIdEdited) {
      setNewLoginId(suggestLoginIdForName(val));
    }
  };

  const filteredUsers = users.filter((u) => {
    if (roleFilter !== "ALL" && u.role !== roleFilter) return false;
    if (userSearch.trim()) {
      const q = userSearch.trim().toLowerCase();
      return (
        u.name.toLowerCase().includes(q) ||
        u.loginId.toLowerCase().includes(q) ||
        (u.email || "").toLowerCase().includes(q) ||
        (u.employeeId || "").toLowerCase().includes(q)
      );
    }
    return true;
  });

  const openEditModal = (u: AdminUser) => {
    setError("");
    setMsg("");
    setEditingUser(u);
    setEditName(u.name);
    setEditLoginId(u.loginId);
    setEditEmail(u.email || "");
    setEditRole(u.role);
    setEditMobile(u.mobile || "");
    setEditEmployeeId(u.employeeId || "");
    setEditManagerId(u.managerId || "");
    setEditIsActive(u.isActive);
    setEditNewPassword("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError("");
    setMsg("");
    setSavingEdit(true);
    try {
      const payload: Record<string, unknown> = {
        name: editName,
        loginId: editLoginId,
        email: editEmail,
        role: editRole,
        mobile: editMobile,
        employeeId: editEmployeeId,
        isActive: editIsActive,
        managerId: editRole === "WORKER" ? editManagerId || null : null,
      };
      if (editNewPassword.trim()) {
        payload.resetPassword = editNewPassword.trim();
      }
      const res = await fetch(`/api/admin/users/${editingUser.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Failed to update user.");
        return;
      }
      setEditingUser(null);
      setMsg(`Updated user ${data.user.name} (${data.user.loginId}).`);
      await reloadUsers();
    } finally {
      setSavingEdit(false);
    }
  };

  const openDeleteModal = (u: AdminUser) => {
    setError("");
    setMsg("");
    setDeleteError("");
    setCanDeactivateInstead(false);
    setReplacementManagerId("");
    setDeletingUser(u);
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleteError("");
    setCanDeactivateInstead(false);
    setDeletingBusy(true);
    try {
      const res = await fetch(`/api/admin/users/${deletingUser.id}`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          replacementManagerId: replacementManagerId || null,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDeleteError(data.error || "Could not delete user.");
        if (data.canDeactivate) setCanDeactivateInstead(true);
        return;
      }
      const deletedName = deletingUser.name;
      setDeletingUser(null);
      setMsg(`Deleted user ${deletedName}.`);
      await reloadUsers();
    } finally {
      setDeletingBusy(false);
    }
  };

  const reloadUsers = async () => {
    const res = await fetch("/api/admin/users");
    if (res.ok) {
      const data = await res.json();
      setUsers(data.users);
    }
  };

  const loadReports = async () => {
    const res = await fetch("/api/admin/reports");
    if (res.ok) setReports(await res.json());
  };

  const loadAuditLogs = async (actionQ = auditFilter) => {
    const res = await fetch(
      `/api/admin/audit-logs${actionQ ? `?action=${encodeURIComponent(actionQ)}` : ""}`
    );
    if (res.ok) {
      const data = await res.json();
      setAuditLogs(data.logs);
    }
  };

  const loadOutbox = async () => {
    const res = await fetch("/api/admin/outbox");
    if (res.ok) {
      const data = await res.json();
      setOutbox(data.emails);
    }
  };

  const loadCommonManagerConfig = async () => {
    const res = await fetch("/api/admin/common-manager");
    if (res.ok) {
      const data = await res.json();
      if (data.config) {
        setCommonMgrEnabled(Boolean(data.config.enabled));
        setCommonMgrLoginId(String(data.config.loginId || "Manager"));
      }
    }
  };

  const handleSaveCommonManagerConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    setSavingCommonMgr(true);
    try {
      const res = await fetch("/api/admin/common-manager", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          enabled: commonMgrEnabled,
          loginId: commonMgrLoginId,
          password: commonMgrPassword,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not save common manager login settings.");
        return;
      }
      setCommonMgrPassword("");
      setMsg(
        `Common Manager Login saved (${data.config.loginId}, ${
          data.config.enabled ? "Enabled" : "Disabled"
        }).`
      );
    } finally {
      setSavingCommonMgr(false);
    }
  };

  useEffect(() => {
    if (tab === "USERS") loadCommonManagerConfig();
    if (tab === "REPORTS") loadReports();
    if (tab === "AUDIT") loadAuditLogs();
    if (tab === "BACKUP") loadOutbox();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    const res = await fetch("/api/admin/users", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: newName,
        loginId: newLoginId,
        email: newEmail,
        password: newPassword,
        role: newRole,
        mobile: newMobile,
        employeeId: newEmployeeId,
        managerId: newRole === "WORKER" ? newManagerId || null : null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not create user.");
      return;
    }
    setNewName("");
    setNewLoginId("");
    setNewLoginIdEdited(false);
    setNewEmail("");
    setNewMobile("");
    setNewEmployeeId("");
    setMsg(`Created user ${data.user.loginId} (must change password on first login).`);
    await reloadUsers();
  };

  const handleUpdateUser = async (id: string, patch: Record<string, unknown>) => {
    setError("");
    setMsg("");
    const res = await fetch(`/api/admin/users/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(patch),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Update failed.");
      return;
    }
    setMsg("User updated.");
    await reloadUsers();
  };

  const handleCreateArea = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const res = await fetch("/api/admin/areas", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: areaName }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Failed to add area.");
      return;
    }
    setAreaName("");
    setAreas((prev) => [...prev, data.area]);
  };

  const handleToggleArea = async (id: string, isActive: boolean) => {
    const res = await fetch("/api/admin/areas", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isActive }),
    });
    if (res.ok) {
      setAreas((prev) => prev.map((a) => (a.id === id ? { ...a, isActive } : a)));
    }
  };

  const handleReassign = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setMsg("");
    const res = await fetch(`/api/permits/${reassignTargetId}/reassign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        newManagerId: reassignManagerId,
        reason: reassignReason,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Reassignment failed.");
      return;
    }
    setReassignTargetId("");
    setReassignReason("");
    setMsg("Permit reassigned and managers notified.");
    const listRes = await fetch("/api/permits");
    if (listRes.ok) {
      const listData = await listRes.json();
      setPermits(listData.permits);
    }
  };

  const handleEmailBackupNow = async () => {
    setError("");
    setMsg("");
    const res = await fetch("/api/admin/backup", { method: "POST" });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      setError(data.reason || data.error || "Backup email failed.");
      return;
    }
    setMsg(`Backup emailed to ADMIN_BACKUP_EMAIL (${data.permits} permits).`);
    await loadOutbox();
  };

  const handleRunExpiryTick = async () => {
    setError("");
    setMsg("");
    const res = await fetch("/api/cron/tick", { method: "POST" });
    const data = await res.json();
    if (res.ok) {
      setMsg(
        `Scheduler tick ran: ${data.results.expiredCount} expired, ${data.results.expiryRemindersSent} expiry reminders, ${data.results.manager4hRemindersSent} 4h reminders.`
      );
    }
  };

  return (
    <div className="space-y-5">
      <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h1 className="text-xl font-bold text-slate-900">Admin Control Center</h1>
            <p className="text-sm text-slate-600">
              Manage users, up to {MAX_MANAGERS}-manager roster, areas, reassignments, reports, audit logs, and backups.
            </p>
          </div>
          <span className="rounded-lg bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-700">
            Active Managers: {managers.length} / {MAX_MANAGERS}
          </span>
        </div>

        <div className="mt-4 flex flex-wrap gap-2">
          {[
            { key: "USERS", label: "Users & Managers", icon: Users },
            { key: "AREAS", label: "Areas", icon: MapPin },
            { key: "PERMITS", label: "Permits & Reassign", icon: RefreshCw },
            { key: "REPORTS", label: "Reports", icon: BarChart3 },
            { key: "AUDIT", label: "Audit Log", icon: FileSpreadsheet },
            { key: "BACKUP", label: "Backup & Outbox", icon: DatabaseBackup },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.key}
                type="button"
                onClick={() => setTab(item.key as typeof tab)}
                className={`inline-flex min-h-[42px] items-center gap-1.5 rounded-lg border px-3.5 py-2 text-xs font-bold ${
                  tab === item.key
                    ? "border-slate-900 bg-slate-900 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50"
                }`}
              >
                <Icon className="h-4 w-4" />
                {item.label}
              </button>
            );
          })}
        </div>
      </div>

      {error && (
        <div className="flex items-center gap-2 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900">
          <AlertCircle className="h-4 w-4 shrink-0" />
          <span>{error}</span>
        </div>
      )}
      {msg && (
        <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          <span>{msg}</span>
        </div>
      )}

      {tab === "USERS" && (
        <div className="space-y-5">
          {/* Common Manager Login Settings */}
          <form
            onSubmit={handleSaveCommonManagerConfig}
            className="rounded-xl border border-blue-200 bg-blue-50/50 p-4 shadow-sm sm:p-5"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-bold text-slate-900">
                  Common Manager Login (Shared ID &amp; Password)
                </h2>
                <p className="text-xs text-slate-600">
                  All managers can sign in with this single common Login ID &amp; password and pick their name, while individual manager accounts still receive targeted in-app notifications (and email alerts if configured).
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-bold text-slate-800">
                <input
                  type="checkbox"
                  checked={commonMgrEnabled}
                  onChange={(e) => setCommonMgrEnabled(e.target.checked)}
                  className="h-4 w-4 accent-blue-700"
                />
                Enabled
              </label>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Common Manager Login ID (e.g. Manager)"
                value={commonMgrLoginId}
                onChange={(e) => setCommonMgrLoginId(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
              <input
                type="text"
                placeholder="New Common Password (leave blank to keep current)"
                value={commonMgrPassword}
                onChange={(e) => setCommonMgrPassword(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              />
              <button
                type="submit"
                disabled={savingCommonMgr}
                className="min-h-[40px] rounded-lg bg-blue-700 px-4 text-xs font-bold text-white hover:bg-blue-800 disabled:opacity-60"
              >
                {savingCommonMgr ? "Saving..." : "Save Common Manager Login"}
              </button>
            </div>
          </form>

          <form
            onSubmit={handleCreateUser}
            className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5"
          >
            <h2 className="text-base font-bold text-slate-900">Create New User Account</h2>
            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                placeholder="Full Name"
                value={newName}
                onChange={(e) => handleNewNameChange(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Login ID (auto-generated, editable)"
                value={newLoginId}
                onChange={(e) => {
                  setNewLoginId(e.target.value);
                  setNewLoginIdEdited(true);
                }}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 font-mono text-sm"
              />
              <input
                type="email"
                placeholder="Email (optional)"
                value={newEmail}
                onChange={(e) => setNewEmail(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <input
                type="text"
                required
                placeholder="Initial Password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <select
                value={newRole}
                onChange={(e) => setNewRole(e.target.value as typeof newRole)}
                className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
              >
                <option value="WORKER">WORKER</option>
                <option value="MANAGER">MANAGER (max {MAX_MANAGERS})</option>
                <option value="SAFETY">SAFETY (Safety Employee / ESH)</option>
                <option value="ADMIN">ADMIN</option>
              </select>
              <input
                type="text"
                placeholder="Mobile"
                value={newMobile}
                onChange={(e) => setNewMobile(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              <input
                type="text"
                placeholder="Employee ID"
                value={newEmployeeId}
                onChange={(e) => setNewEmployeeId(e.target.value)}
                className="min-h-[42px] rounded-lg border border-slate-300 px-3 text-sm"
              />
              {newRole === "WORKER" && (
                <select
                  value={newManagerId}
                  onChange={(e) => setNewManagerId(e.target.value)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm sm:col-span-2"
                >
                  <option value="">-- Assign Default Manager --</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
            </div>
            <button
              type="submit"
              className="mt-3 min-h-[42px] rounded-lg bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800"
            >
              Create User
            </button>
          </form>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-1.5">
                {[
                  { key: "ALL", label: `All (${users.length})` },
                  { key: "MANAGER", label: `Managers (${allManagersCount})` },
                  {
                    key: "WORKER",
                    label: `Workers (${users.filter((u) => u.role === "WORKER").length})`,
                  },
                  {
                    key: "SAFETY",
                    label: `Safety Employees (${users.filter((u) => u.role === "SAFETY").length})`,
                  },
                  {
                    key: "ADMIN",
                    label: `Admin (${users.filter((u) => u.role === "ADMIN").length})`,
                  },
                ].map((f) => (
                  <button
                    key={f.key}
                    type="button"
                    onClick={() => setRoleFilter(f.key as typeof roleFilter)}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-bold ${
                      roleFilter === f.key
                        ? "border-slate-900 bg-slate-900 text-white"
                        : "border-slate-200 bg-slate-50 text-slate-700 hover:bg-slate-100"
                    }`}
                  >
                    {f.label}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-64">
                <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search name, Login ID, email, badge..."
                  value={userSearch}
                  onChange={(e) => setUserSearch(e.target.value)}
                  className="min-h-[38px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-xs"
                />
              </div>
            </div>
          </div>

          {usersWithoutEmail.length > 0 && (
            <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-2.5 text-xs text-amber-900">
              <span className="font-bold">
                Notice: {usersWithoutEmail.length} user(s) have no email address (using in-app notifications only):{" "}
              </span>
              <span className="text-amber-800">
                {usersWithoutEmail.map((u) => `${u.name} (${u.loginId})`).join(", ")}
              </span>
            </div>
          )}

          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white shadow-sm">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-3 py-2.5">Name / Login ID / Email</th>
                  <th className="px-3 py-2.5">Role &amp; ID</th>
                  <th className="px-3 py-2.5">Assigned Manager</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Actions (CRUD)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                      No matching users found.
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id}>
                      <td className="px-3 py-2.5">
                        <div className="font-bold text-slate-900">{u.name}</div>
                        <div className="font-mono text-slate-600">ID: {u.loginId}</div>
                        {u.email ? (
                          <div className="text-[11px] text-slate-500">Email: {u.email}</div>
                        ) : (
                          <div className="text-[11px] text-amber-700">No email (in-app alerts)</div>
                        )}
                        {u.mobile && (
                          <div className="text-[11px] text-slate-400">{u.mobile}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-slate-900">
                          {u.role === "SAFETY" ? "SAFETY EMPLOYEE" : u.role}
                        </div>
                        {u.employeeId && (
                          <div className="text-[11px] text-slate-500">{u.employeeId}</div>
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        {u.role === "WORKER" ? (
                          <select
                            value={u.managerId || ""}
                            onChange={(e) =>
                              handleUpdateUser(u.id, {
                                managerId: e.target.value || null,
                              })
                            }
                            className="rounded border border-slate-300 bg-white px-2 py-1 text-xs"
                          >
                            <option value="">Unassigned</option>
                            {managers.map((m) => (
                              <option key={m.id} value={m.id}>
                                {m.name}
                              </option>
                            ))}
                          </select>
                        ) : (
                          "-"
                        )}
                      </td>
                      <td className="px-3 py-2.5">
                        <span
                          className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
                            u.isActive
                              ? "bg-emerald-100 text-emerald-800"
                              : "bg-red-100 text-red-800"
                          }`}
                        >
                          {u.isActive ? "Active" : "Deactivated"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="inline-flex items-center gap-1 rounded border border-blue-300 bg-blue-50 px-2.5 py-1 font-semibold text-blue-900 hover:bg-blue-100"
                          >
                            <Pencil className="h-3 w-3" /> Edit
                          </button>
                          <button
                            type="button"
                            disabled={u.id === currentUserId}
                            title={u.id === currentUserId ? "Cannot deactivate your own account" : undefined}
                            onClick={() => handleUpdateUser(u.id, { isActive: !u.isActive })}
                            className="rounded border border-slate-300 px-2.5 py-1 font-semibold hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {u.isActive ? "Deactivate" : "Activate"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              handleUpdateUser(u.id, { resetPassword: "TempReset@123" })
                            }
                            className="rounded border border-amber-300 bg-amber-50 px-2.5 py-1 font-semibold text-amber-900 hover:bg-amber-100"
                          >
                            Reset Pw
                          </button>
                          <button
                            type="button"
                            disabled={u.id === currentUserId}
                            title={u.id === currentUserId ? "Cannot delete your own account" : undefined}
                            onClick={() => openDeleteModal(u)}
                            className="inline-flex items-center gap-1 rounded border border-red-300 bg-red-50 px-2.5 py-1 font-semibold text-red-800 hover:bg-red-100 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            <Trash2 className="h-3 w-3" /> Delete
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          {/* Edit User Modal */}
          {editingUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
              <form
                onSubmit={handleSaveEdit}
                className="w-full max-w-lg space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl"
              >
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="text-base font-bold text-slate-900">
                    Edit User: {editingUser.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Full Name *
                    </label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Login ID *
                    </label>
                    <input
                      type="text"
                      required
                      value={editLoginId}
                      onChange={(e) => setEditLoginId(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 font-mono text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Email (optional)
                    </label>
                    <input
                      type="email"
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      placeholder="Leave blank if no email"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Role
                    </label>
                    <select
                      value={editRole}
                      disabled={editingUser.id === currentUserId}
                      onChange={(e) => setEditRole(e.target.value as typeof editRole)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm disabled:bg-slate-100"
                    >
                      <option value="WORKER">WORKER</option>
                      <option value="MANAGER">MANAGER (max {MAX_MANAGERS})</option>
                      <option value="SAFETY">SAFETY (Safety Employee / ESH)</option>
                      <option value="ADMIN">ADMIN</option>
                    </select>
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Employee ID
                    </label>
                    <input
                      type="text"
                      value={editEmployeeId}
                      onChange={(e) => setEditEmployeeId(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      Mobile
                    </label>
                    <input
                      type="text"
                      value={editMobile}
                      onChange={(e) => setEditMobile(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  {editRole === "WORKER" && (
                    <div>
                      <label className="mb-1 block text-xs font-bold text-slate-600">
                        Assigned Manager
                      </label>
                      <select
                        value={editManagerId}
                        onChange={(e) => setEditManagerId(e.target.value)}
                        className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-sm"
                      >
                        <option value="">Unassigned</option>
                        {managers.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}
                  <div className="sm:col-span-2">
                    <label className="mb-1 block text-xs font-bold text-slate-600">
                      New Password (optional — leave blank to keep current)
                    </label>
                    <input
                      type="text"
                      value={editNewPassword}
                      onChange={(e) => setEditNewPassword(e.target.value)}
                      placeholder="Leave blank to keep existing password"
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 px-3 text-sm"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs font-bold text-slate-700 sm:col-span-2">
                    <input
                      type="checkbox"
                      checked={editIsActive}
                      disabled={editingUser.id === currentUserId}
                      onChange={(e) => setEditIsActive(e.target.checked)}
                      className="h-4 w-4 accent-slate-900"
                    />
                    Account Active {editingUser.id === currentUserId ? "(Cannot deactivate yourself)" : ""}
                  </label>
                </div>

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setEditingUser(null)}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={savingEdit}
                    className="min-h-[40px] rounded-lg bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800 disabled:opacity-60"
                  >
                    {savingEdit ? "Saving..." : "Save Changes"}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Delete User / Manager Confirmation Modal */}
          {deletingUser && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4">
              <div className="w-full max-w-md space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xl">
                <div className="flex items-center justify-between border-b border-slate-200 pb-3">
                  <h3 className="text-base font-bold text-red-800">
                    Delete {deletingUser.role}: {deletingUser.name}
                  </h3>
                  <button
                    type="button"
                    onClick={() => setDeletingUser(null)}
                    className="rounded-lg p-1 text-slate-500 hover:bg-slate-100"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <p className="text-xs text-slate-600">
                  Are you sure you want to permanently delete{" "}
                  <strong>{deletingUser.name} ({deletingUser.loginId})</strong>?
                </p>

                {deletingUser.role === "MANAGER" && (
                  <div>
                    <label className="mb-1 block text-xs font-bold text-slate-700">
                      Transfer assigned workers &amp; permits to (optional):
                    </label>
                    <select
                      value={replacementManagerId}
                      onChange={(e) => setReplacementManagerId(e.target.value)}
                      className="min-h-[40px] w-full rounded-lg border border-slate-300 bg-white px-3 text-xs"
                    >
                      <option value="">-- Unassign workers (no permit transfer) --</option>
                      {managers
                        .filter((m) => m.id !== deletingUser.id)
                        .map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.name}
                          </option>
                        ))}
                    </select>
                  </div>
                )}

                {deleteError && (
                  <div className="space-y-2 rounded-lg border border-red-200 bg-red-50 p-3 text-xs text-red-900">
                    <p>{deleteError}</p>
                    {canDeactivateInstead && (
                      <button
                        type="button"
                        onClick={async () => {
                          await handleUpdateUser(deletingUser.id, { isActive: false });
                          setDeletingUser(null);
                        }}
                        className="rounded-md bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                      >
                        Deactivate Account Instead
                      </button>
                    )}
                  </div>
                )}

                <div className="flex justify-end gap-2 border-t border-slate-200 pt-3">
                  <button
                    type="button"
                    onClick={() => setDeletingUser(null)}
                    className="min-h-[40px] rounded-lg border border-slate-300 px-4 text-xs font-semibold text-slate-700"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={deletingBusy}
                    onClick={handleConfirmDelete}
                    className="min-h-[40px] rounded-lg bg-red-700 px-5 text-xs font-bold text-white hover:bg-red-800 disabled:opacity-60"
                  >
                    {deletingBusy ? "Deleting..." : "Confirm Delete"}
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {tab === "AREAS" && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <form onSubmit={handleCreateArea} className="flex flex-wrap gap-2">
            <input
              type="text"
              required
              placeholder="New Plant Area Name"
              value={areaName}
              onChange={(e) => setAreaName(e.target.value)}
              className="min-h-[42px] flex-1 rounded-lg border border-slate-300 px-3 text-sm"
            />
            <button
              type="submit"
              className="min-h-[42px] rounded-lg bg-slate-900 px-4 text-xs font-bold text-white"
            >
              Add Area
            </button>
          </form>

          <div className="divide-y divide-slate-200 rounded-lg border border-slate-200">
            {areas.map((a) => (
              <div key={a.id} className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className={a.isActive ? "font-semibold" : "text-slate-400 line-through"}>
                  {a.name}
                </span>
                <button
                  type="button"
                  onClick={() => handleToggleArea(a.id, !a.isActive)}
                  className="rounded border border-slate-300 px-3 py-1 text-xs font-semibold hover:bg-slate-100"
                >
                  {a.isActive ? "Disable" : "Enable"}
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "PERMITS" && (
        <div className="space-y-4">
          {reassignTargetId && (
            <form
              onSubmit={handleReassign}
              className="space-y-3 rounded-xl border border-indigo-200 bg-indigo-50 p-4"
            >
              <div className="text-sm font-bold text-indigo-950">Reassign Permit Manager</div>
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <select
                  required
                  value={reassignManagerId}
                  onChange={(e) => setReassignManagerId(e.target.value)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm"
                >
                  <option value="">Select New Manager</option>
                  {managers.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name}
                    </option>
                  ))}
                </select>
                <input
                  type="text"
                  required
                  placeholder="Mandatory reason (e.g. Manager on leave)"
                  value={reassignReason}
                  onChange={(e) => setReassignReason(e.target.value)}
                  className="min-h-[42px] rounded-lg border border-slate-300 bg-white px-3 text-sm sm:col-span-2"
                />
              </div>
              <div className="flex gap-2">
                <button
                  type="submit"
                  className="rounded-lg bg-indigo-700 px-4 py-2 text-xs font-bold text-white"
                >
                  Confirm Reassign
                </button>
                <button
                  type="button"
                  onClick={() => setReassignTargetId("")}
                  className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-xs font-semibold"
                >
                  Cancel
                </button>
              </div>
            </form>
          )}

          <div className="space-y-2.5">
            {permits.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-sm"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-slate-900">{p.permitNo}</span>
                    <StatusBadge status={p.status} />
                  </div>
                  <div className="mt-1 text-xs text-slate-600">
                    {p.areaOfWork} • Worker: {p.createdBy.name} • Manager: {p.assignedManager.name}
                  </div>
                </div>
                <div className="flex gap-2">
                  {p.status === "PENDING_MANAGER" && (
                    <button
                      type="button"
                      onClick={() => {
                        setReassignTargetId(p.id);
                        setReassignManagerId("");
                      }}
                      className="rounded-lg border border-indigo-300 bg-indigo-50 px-3 py-1.5 text-xs font-bold text-indigo-900"
                    >
                      Reassign Manager
                    </button>
                  )}
                  <Link
                    href={`/permits/${p.id}`}
                    className="rounded-lg bg-slate-900 px-3 py-1.5 text-xs font-bold text-white"
                  >
                    Open
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {tab === "REPORTS" && reports && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">Total Permits</div>
              <div className="mt-1 text-3xl font-bold text-slate-900">{reports.totalPermits}</div>
            </div>
            <div className="rounded-xl border border-red-200 bg-red-50/50 p-4 shadow-sm">
              <div className="text-xs font-bold uppercase text-red-700">
                Cancelled (Safety Stop)
              </div>
              <div className="mt-1 text-3xl font-bold text-red-800">
                {reports.cancelledCount}
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Avg Manager Approval Time
              </div>
              <div className="mt-1 text-3xl font-bold text-slate-900">
                {reports.avgManagerApprovalMinutes} min
              </div>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <div className="text-xs font-bold uppercase text-slate-500">
                Avg Final Approval Time
              </div>
              <div className="mt-1 text-3xl font-bold text-slate-900">
                {reports.avgFinalApprovalMinutes} min
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">Permits Per Day</h3>
              <ul className="mt-2 space-y-1 text-xs">
                {reports.perDay.map((d) => (
                  <li key={d.date} className="flex justify-between border-b border-slate-100 py-1">
                    <span>{d.date}</span>
                    <strong>{d.count}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">Permits Per Manager</h3>
              <ul className="mt-2 space-y-1 text-xs">
                {reports.perManager.map((m) => (
                  <li
                    key={m.managerName}
                    className="flex justify-between border-b border-slate-100 py-1"
                  >
                    <span>{m.managerName}</span>
                    <strong>{m.count}</strong>
                  </li>
                ))}
              </ul>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-slate-900">Permits Per Work Type</h3>
              <ul className="mt-2 space-y-1 text-xs">
                {reports.perWorkType.map((w) => (
                  <li
                    key={w.workType}
                    className="flex justify-between border-b border-slate-100 py-1"
                  >
                    <span>{w.workType}</span>
                    <strong>{w.count}</strong>
                  </li>
                ))}
              </ul>
            </div>
          </div>

          {/* Cancelled Permits Breakdown */}
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div className="rounded-xl border border-red-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-red-900">Cancelled by Category</h3>
              {reports.cancelledByCategory.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No cancelled permits.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {reports.cancelledByCategory.map((c) => (
                    <li
                      key={c.category}
                      className="flex justify-between border-b border-slate-100 py-1"
                    >
                      <span>{c.category}</span>
                      <strong>{c.count}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-red-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-red-900">Cancelled by Area</h3>
              {reports.cancelledByArea.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No cancelled permits.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {reports.cancelledByArea.map((a) => (
                    <li
                      key={a.area}
                      className="flex justify-between border-b border-slate-100 py-1"
                    >
                      <span>{a.area}</span>
                      <strong>{a.count}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
            <div className="rounded-xl border border-red-200 bg-white p-4 shadow-sm">
              <h3 className="text-sm font-bold text-red-900">Cancelled by Month</h3>
              {reports.cancelledByMonth.length === 0 ? (
                <p className="mt-2 text-xs text-slate-500">No cancelled permits.</p>
              ) : (
                <ul className="mt-2 space-y-1 text-xs">
                  {reports.cancelledByMonth.map((m) => (
                    <li
                      key={m.month}
                      className="flex justify-between border-b border-slate-100 py-1"
                    >
                      <span>{m.month}</span>
                      <strong>{m.count}</strong>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        </div>
      )}

      {tab === "AUDIT" && (
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex gap-2">
              <input
                type="text"
                placeholder="Filter by action (e.g. APPROVED)"
                value={auditFilter}
                onChange={(e) => setAuditFilter(e.target.value)}
                className="min-h-[40px] rounded-lg border border-slate-300 px-3 text-xs"
              />
              <button
                type="button"
                onClick={() => loadAuditLogs(auditFilter)}
                className="rounded-lg bg-slate-900 px-4 text-xs font-bold text-white"
              >
                Filter
              </button>
            </div>
            <a
              href={`/api/admin/audit-logs?format=csv${
                auditFilter ? `&action=${encodeURIComponent(auditFilter)}` : ""
              }`}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg border border-slate-300 px-3.5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <Download className="h-4 w-4" /> Export CSV
            </a>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-100 text-slate-700">
                <tr>
                  <th className="px-3 py-2">Time (IST)</th>
                  <th className="px-3 py-2">Action</th>
                  <th className="px-3 py-2">Actor</th>
                  <th className="px-3 py-2">Permit</th>
                  <th className="px-3 py-2">IP</th>
                  <th className="px-3 py-2">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {auditLogs.map((l) => (
                  <tr key={l.id}>
                    <td className="px-3 py-2 whitespace-nowrap">{formatIST(l.createdAt)}</td>
                    <td className="px-3 py-2 font-bold text-slate-900">{l.action}</td>
                    <td className="px-3 py-2">{l.user?.name ?? "System"}</td>
                    <td className="px-3 py-2 font-mono">{l.permit?.permitNo ?? "-"}</td>
                    <td className="px-3 py-2">{l.ip ?? "-"}</td>
                    <td className="px-3 py-2 max-w-xs truncate">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {tab === "BACKUP" && (
        <div className="space-y-5">
          <div className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <a
              href="/api/admin/backup"
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-slate-900 px-5 text-xs font-bold text-white hover:bg-slate-800"
            >
              <Download className="h-4 w-4" /> Download full backup now (JSON)
            </a>
            <button
              type="button"
              onClick={handleEmailBackupNow}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-blue-300 bg-blue-50 px-5 text-xs font-bold text-blue-900 hover:bg-blue-100"
            >
              <Mail className="h-4 w-4" /> Send Daily Backup Email Now
            </button>
            <button
              type="button"
              onClick={handleRunExpiryTick}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-slate-300 bg-white px-5 text-xs font-bold text-slate-800 hover:bg-slate-100"
            >
              <RefreshCw className="h-4 w-4" /> Run Expiry & Reminder Check Now
            </button>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-bold text-slate-900">
              Email Outbox Log (Dev / Sent Emails)
            </h3>
            <div className="space-y-2.5">
              {outbox.length === 0 ? (
                <p className="text-xs text-slate-500">No emails logged yet.</p>
              ) : (
                outbox.map((em) => (
                  <div key={em.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                    <div className="flex flex-wrap justify-between gap-2">
                      <span className="font-bold text-slate-900">{em.subject}</span>
                      <span className="rounded bg-slate-200 px-2 py-0.5 text-[10px] font-bold">
                        {em.status} • {formatIST(em.createdAt)}
                      </span>
                    </div>
                    <div className="mt-1 text-slate-600">To: {em.to}</div>
                    {em.attachmentNames && (
                      <div className="mt-0.5 text-blue-700">
                        Attachments: {em.attachmentNames}
                      </div>
                    )}
                    <pre className="mt-2 whitespace-pre-wrap rounded bg-white p-2 text-[11px] text-slate-700 border border-slate-200">
                      {em.textBody}
                    </pre>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
