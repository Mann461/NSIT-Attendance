"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Calendar,
  CheckCircle2,
  Clock,
  KeyRound,
  Loader2,
  Maximize2,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Smartphone,
  StopCircle,
  XCircle,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import AttendanceQRCode from "@/components/AttendanceQRCode";
import { AuthUser, fetchWithAuth, getStoredUser, getWsUrl } from "@/config";

export default function FacultyPortalPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [selectedDate, setSelectedDate] = useState<string>(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [lectures, setLectures] = useState<any[]>([]);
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
  const [durationMins, setDurationMins] = useState<number>(10);

  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [msg, setMsg] = useState("");

  const fetchingQrRef = useRef(false);
  const qrTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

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
        const me = await meRes.json();
        setUser(me);

        const res = await fetchWithAuth(`/api/v1/timetable/schedule?date=${dateStr}`);
        if (!res.ok) {
          const d = await res.json().catch(() => ({}));
          setError(d.detail || "Unable to fetch timetable.");
          return;
        }
        const data = await res.json();
        const lecs = data.lectures || [];
        setLectures(lecs);

        // If an active session exists in today's schedule, auto-attach its details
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
    [selectedDate, router, activeSession]
  );

  const loadSessionByToken = useCallback(async (tokenOrId: string | number) => {
    const res = await fetchWithAuth(`/api/v1/attendance/session/${tokenOrId}/details`);
    if (res.ok) {
      const details = await res.json();
      setActiveSession(details);
      if (details.status === "ACTIVE" && details.rotating_token) {
        setLiveWindow({
          rotating_token: details.rotating_token,
          presence_code: details.presence_code,
          window_index: details.window_index,
          window_seconds: details.window_seconds || 15,
          seconds_remaining: details.seconds_remaining ?? 15,
          fetched_at_ms: Date.now(),
        });
        setSecondsLeft(details.seconds_remaining ?? 15);
      }
    }
  }, []);

  const syncRotatingWindow = useCallback(async (sessionId: number) => {
    if (fetchingQrRef.current) return;
    fetchingQrRef.current = true;
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/rotating-token`);
      if (res.ok) {
        const data = await res.json();
        setLiveWindow({
          ...data,
          fetched_at_ms: Date.now(),
        });
        const rem = typeof data.seconds_remaining === "number" ? data.seconds_remaining : 15;
        setSecondsLeft(rem);

        if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
        qrTimerRef.current = setTimeout(() => {
          syncRotatingWindow(sessionId);
        }, Math.max(400, Math.round(rem * 1000) + 120));
      }
    } finally {
      fetchingQrRef.current = false;
    }
  }, []);

  useEffect(() => {
    setUser(getStoredUser());
    fetchSchedule(selectedDate);
  }, [selectedDate]);

  useEffect(() => {
    if (!activeSession || activeSession.status !== "ACTIVE") {
      if (qrTimerRef.current) clearTimeout(qrTimerRef.current);
      return;
    }

    const sid = activeSession.session_id;
    syncRotatingWindow(sid);

    const countdownInterval = setInterval(() => {
      setLiveWindow((prev) => {
        if (!prev) return prev;
        const elapsed = (Date.now() - prev.fetched_at_ms) / 1000;
        setSecondsLeft(Math.max(0, prev.seconds_remaining - elapsed));
        return prev;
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
          } else if (
            payload.type === "QR_WINDOW_CHANGED" ||
            payload.type === "PRESENCE_CODE_WINDOW_CHANGED"
          ) {
            syncRotatingWindow(sid);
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
  }, [activeSession?.session_id, activeSession?.status, syncRotatingWindow, loadSessionByToken]);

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
        setError(data.detail || "Unable to update lecture status.");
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
        setError(data.detail || "Unable to start attendance session.");
        return;
      }
      setMsg("15-second synchronized QR attendance session active.");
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
      setError(data.detail || "Unable to reset device.");
    }
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TenantNavbar user={user} sectionTitle="Faculty Classroom Console" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Live Classroom Attendance</h1>
            <p className="text-sm text-slate-400">
              Launch synchronized 15-second rotating QR sessions and manage class verification rosters.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Calendar className="w-4 h-4 text-slate-400" />
            <input
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
            />
            <select
              aria-label="Default session duration minutes"
              value={durationMins}
              onChange={(e) => setDurationMins(Number(e.target.value))}
              className="px-3 py-1.5 rounded-xl bg-slate-900 border border-slate-700 text-xs text-white"
            >
              <option value={5}>5 min window</option>
              <option value={10}>10 min window</option>
              <option value={15}>15 min window</option>
              <option value={30}>30 min window</option>
            </select>
          </div>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-sm">
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-sm">
            {error}
          </div>
        )}

        {/* Active Live Attendance Stage */}
        {activeSession && (
          <section className="p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl space-y-6">
            <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-4">
              <div>
                <div className="flex items-center gap-2">
                  <span
                    className={`px-2.5 py-0.5 rounded-full text-xs font-bold ${
                      activeSession.status === "ACTIVE"
                        ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {activeSession.status}
                  </span>
                  <h2 className="text-xl font-bold text-white">
                    {activeSession.lecture?.subject_code} · {activeSession.lecture?.subject_name}
                  </h2>
                </div>
                <p className="text-xs text-slate-400 mt-1">
                  {activeSession.lecture?.class_name} · Room {activeSession.lecture?.room} · Present{" "}
                  <span className="text-emerald-400 font-bold">
                    {activeSession.stats?.present_count ?? 0} / {activeSession.stats?.total_students ?? 0}
                  </span>{" "}
                  ({activeSession.stats?.percentage ?? 0}%)
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/faculty/projector/${activeSession.session_id}`}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-semibold"
                >
                  <Maximize2 className="w-4 h-4" />
                  Projector View
                </Link>
                {activeSession.status === "ACTIVE" && (
                  <button
                    type="button"
                    onClick={handleCloseSession}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold"
                  >
                    <StopCircle className="w-4 h-4" />
                    Close Session
                  </button>
                )}
              </div>
            </div>

            {activeSession.status === "ACTIVE" && (
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                <div className="lg:col-span-5 flex flex-col items-center">
                  <AttendanceQRCode
                    token={liveWindow?.rotating_token}
                    size={240}
                    showLink={true}
                    secondsRemaining={secondsLeft}
                    windowSeconds={liveWindow?.window_seconds || 15}
                    windowIndex={liveWindow?.window_index}
                  />
                </div>

                <div className="lg:col-span-7 space-y-4">
                  <div className="p-5 rounded-2xl bg-slate-950 border border-indigo-500/30 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div>
                      <p className="text-xs font-semibold uppercase tracking-wider text-indigo-300 flex items-center gap-1.5">
                        <KeyRound className="w-3.5 h-3.5" />
                        Synchronized 15s Classroom Code
                      </p>
                      <p className="text-4xl font-black font-mono tracking-[0.25em] text-white mt-1.5">
                        {liveWindow?.presence_code || "----"}
                      </p>
                      <p className="text-xs text-slate-400 mt-1 flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-amber-400" />
                        Next synchronized QR &amp; code rotation in {Math.max(0, Math.ceil(secondsLeft))}s
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={handleRotateCodeNow}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-white shrink-0"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Rotate Code
                    </button>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-950/70 border border-slate-800 text-xs text-slate-300 flex items-start gap-2.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
                    <span>
                      Students must scan the active 15-second QR token from their enrolled device and enter the
                      matching classroom code above. Static screenshots and untrusted devices are blocked and audited.
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* Roster Table */}
            <div className="overflow-x-auto rounded-2xl border border-slate-800">
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Roll No</th>
                    <th className="px-4 py-3">Student</th>
                    <th className="px-4 py-3">Enrollment</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Source</th>
                    <th className="px-4 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800 bg-slate-950/40">
                  {(activeSession.students || []).map((st: any) => (
                    <tr key={st.id} className="hover:bg-slate-800/40">
                      <td className="px-4 py-2.5 font-mono text-slate-300">{st.roll_no}</td>
                      <td className="px-4 py-2.5 font-semibold text-white">{st.name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-400">{st.enrollment_no}</td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            st.status === "PRESENT"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : st.status === "ABSENT"
                              ? "bg-red-500/15 text-red-300"
                              : "bg-slate-800 text-slate-400"
                          }`}
                        >
                          {st.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-400">{st.source}</td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => handleManualOverride(st.id, "PRESENT")}
                          className="px-2 py-1 rounded bg-emerald-950 hover:bg-emerald-900 text-emerald-300 border border-emerald-500/30"
                        >
                          Present
                        </button>
                        <button
                          type="button"
                          onClick={() => handleManualOverride(st.id, "ABSENT")}
                          className="px-2 py-1 rounded bg-red-950 hover:bg-red-900 text-red-300 border border-red-500/30"
                        >
                          Absent
                        </button>
                        <button
                          type="button"
                          onClick={() => handleResetDevice(st.id, st.name)}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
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
            <h2 className="text-lg font-bold text-white">Scheduled Lectures ({selectedDate})</h2>
            <button
              type="button"
              onClick={() => fetchSchedule(selectedDate)}
              className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-white"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Reload
            </button>
          </div>

          {loading ? (
            <div className="py-10 flex items-center justify-center">
              <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
            </div>
          ) : lectures.length === 0 ? (
            <div className="p-8 rounded-2xl bg-slate-900 border border-slate-800 text-center text-sm text-slate-400">
              No lectures scheduled on {selectedDate}.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {lectures.map((lec: any) => (
                <div
                  key={lec.id}
                  className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-mono text-blue-400">{lec.subject_code}</span>
                      <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300">
                        {lec.status}
                      </span>
                    </div>
                    <h3 className="font-bold text-white">{lec.subject_name}</h3>
                    <p className="text-xs text-slate-400">
                      {lec.scheduled_start} - {lec.scheduled_end} · Room {lec.room} · {lec.faculty_name}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    {lec.status === "SCHEDULED" && (
                      <>
                        <button
                          type="button"
                          disabled={busyId === lec.id}
                          onClick={() => handleConfirmLecture(lec.id, "CONFIRMED")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm
                        </button>
                        <button
                          type="button"
                          disabled={busyId === lec.id}
                          onClick={() => handleConfirmLecture(lec.id, "CANCELLED")}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-300"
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
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                      >
                        <Play className="w-3.5 h-3.5" />
                        {lec.session_status === "ACTIVE" ? "Open Live Session" : "Start 15s QR Session"}
                      </button>
                    )}

                    {lec.active_session_token && lec.session_status !== "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => loadSessionByToken(lec.active_session_token)}
                        className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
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
      </main>
    </div>
  );
}
