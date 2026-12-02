import Link from "next/link";
import { ShieldAlert } from "lucide-react";
import { getRoleHomePath } from "@/lib/auth";
import type { UserRole } from "@/lib/validation";

export function AccessDenied({
  role,
  message = "You do not have permission to access this page or permit.",
}: {
  role?: UserRole;
  message?: string;
}) {
  const home = role ? getRoleHomePath(role) : "/login";
  return (
    <div className="mx-auto mt-12 max-w-lg rounded-xl border border-red-200 bg-white p-8 text-center shadow-sm">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-red-100 text-red-700">
        <ShieldAlert className="h-8 w-8" />
      </div>
      <h1 className="text-2xl font-bold text-slate-900">403 — Access Denied</h1>
      <p className="mt-2 text-sm text-slate-600">{message}</p>
      <div className="mt-6">
        <Link
          href={home}
          className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-slate-900 px-5 py-2.5 text-sm font-semibold text-white hover:bg-slate-800"
        >
          Go to My Dashboard
        </Link>
      </div>
    </div>
  );
}
