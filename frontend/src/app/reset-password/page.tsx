"use client";

import { Suspense, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { API_BASE_URL, formatApiError, validatePasswordClient } from "@/config";
import {
  Alert,
  Button,
  Card,
  fieldInputClass,
  PasswordInput,
} from "@/components/ui/Primitives";

function ResetPasswordForm() {
  const searchParams = useSearchParams();
  const [token, setToken] = useState(searchParams.get("token") || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const policyErr = validatePasswordClient(newPassword);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("Passwords do not match.");
      return;
    }
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/reset-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: token.trim(), new_password: newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Invalid or expired reset token."));
        return;
      }
      setDone(true);
    } catch {
      setError("Network error while resetting password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex items-center justify-center p-4">
      <div className="w-full max-w-[440px] space-y-5">
        <Link
          href="/login"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#171B2C]"
        >
          <ArrowLeft className="w-3.5 h-3.5" />
          Back to sign in
        </Link>

        <Card className="p-6 sm:p-7 space-y-5">
          <div className="space-y-1.5">
            <h1 className="font-heading text-2xl font-semibold text-[#171B2C]">
              Reset password
            </h1>
            <p className="text-sm text-[#737B90]">
              Enter your single-use reset token and choose a strong new password.
            </p>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          {done ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-[#16A37A] shrink-0 mt-0.5" />
                <p className="text-xs text-[#0F5D46]">
                  Your password has been updated. Sign in with your new credentials.
                </p>
              </div>
              <Link href="/login" className="block">
                <Button className="w-full">Continue to Sign In</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="rst-token" className="block text-xs font-medium text-[#171B2C]">
                  Reset Token
                </label>
                <input
                  id="rst-token"
                  type="text"
                  required
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="rst_..."
                  className={`${fieldInputClass} font-mono`}
                />
              </div>
              <PasswordInput
                id="rst-new"
                label="New Password"
                required
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="At least 8 chars, mixed case, digit, symbol"
              />
              <PasswordInput
                id="rst-confirm"
                label="Confirm New Password"
                required
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter new password"
              />
              <Button type="submit" loading={loading} size="lg" className="w-full">
                Reset Password
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#F7F8FC] flex items-center justify-center">
          <Loader2 className="w-5 h-5 animate-spin text-[#4F46E5]" />
        </div>
      }
    >
      <ResetPasswordForm />
    </Suspense>
  );
}
