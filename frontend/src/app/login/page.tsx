"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Building2,
  Mail,
  Lock,
  ArrowRight,
  AlertCircle,
  Loader2,
  CheckCircle2,
} from "lucide-react";
import {
  API_BASE_URL,
  MembershipSummary,
  resolveHomeRoute,
  saveAuthSession,
} from "@/config";

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectTarget = searchParams.get("redirect");
  const initialSlug = searchParams.get("institution") || "";

  const [emailOrEnrollment, setEmailOrEnrollment] = useState("");
  const [password, setPassword] = useState("");
  const [institutionSlug, setInstitutionSlug] = useState(initialSlug);
  const [showAdvancedSlug, setShowAdvancedSlug] = useState(Boolean(initialSlug));

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  // Multi-institution selection state
  const [selectionToken, setSelectionToken] = useState<string | null>(null);
  const [memberships, setMemberships] = useState<MembershipSummary[]>([]);
  const [userName, setUserName] = useState<string>("");

  useEffect(() => {
    if (initialSlug) {
      setInstitutionSlug(initialSlug);
      setShowAdvancedSlug(true);
    }
  }, [initialSlug]);

  const completeNavigation = (user: any) => {
    if (redirectTarget && redirectTarget.startsWith("/")) {
      router.push(redirectTarget);
    } else {
      router.push(resolveHomeRoute(user));
    }
  };

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const payload: Record<string, any> = {
        email_or_enrollment: emailOrEnrollment.trim(),
        password,
      };
      if (institutionSlug.trim()) {
        payload.institution_slug = institutionSlug.trim().toLowerCase();
      }

      const res = await fetch(`${API_BASE_URL}/api/v1/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(payload),
      });

      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Invalid credentials or account inactive.");
        return;
      }

      if (data.requires_institution_selection) {
        setSelectionToken(data.access_token);
        setMemberships(data.memberships || []);
        setUserName(data.user?.full_name || "");
        return;
      }

      saveAuthSession(data);
      completeNavigation(data.user);
    } catch {
      setError("Unable to reach SmartAttend authentication server.");
    } finally {
      setLoading(false);
    }
  };

  const handleSelectInstitution = async (institutionId: number) => {
    if (!selectionToken) return;
    setError("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/select-institution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${selectionToken}`,
        },
        credentials: "include",
        body: JSON.stringify({ institution_id: institutionId }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Unable to select institution.");
        return;
      }
      saveAuthSession(data);
      completeNavigation(data.user);
    } catch {
      setError("Unable to complete institution selection.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2 text-blue-400 font-bold text-xl">
            <ShieldCheck className="w-7 h-7" />
            <span>SmartAttend</span>
          </Link>
          <h1 className="text-2xl font-bold text-white">
            {selectionToken ? "Select Active Institution" : "Sign In to Your Campus"}
          </h1>
          <p className="text-sm text-slate-400">
            {selectionToken
              ? `Welcome${userName ? `, ${userName}` : ""}. Choose which institution workspace to open.`
              : "Use your global institutional email or campus enrollment identifier."}
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-950/50 border border-red-500/40 text-red-200 text-sm">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {selectionToken ? (
            <div className="space-y-3">
              {memberships.map((m) => (
                <button
                  key={m.institution_id}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectInstitution(m.institution_id)}
                  className="w-full text-left p-4 rounded-xl bg-slate-950 border border-slate-800 hover:border-blue-500/60 hover:bg-slate-800/70 transition flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-10 h-10 rounded-xl bg-blue-600/15 border border-blue-500/30 flex items-center justify-center text-blue-400 shrink-0">
                      <Building2 className="w-5 h-5" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-white truncate">{m.institution_name}</p>
                      <p className="text-xs text-slate-400">
                        Role: <span className="text-blue-300 font-semibold">{m.role}</span> · @{m.institution_slug}
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setSelectionToken(null);
                  setMemberships([]);
                  setError("");
                }}
                className="w-full py-2 text-xs text-slate-400 hover:text-slate-200 transition"
              >
                Use a different account
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Email or Enrollment No.
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input
                    type="text"
                    required
                    value={emailOrEnrollment}
                    onChange={(e) => setEmailOrEnrollment(e.target.value)}
                    placeholder="you@institution.edu"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                  <input
                    type="password"
                    required
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="••••••••"
                    className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                  />
                </div>
              </div>

              {showAdvancedSlug ? (
                <div>
                  <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                    Institution Slug (Optional)
                  </label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                    <input
                      type="text"
                      value={institutionSlug}
                      onChange={(e) => setInstitutionSlug(e.target.value)}
                      placeholder="e.g. nsit-ifscs"
                      className="w-full pl-10 pr-4 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white placeholder:text-slate-600 focus:outline-none focus:border-blue-500"
                    />
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAdvancedSlug(true)}
                  className="text-xs text-blue-400 hover:text-blue-300"
                >
                  Signing in with enrollment number or specific campus slug?
                </button>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 shadow-lg shadow-blue-900/30 transition"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Sign In
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-slate-400 px-1">
          <Link href="/invite" className="hover:text-blue-400 inline-flex items-center gap-1">
            <CheckCircle2 className="w-3.5 h-3.5" />
            Have an invitation token?
          </Link>
          <Link href="/register-institution" className="hover:text-blue-400">
            Register new institution
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
