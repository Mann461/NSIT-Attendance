"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Clock,
  Copy,
  FileSpreadsheet,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  Maximize2,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Search,
  Smartphone,
  StopCircle,
  Trash2,
  UserPlus,
  Users,
  XCircle,
} from "lucide-react";
import AppShell, { NavItem } from "@/components/ui/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  fieldInputClass,
  fieldSelectClass,
  Modal,
  Skeleton,
  StatCard,
} from "@/components/ui/Primitives";
import { useToast } from "@/components/ui/Toast";
import AttendanceQRCode from "@/components/AttendanceQRCode";
import SubjectReportExportBar from "@/components/SubjectReportExportBar";
import {
  AuthUser,
  fetchWithAuth,
  formatApiError,
  getIstDateISO,
  getStoredUser,
  getWsUrl,
} from "@/config";

type CrTab = "overview" | "live" | "students" | "devices" | "academics" | "exports";

const DAY_NAMES = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

export default function ClassCrPanelPage() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<CrTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Class-scoped data
  const [classInfo, setClassInfo] = useState<any>(null);
  const [summary, setSummary] = useState<any>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() => getIstDateISO());
  const [durationMins, setDurationMins] = useState<number>(5);
  const [lectures, setLectures] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [timetable, setTimetable] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [studentTotal, setStudentTotal] = useState(0);
  const [studentSearch, setStudentSearch] = useState("");
  const [devices, setDevices] = useState<any[]>([]);
  const [deviceRequests, setDeviceRequests] = useState<any[]>([]);

  // Live QR session state
  const [activeSession, setActiveSession] = useState<any>(null);
  const [liveWindow, setLiveWindow] = useState<{
    rotating_token: string;
    presence_code: string;
    window_index: number;
    window_seconds: number;
    seconds_remaining: number;
    fetched_at_ms: number;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(15);
  const [sessionRemainingSecs, setSessionRemainingSecs] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  // Student add & credential modal
  const [stuEmail, setStuEmail] = useState("");
  const [stuName, setStuName] = useState("");
  const [stuEnroll, setStuEnroll] = useState("");
  const [stuRoll, setStuRoll] = useState("");
  const [addingStu, setAddingStu] = useState(false);
  const [credModal, setCredModal] = useState<{
    full_name: string;
    email: string;
    role: string;
    temporary_password: string;
    context?: string;
  } | null>(null);

  // Academics forms
  const [subCode, setSubCode] = useState("");
  const [subName, setSubName] = useState("");
  const [subType, setSubType] = useState("THEORY");
  const [ttSubjectId, setTtSubjectId] = useState("");
  const [ttFacultyId, setTtFacultyId] = useState("");
  const [ttDay, setTtDay] = useState(0);
  const [ttStart, setTtStart] = useState("09:30");
  const [ttEnd, setTtEnd] = useState("10:25");
  const [ttRoom, setTtRoom] = useState("101");

  // Confirmations
  const [confirmDeviceReset, setConfirmDeviceReset] = useState<{ id: number; name: string } | null>(null);
  const [confirmRemoveStu, setConfirmRemoveStu] = useState<{ id: number; name: string; enroll: string } | null>(null);

  const fetchingQrRef = useRef(false);
  const qrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionCloseRef = useRef(false);
  const activeSessionRef = useRef<any>(null);
  activeSessionRef.current = activeSession;

  const calcFallbackWindowRemaining = (windowSeconds = 15) => {
    const nowSec = Math.floor(Date.now() / 1000);
    return Math.max(1, windowSeconds - (nowSec % windowSeconds));
  };

  const applyWindowPayload = useCallback((payload: any) => {
    if (!payload?.rotating_token) return null;
    const winSecs =
      typeof payload.window_seconds === "number" && payload.window_seconds > 0
        ? payload.window_seconds
        : 15;
    const rem =
      typeof payload.seconds_remaining === "number" && Number.isFinite(payload.seconds_remaining)
        ? Math.max(0, payload.seconds_remaining)
        : calcFallbackWindowRemaining(winSecs);
    setLiveWindow({
      rotating_token: payload.rotating_token,
      presence_code: payload.presence_code || "----",
      window_index:
        typeof payload.window_index === "number"
          ? payload.window_index
          : Math.floor(Date.now() / 1000 / winSecs),
      window_seconds: winSecs,
      seconds_remaining: rem,
      fetched_at_ms: Date.now(),
    });
    setSecondsLeft(rem);
    return rem;
  }, []);

  const loadSessionByToken = useCallback(
    async (tokenOrId: string | number) => {
      const res = await fetchWithAuth(`/api/v1/attendance/session/${tokenOrId}/details`);
      if (res.ok) {
        const details = await res.json();
        setActiveSession(details);
        if (details.status === "ACTIVE") {
          sessionCloseRef.current = false;
          setSessionRemainingSecs(
            typeof details.remaining_seconds === "number"
              ? Math.max(0, details.remaining_seconds)
              : (details.duration_minutes || 5) * 60
          );
          if (details.rotating_token) applyWindowPayload(details);
        } else {
          setSessionRemainingSecs(0);
          setLiveWindow(null);
        }
      }
    },
    [applyWindowPayload]
  );

  const loadAll = useCallback(
    async (dateStr = selectedDate, searchStr = studentSearch) => {
      setLoading(true);
      setError("");
      try {
        const meRes = await fetchWithAuth("/api/v1/auth/me");
        if (meRes.status === 401) {
          router.push("/login");
          return;
        }
        const me = (await meRes.json()) as AuthUser;
        if (me.must_change_password) {
          router.push("/change-password");
          return;
        }
        setUser(me);
        const role = (me.active_role || me.role || "").toUpperCase();
        if (role !== "CLASS_CR" && role !== "INSTITUTION_ADMIN" && role !== "ADMIN") {
          setError("Class CR privileges required.");
          return;
        }

        const [clsRes, sumRes, schedRes, stuRes, subRes, facRes, ttRes, devRes, reqRes] = await Promise.all([
          fetchWithAuth("/api/v1/institutions/current/classes"),
          fetchWithAuth("/api/v1/dashboard/admin"),
          fetchWithAuth(`/api/v1/timetable/schedule?date=${dateStr}`),
          fetchWithAuth(
            `/api/v1/institutions/current/students?limit=200${
              searchStr.trim() ? `&search=${encodeURIComponent(searchStr.trim())}` : ""
            }`
          ),
          fetchWithAuth("/api/v1/institutions/current/subjects"),
          fetchWithAuth("/api/v1/institutions/current/faculty"),
          fetchWithAuth("/api/v1/institutions/current/timetable"),
          fetchWithAuth("/api/v1/devices"),
          fetchWithAuth("/api/v1/devices/requests"),
        ]);

        if (clsRes.ok) {
          const cl = await clsRes.json();
          const list = Array.isArray(cl) ? cl : [];
          setClassInfo(list[0] || null);
          if (list[0]?.room_no) setTtRoom(list[0].room_no);
        }
        if (sumRes.ok) setSummary(await sumRes.json());
        if (schedRes.ok) {
          const sd = await schedRes.json();
          const lecs = Array.isArray(sd?.lectures) ? sd.lectures : [];
          setLectures(lecs);
          const running = lecs.find((l: any) => l.session_status === "ACTIVE");
          if (running && !activeSessionRef.current) {
            await loadSessionByToken(running.active_session_token);
          }
        }
        if (stuRes.ok) {
          const st = await stuRes.json();
          setStudents(st.items || []);
          setStudentTotal(st.total || 0);
        }
        if (subRes.ok) {
          const sb = await subRes.json();
          const slist = Array.isArray(sb) ? sb : [];
          setSubjects(slist);
          if (slist.length > 0 && !ttSubjectId) setTtSubjectId(String(slist[0].id));
        }
        if (facRes.ok) {
          const fl = await facRes.json();
          const flist = Array.isArray(fl) ? fl : [];
          setFacultyList(flist);
          if (flist.length > 0 && !ttFacultyId) setTtFacultyId(String(flist[0].id));
        }
        if (ttRes.ok) setTimetable(await ttRes.json());
        if (devRes.ok) setDevices(await devRes.json());
        if (reqRes.ok) setDeviceRequests(await reqRes.json());
      } catch {
        setError("Unable to load Class CR panel.");
      } finally {
        setLoading(false);
      }
    },
    [router, selectedDate, studentSearch, loadSessionByToken, ttSubjectId, ttFacultyId]
  );

  useEffect(() => {
    setUser(getStoredUser());
    loadAll();
  }, [loadAll]);

  // Synchronized 15s QR rotation
  useEffect(() => {
    if (!activeSession || activeSession.status !== "ACTIVE") return;
    let cancelled = false;
    const sessionId = activeSession.session_id;
    const fetchLiveQr = async () => {
      if (fetchingQrRef.current || cancelled) return;
      fetchingQrRef.current = true;
      try {
        const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/rotating-token`);
        if (res.ok && !cancelled) {
          const data = await res.json();
          const rem = applyWindowPayload(data);
          const delayMs = rem !== null ? Math.max(400, rem * 1000 + 250) : 5000;
          if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
          qrTimerRef.current = setTimeout(fetchLiveQr, delayMs);
        }
      } finally {
        fetchingQrRef.current = false;
      }
    };
    fetchLiveQr();

    const ws = new WebSocket(getWsUrl(sessionId));
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data);
        if (msg?.type === "attendance_marked" || msg?.type === "attendance_edited") {
          loadSessionByToken(sessionId);
        }
      } catch {
        // ignore
      }
    };

    const tick = setInterval(() => {
      setSecondsLeft((s) => (s > 0 ? s - 1 : 0));
      setSessionRemainingSecs((s) => (s !== null && s > 0 ? s - 1 : s));
    }, 1000);

    return () => {
      cancelled = true;
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      clearInterval(tick);
      ws.close();
    };
  }, [activeSession?.session_id, activeSession?.status, applyWindowPayload, loadSessionByToken]);

  const handleConfirmLecture = async (lectureId: number, status: "CONFIRMED" | "CANCELLED") => {
    setBusyId(lectureId);
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/lecture/${lectureId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status }),
      });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        toast.error("Action failed", formatApiError(d?.detail));
        return;
      }
      toast.success(status === "CONFIRMED" ? "Lecture confirmed" : "Lecture cancelled");
      await loadAll(selectedDate);
    } finally {
      setBusyId(null);
    }
  };

  const handleStartSession = async (lectureId: number) => {
    setBusyId(lectureId);
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/lecture/${lectureId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ duration_minutes: durationMins }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Could not start session", formatApiError(data?.detail));
        return;
      }
      await loadSessionByToken(data.session_id || data.token);
      setTab("live");
      toast.success("15s QR Session Live");
      await loadAll(selectedDate);
    } finally {
      setBusyId(null);
    }
  };

  const handleRotateCodeNow = async () => {
    if (!activeSession) return;
    const res = await fetchWithAuth(
      `/api/v1/attendance/session/${activeSession.session_id}/presence-code/rotate`,
      { method: "POST" }
    );
    if (res.ok) {
      await loadSessionByToken(activeSession.session_id);
      toast.success("Classroom code rotated");
    }
  };

  const handleCloseSession = async () => {
    if (!activeSession) return;
    const res = await fetchWithAuth(
      `/api/v1/attendance/session/${activeSession.session_id}/close`,
      { method: "POST" }
    );
    if (res.ok) {
      toast.success("Session closed", "Unmarked students recorded as absent.");
      await loadSessionByToken(activeSession.session_id);
      await loadAll(selectedDate);
    }
  };

  const handleManualOverride = async (studentId: number, status: "PRESENT" | "ABSENT") => {
    if (!activeSession) return;
    const res = await fetchWithAuth(
      `/api/v1/attendance/session/${activeSession.session_id}/edit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: studentId, status, remarks: "Class CR attendance update" }),
      }
    );
    if (res.ok) {
      toast.success(`Marked ${status}`);
      await loadSessionByToken(activeSession.session_id);
    }
  };

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    setAddingStu(true);
    try {
      const res = await fetchWithAuth("/api/v1/onboarding/accounts/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: stuEmail.trim(),
          full_name: stuName.trim(),
          role: "STUDENT",
          onboarding_mode: "direct",
          enrollment_no: stuEnroll.trim() || undefined,
          roll_no: stuRoll.trim() || undefined,
          class_id: classInfo?.id || user?.cr_class_id || undefined,
          semester: classInfo?.semester || "I",
          branch: classInfo?.department || classInfo?.name || "General",
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Failed to add student", formatApiError(d?.detail));
        return;
      }
      setStuEmail("");
      setStuName("");
      setStuEnroll("");
      setStuRoll("");
      if (d.temporary_password) {
        setCredModal({
          full_name: d.full_name,
          email: d.email,
          role: "STUDENT",
          temporary_password: d.temporary_password,
          context: "Student added to your class with mandatory first-login password change.",
        });
      } else {
        toast.success("Student added");
      }
      await loadAll();
    } finally {
      setAddingStu(false);
    }
  };

  const handleResetMemberPassword = async (membershipId: number | null, fullName: string, email: string) => {
    if (!membershipId) return;
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/reset-password`, {
      method: "POST",
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error("Reset failed", formatApiError(d?.detail));
      return;
    }
    setCredModal({
      full_name: fullName || d.full_name,
      email: email || d.email,
      role: d.role,
      temporary_password: d.temporary_password,
      context: "Temporary password reset issued.",
    });
  };

  const executeDeviceReset = async () => {
    if (!confirmDeviceReset) return;
    const res = await fetchWithAuth("/api/v1/devices/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: confirmDeviceReset.id,
        reason: "Class CR authorized device reset",
      }),
    });
    if (res.ok) {
      toast.success("Device revoked", `${confirmDeviceReset.name} may now register a new phone.`);
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Reset failed", formatApiError(d?.detail));
    }
    setConfirmDeviceReset(null);
  };

  const executeRemoveStudent = async () => {
    if (!confirmRemoveStu) return;
    const res = await fetchWithAuth(`/api/v1/institutions/current/students/${confirmRemoveStu.id}`, {
      method: "DELETE",
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success("Student removed", d.message);
      await loadAll();
    } else {
      toast.error("Remove failed", formatApiError(d?.detail));
    }
    setConfirmRemoveStu(null);
  };

  const handleReviewDeviceRequest = async (requestId: number, decision: "APPROVE" | "REJECT") => {
    const res = await fetchWithAuth(`/api/v1/devices/requests/${requestId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        review_note: decision === "APPROVE" ? "Approved by Class CR" : "Rejected by Class CR",
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success(decision === "APPROVE" ? "Approved" : "Rejected", d.message);
      await loadAll();
    } else {
      toast.error("Review failed", formatApiError(d?.detail));
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithAuth("/api/v1/institutions/current/subjects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: subCode.trim(), name: subName.trim(), credits: 3, subject_type: subType }),
    });
    if (res.ok) {
      setSubCode("");
      setSubName("");
      toast.success("Subject created");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Failed", formatApiError(d?.detail));
    }
  };

  const handleCreateTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    const targetClassId = classInfo?.id || user?.cr_class_id;
    if (!targetClassId) return;
    const res = await fetchWithAuth("/api/v1/institutions/current/timetable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        class_id: Number(targetClassId),
        subject_id: Number(ttSubjectId),
        faculty_id: Number(ttFacultyId),
        day_of_week: Number(ttDay),
        start_time: ttStart,
        end_time: ttEnd,
        room: ttRoom.trim(),
        effective_from: classInfo?.term_start || "2026-07-01",
        effective_until: classInfo?.term_end || "2027-06-30",
      }),
    });
    if (res.ok) {
      toast.success("Timetable slot added");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Failed", formatApiError(d?.detail));
    }
  };

  const activeCount = lectures.filter((l) => l.session_status === "ACTIVE").length;
  const pendingDevReqs = deviceRequests.filter((r) => r.status === "PENDING").length;

  const navItems: NavItem[] = [
    { id: "overview", label: "Class & Schedule", icon: LayoutDashboard, badge: lectures.length || undefined },
    { id: "live", label: "Live QR & Attendance", icon: QrCode, badge: activeCount || undefined },
    { id: "students", label: "Class Students", icon: GraduationCap, badge: studentTotal || undefined },
    { id: "devices", label: "Devices & Requests", icon: Smartphone, badge: pendingDevReqs || undefined },
    { id: "academics", label: "Timetable & Subjects", icon: BookOpen },
    { id: "exports", label: "Reports & Exports", icon: FileSpreadsheet },
  ];

  const classLabel = classInfo
    ? `Sem ${classInfo.semester} · ${classInfo.name} (${classInfo.code})`
    : user?.cr_class_name
    ? `${user.cr_class_name} (${user.cr_class_code || ""})`
    : "Assigned Class";

  return (
    <AppShell
      user={user}
      sectionTitle="Class CR Panel"
      navItems={navItems}
      activeId={tab}
      onSelectNav={(id) => setTab(id as CrTab)}
      headerActions={
        <Button variant="outline" size="sm" onClick={() => loadAll(selectedDate)}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#4F46E5]">Class Representative Control Plane</p>
            <h1 className="font-heading text-2xl sm:text-[26px] font-semibold text-[#171B2C] mt-0.5">
              {classLabel}
            </h1>
          </div>
          {tab === "overview" && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="date"
                aria-label="Select schedule date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="px-3 py-1.5 rounded-[10px] bg-white border border-[#E8EAF1] text-xs text-[#171B2C]"
              />
              <select
                aria-label="Session duration"
                value={durationMins}
                onChange={(e) => setDurationMins(Number(e.target.value))}
                className={`${fieldSelectClass} !w-auto !py-1.5 !text-xs`}
              >
                <option value={5}>5 min session</option>
                <option value={10}>10 min session</option>
                <option value={15}>15 min session</option>
                <option value={30}>30 min session</option>
              </select>
            </div>
          )}
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {loading && !summary ? (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : tab === "overview" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Class Attendance"
                value={`${summary?.overall_class_attendance ?? 0}%`}
                hint={`Min ${summary?.min_attendance_threshold ?? 75}% required`}
                icon={CheckCircle2}
                tone={(summary?.overall_class_attendance ?? 0) >= 75 ? "success" : "warning"}
              />
              <StatCard
                label="Class Students"
                value={summary?.total_students ?? studentTotal}
                hint={`Room ${classInfo?.room_no || summary?.room_no || "—"}`}
                icon={Users}
                tone="primary"
              />
              <StatCard
                label="Lectures on Date"
                value={lectures.length}
                hint={`IST ${selectedDate}`}
                icon={Calendar}
                tone="primary"
              />
              <StatCard
                label="Below Threshold"
                value={(summary?.low_attendance_students || []).length}
                hint="Flagged in this class"
                icon={AlertTriangle}
                tone={(summary?.low_attendance_students || []).length > 0 ? "warning" : "success"}
              />
            </div>

            <div>
              <h2 className="text-sm font-semibold text-[#171B2C] mb-3">
                All Class Lectures ({lectures.length})
              </h2>
              {lectures.length === 0 ? (
                <Card>
                  <EmptyState
                    icon={Calendar}
                    title={`No lectures scheduled on ${selectedDate}`}
                    description="Pick another date above or add slots under Timetable & Subjects."
                  />
                </Card>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {lectures.map((lec: any) => (
                    <Card key={lec.id} className="p-5 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-mono text-[#4F46E5] font-medium">
                            {lec.subject_code}
                          </span>
                          <Badge
                            tone={
                              lec.status === "ACTIVE"
                                ? "success"
                                : lec.status === "CONFIRMED"
                                ? "primary"
                                : lec.status === "CANCELLED"
                                ? "danger"
                                : "neutral"
                            }
                          >
                            {lec.status}
                          </Badge>
                        </div>
                        <h3 className="text-base font-semibold text-[#171B2C]">{lec.subject_name}</h3>
                        <p className="text-xs text-[#737B90]">
                          {lec.scheduled_start}–{lec.scheduled_end} · Room {lec.room} · {lec.faculty_name}
                        </p>
                      </div>
                      <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-[#F1F3F9]">
                        {lec.status === "SCHEDULED" && (
                          <>
                            <Button
                              size="sm"
                              loading={busyId === lec.id}
                              onClick={() => handleConfirmLecture(lec.id, "CONFIRMED")}
                            >
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              Confirm
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === lec.id}
                              onClick={() => handleConfirmLecture(lec.id, "CANCELLED")}
                            >
                              <XCircle className="w-3.5 h-3.5" />
                              Cancel
                            </Button>
                          </>
                        )}
                        {(lec.status === "CONFIRMED" || lec.status === "ACTIVE") && (
                          <Button
                            size="sm"
                            variant="success"
                            loading={busyId === lec.id}
                            onClick={() => handleStartSession(lec.id)}
                          >
                            <Play className="w-3.5 h-3.5" />
                            {lec.session_status === "ACTIVE" ? "Resume Live QR" : "Start 15s QR Session"}
                          </Button>
                        )}
                        {lec.active_session_token && lec.session_status !== "ACTIVE" && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              loadSessionByToken(lec.active_session_token);
                              setTab("live");
                            }}
                          >
                            Inspect / Edit Attendance
                          </Button>
                        )}
                      </div>
                    </Card>
                  ))}
                </div>
              )}
            </div>
          </div>
        ) : tab === "live" ? (
          activeSession ? (
            <Card className="overflow-hidden">
              <div className="px-6 py-4 border-b border-[#E8EAF1] bg-[#FAFBFE] flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2.5 flex-wrap">
                    <Badge tone={activeSession.status === "ACTIVE" ? "success" : "neutral"}>
                      {activeSession.status}
                    </Badge>
                    <h2 className="text-base font-semibold text-[#171B2C]">
                      {activeSession.lecture?.subject_code} · {activeSession.lecture?.subject_name}
                    </h2>
                  </div>
                  <p className="text-xs text-[#737B90] mt-1 tabular-nums">
                    {activeSession.lecture?.class_name} · Room {activeSession.lecture?.room} ·{" "}
                    <strong className="text-[#171B2C]">
                      {activeSession.stats?.present_count ?? 0} / {activeSession.stats?.total_students ?? 0}
                    </strong>{" "}
                    present ({activeSession.stats?.percentage ?? 0}%)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeSession.status === "ACTIVE" && sessionRemainingSecs !== null && (
                    <Badge tone="warning">
                      <Clock className="w-3 h-3" />
                      {String(Math.floor(Math.max(0, sessionRemainingSecs) / 60)).padStart(2, "0")}:
                      {String(Math.floor(Math.max(0, sessionRemainingSecs) % 60)).padStart(2, "0")}
                    </Badge>
                  )}
                  <Link href={`/faculty/projector/${activeSession.session_id}`}>
                    <Button size="sm">
                      <Maximize2 className="w-3.5 h-3.5" />
                      Projector View
                    </Button>
                  </Link>
                  {activeSession.status === "ACTIVE" && (
                    <Button variant="danger" size="sm" onClick={handleCloseSession}>
                      <StopCircle className="w-3.5 h-3.5" />
                      End Session
                    </Button>
                  )}
                </div>
              </div>

              {activeSession.status === "ACTIVE" && (
                <div className="p-6 border-b border-[#E8EAF1] grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                  <div className="lg:col-span-5 flex justify-center">
                    <AttendanceQRCode
                      token={liveWindow?.rotating_token}
                      size={230}
                      showLink
                      secondsRemaining={secondsLeft}
                      windowSeconds={liveWindow?.window_seconds || 15}
                      windowIndex={liveWindow?.window_index}
                      theme="light"
                    />
                  </div>
                  <div className="lg:col-span-7 space-y-4">
                    <div className="p-6 rounded-2xl bg-[#F7F8FC] border border-[#E8EAF1] flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-wider text-[#737B90]">
                          Synchronized Classroom Code
                        </p>
                        <p className="font-mono text-4xl font-bold tracking-[0.25em] text-[#171B2C] tabular-nums mt-1.5">
                          {liveWindow?.presence_code || "----"}
                        </p>
                        <p className="text-xs text-[#737B90] mt-2 tabular-nums">
                          Next rotation in {Math.max(0, Math.ceil(Number.isFinite(secondsLeft) ? secondsLeft : 15))}s
                        </p>
                      </div>
                      <Button variant="outline" size="sm" onClick={handleRotateCodeNow}>
                        <RotateCcw className="w-3.5 h-3.5" />
                        Rotate Code
                      </Button>
                    </div>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Roll</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Enrollment</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Source</th>
                      <th className="px-4 py-3 text-right">Take / Edit Attendance</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {(activeSession.students || []).map((st: any) => (
                      <tr key={st.id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{st.roll_no}</td>
                        <td className="px-4 py-3 font-medium text-[#171B2C]">{st.name}</td>
                        <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{st.enrollment_no}</td>
                        <td className="px-4 py-3">
                          <Badge
                            tone={
                              st.status === "PRESENT" ? "success" : st.status === "ABSENT" ? "danger" : "neutral"
                            }
                          >
                            {st.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#737B90]">{st.source}</td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant={st.status === "PRESENT" ? "success" : "outline"}
                            onClick={() => handleManualOverride(st.id, "PRESENT")}
                          >
                            Present
                          </Button>
                          <Button
                            size="sm"
                            variant={st.status === "ABSENT" ? "danger" : "outline"}
                            onClick={() => handleManualOverride(st.id, "ABSENT")}
                          >
                            Absent
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          ) : (
            <Card>
              <EmptyState
                icon={QrCode}
                title="No active attendance session"
                description="Confirm a lecture from Class & Schedule and start a 15s QR session or inspect a past session."
                action={<Button onClick={() => setTab("overview")}>Go to Class &amp; Schedule</Button>}
              />
            </Card>
          )
        ) : tab === "students" ? (
          <div className="space-y-5">
            <Card className="p-5 space-y-3">
              <h2 className="text-sm font-semibold text-[#171B2C]">Add Student to {classInfo?.code || "Class"}</h2>
              <form onSubmit={handleAddStudent} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
                <input
                  type="email"
                  required
                  value={stuEmail}
                  onChange={(e) => setStuEmail(e.target.value)}
                  placeholder="Student email *"
                  className={fieldInputClass}
                />
                <input
                  type="text"
                  required
                  value={stuName}
                  onChange={(e) => setStuName(e.target.value)}
                  placeholder="Full name *"
                  className={fieldInputClass}
                />
                <input
                  type="text"
                  value={stuEnroll}
                  onChange={(e) => setStuEnroll(e.target.value)}
                  placeholder="Enrollment No"
                  className={fieldInputClass}
                />
                <input
                  type="text"
                  value={stuRoll}
                  onChange={(e) => setStuRoll(e.target.value)}
                  placeholder="Roll No"
                  className={fieldInputClass}
                />
                <Button type="submit" loading={addingStu}>
                  <UserPlus className="w-4 h-4" />
                  Add Student
                </Button>
              </form>
            </Card>

            <Card className="overflow-hidden">
              <div className="p-4 border-b border-[#E8EAF1] flex flex-wrap items-center justify-between gap-3">
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-[#737B90] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => setStudentSearch(e.target.value)}
                    placeholder="Search name, email, enrollment..."
                    className={`${fieldInputClass} !pl-9 !py-2 !text-xs`}
                  />
                </div>
                <span className="text-xs text-[#737B90] tabular-nums">{studentTotal} students</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Roll</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Enrollment</th>
                      <th className="px-4 py-3">Device</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {students.map((s) => (
                      <tr key={s.id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{s.roll_no}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#171B2C]">{s.full_name}</p>
                          <p className="text-[11px] font-mono text-[#737B90]">{s.email}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums">{s.enrollment_no}</td>
                        <td className="px-4 py-3">
                          <Badge tone={s.device_status === "BOUND" ? "success" : "neutral"}>{s.device_status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleResetMemberPassword(s.membership_id, s.full_name, s.email)}
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset Pwd
                          </Button>
                          {s.device_status === "BOUND" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeviceReset({ id: s.id, name: s.full_name })}
                            >
                              <Smartphone className="w-3 h-3" />
                              Reset Phone
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setConfirmRemoveStu({ id: s.id, name: s.full_name, enroll: s.enrollment_no })
                            }
                          >
                            <Trash2 className="w-3 h-3 text-[#DC5555]" />
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : tab === "devices" ? (
          <div className="space-y-6">
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#171B2C]">Class Device Replacement Requests</h2>
                <Badge tone={pendingDevReqs > 0 ? "warning" : "neutral"}>{pendingDevReqs} pending</Badge>
              </div>
              {deviceRequests.length === 0 ? (
                <EmptyState icon={Smartphone} title="No replacement requests" description="Requests from your class appear here." />
              ) : (
                <div className="divide-y divide-[#F1F3F9]">
                  {deviceRequests.map((r) => (
                    <div key={r.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
                      <div className="text-xs space-y-0.5">
                        <p className="font-semibold text-[#171B2C]">
                          {r.student_name} <span className="font-mono text-[#737B90]">({r.enrollment_no})</span>
                        </p>
                        <p className="text-[#64748B]">{r.reason}</p>
                      </div>
                      {r.status === "PENDING" ? (
                        <div className="flex gap-2">
                          <Button size="sm" variant="success" onClick={() => handleReviewDeviceRequest(r.id, "APPROVE")}>
                            Approve
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleReviewDeviceRequest(r.id, "REJECT")}>
                            Reject
                          </Button>
                        </div>
                      ) : (
                        <Badge tone={r.status === "APPROVED" ? "success" : "danger"}>{r.status}</Badge>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">Class Bound Devices ({devices.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Device ID</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {devices.map((d) => (
                      <tr key={d.id}>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#171B2C]">{d.student_name}</p>
                          <p className="text-[11px] font-mono text-[#737B90]">{d.enrollment_no}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#64748B]">{d.device_token_masked}</td>
                        <td className="px-4 py-3">
                          <Badge tone={d.status === "ACTIVE" ? "success" : "neutral"}>{d.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right">
                          {d.status === "ACTIVE" && d.student_id && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => setConfirmDeviceReset({ id: d.student_id, name: d.student_name })}
                            >
                              Revoke
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : tab === "academics" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <Card className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#171B2C]">Add Subject</h2>
                <form onSubmit={handleCreateSubject} className="space-y-3">
                  <input required value={subCode} onChange={(e) => setSubCode(e.target.value)} placeholder="Subject Code" className={fieldInputClass} />
                  <input required value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Subject Name" className={fieldInputClass} />
                  <select value={subType} onChange={(e) => setSubType(e.target.value)} className={fieldSelectClass}>
                    <option value="THEORY">THEORY</option>
                    <option value="LABORATORY">LABORATORY</option>
                  </select>
                  <Button type="submit" className="w-full">Add Subject</Button>
                </form>
              </Card>

              <Card className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#171B2C]">Add Timetable Slot ({classInfo?.code || "Class"})</h2>
                <form onSubmit={handleCreateTimetable} className="space-y-2.5">
                  <select value={ttSubjectId} onChange={(e) => setTtSubjectId(e.target.value)} className={fieldSelectClass}>
                    {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                  </select>
                  <select value={ttFacultyId} onChange={(e) => setTtFacultyId(e.target.value)} className={fieldSelectClass}>
                    {facultyList.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}
                  </select>
                  <div className="grid grid-cols-3 gap-2">
                    <select value={ttDay} onChange={(e) => setTtDay(Number(e.target.value))} className={fieldSelectClass}>
                      {DAY_NAMES.slice(0, 6).map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </select>
                    <input value={ttStart} onChange={(e) => setTtStart(e.target.value)} className={fieldInputClass} />
                    <input value={ttEnd} onChange={(e) => setTtEnd(e.target.value)} className={fieldInputClass} />
                  </div>
                  <input value={ttRoom} onChange={(e) => setTtRoom(e.target.value)} placeholder="Room" className={fieldInputClass} />
                  <Button type="submit" variant="success" className="w-full">Save Slot</Button>
                </form>
              </Card>
            </div>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">Class Timetable ({timetable.length})</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Day</th>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Subject</th>
                      <th className="px-4 py-3">Faculty</th>
                      <th className="px-4 py-3">Room</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {timetable.map((t) => (
                      <tr key={t.id}>
                        <td className="px-4 py-3 font-medium text-[#4F46E5]">{DAY_NAMES[t.day_of_week] || t.day_of_week}</td>
                        <td className="px-4 py-3 font-mono tabular-nums">{t.start_time}–{t.end_time}</td>
                        <td className="px-4 py-3 font-medium text-[#171B2C]">{t.subject_code} · {t.subject_name}</td>
                        <td className="px-4 py-3 text-[#64748B]">{t.faculty_name}</td>
                        <td className="px-4 py-3 font-mono text-[#737B90]">{t.room}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : (
          <SubjectReportExportBar
            classes={classInfo ? [classInfo] : []}
            subjects={subjects}
            onError={(m) => toast.error("Export failed", m)}
            onSuccess={(m) => toast.success("Export ready", m)}
          />
        )}
      </div>

      <Modal
        open={Boolean(credModal)}
        onClose={() => setCredModal(null)}
        title="One-Time Account Credentials"
        subtitle="Share securely. Passwords are never stored in plaintext."
        maxWidth="max-w-md"
      >
        {credModal && (
          <div className="space-y-4">
            <Alert tone="warning">{credModal.context}</Alert>
            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] space-y-2 text-xs">
              <div><span className="text-[#737B90]">User:</span> <strong>{credModal.full_name}</strong></div>
              <div><span className="text-[#737B90]">Email:</span> <span className="font-mono">{credModal.email}</span></div>
              <div>
                <span className="text-[#737B90] block mb-1">Temporary Password:</span>
                <div className="px-3 py-2 rounded-lg bg-white border border-[#C7D2FE] font-mono text-base font-semibold text-[#4F46E5] select-all">
                  {credModal.temporary_password}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  navigator.clipboard.writeText(`Email: ${credModal.email}\nPassword: ${credModal.temporary_password}`);
                  toast.success("Credentials copied");
                }}
              >
                <Copy className="w-3.5 h-3.5" />
                Copy
              </Button>
              <Button onClick={() => setCredModal(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeviceReset)}
        title="Revoke Trusted Device"
        message={`Revoke the bound device for ${confirmDeviceReset?.name}?`}
        confirmLabel="Revoke Device"
        onCancel={() => setConfirmDeviceReset(null)}
        onConfirm={executeDeviceReset}
      />

      <ConfirmDialog
        open={Boolean(confirmRemoveStu)}
        title="Remove Student"
        message={`Remove ${confirmRemoveStu?.name} (${confirmRemoveStu?.enroll}) from this class?`}
        confirmLabel="Remove"
        onCancel={() => setConfirmRemoveStu(null)}
        onConfirm={executeRemoveStudent}
      />
    </AppShell>
  );
}
