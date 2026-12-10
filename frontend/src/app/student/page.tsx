"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Camera,
  CheckCircle2,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import { AuthUser, fetchWithAuth, formatApiError, getStoredUser } from "@/config";

export default function StudentDashboardPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [dashboard, setDashboard] = useState<any>(null);
  const [schedule, setSchedule] = useState<any[]>([]);
  const [deviceStatus, setDeviceStatus] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [registeringDevice, setRegisteringDevice] = useState(false);
  const [error, setError] = useState("");
  const [actionMsg, setActionMsg] = useState("");

  // Live QR Camera Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const [scannerStarting, setScannerStarting] = useState(false);
  const [manualQrInput, setManualQrInput] = useState("");
  const html5QrRef = useRef<any>(null);

  const loadAll = async () => {
    setLoading(true);
    setError("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (meRes.status === 401) {
        router.push("/login");
        return;
      }
      if (!meRes.ok) {
        const errData = await meRes.json().catch(() => ({}));
        setError(formatApiError(errData?.detail, "Student workspace is inactive or suspended."));
        return;
      }
      const meData = await meRes.json();
      setUser(meData);

      const storedToken = localStorage.getItem("smartattend_device_token");
      const storedSecret = localStorage.getItem("smartattend_device_secret");
      const devHeaders: Record<string, string> = {};
      if (storedToken) devHeaders["X-Device-Token"] = storedToken;
      if (storedSecret) devHeaders["X-Device-Secret"] = storedSecret;

      const todayStr = new Date().toISOString().slice(0, 10);

      const [dashRes, schedRes, devRes] = await Promise.all([
        fetchWithAuth("/api/v1/dashboard/student"),
        fetchWithAuth(`/api/v1/timetable/schedule?date=${todayStr}`),
        fetchWithAuth("/api/v1/devices/status", { headers: devHeaders }),
      ]);

      if (dashRes.ok) {
        setDashboard(await dashRes.json());
      } else {
        const dErr = await dashRes.json().catch(() => ({}));
        setError(formatApiError(dErr?.detail, "Unable to load student academic profile."));
      }
      if (schedRes.ok) {
        const schedJson = await schedRes.json();
        setSchedule(schedJson.lectures || []);
      }
      if (devRes.ok) setDeviceStatus(await devRes.json());
    } catch {
      setError("Network error loading student portal.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setUser(getStoredUser());
    loadAll();
  }, []);

  const handleRegisterDevice = async () => {
    setRegisteringDevice(true);
    setActionMsg("");
    setError("");
    try {
      const res = await fetchWithAuth("/api/v1/devices/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to register device."));
        return;
      }
      if (data.device_token) localStorage.setItem("smartattend_device_token", data.device_token);
      if (data.device_secret) localStorage.setItem("smartattend_device_secret", data.device_secret);
      setActionMsg("Trusted phone bound successfully.");
      await loadAll();
    } finally {
      setRegisteringDevice(false);
    }
  };

  const extractAttendanceToken = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    const match = trimmed.match(/\/attendance\/([^/?#]+)/i);
    if (match && match[1]) {
      return decodeURIComponent(match[1]);
    }
    return trimmed;
  };

  const stopCameraScanner = async () => {
    if (html5QrRef.current) {
      try {
        await html5QrRef.current.stop();
      } catch {
        // ignore if already stopped
      }
      try {
        html5QrRef.current.clear();
      } catch {
        // ignore
      }
      html5QrRef.current = null;
    }
  };

  useEffect(() => {
    if (!scannerOpen) {
      stopCameraScanner();
      return;
    }

    let cancelled = false;
    setScannerError("");
    setScannerStarting(true);

    const startScanner = async () => {
      try {
        const { Html5Qrcode } = await import("html5-qrcode");
        if (cancelled) return;
        const containerId = "student-qr-reader";
        const scanner = new Html5Qrcode(containerId);
        html5QrRef.current = scanner;

        await scanner.start(
          { facingMode: "environment" },
          { fps: 10, qrbox: { width: 240, height: 240 }, aspectRatio: 1.0 },
          async (decodedText: string) => {
            if (cancelled) return;
            const tok = extractAttendanceToken(decodedText);
            if (!tok) return;
            await stopCameraScanner();
            setScannerOpen(false);
            router.push(`/attendance/${encodeURIComponent(tok)}`);
          },
          () => {
            // ignore frame decode misses while scanning
          }
        );
      } catch (err: any) {
        if (!cancelled) {
          setScannerError(
            err?.message ||
              "Camera permission denied or no camera detected. Use the manual token/URL box below."
          );
        }
      } finally {
        if (!cancelled) setScannerStarting(false);
      }
    };

    const timer = setTimeout(startScanner, 80);
    return () => {
      cancelled = true;
      clearTimeout(timer);
      stopCameraScanner();
    };
  }, [scannerOpen, router]);

  const handleManualTokenSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const tok = extractAttendanceToken(manualQrInput);
    if (!tok) {
      setScannerError("Paste a valid classroom check-in URL or rotating QR token.");
      return;
    }
    setScannerOpen(false);
    router.push(`/attendance/${encodeURIComponent(tok)}`);
  };

  const threshold = dashboard?.min_attendance_threshold ?? 75;
  const overallPct = dashboard?.overall_percentage ?? 0;

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <TenantNavbar user={user} sectionTitle="Student Portal" />

      <main className="max-w-6xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <p className="text-xs font-medium text-stone-500">
              {dashboard?.student?.class_name || "Academic Cohort"} · Enrollment{" "}
              <span className="font-mono text-stone-700">
                {dashboard?.student?.enrollment_no || "—"}
              </span>{" "}
              · Roll {dashboard?.student?.roll_no || "—"}
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-950 mt-1">
              {dashboard?.student?.name || user?.full_name || "Student Record"}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setScannerOpen(true)}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white shadow-sm"
            >
              <Camera className="w-3.5 h-3.5" />
              Scan Now
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-50 border border-stone-300 text-xs font-medium text-stone-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {/* Direct Classroom Check-In Banner */}
        <div className="p-4 sm:p-5 rounded-xl bg-white border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-50 border border-blue-200 flex items-center justify-center shrink-0">
              <QrCode className="w-5 h-5 text-blue-900" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-stone-900">
                Mark Classroom Attendance
              </h2>
              <p className="text-xs text-stone-600 mt-0.5">
                Open your phone or laptop camera to scan the 15-second rotating classroom QR and enter the live 4-digit code. Sessions close automatically 5 minutes after launch.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => setScannerOpen(true)}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-medium text-white shrink-0"
          >
            <Camera className="w-4 h-4" />
            Scan Now
          </button>
        </div>

        {actionMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
            {actionMsg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-blue-900" />
          </div>
        ) : (
          <>
            {/* Summary Strip */}
            <div className="grid grid-cols-1 lg:grid-cols-3 bg-white border border-stone-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-stone-200">
              <div className="p-5 space-y-1.5">
                <p className="text-xs font-medium text-stone-500 uppercase tracking-wider">
                  Cumulative Attendance
                </p>
                <div className="flex items-baseline gap-2.5">
                  <span
                    className={`font-mono text-3xl font-bold tabular-nums ${
                      overallPct >= threshold ? "text-emerald-700" : "text-amber-700"
                    }`}
                  >
                    {overallPct}%
                  </span>
                  <span className="text-xs text-stone-500 tabular-nums">
                    ({dashboard?.total_present ?? 0} / {dashboard?.total_conducted ?? 0} lectures)
                  </span>
                </div>
                <p className="text-xs text-stone-500">
                  Minimum institutional requirement: <span className="font-semibold text-stone-800">{threshold}%</span>
                </p>
              </div>

              <div className="lg:col-span-2 p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
                    <Smartphone className="w-4 h-4 text-blue-900" />
                    Trusted Device Binding
                  </div>
                  {deviceStatus?.has_trusted_device ? (
                    deviceStatus.is_current_device_trusted ? (
                      <p className="text-xs text-emerald-800 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-700 shrink-0" />
                        This device is verified and active for {dashboard?.institution?.name || "this campus"}.
                      </p>
                    ) : (
                      <p className="text-xs text-amber-800 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-amber-700 shrink-0" />
                        Another phone is bound to your enrollment. Contact faculty or admin to reset before switching.
                      </p>
                    )
                  ) : (
                    <p className="text-xs text-stone-600">
                      No trusted phone is bound yet. Register your primary phone before scanning classroom QR codes.
                    </p>
                  )}
                </div>

                {!deviceStatus?.has_trusted_device && (
                  <button
                    type="button"
                    disabled={registeringDevice}
                    onClick={handleRegisterDevice}
                    className="px-4 py-2 rounded-md bg-blue-900 hover:bg-blue-950 disabled:opacity-50 text-xs font-medium text-white shrink-0"
                  >
                    {registeringDevice ? "Binding..." : "Bind This Device"}
                  </button>
                )}
              </div>
            </div>

            {/* Subject Attendance Ledger */}
            <section className="space-y-3">
              <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-700">
                Course Attendance Breakdown
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(dashboard?.subject_summaries || []).map((s: any) => (
                  <div
                    key={s.subject_id}
                    className="p-4 rounded-xl bg-white border border-stone-200 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-stone-500">
                          {s.subject_code}
                        </span>
                        <h3 className="font-semibold text-stone-900 text-sm">{s.subject_name}</h3>
                        <p className="text-xs text-stone-500">{s.faculty_name}</p>
                      </div>
                      <span
                        className={`font-mono text-base font-bold tabular-nums ${
                          s.percentage >= threshold ? "text-emerald-700" : "text-amber-700"
                        }`}
                      >
                        {s.percentage}%
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-stone-200 overflow-hidden">
                      <div
                        className={`h-full ${
                          s.percentage >= threshold ? "bg-emerald-600" : "bg-amber-600"
                        }`}
                        style={{ width: `${Math.min(100, s.percentage)}%` }}
                      />
                    </div>
                    <p className="text-xs text-stone-500 tabular-nums">
                      {s.present_count} attended of {s.total_conducted} conducted
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Schedule & Recent Check-ins */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/70">
                  <h2 className="font-semibold text-sm text-stone-900">
                    Today&apos;s Scheduled Lectures
                  </h2>
                </div>
                <div className="divide-y divide-stone-100">
                  {schedule.length === 0 ? (
                    <p className="p-5 text-xs text-stone-500">No lectures scheduled for today.</p>
                  ) : (
                    schedule.map((lec: any) => (
                      <div
                        key={lec.id}
                        className="px-5 py-3.5 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-medium text-sm text-stone-900">
                            <span className="font-mono text-xs text-stone-500 mr-1.5">
                              {lec.subject_code}
                            </span>
                            {lec.subject_name}
                          </p>
                          <p className="text-xs text-stone-500">
                            {lec.scheduled_start}–{lec.scheduled_end} · Room {lec.room} ·{" "}
                            {lec.faculty_name}
                          </p>
                        </div>
                        <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-stone-200 bg-stone-50 text-stone-700">
                          {lec.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="bg-white border border-stone-200 rounded-xl overflow-hidden">
                <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/70">
                  <h2 className="font-semibold text-sm text-stone-900">
                    Recent Check-In Records
                  </h2>
                </div>
                <div className="divide-y divide-stone-100 max-h-80 overflow-y-auto">
                  {(dashboard?.recent_history || []).length === 0 ? (
                    <p className="p-5 text-xs text-stone-500">No attendance check-ins recorded yet.</p>
                  ) : (
                    dashboard.recent_history.map((h: any) => (
                      <div
                        key={h.record_id}
                        className="px-5 py-3 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-medium text-xs text-stone-900">
                            {h.subject_code} · {h.subject_name}
                          </p>
                          <p className="text-[11px] font-mono text-stone-500">
                            {h.date} · {h.source}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-mono font-medium text-emerald-700">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {h.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </div>
          </>
        )}
      </main>

      {/* Live QR Camera Scanner Modal */}
      {scannerOpen && (
        <div className="fixed inset-0 z-50 bg-stone-950/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="w-full max-w-md bg-white border border-stone-200 rounded-2xl shadow-xl overflow-hidden">
            <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between bg-stone-50">
              <div className="flex items-center gap-2">
                <Camera className="w-4 h-4 text-blue-900" />
                <h2 className="text-sm font-semibold text-stone-950">
                  Scan Classroom QR Code
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close QR scanner"
                onClick={() => setScannerOpen(false)}
                className="p-1.5 rounded-md hover:bg-stone-200 text-stone-600"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-4">
              {scannerStarting && (
                <div className="py-6 flex items-center justify-center gap-2 text-xs text-stone-500">
                  <Loader2 className="w-4 h-4 animate-spin text-blue-900" />
                  Starting camera feed...
                </div>
              )}

              <div
                id="student-qr-reader"
                className="w-full rounded-xl overflow-hidden border border-stone-200 bg-stone-900 min-h-[240px]"
              />

              {scannerError && (
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  {scannerError}
                </div>
              )}

              <form onSubmit={handleManualTokenSubmit} className="pt-2 border-t border-stone-200 space-y-2">
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                  Or paste check-in URL / QR token manually
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={manualQrInput}
                    onChange={(e) => setManualQrInput(e.target.value)}
                    placeholder="https://.../attendance/rot_... or rot_..."
                    className="flex-1 px-3 py-2 rounded-md border border-stone-300 bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
                  />
                  <button
                    type="submit"
                    className="px-3.5 py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white shrink-0"
                  >
                    Continue
                  </button>
                </div>
              </form>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
