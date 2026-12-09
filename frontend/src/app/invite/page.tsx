"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  Mail,
} from "lucide-react";
import { API_BASE_URL, formatApiError } from "@/config";

interface VerifiedInvite {
  valid: boolean;
  institution_id: number;
  institution_name: string;
  institution_slug: string;
  email: string;
  full_name?: string | null;
  role: string;
  expires_at: string;
  existing_account: boolean;
}

function InviteAcceptContent() {
  const searchParams = useSearchParams();
  const initialToken = searchParams.get("token") || "";

  const [tokenInput, setTokenInput] = useState(initialToken);
  const [inviteInfo, setInviteInfo] = useState<VerifiedInvite | null>(null);
  const [fullName, setFullName] = useState("");
  const [password, setPassword] = useState("");

  const [verifying, setVerifying] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [accepted, setAccepted] = useState<any>(null);

  const verifyToken = async (tok: string) => {
    const clean = tok.trim();
    if (!clean) return;
    setVerifying(true);
    setError("");
    setInviteInfo(null);
    try {
      const res = await fetch(
        `${API_BASE_URL}/api/v1/onboarding/invites/verify?token=${encodeURIComponent(clean)}`
      );
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Invitation token is invalid or expired."));
        return;
      }
      setInviteInfo(data);
      if (data.full_name) setFullName(data.full_name);
    } catch {
      setError("Failed to verify invitation token.");
    } finally {
      setVerifying(false);
    }
  };

  useEffect(() => {
    if (initialToken) {
      setTokenInput(initialToken);
      verifyToken(initialToken);
    }
  }, [initialToken]);

  const handleAccept = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!inviteInfo) return;
    setSubmitting(true);
    setError("");
    try {
      const payload: Record<string, any> = {
        token: tokenInput.trim(),
      };
      if (!inviteInfo.existing_account) {
        payload.full_name = fullName.trim();
        payload.password = password;
      } else if (fullName.trim()) {
        payload.full_name = fullName.trim();
      }

      const res = await fetch(`${API_BASE_URL}/api/v1/onboarding/invites/accept`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to accept invitation."));
        return;
      }
      setAccepted(data);
    } catch {
      setError("Network error while activating invitation.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-900"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to SmartAttend
        </Link>

        <div className="space-y-1">
          <h1 className="font-serif text-3xl font-medium text-stone-950">
            Accept campus invitation
          </h1>
          <p className="text-sm text-stone-600">
            Activate your institutional membership with the invite token issued by your administrator.
          </p>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-6 shadow-sm space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs">
              <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {accepted ? (
            <div className="space-y-4 py-2">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-stone-900">
                    Membership Activated
                  </h2>
                  <p className="text-sm text-stone-600 mt-1">
                    You are now active at{" "}
                    <span className="font-semibold text-stone-900">
                      {inviteInfo?.institution_name}
                    </span>{" "}
                    as <span className="font-mono font-semibold text-blue-900">{inviteInfo?.role}</span>.
                  </p>
                </div>
              </div>
              <Link
                href={`/login?institution=${encodeURIComponent(inviteInfo?.institution_slug || "")}`}
                className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white text-sm font-medium inline-flex items-center justify-center gap-2 transition"
              >
                Continue to Sign In
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label className="block text-xs font-medium text-stone-700">
                  Invitation Token
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Paste inv_... token"
                    className="flex-1 px-3 py-2 rounded-md bg-white border border-stone-300 text-sm font-mono text-stone-900 focus:outline-none focus:border-blue-900"
                  />
                  <button
                    type="button"
                    disabled={verifying || !tokenInput.trim()}
                    onClick={() => verifyToken(tokenInput)}
                    className="px-3.5 py-2 rounded-md bg-stone-100 hover:bg-stone-200 border border-stone-300 disabled:opacity-50 text-xs font-medium text-stone-800 transition"
                  >
                    {verifying ? "Checking..." : "Verify"}
                  </button>
                </div>
              </div>

              {inviteInfo && (
                <form onSubmit={handleAccept} className="space-y-4 pt-4 border-t border-stone-200">
                  <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 space-y-1.5 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-stone-900">
                      <Building2 className="w-4 h-4 text-blue-900" />
                      <span>{inviteInfo.institution_name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-stone-600">
                      <Mail className="w-3.5 h-3.5 text-stone-400" />
                      <span>{inviteInfo.email}</span>
                      <span className="ml-auto px-2 py-0.5 rounded bg-white border border-stone-200 font-mono text-[11px] font-semibold text-blue-900">
                        {inviteInfo.role}
                      </span>
                    </div>
                  </div>

                  {!inviteInfo.existing_account ? (
                    <>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm text-stone-900 focus:outline-none focus:border-blue-900"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-stone-700 mb-1">
                          Create Password <span className="text-stone-400">(min 8 chars)</span>
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          className="w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm text-stone-900 focus:outline-none focus:border-blue-900"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="p-3 rounded-lg bg-blue-50 border border-blue-200 text-xs text-blue-950">
                      This email already holds a SmartAttend account. Accepting will link{" "}
                      <span className="font-semibold">{inviteInfo.institution_name}</span> to your
                      existing credentials.
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition"
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        Activating...
                      </>
                    ) : (
                      "Accept & Activate Membership"
                    )}
                  </button>
                </form>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F7F5] text-stone-500 flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-blue-900" />
        </div>
      }
    >
      <InviteAcceptContent />
    </Suspense>
  );
}
