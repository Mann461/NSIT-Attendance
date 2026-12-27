"use client";

import { Suspense, useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  Loader2,
  Mail,
} from "lucide-react";
import { API_BASE_URL, formatApiError, validatePasswordClient } from "@/config";
import {
  Alert,
  Badge,
  Button,
  Card,
  fieldInputClass,
  PasswordInput,
} from "@/components/ui/Primitives";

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
    setError("");

    if (!inviteInfo.existing_account) {
      const err = validatePasswordClient(password);
      if (err) {
        setError(err);
        return;
      }
    }

    setSubmitting(true);
    try {
      const payload: Record<string, any> = {
        token: tokenInput.trim(),
        password,
      };
      if (!inviteInfo.existing_account) {
        payload.full_name = fullName.trim();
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
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[460px] space-y-5">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#171B2C]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to SmartAttend
        </Link>

        <div className="space-y-1.5">
          <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-[#171B2C]">
            Activate invitation
          </h1>
          <p className="text-sm text-[#737B90]">
            Join your institution using the invite token provided by your administrator.
          </p>
        </div>

        <Card className="p-6 sm:p-7 space-y-5">
          {error && <Alert tone="danger">{error}</Alert>}

          {accepted ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#16A37A] shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-sm font-semibold text-[#0F5D46]">
                    Membership Activated
                  </h2>
                  <p className="text-xs text-[#0F5D46]/90 mt-1">
                    You are now active at{" "}
                    <span className="font-semibold">{inviteInfo?.institution_name}</span> as{" "}
                    <span className="font-mono font-semibold">{inviteInfo?.role}</span>.
                  </p>
                </div>
              </div>
              <Link
                href={`/login?institution=${encodeURIComponent(inviteInfo?.institution_slug || "")}`}
                className="block"
              >
                <Button size="lg" className="w-full">
                  Continue to Sign In
                  <ArrowRight className="w-4 h-4" />
                </Button>
              </Link>
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <label htmlFor="inv-token" className="block text-xs font-medium text-[#171B2C]">
                  Invitation Token
                </label>
                <div className="flex gap-2">
                  <input
                    id="inv-token"
                    type="text"
                    value={tokenInput}
                    onChange={(e) => setTokenInput(e.target.value)}
                    placeholder="Paste inv_... token"
                    className={`${fieldInputClass} font-mono`}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    loading={verifying}
                    disabled={!tokenInput.trim()}
                    onClick={() => verifyToken(tokenInput)}
                  >
                    Verify
                  </Button>
                </div>
              </div>

              {inviteInfo && (
                <form onSubmit={handleAccept} className="space-y-4 pt-4 border-t border-[#E8EAF1]">
                  <div className="p-3.5 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] space-y-1.5 text-sm">
                    <div className="flex items-center gap-2 font-semibold text-[#171B2C]">
                      <Building2 className="w-4 h-4 text-[#4F46E5]" />
                      <span className="truncate">{inviteInfo.institution_name}</span>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-[#737B90]">
                      <Mail className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">{inviteInfo.email}</span>
                      <Badge tone="primary" className="ml-auto">
                        {inviteInfo.role.replace(/_/g, " ")}
                      </Badge>
                    </div>
                  </div>

                  {!inviteInfo.existing_account ? (
                    <>
                      <div className="space-y-1.5">
                        <label htmlFor="inv-name" className="block text-xs font-medium text-[#171B2C]">
                          Full Name
                        </label>
                        <input
                          id="inv-name"
                          type="text"
                          required
                          value={fullName}
                          onChange={(e) => setFullName(e.target.value)}
                          placeholder="Your full name"
                          className={fieldInputClass}
                        />
                      </div>
                      <PasswordInput
                        id="inv-pwd"
                        label="Create Password"
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="8+ chars, upper, lower, digit, symbol"
                      />
                    </>
                  ) : (
                    <>
                      <Alert tone="info">
                        This email already has a SmartAttend account. Enter your existing password
                        to link <strong>{inviteInfo.institution_name}</strong>.
                      </Alert>
                      <PasswordInput
                        id="inv-existing-pwd"
                        label="Existing Account Password"
                        required
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your existing password"
                      />
                    </>
                  )}

                  <Button type="submit" loading={submitting} size="lg" className="w-full">
                    {submitting ? "Activating..." : "Accept & Activate Membership"}
                  </Button>
                </form>
              )}
            </>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function InvitePage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
        </div>
      }
    >
      <InviteAcceptContent />
    </Suspense>
  );
}
