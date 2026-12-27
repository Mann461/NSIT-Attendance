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
import {
  AuthUser,
  fetchWithAuth,
  formatApiError,
  getDeviceCredentials,
  getStoredUser,
  saveDeviceCredentials,
} from "@/config";
import { Alert, Badge, Button, Card } from "@/components/ui/Primitives";

export default function StudentAttendanceLandingPage() {
  const params = useParams();
  const router = useRouter();
  const rawToken = params.token as string;
  const token = rawToken ? decodeURIComponent(rawToken) : "";

  const [step, setStep] = useState<string>("CHECKING");
  const [user, setUser] = useState<AuthUser | null>(null);
  const [deviceStatus, setDeviceStatus] = useState<any>(null);
  const [presenceCode, setPresenceCode] = useState<string>("");
  const [loading, setLoading] = useState<boolean>(false);
  const [result, setResult] = useState<any>(null);
  const [errorMessage, setErrorMessage] = useState<string>("");
  const [institutionName, setInstitutionName] = useState<string>("SmartAttend");

  const redirectToLogin = () => {
    router.push(`/login?redirect=${encodeURIComponent(`/attendance/${rawToken}`)}`);
  };

  const initSessionAndDevice = async () => {
    setStep("CHECKING");
    setErrorMessage("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (meRes.status === 401) {
        redirectToLogin();
        return;
      }
      if (!meRes.ok) {
        const d = await meRes.json().catch(() => ({}));
        throw new Error(formatApiError(d?.detail, "Unable to verify session."));
      }
      const meData = (await meRes.json()) as AuthUser;
      if (meData.must_change_password) {
        router.push("/change-password");
        return;
      }
      setUser(meData);
      if (meData.active_institution?.name) {
        setInstitutionName(meData.active_institution.name);
      }

      const creds = getDeviceCredentials(meData.id, meData.active_institution?.id);
      const headers: Record<string, string> = {};
      if (creds.token) headers["X-Device-Token"] = creds.token;
      if (creds.secret) headers["X-Device-Secret"] = creds.secret;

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

  useEffect(() => {
    const u = getStoredUser();
    if (u?.active_institution?.name) {
      setInstitutionName(u.active_institution.name);
    }
    if (token) {
      initSessionAndDevice();
    }
  }, [token]);

  const handleEnrollDevice = async () => {
    setLoading(true);
    setErrorMessage("");
    try {
      const creds = getDeviceCredentials(user?.id, user?.active_institution?.id);
      const res = await fetchWithAuth("/api/v1/devices/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_token: creds.physicalToken || undefined,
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
      if (data.device_token && data.device_secret) {
        saveDeviceCredentials(
          data.device_token,
          data.device_secret,
          user?.id,
          user?.active_institution?.id
        );
      }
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
    const creds = getDeviceCredentials(user?.id, user?.active_institution?.id);

    try {
      const res = await fetchWithAuth("/api/v1/attendance/mark", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          session_token: token,
          device_token: creds.token,
          device_secret: creds.secret,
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
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex flex-col justify-center items-center p-4 sm:p-6">
      <Card className="w-full max-w-[440px] p-6 sm:p-7 space-y-6">
        <div className="flex items-start justify-between gap-3 border-b border-[#E8EAF1] pb-4">
          <div className="min-w-0">
            <p className="text-xs font-medium text-[#4F46E5] truncate">{institutionName}</p>
            <h1 className="font-heading text-xl font-semibold text-[#171B2C] mt-0.5">
              Attendance Check-In
            </h1>
          </div>
          <Badge tone="primary">15s SYNC</Badge>
        </div>

        {step === "CHECKING" && (
          <div className="py-10 text-center space-y-3">
            <RefreshCw className="w-7 h-7 text-[#4F46E5] animate-spin mx-auto" />
            <p className="text-sm text-[#737B90]">
              Verifying trusted device and campus session...
            </p>
          </div>
        )}

        {step === "NEED_ENROLLMENT" && (
          <div className="space-y-4">
            <div className="p-4 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] space-y-2">
              <div className="flex items-center gap-2 text-[#171B2C] font-semibold text-sm">
                <Smartphone className="w-4 h-4 text-[#4F46E5]" />
                Trusted Phone Registration Required
              </div>
              <p className="text-xs text-[#64748B] leading-relaxed">
                Bind this device to your student enrollment before marking attendance. Only one
                active phone is allowed per student account.
              </p>
            </div>
            <Button size="lg" className="w-full" loading={loading} onClick={handleEnrollDevice}>
              <ShieldCheck className="w-4 h-4" />
              {loading ? "Binding Device..." : "Bind This Device & Continue"}
            </Button>
          </div>
        )}

        {step === "DEVICE_MISMATCH" && (
          <div className="space-y-4 text-center py-2">
            <div className="w-12 h-12 rounded-2xl bg-[#FFFBEB] text-[#E9A23B] flex items-center justify-center mx-auto">
              <ShieldAlert className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#171B2C]">Untrusted Device Blocked</h2>
              <p className="text-xs text-[#737B90] leading-relaxed">
                Another phone is bound to your account
                {deviceStatus?.registered_at ? ` (${deviceStatus.registered_at.slice(0, 10)})` : ""}.
                Request a device replacement from your Student Portal to switch phones.
              </p>
            </div>
            <Button variant="outline" className="w-full" onClick={() => router.push("/student")}>
              Return to Student Portal
            </Button>
          </div>
        )}

        {step === "PRESENCE_INPUT" && (
          <form onSubmit={handleMarkAttendance} className="space-y-4">
            <Alert tone="success">
              Trusted device verified. Enter the 4-digit classroom code displayed on the screen.
            </Alert>

            <div className="space-y-1.5">
              <label htmlFor="presence-code" className="block text-xs font-medium text-[#171B2C]">
                4-Digit Classroom Code
              </label>
              <input
                id="presence-code"
                type="text"
                inputMode="numeric"
                maxLength={6}
                required
                value={presenceCode}
                onChange={(e) => setPresenceCode(e.target.value)}
                placeholder="0000"
                className="w-full px-4 py-3.5 rounded-xl bg-white border border-[#E8EAF1] text-center text-2xl font-mono font-semibold tracking-[0.35em] text-[#171B2C] tabular-nums focus:outline-none focus:border-[#4F46E5] focus:ring-2 focus:ring-[#4F46E5]/15"
              />
              <p className="text-[11px] text-[#737B90] flex items-center gap-1.5 pt-1">
                <Clock className="w-3 h-3" />
                QR token and classroom code rotate every 15 seconds.
              </p>
            </div>

            <Button
              type="submit"
              variant="success"
              size="lg"
              loading={loading}
              disabled={!presenceCode.trim()}
              className="w-full"
            >
              {loading ? "Recording Attendance..." : "Submit Check-In"}
              {!loading && <ArrowRight className="w-4 h-4" />}
            </Button>
          </form>
        )}

        {(step === "SUCCESS" || step === "ALREADY_RECORDED") && (
          <div className="space-y-4 text-center py-2">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                step === "SUCCESS"
                  ? "bg-[#ECFDF5] text-[#16A37A]"
                  : "bg-[#EEF2FF] text-[#4F46E5]"
              }`}
            >
              <CheckCircle2 className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-[#171B2C]">
                {step === "SUCCESS" ? "Attendance Recorded" : "Already Recorded"}
              </h2>
              <p className="text-xs text-[#737B90] mt-1">{result?.message}</p>
            </div>
            {result?.record && (
              <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] text-left text-xs space-y-1">
                {result.record.subject_name && (
                  <p className="font-semibold text-[#171B2C]">
                    {result.record.subject_code} · {result.record.subject_name}
                  </p>
                )}
                <p className="text-[#64748B]">
                  {result.record.student_name} · Roll {result.record.roll_no}
                </p>
                <p className="font-mono text-[#737B90]">
                  {result.record.status} · {result.record.timestamp}
                </p>
              </div>
            )}
            <Button size="lg" className="w-full" onClick={() => router.push("/student")}>
              <Home className="w-4 h-4" />
              Back to Student Portal
            </Button>
          </div>
        )}

        {step === "ERROR" && (
          <div className="space-y-4 text-center py-2">
            <div
              className={`w-12 h-12 rounded-2xl flex items-center justify-center mx-auto ${
                errorMessage.toLowerCase().includes("expired")
                  ? "bg-[#FFFBEB] text-[#E9A23B]"
                  : "bg-[#FEF2F2] text-[#DC5555]"
              }`}
            >
              {errorMessage.toLowerCase().includes("expired") ? (
                <AlertTriangle className="w-6 h-6" />
              ) : (
                <XCircle className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-[#171B2C]">Check-In Not Completed</h2>
              <p className="text-xs text-[#DC5555] leading-relaxed">{errorMessage}</p>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" className="flex-1" onClick={initSessionAndDevice}>
                Retry
              </Button>
              <Button className="flex-1" onClick={() => router.push("/student")}>
                Student Portal
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
