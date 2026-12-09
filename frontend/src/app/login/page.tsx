"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertCircle, ArrowRight, Building2, Loader2 } from "lucide-react";
import {
  API_BASE_URL,
  formatApiError,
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

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Invalid credentials or inactive membership."));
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
      setError("Unable to reach the authentication server. Please verify backend status.");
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
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to select institution."));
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
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 flex flex-col justify-center items-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="space-y-1.5">
          <Link href="/" className="inline-flex items-center gap-2 text-stone-900 font-semibold text-sm">
            <span className="w-6 h-6 rounded bg-blue-900 text-white flex items-center justify-center font-serif text-xs font-bold">
              S
            </span>
            SmartAttend
          </Link>
          <h1 className="font-serif text-3xl font-medium text-stone-950 pt-2">
            {selectionToken ? "Choose your institution" : "Sign in to your portal"}
          </h1>
          <p className="text-sm text-stone-600">
            {selectionToken
              ? `Signed in${userName ? ` as ${userName}` : ""}. Select which campus workspace to open.`
              : "Enter your institutional email address or campus enrollment number."}
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-sm space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs leading-relaxed">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {selectionToken ? (
            <div className="space-y-2.5">
              {memberships.map((m) => (
                <button
                  key={m.institution_id}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectInstitution(m.institution_id)}
                  className="w-full text-left p-3.5 rounded-lg bg-white border border-stone-200 hover:border-blue-900 hover:bg-stone-50 transition flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-md bg-stone-100 border border-stone-200 flex items-center justify-center text-stone-700 shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-stone-900 truncate">
                        {m.institution_name}
                      </p>
                      <p className="text-xs text-stone-500">
                        {m.role} · <span className="font-mono">@{m.institution_slug}</span>
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-stone-400 shrink-0" />
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setSelectionToken(null);
                  setMemberships([]);
                  setError("");
                }}
                className="w-full pt-2 text-xs font-medium text-stone-500 hover:text-stone-800 transition"
              >
                Sign in with a different account
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Email or Enrollment No.
                </label>
                <input
                  type="text"
                  required
                  value={emailOrEnrollment}
                  onChange={(e) => setEmailOrEnrollment(e.target.value)}
                  placeholder="name@college.edu"
                  className="w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-blue-900 focus:ring-1 focus:ring-blue-900"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••"
                  className="w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-blue-900 focus:ring-1 focus:ring-blue-900"
                />
              </div>

              {showAdvancedSlug ? (
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Institution Slug <span className="text-stone-400 font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={institutionSlug}
                    onChange={(e) => setInstitutionSlug(e.target.value)}
                    placeholder="e.g. nsit-ifscs"
                    className="w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm font-mono text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-blue-900 focus:ring-1 focus:ring-blue-900"
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAdvancedSlug(true)}
                  className="text-xs text-blue-900 hover:underline font-medium"
                >
                  Specify institution slug
                </button>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Signing in...
                  </>
                ) : (
                  <>
                    Continue
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </form>
          )}
        </div>

        <div className="flex items-center justify-between text-xs text-stone-600">
          <Link href="/invite" className="hover:text-stone-900 underline underline-offset-2">
            Activate an invitation
          </Link>
          <Link href="/register-institution" className="hover:text-stone-900 underline underline-offset-2">
            Register an institution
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
        <div className="min-h-screen bg-[#F7F7F5] text-stone-500 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-blue-900" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
