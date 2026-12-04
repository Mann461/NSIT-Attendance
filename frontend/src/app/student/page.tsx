"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import { AuthUser, fetchWithAuth, getStoredUser } from "@/config";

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

  const loadAll = async () => {
    setLoading(true);
    setError("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (meRes.status === 401) {
        router.push("/login");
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
        setError(dErr.detail || "Unable to load student academic profile.");
      }
      if (schedRes.ok) {
        const schedJson = await schedRes.json();
        setSchedule(schedJson.lectures || []);
      }
      if (devRes.ok) setDeviceStatus(await devRes.json());
    } catch {
      setError("Network error loading student dashboard.");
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
        setError(data.detail || "Unable to register device.");
        return;
      }
      if (data.device_token) localStorage.setItem("smartattend_device_token", data.device_token);
      if (data.device_secret) localStorage.setItem("smartattend_device_secret", data.device_secret);
      setActionMsg("Trusted phone bound successfully with cryptographic credentials.");
      await loadAll();
    } finally {
      setRegisteringDevice(false);
    }
  };

  const threshold = dashboard?.min_attendance_threshold ?? 75;
  const overallPct = dashboard?.overall_percentage ?? 0;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TenantNavbar user={user} sectionTitle="Student Portal" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {dashboard?.student?.name || user?.full_name || "Student Dashboard"}
            </h1>
            <p className="text-sm text-slate-400">
              {dashboard?.student?.class_name || "Class"} · Enrollment{" "}
              <span className="font-mono text-slate-300">
                {dashboard?.student?.enrollment_no || "-"}
              </span>{" "}
              · Roll {dashboard?.student?.roll_no || "-"}
            </p>
          </div>
          <button
            type="button"
            onClick={loadAll}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {actionMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-sm">
            {actionMsg}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-sm">
            {error}
          </div>
        )}

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          </div>
        ) : (
          <>
            {/* Top Summary & Security Row */}
            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                    Overall Attendance
                  </span>
                  <GraduationCap className="w-5 h-5 text-blue-400" />
                </div>
                <div className="flex items-baseline gap-2">
                  <span
                    className={`text-4xl font-extrabold ${
                      overallPct >= threshold ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {overallPct}%
                  </span>
                  <span className="text-xs text-slate-400">
                    ({dashboard?.total_present ?? 0} / {dashboard?.total_conducted ?? 0} lectures)
                  </span>
                </div>
                <p className="text-xs text-slate-400">
                  Institution minimum requirement: <span className="text-white font-semibold">{threshold}%</span>
                </p>
              </div>

              <div className="lg:col-span-2 p-6 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2 text-sm font-bold text-white">
                    <Smartphone className="w-4 h-4 text-blue-400" />
                    Trusted Device Security Status
                  </div>
                  {deviceStatus?.has_trusted_device ? (
                    deviceStatus.is_current_device_trusted ? (
                      <p className="text-xs text-emerald-300 flex items-center gap-1.5">
                        <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0" />
                        This device is verified and bound for {dashboard?.institution?.name || "this institution"}.
                      </p>
                    ) : (
                      <p className="text-xs text-amber-300 flex items-center gap-1.5">
                        <ShieldAlert className="w-4 h-4 text-amber-400 shrink-0" />
                        Another phone is bound to your account. Ask faculty or admin to reset before binding this device.
                      </p>
                    )
                  ) : (
                    <p className="text-xs text-slate-300">
                      No trusted phone registered yet in this institution. Bind your primary phone before scanning classroom QR codes.
                    </p>
                  )}
                </div>

                {!deviceStatus?.has_trusted_device && (
                  <button
                    type="button"
                    disabled={registeringDevice}
                    onClick={handleRegisterDevice}
                    className="px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 disabled:opacity-50 text-xs font-semibold text-white shrink-0"
                  >
                    {registeringDevice ? "Registering..." : "Bind This Device"}
                  </button>
                )}
              </div>
            </div>

            {/* Subject Attendance Grid */}
            <section className="space-y-3">
              <h2 className="text-lg font-bold text-white flex items-center gap-2">
                <BookOpen className="w-5 h-5 text-blue-400" />
                Subject Breakdown
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                {(dashboard?.subject_summaries || []).map((s: any) => (
                  <div
                    key={s.subject_id}
                    className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="text-[11px] font-mono text-blue-400">{s.subject_code}</span>
                        <h3 className="font-bold text-white text-sm">{s.subject_name}</h3>
                        <p className="text-xs text-slate-400">{s.faculty_name}</p>
                      </div>
                      <span
                        className={`text-lg font-extrabold ${
                          s.percentage >= threshold ? "text-emerald-400" : "text-amber-400"
                        }`}
                      >
                        {s.percentage}%
                      </span>
                    </div>
                    <div className="h-2 rounded-full bg-slate-800 overflow-hidden">
                      <div
                        className={`h-full ${
                          s.percentage >= threshold ? "bg-emerald-500" : "bg-amber-500"
                        }`}
                        style={{ width: `${Math.min(100, s.percentage)}%` }}
                      />
                    </div>
                    <p className="text-xs text-slate-400">
                      {s.present_count} attended out of {s.total_conducted} conducted
                    </p>
                  </div>
                ))}
              </div>
            </section>

            {/* Schedule & Recent History */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h2 className="font-bold text-white flex items-center gap-2 text-base">
                  <Calendar className="w-4 h-4 text-blue-400" />
                  Today&apos;s Scheduled Lectures
                </h2>
                <div className="space-y-2.5">
                  {schedule.length === 0 ? (
                    <p className="text-xs text-slate-500">No lectures scheduled for today.</p>
                  ) : (
                    schedule.map((lec: any) => (
                      <div
                        key={lec.id}
                        className="p-3.5 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-semibold text-sm text-white">
                            {lec.subject_code} · {lec.subject_name}
                          </p>
                          <p className="text-xs text-slate-400">
                            {lec.scheduled_start} - {lec.scheduled_end} · Room {lec.room} · {lec.faculty_name}
                          </p>
                        </div>
                        <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                          {lec.status}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </section>

              <section className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
                <h2 className="font-bold text-white flex items-center gap-2 text-base">
                  <Clock className="w-4 h-4 text-emerald-400" />
                  Recent Attendance Check-Ins
                </h2>
                <div className="space-y-2.5 max-h-80 overflow-y-auto">
                  {(dashboard?.recent_history || []).length === 0 ? (
                    <p className="text-xs text-slate-500">No attendance records yet.</p>
                  ) : (
                    dashboard.recent_history.map((h: any) => (
                      <div
                        key={h.record_id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800 flex items-center justify-between gap-3"
                      >
                        <div>
                          <p className="font-semibold text-xs text-white">
                            {h.subject_code} · {h.subject_name}
                          </p>
                          <p className="text-[11px] text-slate-400">
                            {h.date} · {h.source}
                          </p>
                        </div>
                        <span className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-400">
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
    </div>
  );
}
