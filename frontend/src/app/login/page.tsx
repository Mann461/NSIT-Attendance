"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowRight, Building2, Loader2, ShieldCheck } from "lucide-react";
import {
  API_BASE_URL,
  formatApiError,
  MembershipSummary,
  resolveHomeRoute,
  saveAuthSession,
} from "@/config";
import {
  Alert,
  Button,
  Card,
  fieldInputClass,
  PasswordInput,
} from "@/components/ui/Primitives";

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

  const completeNavigation = (user: any, mustChange?: boolean) => {
    if (mustChange || user?.must_change_password) {
      router.push("/change-password");
      return;
    }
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
      completeNavigation(data.user, data.must_change_password);
    } catch {
      setError("Unable to reach the authentication server. Please try again.");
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
      completeNavigation(data.user, data.must_change_password);
    } catch {
      setError("Unable to complete institution selection.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[440px] space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-[#4F46E5] text-white flex items-center justify-center font-heading font-bold text-sm shadow-sm">
              S
            </div>
            <span className="font-heading font-semibold text-lg tracking-tight text-[#171B2C]">
              SmartAttend
            </span>
          </Link>
          <h1 className="font-heading text-2xl sm:text-[28px] font-semibold tracking-tight text-[#171B2C] pt-2">
            {selectionToken ? "Select campus workspace" : "Welcome back"}
          </h1>
          <p className="text-sm text-[#737B90]">
            {selectionToken
              ? `Signed in${userName ? ` as ${userName}` : ""}. Choose which institution to open.`
              : "Sign in with your institutional email or enrollment number."}
          </p>
        </div>

        <Card className="p-6 sm:p-7 space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}

          {selectionToken ? (
            <div className="space-y-2.5">
              {memberships.map((m) => (
                <button
                  key={m.institution_id}
                  type="button"
                  disabled={loading}
                  onClick={() => handleSelectInstitution(m.institution_id)}
                  className="w-full text-left p-3.5 rounded-xl bg-white border border-[#E8EAF1] hover:border-[#4F46E5] hover:bg-[#EEF2FF]/40 transition flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="w-9 h-9 rounded-lg bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center shrink-0">
                      <Building2 className="w-4 h-4" />
                    </div>
                    <div className="min-w-0">
                      <p className="font-semibold text-sm text-[#171B2C] truncate">
                        {m.institution_name}
                      </p>
                      <p className="text-xs text-[#737B90]">
                        {m.role.replace(/_/g, " ")} · <span className="font-mono">@{m.institution_slug}</span>
                      </p>
                    </div>
                  </div>
                  <ArrowRight className="w-4 h-4 text-[#4F46E5] shrink-0" />
                </button>
              ))}

              <button
                type="button"
                onClick={() => {
                  setSelectionToken(null);
                  setMemberships([]);
                  setError("");
                }}
                className="w-full pt-2 text-xs font-medium text-[#737B90] hover:text-[#171B2C] transition"
              >
                Sign in with a different account
              </button>
            </div>
          ) : (
            <form onSubmit={handleLogin} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="login-identifier" className="block text-xs font-medium text-[#171B2C]">
                  Email or Enrollment No.
                </label>
                <input
                  id="login-identifier"
                  type="text"
                  autoComplete="username"
                  required
                  value={emailOrEnrollment}
                  onChange={(e) => setEmailOrEnrollment(e.target.value)}
                  placeholder="name@college.edu"
                  className={fieldInputClass}
                />
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="login-password" className="text-xs font-medium text-[#171B2C]">
                    Password
                  </label>
                  <Link
                    href="/forgot-password"
                    className="text-xs font-medium text-[#4F46E5] hover:underline"
                  >
                    Forgot password?
                  </Link>
                </div>
                <PasswordInput
                  id="login-password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Enter your password"
                />
              </div>

              {showAdvancedSlug ? (
                <div className="space-y-1.5">
                  <label htmlFor="login-slug" className="block text-xs font-medium text-[#171B2C]">
                    Institution Slug <span className="text-[#737B90] font-normal">(optional)</span>
                  </label>
                  <input
                    id="login-slug"
                    type="text"
                    value={institutionSlug}
                    onChange={(e) => setInstitutionSlug(e.target.value)}
                    placeholder="e.g. nsit-ifscs"
                    className={`${fieldInputClass} font-mono`}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setShowAdvancedSlug(true)}
                  className="text-xs font-medium text-[#64748B] hover:text-[#4F46E5] transition"
                >
                  + Specify institution slug
                </button>
              )}

              <Button type="submit" loading={loading} size="lg" className="w-full">
                {loading ? "Signing in..." : "Sign in"}
                {!loading && <ArrowRight className="w-4 h-4" />}
              </Button>
            </form>
          )}
        </Card>

        <div className="flex items-center justify-between text-xs text-[#64748B] px-1">
          <Link href="/invite" className="hover:text-[#4F46E5] font-medium transition">
            Activate an invitation
          </Link>
          <Link href="/register-institution" className="hover:text-[#4F46E5] font-medium transition">
            Register an institution
          </Link>
        </div>

        <p className="text-center text-[11px] text-[#737B90] inline-flex w-full items-center justify-center gap-1.5">
          <ShieldCheck className="w-3.5 h-3.5 text-[#16A37A]" />
          Protected by encrypted sessions &amp; tenant isolation
        </p>
      </div>
    </div>
  );
}

export default function LoginPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
        </div>
      }
    >
      <LoginForm />
    </Suspense>
  );
}
