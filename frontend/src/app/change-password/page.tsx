"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, KeyRound, ShieldCheck } from "lucide-react";
import {
  clearAuthSession,
  fetchWithAuth,
  formatApiError,
  getStoredUser,
  resolveHomeRoute,
  saveAuthSession,
  validatePasswordClient,
} from "@/config";
import { Alert, Button, Card, PasswordInput } from "@/components/ui/Primitives";
import { useToast } from "@/components/ui/Toast";

export default function ChangePasswordPage() {
  const router = useRouter();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [isMandatory, setIsMandatory] = useState(false);
  const [userEmail, setUserEmail] = useState("");

  useEffect(() => {
    const u = getStoredUser();
    if (!u) {
      router.push("/login");
      return;
    }
    setUserEmail(u.email);
    setIsMandatory(Boolean(u.must_change_password));
  }, [router]);

  const rules = [
    { label: "At least 8 characters", ok: newPassword.length >= 8 },
    { label: "One uppercase letter (A–Z)", ok: /[A-Z]/.test(newPassword) },
    { label: "One lowercase letter (a–z)", ok: /[a-z]/.test(newPassword) },
    { label: "One number (0–9)", ok: /[0-9]/.test(newPassword) },
    { label: "One special character (!@#$...)", ok: /[^A-Za-z0-9]/.test(newPassword) },
  ];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    const policyErr = validatePasswordClient(newPassword);
    if (policyErr) {
      setError(policyErr);
      return;
    }
    if (newPassword !== confirmPassword) {
      setError("New passwords do not match.");
      return;
    }
    if (currentPassword === newPassword) {
      setError("New password must be different from your current password.");
      return;
    }

    setLoading(true);
    try {
      const res = await fetchWithAuth("/api/v1/auth/change-password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          current_password: currentPassword,
          new_password: newPassword,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to update password."));
        return;
      }
      saveAuthSession(data);
      toast.success("Password updated", "Your account is now secured.");
      router.push(resolveHomeRoute(data.user));
    } catch {
      setError("Network error while changing password.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex items-center justify-center p-4 sm:p-6">
      <div className="w-full max-w-[460px] space-y-6">
        <div className="text-center space-y-2">
          <div className="w-11 h-11 rounded-2xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center mx-auto">
            <KeyRound className="w-5 h-5" />
          </div>
          <h1 className="font-heading text-2xl font-semibold text-[#171B2C]">
            {isMandatory ? "Set your new password" : "Change password"}
          </h1>
          <p className="text-sm text-[#737B90]">
            {isMandatory
              ? "For your security, you must replace your temporary password before accessing your dashboard."
              : `Update the password for ${userEmail || "your account"}.`}
          </p>
        </div>

        <Card className="p-6 sm:p-7 space-y-5">
          {isMandatory && (
            <Alert tone="warning">
              First-login security check required. Dashboard access remains locked until completed.
            </Alert>
          )}
          {error && <Alert tone="danger">{error}</Alert>}

          <form onSubmit={handleSubmit} className="space-y-4">
            <PasswordInput
              id="current-password"
              label={isMandatory ? "Temporary Password" : "Current Password"}
              autoComplete="current-password"
              required
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Enter current password"
            />
            <PasswordInput
              id="new-password"
              label="New Password"
              autoComplete="new-password"
              required
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Create a strong password"
            />
            <PasswordInput
              id="confirm-password"
              label="Confirm New Password"
              autoComplete="new-password"
              required
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              placeholder="Re-enter new password"
            />

            <div className="p-3.5 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] space-y-1.5">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737B90] mb-1">
                Password requirements
              </p>
              {rules.map((r) => (
                <div key={r.label} className="flex items-center gap-2 text-xs">
                  <span
                    className={`w-4 h-4 rounded-full flex items-center justify-center ${
                      r.ok
                        ? "bg-[#ECFDF5] text-[#16A37A]"
                        : "bg-[#E8EAF1] text-[#9CA3B5]"
                    }`}
                  >
                    <Check className="w-2.5 h-2.5" />
                  </span>
                  <span className={r.ok ? "text-[#171B2C]" : "text-[#737B90]"}>{r.label}</span>
                </div>
              ))}
            </div>

            <Button type="submit" loading={loading} size="lg" className="w-full">
              <ShieldCheck className="w-4 h-4" />
              {loading ? "Updating password..." : "Update Password & Continue"}
            </Button>
          </form>

          <div className="flex items-center justify-between pt-2 text-xs text-[#737B90]">
            {isMandatory ? (
              <button
                type="button"
                onClick={() => {
                  clearAuthSession();
                  router.push("/login");
                }}
                className="hover:text-[#DC5555] font-medium"
              >
                Sign out
              </button>
            ) : (
              <Link href={resolveHomeRoute(getStoredUser())} className="hover:text-[#4F46E5] font-medium">
                Back to workspace
              </Link>
            )}
          </div>
        </Card>
      </div>
    </div>
  );
}
