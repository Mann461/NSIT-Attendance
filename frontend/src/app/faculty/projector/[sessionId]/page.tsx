"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Clock, RefreshCw, StopCircle } from "lucide-react";
import { fetchWithAuth, getWsUrl } from "@/config";
import AttendanceQRCode from "@/components/AttendanceQRCode";

function formatClock(ms: number): string {
  return new Date(ms).toLocaleTimeString([], {
    hour12: false,
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  });
}

function formatMMSS(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(s / 60);
  const secs = s % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export default function ProjectorModePage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [details, setDetails] = useState<any>(null);
  const [liveWindow, setLiveWindow] = useState<{
    rotating_token: string;
    presence_code: string;
    window_index: number | null;
    window_seconds: number;
    seconds_remaining: number;
    fetched_at_ms: number;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(15);
  const [sessionRemainingSecs, setSessionRemainingSecs] = useState<number | null>(null);
  const [sessionSyncedAtMs, setSessionSyncedAtMs] = useState<number>(Date.now());
  const [sessionCountdown, setSessionCountdown] = useState<number | null>(null);
  const [liveClock, setLiveClock] = useState<string>(() => formatClock(Date.now()));
  const [loading, setLoading] = useState(true);

  const fetchingQrRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const detailsRef = useRef<any>(null);
  detailsRef.current = details;

  const applyWindowPayload = useCallback((data: any) => {
    const rawRem = data?.seconds_remaining ?? data?.expires_in_seconds ?? data?.expires_in;
    const remNum = Number(rawRem);
    const fallbackRem = 15 - (Math.floor(Date.now() / 1000) % 15);
    const rem = Number.isFinite(remNum) && remNum > 0 ? remNum : fallbackRem;

    const rawWin = Number(data?.window_seconds);
    const winSec = Number.isFinite(rawWin) && rawWin > 0 ? rawWin : 15;

    const tok =
      data?.rotating_token ||
      data?.token ||
      detailsRef.current?.rotating_token ||
      detailsRef.current?.token ||
      "";
    const code = data?.presence_code || detailsRef.current?.presence_code || "";
    const winIdx =
      typeof data?.window_index === "number" ? data.window_index : null;

    setLiveWindow({
      rotating_token: tok,
      presence_code: code,
      window_index: winIdx,
      window_seconds: winSec,
      seconds_remaining: rem,
      fetched_at_ms: Date.now(),
    });
    setSecondsLeft(rem);
    return rem;
  }, []);

  const fetchSessionDetails = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/details`);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        const d = await res.json();
        setDetails(d);
        if (typeof d.remaining_seconds === "number" && Number.isFinite(d.remaining_seconds)) {
          setSessionRemainingSecs(d.remaining_seconds);
          setSessionSyncedAtMs(Date.now());
          setSessionCountdown(d.remaining_seconds);
        }
        if (d.status === "ACTIVE" && (d.rotating_token || d.token)) {
          setLiveWindow((prev) => {
            if (prev && prev.window_index === d.window_index && prev.rotating_token) {
              return prev;
            }
            const rawRem = Number(d.seconds_remaining);
            const fallbackRem = 15 - (Math.floor(Date.now() / 1000) % 15);
            const rem = Number.isFinite(rawRem) && rawRem > 0 ? rawRem : fallbackRem;
            setSecondsLeft(rem);
            return {
              rotating_token: d.rotating_token || d.token,
              presence_code: d.presence_code || "",
              window_index: typeof d.window_index === "number" ? d.window_index : null,
              window_seconds: Number(d.window_seconds) || 15,
              seconds_remaining: rem,
              fetched_at_ms: Date.now(),
            };
          });
        }
      }
    } catch {
      // Ignore transient poll errors
    } finally {
      setLoading(false);
    }
  }, [sessionId, router]);

  const fetchRotatingWindow = useCallback(async () => {
    if (fetchingQrRef.current) return;
    fetchingQrRef.current = true;
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/rotating-token`);
      if (res.ok) {
        const data = await res.json();
        const rem = applyWindowPayload(data);
        if (timerRef.current) clearTimeout(timerRef.current);
        const nextDelayMs = Math.max(400, Math.round(rem * 1000) + 120);
        timerRef.current = setTimeout(() => {
          fetchRotatingWindow();
        }, nextDelayMs);
      } else if (res.status === 400) {
        // Session auto-closed/expired on backend; refresh details to display closed state
        await fetchSessionDetails();
      }
    } catch {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        fetchRotatingWindow();
      }, 2500);
    } finally {
      fetchingQrRef.current = false;
    }
  }, [sessionId, applyWindowPayload, fetchSessionDetails]);

  useEffect(() => {
    fetchSessionDetails();
    fetchRotatingWindow();

    const detailsInterval = setInterval(fetchSessionDetails, 5000);
    const liveClockInterval = setInterval(() => {
      const nowMs = Date.now();
      setLiveClock(formatClock(nowMs));

      setLiveWindow((prev) => {
        if (!prev) return prev;
        const elapsed = (nowMs - prev.fetched_at_ms) / 1000;
        const rem = Math.max(0, prev.seconds_remaining - elapsed);
        setSecondsLeft(Number.isFinite(rem) ? rem : 0);
        if (rem <= 0.05 && detailsRef.current?.status === "ACTIVE" && !fetchingQrRef.current) {
          fetchRotatingWindow();
        }
        return prev;
      });
    }, 250);

    const onVisibilityOrOnline = () => {
      if (document.visibilityState === "visible") {
        fetchRotatingWindow();
        fetchSessionDetails();
      }
    };
    document.addEventListener("visibilitychange", onVisibilityOrOnline);
    window.addEventListener("online", onVisibilityOrOnline);

    let ws: WebSocket | null = null;
    try {
      ws = new WebSocket(getWsUrl(sessionId));
      ws.onmessage = (event) => {
        try {
          const msg = JSON.parse(event.data);
          if (msg.type === "STUDENT_SCANNED" || msg.type === "SESSION_CLOSED") {
            fetchSessionDetails();
          } else if (
            msg.type === "QR_WINDOW_CHANGED" ||
            msg.type === "PRESENCE_CODE_WINDOW_CHANGED"
          ) {
            if (msg.rotating_token && msg.presence_code) {
              applyWindowPayload(msg);
            } else {
              fetchRotatingWindow();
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
      clearInterval(detailsInterval);
      clearInterval(liveClockInterval);
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onVisibilityOrOnline);
      if (ws) ws.close();
    };
  }, [sessionId, fetchSessionDetails, fetchRotatingWindow, applyWindowPayload]);

  useEffect(() => {
    if (sessionRemainingSecs === null || details?.status !== "ACTIVE") {
      if (details && details.status !== "ACTIVE") setSessionCountdown(0);
      return;
    }
    const tick = setInterval(() => {
      const elapsed = (Date.now() - sessionSyncedAtMs) / 1000;
      const rem = Math.max(0, sessionRemainingSecs - elapsed);
      setSessionCountdown(rem);
      if (rem <= 0) {
        fetchSessionDetails();
      }
    }, 500);
    return () => clearInterval(tick);
  }, [sessionRemainingSecs, sessionSyncedAtMs, details?.status, fetchSessionDetails]);

  const handleCloseSession = async () => {
    await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/close`, {
      method: "POST",
    });
    fetchSessionDetails();
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0F172A] text-slate-200 flex items-center justify-center gap-2 text-sm">
        <RefreshCw className="w-4 h-4 animate-spin" />
        Loading classroom display...
      </div>
    );
  }

  const lecture = details?.lecture;
  const stats = details?.stats;
  const isActive = details?.status === "ACTIVE";
  const presentStudents = (details?.students || []).filter((s: any) => s.status === "PRESENT");
  const displayQrToken = isActive ? (liveWindow?.rotating_token || details?.rotating_token || details?.token) : undefined;
  const displayCode = isActive ? (liveWindow?.presence_code || details?.presence_code || "----") : "CLOSED";
  const safeSecondsLeft = Number.isFinite(secondsLeft) ? Math.max(0, Math.ceil(secondsLeft)) : 0;

  return (
    <div className="min-h-screen bg-[#0F172A] text-slate-100 flex flex-col justify-between p-6 sm:p-10">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-5">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => router.push("/faculty")}
            className="p-2.5 bg-slate-900 hover:bg-slate-800 rounded-md border border-slate-700 transition"
          >
            <ArrowLeft className="w-5 h-5 text-slate-300" />
          </button>
          <div>
            <p className="text-xs font-mono text-slate-400">
              {details?.institution_name || "SmartAttend"} · {lecture?.subject_code}
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-white">
              {lecture?.subject_name || "Attendance Session"}
            </h1>
            <p className="text-xs text-slate-400 mt-0.5">
              {lecture?.class_name} · Room {lecture?.room} · {lecture?.scheduled_start}–
              {lecture?.scheduled_end}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div className="px-3 py-1.5 rounded-md bg-slate-900 border border-slate-700 font-mono text-xs text-slate-200 tabular-nums flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-slate-400" />
            <span>{liveClock}</span>
          </div>

          {isActive && sessionCountdown !== null && (
            <span className="px-3 py-1.5 rounded-md bg-amber-950/60 border border-amber-700/60 font-mono text-xs font-semibold text-amber-300 tabular-nums">
              Closes in {formatMMSS(sessionCountdown)}
            </span>
          )}

          <span
            className={`px-3 py-1.5 rounded-md font-mono text-xs font-semibold border ${
              isActive
                ? "bg-emerald-950/70 text-emerald-300 border-emerald-700/60"
                : "bg-slate-900 text-slate-400 border-slate-700"
            }`}
          >
            {isActive ? "ACTIVE · 15s SYNC" : "SESSION CLOSED"}
          </span>

          {isActive && (
            <button
              type="button"
              onClick={handleCloseSession}
              className="px-4 py-2 bg-red-700 hover:bg-red-600 text-white font-medium text-xs rounded-md transition flex items-center gap-1.5"
            >
              <StopCircle className="w-4 h-4" />
              Close Session
            </button>
          )}
        </div>
      </div>

      {/* Main Classroom Stage */}
      <div className="flex-1 flex flex-col lg:flex-row items-center justify-center gap-12 py-8">
        <div className="flex flex-col items-center">
          <AttendanceQRCode
            token={displayQrToken}
            size={340}
            showLink={true}
            secondsRemaining={isActive ? safeSecondsLeft : 0}
            windowSeconds={liveWindow?.window_seconds || 15}
            windowIndex={liveWindow?.window_index}
            theme="dark"
          />
        </div>

        <div className="flex flex-col gap-5 w-full max-w-sm">
          <div className="bg-slate-900 border border-slate-700 p-6 rounded-xl text-center">
            <p className="text-xs font-medium uppercase tracking-widest text-slate-400">
              Classroom Code
            </p>
            <p className="font-mono text-6xl font-bold tracking-[0.22em] text-white tabular-nums mt-2">
              {displayCode}
            </p>
            <p className="text-xs text-slate-400 mt-3 flex items-center justify-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              {isActive
                ? `QR & code rotate in ${safeSecondsLeft}s`
                : "Attendance window closed"}
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-5 rounded-xl flex items-baseline justify-between">
            <span className="text-xs uppercase tracking-wider text-slate-400 font-medium">
              Checked In
            </span>
            <div className="font-mono tabular-nums">
              <span className="text-4xl font-bold text-emerald-400">
                {stats?.present_count || 0}
              </span>
              <span className="text-lg text-slate-500 ml-1">
                / {stats?.total_students || 0}
              </span>
            </div>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-5 rounded-xl">
            <p className="text-xs font-medium uppercase tracking-wider text-slate-400 mb-3">
              Recent Check-Ins
            </p>
            <div className="space-y-1.5 max-h-44 overflow-y-auto">
              {presentStudents.slice(0, 6).map((s: any) => (
                <div
                  key={s.id}
                  className="flex items-center justify-between text-xs py-1.5 border-b border-slate-800/80 last:border-0"
                >
                  <span className="text-slate-200 truncate max-w-[200px]">
                    <span className="font-mono text-slate-400 mr-2">{s.roll_no}</span>
                    {s.name}
                  </span>
                  <span className="text-emerald-400 font-mono tabular-nums">{s.timestamp}</span>
                </div>
              ))}
              {presentStudents.length === 0 && (
                <p className="text-xs text-slate-500">Waiting for student scans...</p>
              )}
            </div>
          </div>
        </div>
      </div>

      <div className="border-t border-slate-800 pt-4 flex items-center justify-between text-xs text-slate-500">
        <span>SmartAttend Classroom Display</span>
        <span className="font-mono">
          {liveWindow?.window_seconds || 15}s QR/code rotation · {details?.duration_minutes || 5}-min auto-close
        </span>
      </div>
    </div>
  );
}
