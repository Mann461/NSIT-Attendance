"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  RotateCcw,
  Smartphone,
  StopCircle,
  XCircle,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import AttendanceQRCode from "@/components/AttendanceQRCode";
import SubjectReportExportBar from "@/components/SubjectReportExportBar";
import { AuthUser, fetchWithAuth, formatApiError, getStoredUser, getWsUrl } from "@/config";

export default function FacultyPortalPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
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
  const [msg, setMsg] = useState("");

  const fetchingQrRef = useRef(false);
  const qrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sessionCloseRef = useRef(false);

  const calcFallbackWindowRemaining = (windowSeconds = 15) => {
    const nowSec = Math.floor(Date.now() / 1000);
    return Math.max(1, windowSeconds - (nowSec % windowSeconds));
  };

  const applyWindowPayload = useCallback((payload: any) => {
    if (!payload?.rotating_token) return null;
    const winSecs =
      typeof payload.window_seconds === "number" && Number.isFinite(payload.window_seconds) && payload.window_seconds > 0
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
        typeof payload.window_index === "number" && Number.isFinite(payload.window_index)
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
          if (typeof details.remaining_seconds === "number" && Number.isFinite(details.remaining_seconds)) {
            setSessionRemainingSecs(Math.max(0, details.remaining_seconds));
          } else {
            const totalMins =
              typeof details.duration_minutes === "number" && Number.isFinite(details.duration_minutes)
                ? details.duration_minutes
                : 5;
            setSessionRemainingSecs(totalMins * 60);
          }
          if (details.rotating_token) {
            applyWindowPayload(details);
          }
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
          setError(formatApiError(errData?.detail, "Institution access is inactive or suspended."));
          return;
        }
        const me = await meRes.json();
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
        if (running && !activeSession) {
          await loadSessionByToken(running.active_session_token);
        }
      } catch {
        setError("Network error loading faculty schedule.");
      } finally {
        setLoading(false);
      }
    },
    [selectedDate, router, activeSession, loadSessionByToken]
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
          qrTimerRef.current = setTimeout(() => {
            syncRotatingWindow(sessionId);
          }, Math.max(400, Math.round(rem * 1000) + 120));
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
    const formatClock = () =>
      new Date().toLocaleTimeString("en-IN", {
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: false,
      });
    setLiveClock(formatClock());
    const id = setInterval(() => setLiveClock(formatClock()), 1000);
    return () => clearInterval(id);
  }, []);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "ACTIVE") {
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      return;
    }

    const sid = activeSession.session_id;
    syncRotatingWindow(sid);

    let lastSessionTick = Date.now();
    const countdownInterval = setInterval(() => {
      const now = Date.now();
      const deltaSec = (now - lastSessionTick) / 1000;
      lastSessionTick = now;

      setLiveWindow((prev) => {
        if (!prev) {
          setSecondsLeft(calcFallbackWindowRemaining(15));
          return prev;
        }
        const elapsed = (now - prev.fetched_at_ms) / 1000;
        const nextRem = Math.max(0, prev.seconds_remaining - elapsed);
        setSecondsLeft(Number.isFinite(nextRem) ? nextRem : calcFallbackWindowRemaining(15));
        if (nextRem <= 0.1 && !fetchingQrRef.current) {
          syncRotatingWindow(sid);
        }
        return prev;
      });

      setSessionRemainingSecs((prev) => {
        if (prev === null) return prev;
        const next = Math.max(0, prev - deltaSec);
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
            if (payload.type === "SESSION_CLOSED") {
              fetchSchedule(selectedDate);
            }
          } else if (
            payload.type === "QR_WINDOW_CHANGED" ||
            payload.type === "PRESENCE_CODE_WINDOW_CHANGED"
          ) {
            if (payload.rotating_token && payload.presence_code) {
              const rem = applyWindowPayload(payload);
              if (rem !== null && qrTimerRef.current) {
                clearTimeout(qrTimerRef.current);
                qrTimerRef.current = setTimeout(() => {
                  syncRotatingWindow(sid);
                }, Math.max(400, Math.round(rem * 1000) + 120));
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
      clearInterval(countdownInterval);
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      document.removeEventListener("visibilitychange", onWake);
      window.removeEventListener("online", onWake);
      if (ws) ws.close();
    };
  }, [activeSession?.session_id, activeSession?.status, syncRotatingWindow, loadSessionByToken, applyWindowPayload, fetchSchedule, selectedDate]);

  const handleConfirmLecture = async (lectureId: number, status: "CONFIRMED" | "CANCELLED") => {
    setBusyId(lectureId);
    setMsg("");
    setError("");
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
        setError(formatApiError(data?.detail, "Unable to update lecture status."));
        return;
      }
      setMsg(data.message || "Lecture updated.");
      await fetchSchedule(selectedDate);
    } finally {
      setBusyId(null);
    }
  };

  const handleStartSession = async (lectureId: number) => {
    setBusyId(lectureId);
    setMsg("");
    setError("");
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/lecture/${lectureId}/start`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ duration_minutes: durationMins }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to start attendance session."));
        return;
      }
      setMsg("15-second synchronized QR session started.");
      await loadSessionByToken(data.session_id);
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
      setMsg("Classroom presence code rotated for current window.");
    }
  };

  const handleCloseSession = async () => {
    if (!activeSession) return;
    const res = await fetchWithAuth(
      `/api/v1/attendance/session/${activeSession.session_id}/close`,
      { method: "POST" }
    );
    if (res.ok) {
      setMsg("Attendance session closed.");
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
        body: JSON.stringify({
          student_id: studentId,
          status,
          remarks: "Manual faculty adjustment",
        }),
      }
    );
    if (res.ok) {
      await loadSessionByToken(activeSession.session_id);
    }
  };

  const handleResetDevice = async (studentId: number, studentName: string) => {
    const res = await fetchWithAuth("/api/v1/devices/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: studentId,
        reason: "Faculty approved replacement device reset",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setMsg(`Trusted device reset for ${studentName}. Student can bind a new phone.`);
    } else {
      setError(formatApiError(data?.detail, "Unable to reset device."));
    }
  };

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <TenantNavbar user={user} sectionTitle="Faculty Console" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Classroom Sessions &amp; Roster Verification
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-950 mt-0.5">
              Faculty Schedule
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {liveClock && (
              <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white border border-stone-300 font-mono text-xs text-stone-700 tabular-nums">
                <Clock className="w-3.5 h-3.5 text-emerald-700" />
                {liveClock}
              </div>
            )}
            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md bg-white border border-stone-300">
              <Calendar className="w-3.5 h-3.5 text-stone-500" />
              <input
                type="date"
                value={selectedDate}
                onChange={(e) => setSelectedDate(e.target.value)}
                className="text-xs text-stone-800 bg-transparent focus:outline-none"
              />
            </div>
            <select
              aria-label="Default session duration minutes"
              value={durationMins}
              onChange={(e) => setDurationMins(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-md bg-white border border-stone-300 text-xs text-stone-800"
            >
              <option value={5}>5 min (auto-close)</option>
              <option value={10}>10 min session</option>
              <option value={15}>15 min session</option>
              <option value={30}>30 min session</option>
            </select>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
            {error}
          </div>
        )}

        {/* Active Live Attendance Session */}
        {activeSession && (
          <section className="bg-white border border-stone-200 rounded-xl shadow-sm overflow-hidden">
            <div className="px-6 py-4 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-4">
              <div>
                <div className="flex items-center gap-2.5">
                  <span
                    className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold border ${activeSession.status === "ACTIVE"
                        ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                        : "bg-stone-100 text-stone-600 border-stone-200"
                      }`}
                  >
                    {activeSession.status}
                  </span>
                  <h2 className="text-base font-semibold text-stone-950">
                    {activeSession.lecture?.subject_code} · {activeSession.lecture?.subject_name}
                  </h2>
                </div>
                <p className="text-xs text-stone-500 mt-1 tabular-nums">
                  {activeSession.lecture?.class_name} · Room {activeSession.lecture?.room} ·{" "}
                  <span className="font-semibold text-stone-900">
                    {activeSession.stats?.present_count ?? 0} / {activeSession.stats?.total_students ?? 0}
                  </span>{" "}
                  present ({activeSession.stats?.percentage ?? 0}%)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {activeSession.status === "ACTIVE" && sessionRemainingSecs !== null && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-amber-50 border border-amber-200 font-mono text-xs font-medium text-amber-900 tabular-nums">
                    <Clock className="w-3.5 h-3.5 text-amber-700" />
                    Closes in {String(Math.floor(Math.max(0, sessionRemainingSecs) / 60)).padStart(2, "0")}:
                    {String(Math.floor(Math.max(0, sessionRemainingSecs) % 60)).padStart(2, "0")}
                  </span>
                )}
                <Link
                  href={`/faculty/projector/${activeSession.session_id}`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white text-xs font-medium"
                >
                  <Maximize2 className="w-3.5 h-3.5" />
                  Projector View
                </Link>
                {activeSession.status === "ACTIVE" && (
                  <button
                    type="button"
                    onClick={handleCloseSession}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-red-700 hover:bg-red-800 text-white text-xs font-medium"
                  >
                    <StopCircle className="w-3.5 h-3.5" />
                    Close Session
                  </button>
                )}
              </div>
            </div>

            {activeSession.status === "ACTIVE" && (
              <div className="p-6 border-b border-stone-200 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
                <div className="lg:col-span-5 flex flex-col items-center">
                  <AttendanceQRCode
                    token={liveWindow?.rotating_token}
                    size={220}
                    showLink={true}
                    secondsRemaining={secondsLeft}
                    windowSeconds={liveWindow?.window_seconds || 15}
                    windowIndex={liveWindow?.window_index}
                    theme="light"
                  />
                </div>

                <div className="lg:col-span-7 space-y-4">
                  <div className="p-5 rounded-lg bg-stone-50 border border-stone-200 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-[11px] font-semibold uppercase tracking-wider text-stone-500">
                        Synchronized Classroom Code
                      </p>
                      <p className="font-mono text-4xl font-bold tracking-[0.25em] text-stone-950 tabular-nums mt-1">
                        {liveWindow?.presence_code || "----"}
                      </p>
                      <p className="text-xs text-stone-500 mt-1.5 flex items-center gap-1 tabular-nums">
                        <Clock className="w-3.5 h-3.5 text-stone-400" />
                        Next rotation in {Math.max(0, Math.ceil(Number.isFinite(secondsLeft) ? secondsLeft : calcFallbackWindowRemaining(15)))}s
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRotateCodeNow}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-100 border border-stone-300 text-xs font-medium text-stone-800 shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Rotate Code
                    </button>
                  </div>

                  <p className="text-xs text-stone-600 leading-relaxed">
                    Students must scan the current 15-second QR token from their registered
                    device and enter the 4-digit classroom code above.
                  </p>
                </div>
              </div>
            )}

            {/* Roster Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] tracking-wider text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5">Roll No</th>
                    <th className="px-4 py-2.5">Student</th>
                    <th className="px-4 py-2.5">Enrollment</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Source</th>
                    <th className="px-4 py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {(activeSession.students || []).map((st: any) => (
                    <tr key={st.id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-mono text-stone-600 tabular-nums">
                        {st.roll_no}
                      </td>
                      <td className="px-4 py-2.5 font-medium text-stone-900">{st.name}</td>
                      <td className="px-4 py-2.5 font-mono text-stone-500 tabular-nums">
                        {st.enrollment_no}
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-mono text-[11px] font-semibold ${st.status === "PRESENT"
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : st.status === "ABSENT"
                                ? "bg-red-50 text-red-800 border border-red-200"
                                : "bg-stone-100 text-stone-600"
                            }`}
                        >
                          {st.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-stone-500">{st.source}</td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleManualOverride(st.id, "PRESENT")}
                          className="px-2 py-1 rounded border border-emerald-300 bg-emerald-50 hover:bg-emerald-100 text-emerald-900 font-medium"
                        >
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManualOverride(st.id, "ABSENT")}
                          className="px-2 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-900 font-medium"
                        >
                          Absent
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetDevice(st.id, st.name)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 text-stone-700"
                          title="Authorize trusted device reset"
                        >
                          <Smartphone className="w-3 h-3" />
                          Reset Phone
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        )}

        {/* Scheduled Lectures */}
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold uppercase tracking-wider text-stone-700">
              Lectures on {selectedDate}
            </h2>
            <button
              type="button"
              onClick={() => fetchSchedule(selectedDate)}
              className="inline-flex items-center gap-1 text-xs font-medium text-stone-600 hover:text-stone-900"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload
            </button>
          </div>

          {loading ? (
            <div className="py-12 flex items-center justify-center">
              <Loader2 className="w-5 h-5 animate-spin text-blue-900" />
            </div>
          ) : lectures.length === 0 ? (
            <div className="p-8 rounded-xl bg-white border border-stone-200 text-center text-sm text-stone-500">
              No lectures scheduled on {selectedDate}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {lectures.map((lec: any) => (
                <div
                  key={lec.id}
                  className="p-5 rounded-xl bg-white border border-stone-200 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-stone-500">{lec.subject_code}</span>
                      <span className="text-[11px] font-mono px-2 py-0.5 rounded border border-stone-200 bg-stone-50 text-stone-700">
                        {lec.status}
                      </span>
                    </div>
                    <h3 className="font-semibold text-stone-900 text-base">{lec.subject_name}</h3>
                    <p className="text-xs text-stone-500">
                      {lec.scheduled_start} – {lec.scheduled_end} · Room {lec.room} ·{" "}
                      {lec.faculty_name}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {lec.status === "SCHEDULED" && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === lec.id}
                          onClick={() => handleConfirmLecture(lec.id, "CONFIRMED")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm
                        </button>
                        <button
                          type="button"
                          disabled={busyId === lec.id}
                          onClick={() => handleConfirmLecture(lec.id, "CANCELLED")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-700"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          Cancel
                        </button>
                      </>
                    )}

                    {(lec.status === "CONFIRMED" || lec.status === "ACTIVE") && (
                      <button
                        type="button"
                        disabled={busyId === lec.id}
                        onClick={() => handleStartSession(lec.id)}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-medium text-white"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {lec.session_status === "ACTIVE"
                          ? "Resume Live Session"
                          : "Start 15s QR Session"}
                      </button>
                    )}

                    {lec.active_session_token && lec.session_status !== "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => loadSessionByToken(lec.active_session_token)}
                        className="px-3 py-1.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-xs font-medium text-stone-700"
                      >
                        View Roster
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <SubjectReportExportBar
          classes={classes}
          subjects={subjects}
          onError={(m) => {
            setMsg("");
            setError(m);
          }}
          onSuccess={(m) => {
            setError("");
            setMsg(m);
          }}
        />
      </main>
    </div>
  );
}
