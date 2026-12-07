"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Bell,
  LogOut,
  ShieldCheck,
  KeyRound,
  CheckCheck,
  OctagonAlert,
} from "lucide-react";
import type { UserRole } from "@/lib/validation";

interface NotificationItem {
  id: string;
  permitId: string | null;
  type: string;
  message: string;
  readAt: string | null;
  createdAt: string;
}

interface PendingCancellationItem {
  ackId: string;
  permitId: string;
  permitNo: string;
  areaOfWork: string;
  reason: string | null;
  category: string | null;
  cancelledAt: string | null;
  cancelledByName: string;
}

export function AppShell({
  user,
  children,
}: {
  user: { id: string; name: string; email: string; role: UserRole };
  children: React.ReactNode;
}) {
  const router = useRouter();
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [pendingCancellations, setPendingCancellations] = useState<
    PendingCancellationItem[]
  >([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellOpen, setBellOpen] = useState(false);

  const loadNotifications = async () => {
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (!res.ok) return;
      const data = await res.json();
      setNotifications(data.notifications ?? []);
      setPendingCancellations(data.pendingCancellations ?? []);
      setUnreadCount(data.unreadCount ?? 0);
    } catch {
      // ignore transient network errors
    }
  };

  useEffect(() => {
    loadNotifications();
    const timer = setInterval(loadNotifications, 20000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const markRead = async (id?: string, all?: boolean) => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, all }),
    });
    await loadNotifications();
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const homeHref =
    user.role === "WORKER"
      ? "/worker"
      : user.role === "MANAGER"
      ? "/manager"
      : user.role === "SAFETY"
      ? "/safety"
      : "/admin";

  const showStopWorkBanner =
    (user.role === "WORKER" || user.role === "MANAGER") &&
    pendingCancellations.length > 0;

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-slate-900 text-white shadow-sm">
        <div className="mx-auto flex max-w-7xl items-center justify-between px-4 py-3">
          <Link href={homeHref} className="flex items-center gap-2.5">
            <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-blue-600 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2 text-xs font-semibold tracking-wide text-slate-300">
                <span>HL MANDO</span>
                <span>•</span>
                <span>ANAND</span>
              </div>
              <div className="text-sm font-bold leading-tight sm:text-base">
                Digital Safe Work Permit
              </div>
            </div>
          </Link>

          <div className="flex items-center gap-2 sm:gap-3">
            <div className="hidden text-right sm:block">
              <div className="text-sm font-semibold">{user.name}</div>
              <div className="text-xs text-slate-300">{user.role}</div>
            </div>

            {/* Notification Bell */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setBellOpen((o) => !o)}
                aria-label="Notifications"
                className="relative flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-slate-800 p-2 text-slate-100 hover:bg-slate-700"
              >
                <Bell className="h-5 w-5" />
                {unreadCount > 0 && (
                  <span className="absolute -right-1 -top-1 flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-600 px-1 text-[11px] font-bold text-white">
                    {unreadCount}
                  </span>
                )}
              </button>

              {bellOpen && (
                <div className="absolute right-0 mt-2 w-80 max-w-[90vw] rounded-xl border border-slate-200 bg-white text-slate-900 shadow-xl">
                  <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-2.5">
                    <span className="text-sm font-bold">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={() => markRead(undefined, true)}
                        className="inline-flex items-center gap-1 text-xs font-semibold text-blue-600 hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" /> Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
                    {notifications.length === 0 ? (
                      <div className="p-4 text-center text-xs text-slate-500">
                        No notifications yet.
                      </div>
                    ) : (
                      notifications.map((n) => (
                        <div
                          key={n.id}
                          onClick={async () => {
                            if (!n.readAt) await markRead(n.id);
                            setBellOpen(false);
                            if (n.permitId) router.push(`/permits/${n.permitId}`);
                          }}
                          className={`cursor-pointer p-3 text-xs transition hover:bg-slate-50 ${
                            !n.readAt
                              ? n.type === "PERMIT_CANCELLED"
                                ? "bg-red-50 font-semibold"
                                : "bg-blue-50/60 font-medium"
                              : "text-slate-600"
                          }`}
                        >
                          <p
                            className={`leading-snug ${
                              n.type === "PERMIT_CANCELLED" ? "text-red-900" : "text-slate-900"
                            }`}
                          >
                            {n.message}
                          </p>
                          <p className="mt-1 text-[11px] text-slate-400">
                            {new Date(n.createdAt).toLocaleString("en-IN", {
                              timeZone: "Asia/Kolkata",
                            })}
                          </p>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>

            <Link
              href="/change-password"
              title="Change Password"
              className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-lg bg-slate-800 p-2 text-slate-100 hover:bg-slate-700"
            >
              <KeyRound className="h-4 w-4" />
            </Link>

            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex min-h-[40px] items-center gap-1.5 rounded-lg bg-slate-800 px-3 py-2 text-xs font-semibold text-slate-100 hover:bg-red-700"
            >
              <LogOut className="h-4 w-4" />
              <span className="hidden sm:inline">Logout</span>
            </button>
          </div>
        </div>
      </header>

      {/* Red Full-Width Stop-Work Banner on every page until acknowledged */}
      {showStopWorkBanner && (
        <div className="w-full border-b-2 border-red-900 bg-red-700 text-white shadow-md">
          <div className="mx-auto max-w-7xl space-y-2 px-4 py-3">
            {pendingCancellations.map((c) => (
              <div
                key={c.ackId}
                className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-red-800/80 px-3.5 py-2.5"
              >
                <div className="flex items-start gap-2.5">
                  <OctagonAlert className="mt-0.5 h-5 w-5 shrink-0 text-yellow-300" />
                  <div className="text-xs sm:text-sm">
                    <div className="font-bold">
                      Permit {c.permitNo} was cancelled due to a safety issue. Stop work immediately.
                    </div>
                    <div className="mt-0.5 text-red-100">
                      Area: {c.areaOfWork} • Reason: {c.reason || "Safety stop"}
                    </div>
                  </div>
                </div>
                <Link
                  href={`/permits/${c.permitId}`}
                  className="inline-flex min-h-[38px] shrink-0 items-center rounded-lg bg-white px-4 py-1.5 text-xs font-bold text-red-900 shadow-sm hover:bg-red-50"
                >
                  Open &amp; Acknowledge
                </Link>
              </div>
            ))}
          </div>
        </div>
      )}

      <main className="mx-auto max-w-7xl px-3 py-5 sm:px-6">{children}</main>
    </div>
  );
}
