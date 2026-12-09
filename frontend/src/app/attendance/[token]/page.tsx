"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock,
  Home,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  XCircle,
} from "lucide-react";
import { fetchWithAuth, formatApiError, getStoredUser } from "@/config";

export default function StudentAttendanceLandingPage() {
  const params = useParams();
  const router = useRouter();
  const rawToken = params.token as string;
  const token = rawToken ? decodeURIComponent(rawToken) : "";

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
        throw new Error(formatApiError(data?.detail, "Unable to verify trusted device status."));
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
        throw new Error(formatApiError(data?.detail, "Device registration failed."));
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
        throw new Error(formatApiError(data?.detail, "Unable to verify and mark attendance."));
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
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 flex flex-col justify-center items-center px-4 py-10">
      <div className="w-full max-w-md bg-white border border-stone-200 rounded-xl p-6 sm:p-7 shadow-sm space-y-6">
        <div className="flex items-start justify-between border-b border-stone-200 pb-4">
          <div>
            <p className="text-xs font-medium text-blue-900">{institutionName}</p>
            <h1 className="font-serif text-xl font-medium text-stone-950 mt-0.5">
              Classroom Attendance Check-In
            </h1>
          </div>
          <span className="px-2 py-0.5 rounded border border-stone-200 bg-stone-50 text-stone-600 text-[11px] font-mono">
            15s SYNC
          </span>
        </div>

        {step === "CHECKING" && (
          <div className="py-10 text-center space-y-3">
            <RefreshCw className="w-7 h-7 text-blue-900 animate-spin mx-auto" />
            <p className="text-sm text-stone-600">
              Verifying trusted device and campus session...
            </p>
          </div>
        )}

        {step === "NEED_ENROLLMENT" && (
          <div className="space-y-4">
            <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-1.5">
              <div className="flex items-center gap-2 text-stone-900 font-semibold text-sm">
                <Smartphone className="w-4 h-4 text-blue-900" />
                Trusted Phone Registration Required
              </div>
              <p className="text-xs text-stone-600 leading-relaxed">
                Your student enrollment does not yet have an active device bound at this
                institution. Bind this phone before marking attendance.
              </p>
            </div>

            <button
              type="button"
              disabled={loading}
              onClick={handleEnrollDevice}
              className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition"
            >
              <ShieldCheck className="w-4 h-4" />
              {loading ? "Binding Device..." : "Bind This Device & Continue"}
            </button>
          </div>
        )}

        {step === "DEVICE_MISMATCH" && (
          <div className="space-y-4 text-center py-2">
            <ShieldAlert className="w-10 h-10 text-amber-700 mx-auto" />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-stone-900">Untrusted Device Blocked</h2>
              <p className="text-xs text-stone-600 leading-relaxed">
                Another phone is already bound to your student account
                {deviceStatus?.registered_at ? ` (${deviceStatus.registered_at})` : ""}.
                Replacing your phone requires faculty or administrator reset approval.
              </p>
            </div>
            <button
              type="button"
              onClick={() => router.push("/student")}
              className="w-full py-2.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-800"
            >
              Return to Student Portal
            </button>
          </div>
        )}

        {step === "PRESENCE_INPUT" && (
          <form onSubmit={handleMarkAttendance} className="space-y-4">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 flex items-center gap-2 text-xs text-emerald-900">
              <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
              <span>Trusted device verified. Enter the classroom code shown on the projector.</span>
            </div>

            <div>
              <label className="block text-xs font-medium text-stone-700 mb-1.5">
                4-Digit Classroom Code
              </label>
              <input
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={presenceCode}
                onChange={(e) => setPresenceCode(e.target.value)}
                placeholder="0000"
                className="w-full px-4 py-3 rounded-md bg-white border border-stone-300 text-center text-2xl font-mono font-semibold tracking-[0.35em] text-stone-950 tabular-nums focus:outline-none focus:border-blue-900 focus:ring-1 focus:ring-blue-900"
              />
              <p className="text-[11px] text-stone-500 mt-1.5 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                QR token and classroom code rotate together every 15 seconds.
              </p>
            </div>

            <button
              type="submit"
              disabled={loading || !presenceCode.trim()}
              className="w-full py-2.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-sm font-medium flex items-center justify-center gap-2 transition"
            >
              {loading ? "Recording Attendance..." : "Submit Check-In"}
              <ArrowRight className="w-4 h-4" />
            </button>
          </form>
        )}

        {(step === "SUCCESS" || step === "ALREADY_RECORDED") && (
          <div className="space-y-4 text-center py-2">
            <CheckCircle2
              className={`w-11 h-11 mx-auto ${
                step === "SUCCESS" ? "text-emerald-700" : "text-blue-900"
              }`}
            />
            <div>
              <h2 className="text-lg font-semibold text-stone-950">
                {step === "SUCCESS" ? "Attendance Recorded" : "Already Recorded"}
              </h2>
              <p className="text-xs text-stone-600 mt-1">{result?.message}</p>
            </div>
            {result?.record && (
              <div className="p-3.5 rounded-lg bg-stone-50 border border-stone-200 text-left text-xs space-y-1">
                {result.record.subject_name && (
                  <p className="font-semibold text-stone-900">
                    {result.record.subject_code} · {result.record.subject_name}
                  </p>
                )}
                <p className="text-stone-600">
                  Student: {result.record.student_name} (Roll {result.record.roll_no})
                </p>
                <p className="font-mono text-stone-500">
                  {result.record.status} · {result.record.timestamp}
                </p>
              </div>
            )}
            <button
              type="button"
              onClick={() => router.push("/student")}
              className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white text-sm font-medium inline-flex items-center justify-center gap-2"
            >
              <Home className="w-4 h-4" />
              Back to Student Portal
            </button>
          </div>
        )}

        {step === "ERROR" && (
          <div className="space-y-4 text-center py-2">
            {errorMessage.toLowerCase().includes("expired") ? (
              <AlertTriangle className="w-10 h-10 text-amber-700 mx-auto" />
            ) : (
              <XCircle className="w-10 h-10 text-red-700 mx-auto" />
            )}
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-stone-900">Check-In Not Completed</h2>
              <p className="text-xs text-red-700 leading-relaxed">{errorMessage}</p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={initSessionAndDevice}
                className="flex-1 py-2 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-800"
              >
                Retry
              </button>
              <button
                type="button"
                onClick={() => router.push("/student")}
                className="flex-1 py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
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
