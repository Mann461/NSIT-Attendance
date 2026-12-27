"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Calendar,
  Camera,
  CheckCircle2,
  Clock,
  History,
  LayoutDashboard,
  Loader2,
  QrCode,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import AppShell, { NavItem } from "@/components/ui/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  fieldInputClass,
  Modal,
  Skeleton,
  StatCard,
} from "@/components/ui/Primitives";
import { useToast } from "@/components/ui/Toast";
import {
  AuthUser,
  fetchWithAuth,
  formatApiError,
  getDeviceCredentials,
  getIstDateISO,
  getStoredUser,
  saveDeviceCredentials,
} from "@/config";

type StudentTab = "overview" | "timetable" | "subjects" | "history" | "device";

export default function StudentDashboardPage() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<StudentTab>("overview");
  const [dashboard, setDashboard] = useState<any>(null);
  const [schedule, setSchedule] = useState<any[]>([]);
  const [deviceStatus, setDeviceStatus] = useState<any>(null);
  const [replacementRequests, setReplacementRequests] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [registeringDevice, setRegisteringDevice] = useState(false);
  const [error, setError] = useState("");

  // Replacement request modal
  const [reqOpen, setReqOpen] = useState(false);
  const [reqReason, setReqReason] = useState("");
  const [reqSubmitting, setReqSubmitting] = useState(false);

  // Live QR Camera Scanner state
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scannerError, setScannerError] = useState("");
  const [scannerStarting, setScannerStarting] = useState(false);
  const [manualQrInput, setManualQrInput] = useState("");
  const html5QrRef = useRef<any>(null);

  const loadAll = useCallback(async () => {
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
      const meData = (await meRes.json()) as AuthUser;
      if (meData.must_change_password) {
        router.push("/change-password");
        return;
      }
      setUser(meData);

      const creds = getDeviceCredentials(meData.id, meData.active_institution?.id);
      const devHeaders: Record<string, string> = {};
      if (creds.token) devHeaders["X-Device-Token"] = creds.token;
      if (creds.secret) devHeaders["X-Device-Secret"] = creds.secret;

      const todayStr = getIstDateISO();
      const [dashRes, schedRes, devRes, reqRes] = await Promise.all([
        fetchWithAuth("/api/v1/dashboard/student"),
        fetchWithAuth(`/api/v1/timetable/schedule?date=${todayStr}`),
        fetchWithAuth("/api/v1/devices/status", { headers: devHeaders }),
        fetchWithAuth("/api/v1/devices/requests"),
      ]);

      if (dashRes.status === 403) {
        const dErr = await dashRes.json().catch(() => ({}));
        if (String(dErr?.detail || "").includes("PASSWORD_CHANGE_REQUIRED")) {
          router.push("/change-password");
          return;
        }
        setError(formatApiError(dErr?.detail, "Access denied to student dashboard."));
      } else if (dashRes.ok) {
        setDashboard(await dashRes.json());
      }
      if (schedRes.ok) {
        const schedJson = await schedRes.json();
        setSchedule(schedJson.lectures || []);
      }
      if (devRes.ok) setDeviceStatus(await devRes.json());
      if (reqRes.ok) setReplacementRequests(await reqRes.json());
    } catch {
      setError("Network error loading student portal.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    setUser(getStoredUser());
    loadAll();
  }, [loadAll]);

  const handleRegisterDevice = async () => {
    if (!user) return;
    setRegisteringDevice(true);
    setError("");
    try {
      const creds = getDeviceCredentials(user.id, user.active_institution?.id);
      const res = await fetchWithAuth("/api/v1/devices/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          device_token: creds.physicalToken || undefined,
          user_agent: typeof navigator !== "undefined" ? navigator.userAgent : "",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const msg = formatApiError(data?.detail, "Unable to register device.");
        setError(msg);
        toast.error("Device binding failed", msg);
        return;
      }
      if (data.device_token && data.device_secret) {
        saveDeviceCredentials(
          data.device_token,
          data.device_secret,
          user.id,
          user.active_institution?.id
        );
      }
      toast.success("Trusted phone registered", "This device is now bound to your enrollment.");
      await loadAll();
    } finally {
      setRegisteringDevice(false);
    }
  };

  const handleSubmitReplacementRequest = async (e: React.FormEvent) => {
    e.preventDefault();
    setReqSubmitting(true);
    try {
      const res = await fetchWithAuth("/api/v1/devices/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ reason: reqReason.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Request failed", formatApiError(data?.detail, "Could not submit request."));
        return;
      }
      setReqOpen(false);
      setReqReason("");
      toast.success("Replacement requested", "An administrator will verify and review your request.");
      await loadAll();
    } finally {
      setReqSubmitting(false);
    }
  };

  const extractAttendanceToken = (raw: string): string => {
    const trimmed = raw.trim();
    if (!trimmed) return "";
    const match = trimmed.match(/\/attendance\/([^/?#]+)/i);
    if (match && match[1]) return decodeURIComponent(match[1]);
    return trimmed;
  };

  const stopCameraScanner = async () => {
    if (html5QrRef.current) {
      try {
        await html5QrRef.current.stop();
      } catch {
        // ignore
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
        const scanner = new Html5Qrcode("student-qr-reader");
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
          () => {}
        );
      } catch (err: any) {
        if (!cancelled) {
          setScannerError(
            err?.message ||
              "Camera access denied or unavailable. Paste the check-in URL or token below."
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

  const navItems: NavItem[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "timetable", label: "Today's Timetable", icon: Calendar, badge: schedule.length || undefined },
    { id: "subjects", label: "Subjects", icon: BookOpen },
    { id: "history", label: "Attendance History", icon: History },
    { id: "device", label: "Trusted Device", icon: Smartphone },
  ];

  const threshold = dashboard?.min_attendance_threshold ?? 75;
  const overallPct = dashboard?.overall_percentage ?? 0;
  const isEligible = overallPct >= threshold;

  const deviceVerified = Boolean(
    deviceStatus?.has_trusted_device && deviceStatus?.is_current_device_trusted
  );
  const pendingReq = replacementRequests.find((r) => r.status === "PENDING");

  return (
    <AppShell
      user={user}
      sectionTitle="Student Portal"
      navItems={navItems}
      activeId={tab}
      onSelectNav={(id) => setTab(id as StudentTab)}
      headerActions={
        <Button size="sm" onClick={() => setScannerOpen(true)}>
          <Camera className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Scan QR</span>
        </Button>
      }
    >
      <div className="space-y-6">
        {/* Page Heading */}
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#737B90]">
              {dashboard?.student?.class_name || "Academic Cohort"}
              {dashboard?.student?.enrollment_no ? ` · ${dashboard.student.enrollment_no}` : ""}
              {dashboard?.student?.roll_no ? ` · Roll ${dashboard.student.roll_no}` : ""}
            </p>
            <h1 className="font-heading text-2xl sm:text-[26px] font-semibold text-[#171B2C] mt-0.5">
              {dashboard?.student?.name || user?.full_name || "Student Dashboard"}
            </h1>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={loadAll}>
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </Button>
            <Button variant="success" size="sm" onClick={() => setScannerOpen(true)}>
              <QrCode className="w-3.5 h-3.5" />
              Mark Attendance
            </Button>
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : tab === "overview" ? (
          <div className="space-y-6">
            {/* Prominent Device Prompt if unbound */}
            {!deviceStatus?.has_trusted_device && (
              <Card className="p-5 border-[#C7D2FE] bg-[#EEF2FF]/60 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-[#4F46E5] text-white flex items-center justify-center shrink-0">
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-[#171B2C]">
                      Register your trusted device to mark attendance
                    </h2>
                    <p className="text-xs text-[#64748B] mt-0.5">
                      {deviceStatus?.status === "REVOKED"
                        ? "Your previous device was reset by an administrator. Bind this replacement phone now."
                        : "SmartAttend binds one active phone per student for proxy protection."}
                    </p>
                  </div>
                </div>
                <Button
                  loading={registeringDevice}
                  onClick={handleRegisterDevice}
                  className="shrink-0"
                >
                  <ShieldCheck className="w-4 h-4" />
                  Register This Device
                </Button>
              </Card>
            )}

            {deviceStatus?.has_trusted_device && !deviceStatus.is_current_device_trusted && (
              <Alert tone="warning">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <span>
                    This browser does not match your registered trusted phone. Use your bound
                    device to scan QR codes, or request a device replacement.
                  </span>
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => setReqOpen(true)}
                    disabled={Boolean(pendingReq)}
                    className="shrink-0"
                  >
                    {pendingReq ? "Request Pending" : "Request Replacement"}
                  </Button>
                </div>
              </Alert>
            )}

            {/* KPI Row */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Overall Attendance"
                value={`${overallPct}%`}
                hint={`${dashboard?.total_present ?? 0} of ${dashboard?.total_conducted ?? 0} lectures attended`}
                icon={CheckCircle2}
                tone={isEligible ? "success" : "warning"}
              />
              <StatCard
                label="Eligibility Status"
                value={isEligible ? "Eligible" : "At Risk"}
                hint={`Minimum requirement: ${threshold}%`}
                icon={isEligible ? ShieldCheck : ShieldAlert}
                tone={isEligible ? "success" : "danger"}
              />
              <StatCard
                label="Today's Lectures"
                value={schedule.length}
                hint="IST schedule"
                icon={Calendar}
                tone="primary"
              />
              <StatCard
                label="Device Security"
                value={deviceVerified ? "Verified" : deviceStatus?.has_trusted_device ? "Mismatch" : "Unbound"}
                hint={deviceVerified ? "Trusted phone active" : "Action required"}
                icon={Smartphone}
                tone={deviceVerified ? "success" : "warning"}
              />
            </div>

            {/* Today's Timetable & Subjects */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-6 overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#171B2C]">Today&apos;s Timetable</h2>
                  <button
                    type="button"
                    onClick={() => setTab("timetable")}
                    className="text-xs font-medium text-[#4F46E5] hover:underline"
                  >
                    View all
                  </button>
                </div>
                {schedule.length === 0 ? (
                  <EmptyState
                    icon={Calendar}
                    title="No classes scheduled today"
                    description="Check back on your next scheduled academic day."
                  />
                ) : (
                  <div className="divide-y divide-[#F1F3F9]">
                    {schedule.slice(0, 5).map((lec: any) => (
                      <div key={lec.id} className="px-5 py-3.5 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-sm font-medium text-[#171B2C] truncate">
                            <span className="font-mono text-xs text-[#737B90] mr-2">
                              {lec.subject_code}
                            </span>
                            {lec.subject_name}
                          </p>
                          <p className="text-xs text-[#737B90] mt-0.5 flex items-center gap-1.5">
                            <Clock className="w-3 h-3" />
                            {lec.scheduled_start}–{lec.scheduled_end} · Room {lec.room}
                          </p>
                        </div>
                        <Badge
                          tone={
                            lec.status === "ACTIVE"
                              ? "success"
                              : lec.status === "CANCELLED"
                              ? "danger"
                              : "neutral"
                          }
                        >
                          {lec.status}
                        </Badge>
                      </div>
                    ))}
                  </div>
                )}
              </Card>

              <Card className="lg:col-span-6 overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#171B2C]">Subject Breakdown</h2>
                  <button
                    type="button"
                    onClick={() => setTab("subjects")}
                    className="text-xs font-medium text-[#4F46E5] hover:underline"
                  >
                    See details
                  </button>
                </div>
                {(dashboard?.subject_summaries || []).length === 0 ? (
                  <EmptyState
                    icon={BookOpen}
                    title="No subject records yet"
                    description="Attendance percentages appear once lectures are conducted."
                  />
                ) : (
                  <div className="p-5 space-y-4">
                    {(dashboard?.subject_summaries || []).slice(0, 5).map((s: any) => {
                      const ok = s.percentage >= threshold;
                      return (
                        <div key={s.subject_id} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#171B2C] truncate">
                              <span className="font-mono text-[#737B90] mr-1.5">
                                {s.subject_code}
                              </span>
                              {s.subject_name}
                            </span>
                            <span
                              className={`font-semibold tabular-nums shrink-0 ${
                                ok ? "text-[#16A37A]" : "text-[#C28121]"
                              }`}
                            >
                              {s.percentage}%
                            </span>
                          </div>
                          <div className="h-2 rounded-full bg-[#F1F3F9] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                ok ? "bg-[#16A37A]" : "bg-[#E9A23B]"
                              }`}
                              style={{ width: `${Math.min(100, s.percentage)}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>
            </div>
          </div>
        ) : tab === "timetable" ? (
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EAF1]">
              <h2 className="text-sm font-semibold text-[#171B2C]">
                Today&apos;s Scheduled Lectures ({getIstDateISO()})
              </h2>
            </div>
            {schedule.length === 0 ? (
              <EmptyState
                icon={Calendar}
                title="No lectures today"
                description="Enjoy your break—no classes are scheduled on today's IST calendar."
              />
            ) : (
              <div className="divide-y divide-[#F1F3F9]">
                {schedule.map((lec: any) => (
                  <div key={lec.id} className="px-5 py-4 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-semibold text-[#171B2C]">
                        <span className="font-mono text-xs text-[#4F46E5] mr-2">
                          {lec.subject_code}
                        </span>
                        {lec.subject_name}
                      </p>
                      <p className="text-xs text-[#737B90] mt-1">
                        {lec.scheduled_start}–{lec.scheduled_end} · Room {lec.room} · {lec.faculty_name}
                      </p>
                    </div>
                    <Badge
                      tone={
                        lec.status === "ACTIVE"
                          ? "success"
                          : lec.status === "CANCELLED"
                          ? "danger"
                          : "neutral"
                      }
                    >
                      {lec.status}
                    </Badge>
                  </div>
                ))}
              </div>
            )}
          </Card>
        ) : tab === "subjects" ? (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {(dashboard?.subject_summaries || []).map((s: any) => {
              const ok = s.percentage >= threshold;
              return (
                <Card key={s.subject_id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <span className="text-[11px] font-mono text-[#737B90]">{s.subject_code}</span>
                      <h3 className="text-sm font-semibold text-[#171B2C] truncate">{s.subject_name}</h3>
                      <p className="text-xs text-[#737B90] mt-0.5">{s.faculty_name}</p>
                    </div>
                    <Badge tone={ok ? "success" : "warning"}>{s.percentage}%</Badge>
                  </div>
                  <div className="h-2 rounded-full bg-[#F1F3F9] overflow-hidden">
                    <div
                      className={`h-full rounded-full ${ok ? "bg-[#16A37A]" : "bg-[#E9A23B]"}`}
                      style={{ width: `${Math.min(100, s.percentage)}%` }}
                    />
                  </div>
                  <p className="text-xs text-[#737B90] tabular-nums">
                    {s.present_count} attended out of {s.total_conducted} conducted
                  </p>
                </Card>
              );
            })}
          </div>
        ) : tab === "history" ? (
          <Card className="overflow-hidden">
            <div className="px-5 py-4 border-b border-[#E8EAF1]">
              <h2 className="text-sm font-semibold text-[#171B2C]">Recent Check-In History</h2>
            </div>
            {(dashboard?.recent_history || []).length === 0 ? (
              <EmptyState
                icon={History}
                title="No attendance records yet"
                description="Once you scan a live classroom QR code, your check-in history appears here."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                    <tr>
                      <th className="px-5 py-3">Date</th>
                      <th className="px-5 py-3">Subject</th>
                      <th className="px-5 py-3">Source</th>
                      <th className="px-5 py-3 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {dashboard.recent_history.map((h: any) => (
                      <tr key={h.record_id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-5 py-3 font-mono text-[#64748B] tabular-nums">{h.date}</td>
                        <td className="px-5 py-3 font-medium text-[#171B2C]">
                          {h.subject_code} · {h.subject_name}
                        </td>
                        <td className="px-5 py-3 text-[#737B90]">{h.source}</td>
                        <td className="px-5 py-3 text-right">
                          <Badge tone={h.status === "PRESENT" ? "success" : "danger"}>
                            {h.status}
                          </Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : (
          <div className="space-y-6">
            <Card className="p-6 space-y-5">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <div
                    className={`w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${
                      deviceVerified
                        ? "bg-[#ECFDF5] text-[#16A37A]"
                        : "bg-[#FFFBEB] text-[#E9A23B]"
                    }`}
                  >
                    <Smartphone className="w-5 h-5" />
                  </div>
                  <div>
                    <h2 className="text-base font-semibold text-[#171B2C]">
                      {deviceVerified
                        ? "Trusted Device Active & Verified"
                        : deviceStatus?.has_trusted_device
                        ? "Different Device Detected"
                        : "No Active Device Registered"}
                    </h2>
                    <p className="text-xs text-[#737B90] mt-1 max-w-lg leading-relaxed">
                      {deviceStatus?.message ||
                        "One active device is allowed per student account to prevent proxy attendance."}
                    </p>
                    {deviceStatus?.device_token && (
                      <p className="text-[11px] font-mono text-[#64748B] mt-2">
                        Credential ID: {deviceStatus.device_token}
                      </p>
                    )}
                  </div>
                </div>
                <div className="flex flex-wrap gap-2 shrink-0">
                  {!deviceStatus?.has_trusted_device ? (
                    <Button loading={registeringDevice} onClick={handleRegisterDevice}>
                      <ShieldCheck className="w-4 h-4" />
                      Bind This Device
                    </Button>
                  ) : (
                    <Button
                      variant="outline"
                      disabled={Boolean(pendingReq)}
                      onClick={() => setReqOpen(true)}
                    >
                      {pendingReq ? "Replacement Request Pending" : "Request Device Replacement"}
                    </Button>
                  )}
                </div>
              </div>
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h3 className="text-sm font-semibold text-[#171B2C]">Replacement Request History</h3>
              </div>
              {replacementRequests.length === 0 ? (
                <EmptyState
                  icon={ShieldCheck}
                  title="No replacement requests"
                  description="If you change phones, submit a replacement request here for administrator approval."
                />
              ) : (
                <div className="divide-y divide-[#F1F3F9]">
                  {replacementRequests.map((r) => (
                    <div key={r.id} className="px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                      <div>
                        <p className="font-medium text-[#171B2C]">{r.reason}</p>
                        <p className="text-[#737B90] mt-0.5">
                          Submitted {r.created_at?.slice(0, 10)}
                          {r.review_note ? ` · Note: ${r.review_note}` : ""}
                        </p>
                      </div>
                      <Badge
                        tone={
                          r.status === "APPROVED"
                            ? "success"
                            : r.status === "REJECTED"
                            ? "danger"
                            : "warning"
                        }
                      >
                        {r.status}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </Card>
          </div>
        )}
      </div>

      {/* Device Replacement Request Modal */}
      <Modal
        open={reqOpen}
        onClose={() => setReqOpen(false)}
        title="Request Device Replacement"
        subtitle="An administrator or faculty member will verify and revoke your previous phone binding."
      >
        <form onSubmit={handleSubmitReplacementRequest} className="space-y-4">
          <div className="space-y-1.5">
            <label htmlFor="req-reason" className="block text-xs font-medium text-[#171B2C]">
              Reason for Replacement *
            </label>
            <textarea
              id="req-reason"
              required
              minLength={5}
              maxLength={500}
              rows={3}
              value={reqReason}
              onChange={(e) => setReqReason(e.target.value)}
              placeholder="e.g., Upgraded to a new phone / old device lost or repaired"
              className={fieldInputClass}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setReqOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" loading={reqSubmitting}>
              Submit Request
            </Button>
          </div>
        </form>
      </Modal>

      {/* Live QR Scanner Modal */}
      <Modal
        open={scannerOpen}
        onClose={() => setScannerOpen(false)}
        title="Scan Classroom QR Code"
        subtitle="Point your camera at the rotating QR code displayed in the classroom."
        maxWidth="max-w-md"
      >
        <div className="space-y-4">
          {scannerStarting && (
            <div className="py-4 flex items-center justify-center gap-2 text-xs text-[#737B90]">
              <Loader2 className="w-4 h-4 animate-spin text-[#4F46E5]" />
              Initializing camera feed...
            </div>
          )}

          <div
            id="student-qr-reader"
            className="w-full rounded-xl overflow-hidden border border-[#E8EAF1] bg-[#171B2C] min-h-[240px]"
          />

          {scannerError && <Alert tone="warning">{scannerError}</Alert>}

          <form
            onSubmit={handleManualTokenSubmit}
            className="pt-3 border-t border-[#E8EAF1] space-y-2"
          >
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#737B90]">
              Or paste check-in URL / token
            </label>
            <div className="flex gap-2">
              <input
                type="text"
                value={manualQrInput}
                onChange={(e) => setManualQrInput(e.target.value)}
                placeholder="https://.../attendance/rot_..."
                className={`${fieldInputClass} !py-2 !text-xs`}
              />
              <Button type="submit" size="sm">
                Open
              </Button>
            </div>
          </form>
        </div>
      </Modal>
    </AppShell>
  );
}
