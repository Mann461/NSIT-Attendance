"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  FileSpreadsheet,
  Maximize2,
  Play,
  QrCode,
  RefreshCw,
  RotateCcw,
  Smartphone,
  StopCircle,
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
  fieldSelectClass,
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

type FacultyTab = "schedule" | "live" | "exports";

export default function FacultyPortalPage() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<FacultyTab>("schedule");
  const [selectedDate, setSelectedDate] = useState<string>(() => getIstDateISO());
  const [classFilter, setClassFilter] = useState<string>("");
  const [lectures, setLectures] = useState<any[]>([]);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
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
  const [liveClock, setLiveClock] = useState<string>("");
  const [durationMins, setDurationMins] = useState<number>(5);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [confirmReset, setConfirmReset] = useState<{ id: number; name: string } | null>(null);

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

  const fetchSchedule = useCallback(
    async (dateStr = selectedDate) => {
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
          setError(formatApiError(errData?.detail, "Institution access is inactive."));
          return;
        }
        const me = (await meRes.json()) as AuthUser;
        if (me.must_change_password) {
          router.push("/change-password");
          return;
        }
        setUser(me);

        const [res, clsRes, subRes] = await Promise.all([
          fetchWithAuth(`/api/v1/timetable/schedule?date=${dateStr}`),
          fetchWithAuth("/api/v1/institutions/current/classes"),
          fetchWithAuth("/api/v1/institutions/current/subjects"),
        ]);
        if (clsRes.ok) setClasses(await clsRes.json());
        if (subRes.ok) setSubjects(await subRes.json());
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          setError(formatApiError(d?.detail, "Unable to fetch timetable."));
          return;
        }
        const data = await res.json();
        const lecs = data.lectures || [];
        setLectures(lecs);

        const running = lecs.find(
          (l: any) => l.session_status === "ACTIVE" && l.active_session_token
        );
        if (running && !activeSessionRef.current) {
          await loadSessionByToken(running.active_session_token);
        }
      } catch {
        setError("Network error loading faculty schedule.");
      } finally {
        setLoading(false);
      }
    },
    [selectedDate, router, loadSessionByToken]
  );

  const syncRotatingWindow = useCallback(
    async (sessionId: number) => {
      if (fetchingQrRef.current) return;
      fetchingQrRef.current = true;
      try {
        const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/rotating-token`);
        if (res.ok) {
          const data = await res.json();
          const rem = applyWindowPayload(data) ?? 15;
          if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
          qrTimerRef.current = setTimeout(
            () => syncRotatingWindow(sessionId),
            Math.max(400, Math.round(rem * 1000) + 120)
          );
        } else if (res.status === 400) {
          await loadSessionByToken(sessionId);
        }
      } finally {
        fetchingQrRef.current = false;
      }
    },
    [applyWindowPayload, loadSessionByToken]
  );

  useEffect(() => {
    setUser(getStoredUser());
    fetchSchedule(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    const fmt = () =>
      new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
    setLiveClock(fmt());
    const id = setInterval(() => setLiveClock(fmt()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "ACTIVE") {
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      return;
    }
    const sid = activeSession.session_id;
    syncRotatingWindow(sid);

    let lastTick = Date.now();
    const tick = setInterval(() => {
      const now = Date.now();
      const delta = (now - lastTick) / 1000;
      lastTick = now;

      setLiveWindow((prev) => {
        if (!prev) {
          setSecondsLeft(calcFallbackWindowRemaining(15));
          return prev;
        }
        const elapsed = (now - prev.fetched_at_ms) / 1000;
        const nextRem = Math.max(0, prev.seconds_remaining - elapsed);
        setSecondsLeft(Number.isFinite(nextRem) ? nextRem : calcFallbackWindowRemaining(15));
        if (nextRem <= 0.1 && !fetchingQrRef.current) syncRotatingWindow(sid);
        return prev;
      });

      setSessionRemainingSecs((prev) => {
        if (prev === null) return prev;
        const next = Math.max(0, prev - delta);
        if (next <= 0 && !sessionCloseRef.current) {
          sessionCloseRef.current = true;
          loadSessionByToken(sid);
          fetchSchedule(selectedDate);
        }
        return next;
      });
    }, 250);

    const onWake = () => {
      if (document.visibilityState === "visible") {
        syncRotatingWindow(sid);
        loadSessionByToken(sid);
      }
    };
    document.addEventListener("visibilitychange", onWake);
    window.addEventListener("online", onWake);

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(getWsUrl(sid));
      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(event.data);
          if (payload.type === "STUDENT_SCANNED" || payload.type === "SESSION_CLOSED") {
            loadSessionByToken(sid);
            if (payload.type === "SESSION_CLOSED") fetchSchedule(selectedDate);
          } else if (
            payload.type === "QR_WINDOW_CHANGED" ||
            payload.type === "PRESENCE_CODE_WINDOW_CHANGED"
          ) {
            if (payload.rotating_token && payload.presence_code) {
              const rem = applyWindowPayload(payload);
              if (rem !== null && qrTimerRef.current) {
                clearTimeout(qrTimerRef.current);
                qrTimerRef.current = setTimeout(
                  () => syncRotatingWindow(sid),
                  Math.max(400, Math.round(rem * 1000) + 120)
                );
              }
            } else {
              syncRotatingWindow(sid);
            }
          }
        } catch {
          // ignore
        }
      };
    } catch {
      // ignore WS failure
    }

    return () => {
      clearInterval(tick);
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
      if (ws) ws.close();
    };
  }, [
    activeSession?.session_id,
    activeSession?.status,
    syncRotatingWindow,
    loadSessionByToken,
    applyWindowPayload,
    fetchSchedule,
    selectedDate,
  ]);

  const handleConfirmLecture = async (lectureId: number, status: "CONFIRMED" | "CANCELLED") => {
    setBusyId(lectureId);
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/lecture/${lectureId}/confirm`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          cancel_reason: status === "CANCELLED" ? "Cancelled by faculty" : undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Update failed", formatApiError(data?.detail));
        return;
      }
      toast.success("Lecture updated", data.message || `Marked ${status}.`);
      await fetchSchedule(selectedDate);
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
      toast.success("Live QR session started", "15-second synchronized rotation is active.");
      await loadSessionByToken(data.session_id);
      setTab("live");
      await fetchSchedule(selectedDate);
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
      await syncRotatingWindow(activeSession.session_id);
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
      await fetchSchedule(selectedDate);
    }
  };

  const handleManualOverride = async (studentId: number, status: "PRESENT" | "ABSENT") => {
    if (!activeSession) return;
    const res = await fetchWithAuth(
      `/api/v1/attendance/session/${activeSession.session_id}/edit`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ student_id: studentId, status, remarks: "Manual faculty adjustment" }),
      }
    );
    if (res.ok) {
      toast.success(`Marked ${status}`);
      await loadSessionByToken(activeSession.session_id);
    }
  };

  const executeResetDevice = async () => {
    if (!confirmReset) return;
    const res = await fetchWithAuth("/api/v1/devices/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: confirmReset.id,
        reason: "Faculty approved replacement device reset",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success("Device reset", `${confirmReset.name} can now bind a replacement phone.`);
    } else {
      toast.error("Reset failed", formatApiError(data?.detail));
    }
    setConfirmReset(null);
  };

  const visibleLectures = classFilter
    ? lectures.filter((l) => String(l.class_id) === classFilter)
    : lectures;
  const activeCount = lectures.filter((l) => l.session_status === "ACTIVE").length;
  const confirmedCount = lectures.filter((l) => l.status === "CONFIRMED" || l.status === "ACTIVE").length;

  const navItems: NavItem[] = [
    { id: "schedule", label: "My Lectures", icon: Calendar, badge: lectures.length || undefined },
    { id: "live", label: "Live QR Session", icon: QrCode, badge: activeCount || undefined },
    { id: "exports", label: "Reports & Exports", icon: FileSpreadsheet },
  ];

  return (
    <AppShell
      user={user}
      sectionTitle="Faculty Console"
      navItems={navItems}
      activeId={tab}
      onSelectNav={(id) => setTab(id as FacultyTab)}
      headerActions={
        liveClock ? (
          <div className="hidden sm:inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-[10px] bg-[#F7F8FC] border border-[#E8EAF1] font-mono text-xs text-[#171B2C] tabular-nums">
            <Clock className="w-3.5 h-3.5 text-[#16A37A]" />
            {liveClock}
          </div>
        ) : null
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#737B90]">Classroom Operations &amp; Live QR</p>
            <h1 className="font-heading text-2xl sm:text-[26px] font-semibold text-[#171B2C] mt-0.5">
              Faculty Dashboard
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {classes.length > 1 && (
              <select
                aria-label="Filter lectures by class"
                value={classFilter}
                onChange={(e) => setClassFilter(e.target.value)}
                className={`${fieldSelectClass} !w-auto !py-1.5 !text-xs`}
              >
                <option value="">All My Classes</option>
                {classes.map((c: any) => (
                  <option key={c.id} value={String(c.id)}>
                    Sem {c.semester} · {c.name} ({c.code})
                  </option>
                ))}
              </select>
            )}
            <input
              type="date"
              aria-label="Select schedule date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 rounded-[10px] bg-white border border-[#E8EAF1] text-xs text-[#171B2C] focus:outline-none focus:border-[#4F46E5]"
            />
            <select
              aria-label="Default session duration minutes"
              value={durationMins}
              onChange={(e) => setDurationMins(Number(e.target.value))}
              className={`${fieldSelectClass} !w-auto !py-1.5 !text-xs`}
            >
              <option value={5}>5 min session</option>
              <option value={10}>10 min session</option>
              <option value={15}>15 min session</option>
              <option value={30}>30 min session</option>
            </select>
            <Button variant="outline" size="sm" onClick={() => fetchSchedule(selectedDate)}>
              <RefreshCw className="w-3.5 h-3.5" />
              Reload
            </Button>
          </div>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {/* KPI Row */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          <StatCard
            label="Scheduled Today"
            value={lectures.length}
            hint={`IST date ${selectedDate}`}
            icon={Calendar}
            tone="primary"
          />
          <StatCard
            label="Confirmed / Active"
            value={confirmedCount}
            hint="Ready for QR attendance"
            icon={CheckCircle2}
            tone="success"
          />
          <StatCard
            label="Active Live Session"
            value={activeSession?.status === "ACTIVE" ? `${activeSession.stats?.present_count ?? 0}/${activeSession.stats?.total_students ?? 0}` : "Idle"}
            hint={activeSession?.status === "ACTIVE" ? `${activeSession.stats?.percentage ?? 0}% checked in` : "Launch from schedule"}
            icon={Users}
            tone={activeSession?.status === "ACTIVE" ? "success" : "neutral"}
          />
        </div>

        {tab === "live" ? (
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
                    <Alert tone="info">
                      Students must scan the rotating QR from their bound device and enter the
                      4-digit code above. Live updates stream automatically.
                    </Alert>
                  </div>
                </div>
              )}

              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Roll</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Enrollment</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3 text-right">Actions</th>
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
                              st.status === "PRESENT"
                                ? "success"
                                : st.status === "ABSENT"
                                ? "danger"
                                : "neutral"
                            }
                          >
                            {st.status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{st.timestamp}</td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button size="sm" variant="outline" onClick={() => handleManualOverride(st.id, "PRESENT")}>
                            Present
                          </Button>
                          <Button size="sm" variant="outline" onClick={() => handleManualOverride(st.id, "ABSENT")}>
                            Absent
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => setConfirmReset({ id: st.id, name: st.name })}
                          >
                            <Smartphone className="w-3.5 h-3.5" />
                            Reset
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
                description="Confirm a lecture from Today's Lectures and start a 15-second synchronized QR session."
                action={
                  <Button onClick={() => setTab("schedule")}>Go to Today&apos;s Lectures</Button>
                }
              />
            </Card>
          )
        ) : tab === "exports" ? (
          <SubjectReportExportBar
            classes={classes}
            subjects={subjects}
            onError={(m) => toast.error("Export failed", m)}
            onSuccess={(m) => toast.success("Export ready", m)}
          />
        ) : (
          <div className="space-y-4">
            {loading ? (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <Skeleton className="h-40" />
                <Skeleton className="h-40" />
              </div>
            ) : visibleLectures.length === 0 ? (
              <Card>
                <EmptyState
                  icon={Calendar}
                  title={`No lectures scheduled on ${selectedDate}`}
                  description={
                    classFilter
                      ? "No lectures assigned to you for this class on the selected date. Try switching to All My Classes."
                      : "Select another date above to view your assigned timetable entries."
                  }
                />
              </Card>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {visibleLectures.map((lec: any) => (
                  <Card key={lec.id} className="p-5 flex flex-col justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2 flex-wrap">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-mono text-[#4F46E5] font-medium">
                            {lec.subject_code}
                          </span>
                          {lec.class_name && (
                            <Badge tone="neutral">
                              {lec.semester ? `Sem ${lec.semester} · ` : ""}
                              {lec.class_name}
                              {lec.class_code && lec.class_code !== lec.class_name ? ` (${lec.class_code})` : ""}
                            </Badge>
                          )}
                        </div>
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
                      <h3 className="text-base font-semibold text-[#171B2C]">
                        {lec.subject_name}
                      </h3>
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
                          {lec.session_status === "ACTIVE"
                            ? "Resume Live QR"
                            : "Start 15s QR Session"}
                        </Button>
                      )}

                      {lec.active_session_token && lec.session_status !== "ACTIVE" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={async () => {
                            await loadSessionByToken(lec.active_session_token);
                            setTab("live");
                          }}
                        >
                          View Roster
                        </Button>
                      )}
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmReset)}
        title="Reset Trusted Device"
        message={`Revoke the registered phone for ${confirmReset?.name}? They will be allowed to register a replacement device on their next login.`}
        confirmLabel="Revoke Device"
        onCancel={() => setConfirmReset(null)}
        onConfirm={executeResetDevice}
      />
    </AppShell>
  );
}
