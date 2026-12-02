"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ShieldCheck, Lock, Mail, AlertCircle } from "lucide-react";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const nextPath = searchParams.get("next");

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [otpMode, setOtpMode] = useState(false);
  const [challengeToken, setChallengeToken] = useState("");
  const [otpCode, setOtpCode] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const rawText = await res.text();
      let data: Record<string, unknown> = {};
      try {
        data = rawText ? JSON.parse(rawText) : {};
      } catch {
        setError(`Server error (${res.status}). Check Vercel logs or database connection.`);
        return;
      }
      if (!res.ok) {
        setError(String(data.error || `Sign in failed (${res.status}).`));
        return;
      }
      if (data.requiresOtp) {
        setOtpMode(true);
        setChallengeToken(String(data.challengeToken || ""));
        return;
      }
      const target =
        data.mustChangePassword
          ? "/change-password"
          : nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
          ? nextPath
          : String(data.redirectTo || "/");
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error while signing in.");
    } finally {
      setLoading(false);
    }
  };

  const handleVerifyOtp = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const res = await fetch("/api/auth/verify-otp", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ challengeToken, code: otpCode }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Invalid OTP code.");
        return;
      }
      const target =
        data.mustChangePassword
          ? "/change-password"
          : nextPath && nextPath.startsWith("/") && !nextPath.startsWith("//")
          ? nextPath
          : data.redirectTo || "/";
      router.push(target);
      router.refresh();
    } catch {
      setError("Network error verifying OTP.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-100 px-4 py-8">
      <div className="w-full max-w-md rounded-2xl border border-slate-200 bg-white p-6 shadow-md sm:p-8">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-slate-900 text-white">
            <ShieldCheck className="h-7 w-7" />
          </div>
          <div className="text-xs font-bold uppercase tracking-widest text-blue-700">
            HL Mando • Contractor: Anand
          </div>
          <h1 className="mt-1 text-2xl font-bold text-slate-900">
            Digital Safe Work Permit
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            {otpMode ? "Enter 6-digit OTP sent to your email" : "Sign in with your assigned account"}
          </p>
        </div>

        {error && (
          <div className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {!otpMode ? (
          <form onSubmit={handleLogin} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">
                Email Address
              </label>
              <div className="relative">
                <Mail className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@hlmando.local"
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">
                Password
              </label>
              <div className="relative">
                <Lock className="pointer-events-none absolute left-3 top-3.5 h-4 w-4 text-slate-400" />
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="min-h-[46px] w-full rounded-lg border border-slate-300 pl-9 pr-3 text-sm focus:border-blue-600 focus:outline-none"
                />
              </div>
            </div>

            <div className="flex items-center justify-end">
              <Link
                href="/forgot-password"
                className="text-xs font-semibold text-blue-700 hover:underline"
              >
                Forgot password?
              </Link>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] w-full rounded-lg bg-slate-900 px-4 py-2.5 text-sm font-bold text-white hover:bg-slate-800 disabled:opacity-60"
            >
              {loading ? "Signing in..." : "Sign In"}
            </button>
          </form>
        ) : (
          <form onSubmit={handleVerifyOtp} className="space-y-4">
            <div>
              <label className="mb-1 block text-sm font-semibold text-slate-700">
                6-Digit Email OTP
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={otpCode}
                onChange={(e) => setOtpCode(e.target.value)}
                placeholder="123456"
                className="min-h-[48px] w-full rounded-lg border border-slate-300 px-4 text-center text-lg font-bold tracking-[0.4em] focus:border-blue-600 focus:outline-none"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="min-h-[48px] w-full rounded-lg bg-blue-700 px-4 py-2.5 text-sm font-bold text-white hover:bg-blue-800 disabled:opacity-60"
            >
              {loading ? "Verifying..." : "Verify & Continue"}
            </button>
            <button
              type="button"
              onClick={() => {
                setOtpMode(false);
                setOtpCode("");
              }}
              className="w-full text-center text-xs font-semibold text-slate-600 hover:underline"
            >
              Back to password login
            </button>
          </form>
        )}

        <div className="mt-6 rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600">
          <div className="font-semibold text-slate-800">Demo Seed Logins (Password@123):</div>
          <div className="mt-1 grid grid-cols-1 gap-0.5 sm:grid-cols-2">
            <span>Worker: worker1@anand.local</span>
            <span>Manager: manager1@hlmando.local</span>
            <span>Safety: safety1@hlmando.local</span>
            <span>Admin: admin@hlmando.local</span>
          </div>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-slate-100 text-sm text-slate-600">
          Loading sign in...
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
