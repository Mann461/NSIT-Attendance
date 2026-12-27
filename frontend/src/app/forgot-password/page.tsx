"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, MailCheck } from "lucide-react";
import { API_BASE_URL, formatApiError } from "@/config";
import { Alert, Button, Card, fieldInputClass } from "@/components/ui/Primitives";

export default function ForgotPasswordPage() {
  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [doneMsg, setDoneMsg] = useState("");

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setDoneMsg("");
    setLoading(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/forgot-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to process password reset request."));
        return;
      }
      setDoneMsg(
        data.message ||
          "If an account exists for that email, reset instructions have been prepared."
      );
    } catch {
      setError("Network error while contacting the server.");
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
              Forgot password?
            </h1>
            <p className="text-sm text-[#737B90]">
              Enter your registered institutional email to initiate a password reset.
            </p>
          </div>

          {error && <Alert tone="danger">{error}</Alert>}

          {doneMsg ? (
            <div className="space-y-4">
              <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] flex items-start gap-3">
                <MailCheck className="w-5 h-5 text-[#16A37A] shrink-0 mt-0.5" />
                <p className="text-xs text-[#0F5D46] leading-relaxed">{doneMsg}</p>
              </div>
              <Link href="/reset-password" className="block">
                <Button variant="outline" className="w-full">
                  Have a reset token? Reset password
                </Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-4">
              <div className="space-y-1.5">
                <label htmlFor="fp-email" className="block text-xs font-medium text-[#171B2C]">
                  Institutional Email
                </label>
                <input
                  id="fp-email"
                  type="email"
                  required
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="name@college.edu"
                  className={fieldInputClass}
                />
              </div>
              <Button type="submit" loading={loading} size="lg" className="w-full">
                Request Reset
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
