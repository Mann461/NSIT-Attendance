"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ShieldCheck,
  Building2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Mail,
  KeyRound,
  ArrowRight,
} from "lucide-react";
import { API_BASE_URL } from "@/config";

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
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Invitation token is invalid or expired.");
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
      const data = await res.json();
      if (!res.ok) {
        setError(data.detail || "Unable to accept invitation.");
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
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center px-4 py-12">
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <Link href="/" className="inline-flex items-center gap-2 text-blue-400 font-bold text-xl">
            <ShieldCheck className="w-6 h-6" />
            SmartAttend
          </Link>
          <h1 className="text-2xl font-bold text-white">Accept Institution Invitation</h1>
          <p className="text-sm text-slate-400">
            Activate your institutional membership using the secure invite token issued by your administrator.
          </p>
        </div>

        <div className="bg-slate-900 border border-slate-800 rounded-2xl p-6 shadow-2xl space-y-5">
          {error && (
            <div className="flex items-start gap-2.5 p-3.5 rounded-xl bg-red-950/50 border border-red-500/40 text-red-200 text-sm">
              <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {accepted ? (
            <div className="space-y-4 text-center py-2">
              <CheckCircle2 className="w-12 h-12 text-emerald-400 mx-auto" />
              <div className="space-y-1">
                <h2 className="text-xl font-bold text-white">Membership Activated</h2>
                <p className="text-sm text-slate-400">
                  You are now active at{" "}
                  <span className="text-white font-semibold">{inviteInfo?.institution_name}</span> as{" "}
                  <span className="text-blue-400 font-semibold">{inviteInfo?.role}</span>.
                </p>
              </div>
              <Link
                href={`/login?institution=${encodeURIComponent(inviteInfo?.institution_slug || "")}`}
                className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold inline-flex items-center justify-center gap-2 transition"
              >
                Continue to Sign In
                <ArrowRight className="w-4 h-4" />
              </Link>
            </div>
          ) : (
            <>
              <div className="space-y-2">
                <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400">
                  Invitation Token
                </label>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <KeyRound className="w-4 h-4 text-slate-500 absolute left-3 top-3" />
                    <input
                      type="text"
                      value={tokenInput}
                      onChange={(e) => setTokenInput(e.target.value)}
                      placeholder="Paste inv_... token"
                      className="w-full pl-9 pr-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white focus:outline-none focus:border-blue-500"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={verifying || !tokenInput.trim()}
                    onClick={() => verifyToken(tokenInput)}
                    className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white transition"
                  >
                    {verifying ? "Checking..." : "Verify"}
                  </button>
                </div>
              </div>

              {inviteInfo && (
                <form onSubmit={handleAccept} className="space-y-4 pt-2 border-t border-slate-800">
                  <div className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5 text-sm">
                    <div className="flex items-center gap-2 text-blue-400 font-semibold">
                      <Building2 className="w-4 h-4" />
                      <span>{inviteInfo.institution_name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-slate-400">
                      <Mail className="w-3.5 h-3.5" />
                      <span>{inviteInfo.email}</span>
                      <span className="ml-auto px-2 py-0.5 rounded bg-blue-950 text-blue-300 font-semibold">
                        {inviteInfo.role}
                      </span>
                    </div>
                  </div>

                  {!inviteInfo.existing_account ? (
                    <>
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                          Full Name
                        </label>
                        <input
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                          Create Password (Min 8 characters)
                        </label>
                        <input
                          type="password"
                          required
                          minLength={8}
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="Create a strong password"
                          className="w-full px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-white focus:outline-none focus:border-blue-500"
                        />
                      </div>
                    </>
                  ) : (
                    <div className="p-3 rounded-xl bg-blue-950/30 border border-blue-500/30 text-xs text-blue-200">
                      This email already has a global SmartAttend account. Accepting will link{" "}
                      <span className="font-semibold">{inviteInfo.institution_name}</span> to your existing credentials.
                    </div>
                  )}

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-60 text-white font-semibold flex items-center justify-center gap-2 transition"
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
        <div className="min-h-screen bg-slate-950 text-slate-300 flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
        </div>
      }
    >
      <InviteAcceptContent />
    </Suspense>
  );
}
