"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  CheckCircle2,
  XCircle,
  AlertTriangle,
  QrCode,
  ArrowRight,
  ShieldAlert,
  ShieldCheck,
  Clock,
  Home,
  RefreshCw,
  Smartphone,
  KeyRound,
} from "lucide-react";
import { fetchWithAuth, getStoredUser } from "@/config";

export default function StudentAttendanceLandingPage() {
  const params = useParams();
  const router = useRouter();
  const rawToken = params.token as string;
  const token = rawToken ? decodeURIComponent(rawToken) : "";

  // "CHECKING" | "NEED_ENROLLMENT" | "DEVICE_MISMATCH" | "PRESENCE_INPUT" | "SUCCESS" | "ALREADY_RECORDED" | "ERROR"
  const [step, setStep] = useState<string>("CHECKING");
  const [deviceStatus, setDeviceStatus] = useState<any>(null);
  const [presenceCode, setPresenceCode] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [institutionName, setInstitutionName] = useState<string>("SmartAttend");

  useEffect(() => {
    const u = getStoredUser();
    if (u?.active_institution?.name) {
      setInstitutionName(u.active_institution.name);
    }
    if (token) {
      initSessionAndDevice();
    }
  }, [token]);

  const redirectToLogin = () => {
    router.push(`/login?redirect=${encodeURIComponent(`/attendance/${rawToken}`)}`);
  };

  const initSessionAndDevice = async () => {
    setStep("CHECKING");
    setErrorMessage("");

    try {
      const storedToken = localStorage.getItem("smartattend_device_token");
      const storedSecret = localStorage.getItem("smartattend_device_secret");

      const headers: Record<string, string> = {};
      if (storedToken) headers["X-Device-Token"] = storedToken;
      if (storedSecret) headers["X-Device-Secret"] = storedSecret;

      const res = await fetchWithAuth("/api/v1/devices/status", { headers });

      if (res.status === 401) {
        redirectToLogin();
        return;
      }

      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        throw new Error(data.detail || "Unable to verify device security status.");
      }

      const statusData = await res.json();
      setDeviceStatus(statusData);

      if (!statusData.has_trusted_device) {
        setStep("NEED_ENROLLMENT");
      } else if (!statusData.is_current_device_trusted) {
        setStep("DEVICE_MISMATCH");
      } else {
        setStep("PRESENCE_INPUT");
      }
    } catch (err: any) {
      setStep("ERROR");
      setErrorMessage(err.message || "Network error checking trusted device status.");
    }
  };

  const handleEnrollDevice = async () => {
    setLoading(true);
    setErrorMessage("");

    try {
      const res = await fetchWithAuth("/api/v1/devices/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        }),
      });

      if (res.status === 401) {
        redirectToLogin();
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "Device registration failed.");
      }

      if (data.device_token) localStorage.setItem("smartattend_device_token", data.device_token);
      if (data.device_secret) localStorage.setItem("smartattend_device_secret", data.device_secret);
      setStep("PRESENCE_INPUT");
    } catch (err: any) {
      setStep("ERROR");
      setErrorMessage(err.message || "Failed to register trusted device.");
    } finally {
      setLoading(false);
    }
  };

  const handleMarkAttendance = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setLoading(true);
    setErrorMessage("");

    const storedToken = localStorage.getItem("smartattend_device_token");
    const storedSecret = localStorage.getItem("smartattend_device_secret");

    try {
      const res = await fetchWithAuth("/api/v1/attendance/mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_token: token,
          device_token: storedToken,
          device_secret: storedSecret,
          presence_code: presenceCode.trim(),
        }),
      });

      if (res.status === 401) {
        redirectToLogin();
        return;
      }

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || "Unable to verify and mark attendance.");
      }

      setResult(data);
      setStep(data.status === "ALREADY_RECORDED" ? "ALREADY_RECORDED" : "SUCCESS");
    } catch (err: any) {
      setStep("ERROR");
      setErrorMessage(err.message || "Failed to record attendance.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-slate-900 border border-slate-800 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6">
        <div className="flex items-center justify-between border-b border-slate-800 pb-4">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <QrCode className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-blue-400">
                {institutionName}
              </p>
              <h1 className="text-base font-bold text-white">Verified Attendance Check-In</h1>
            </div>
          </div>
          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[11px] font-mono">
            15s SYNC
          </span>
        </div>

        {step === "CHECKING" && (
          <div className="py-10 text-center space-y-3">
            <RefreshCw className="w-10 h-10 text-blue-400 animate-spin mx-auto" />
            <p className="text-sm text-slate-300 font-medium">
              Verifying trusted device &amp; institution session...
            </p>
          </div>
        )}

        {step === "NEED_ENROLLMENT" && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-blue-950/40 border border-blue-500/30 space-y-2">
              <div className="flex items-center gap-2 text-blue-300 font-semibold text-sm">
                <Smartphone className="w-4 h-4" />
                Trusted Phone Registration Required
              </div>
              <p className="text-xs text-slate-300 leading-relaxed">
                Your account does not currently have an active bound device in this institution.
                Bind this device now with cryptographic credentials to mark attendance.
              </p>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleEnrollDevice}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? "Binding Trusted Device..." : "Bind This Device & Continue"}
            </button>
          </div>
        )}

        {step === "DEVICE_MISMATCH" && (
          <div className="space-y-4 text-center">
            <ShieldAlert className="w-12 h-12 text-amber-400 mx-auto" />
            <div className="space-y-1.5">
              <h2 className="text-lg font-bold text-amber-300">Untrusted Device Blocked</h2>
              <p className="text-xs text-slate-300 leading-relaxed">
                Another device is currently bound to your student enrollment
                {deviceStatus?.registered_at ? ` (registered ${deviceStatus.registered_at})` : ""}.
                Replacing your phone requires faculty or institution admin reset authorization.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push("/student")}
              className="w-full py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-sm font-semibold text-white"
            >
              Return to Student Portal
            </button>
          </div>
        )}

        {step === "PRESENCE_INPUT" && (
          <form onSubmit={handleMarkAttendance} className="space-y-4">
            <div className="p-3.5 rounded-2xl bg-emerald-950/30 border border-emerald-500/30 flex items-center gap-2.5 text-xs text-emerald-200">
              <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
              <span>Trusted phone verified. Enter the live 4-digit classroom code displayed with the QR.</span>
            </div>

            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-slate-400 mb-1.5">
                Synchronized Classroom Code
              </label>
              <div className="relative">
                <KeyRound className="w-4 h-4 text-slate-500 absolute left-3.5 top-3.5" />
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  required
                  value={presenceCode}
                  onChange={(e) => setPresenceCode(e.target.value)}
                  placeholder="Enter 4-digit code"
                  className="w-full pl-10 pr-4 py-3 rounded-xl bg-slate-950 border border-slate-700 text-center text-xl font-mono tracking-[0.35em] text-white focus:outline-none focus:border-blue-500"
                />
              </div>
              <p className="text-[11px] text-slate-400 mt-1.5 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                Both the QR code and classroom code rotate together every 15 seconds.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !presenceCode.trim()}
              className="w-full py-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-semibold flex items-center justify-center gap-2 transition"
            >
              {loading ? "Verifying Check-In..." : "Mark Attendance"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {(step === "SUCCESS" || step === "ALREADY_RECORDED") && (
          <div className="space-y-4 text-center py-2">
            <CheckCircle2
              className={`w-14 h-14 mx-auto ${
                step === "SUCCESS" ? "text-emerald-400" : "text-blue-400"
              }`}
            />
            <div>
              <h2 className="text-xl font-bold text-white">
                {step === "SUCCESS" ? "Attendance Recorded!" : "Already Recorded"}
              </h2>
              <p className="text-sm text-slate-300 mt-1">{result?.message}</p>
            </div>
            {result?.record && (
              <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 text-left text-xs space-y-1.5">
                {result.record.subject_name && (
                  <p className="text-white font-semibold">
                    {result.record.subject_code} · {result.record.subject_name}
                  </p>
                )}
                <p className="text-slate-400">
                  Student: <span className="text-slate-200">{result.record.student_name}</span> (Roll{" "}
                  {result.record.roll_no})
                </p>
                <p className="text-slate-400">
                  Status: <span className="text-emerald-400 font-semibold">{result.record.status}</span> ·{" "}
                  {result.record.timestamp}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => router.push("/student")}
              className="w-full py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold inline-flex items-center justify-center gap-2"
            >
              <Home className="w-4 h-4" />
              Back to Student Portal
            </button>
          </div>
        )}

        {step === "ERROR" && (
          <div className="space-y-4 text-center">
            {errorMessage.toLowerCase().includes("expired") ? (
              <AlertTriangle className="w-12 h-12 text-amber-400 mx-auto" />
            ) : (
              <XCircle className="w-12 h-12 text-red-400 mx-auto" />
            )}
            <div className="space-y-1">
              <h2 className="text-lg font-bold text-white">Check-In Not Completed</h2>
              <p className="text-sm text-red-300">{errorMessage}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={initSessionAndDevice}
                className="flex-1 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white"
              >
                Retry Verification
              </button>
              <button
                type="button"
                onClick={() => router.push("/student")}
                className="flex-1 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Student Portal
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
