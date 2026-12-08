"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { ArrowLeft, Clock, RefreshCw, StopCircle } from "lucide-react";
import { fetchWithAuth, getWsUrl } from "@/config";
import AttendanceQRCode from "@/components/AttendanceQRCode";

export default function ProjectorModePage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.sessionId as string;

  const [details, setDetails] = useState<any>(null);
  const [liveWindow, setLiveWindow] = useState<{
    rotating_token: string;
    presence_code: string;
    window_index: number;
    window_seconds: number;
    seconds_remaining: number;
    server_time: number;
    fetched_at_ms: number;
  } | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number>(15);
  const [loading, setLoading] = useState(true);

  const fetchingQrRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const fetchSessionDetails = useCallback(async () => {
    try {
      const res = await fetchWithAuth(`/api/v1/attendance/session/${sessionId}/details`);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      if (res.ok) {
        setDetails(await res.json());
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
        setLiveWindow({
          ...data,
          fetched_at_ms: Date.now(),
        });
        const rem = typeof data.seconds_remaining === "number" ? data.seconds_remaining : 15;
        setSecondsLeft(rem);

        if (timerRef.current) clearTimeout(timerRef.current);
        const nextDelayMs = Math.max(400, Math.round(rem * 1000) + 120);
        timerRef.current = setTimeout(() => {
          fetchRotatingWindow();
        }, nextDelayMs);
      }
    } catch {
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        fetchRotatingWindow();
      }, 2500);
    } finally {
      fetchingQrRef.current = false;
    }
  }, [sessionId]);

  useEffect(() => {
    fetchSessionDetails();
    fetchRotatingWindow();

    const detailsInterval = setInterval(fetchSessionDetails, 5000);
    const countdownInterval = setInterval(() => {
      setLiveWindow((prev) => {
        if (!prev) return prev;
        const elapsed = (Date.now() - prev.fetched_at_ms) / 1000;
        setSecondsLeft(Math.max(0, prev.seconds_remaining - elapsed));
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
            fetchRotatingWindow();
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
      clearInterval(countdownInterval);
      if (timerRef.current) clearTimeout(timerRef.current);
      document.removeEventListener("visibilitychange", onVisibilityOrOnline);
      window.removeEventListener("online", onVisibilityOrOnline);
      if (ws) ws.close();
    };
  }, [sessionId, fetchSessionDetails, fetchRotatingWindow]);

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

        <div className="flex items-center gap-3">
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
            token={liveWindow?.rotating_token}
            size={340}
            showLink={true}
            secondsRemaining={isActive ? secondsLeft : 0}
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
              {liveWindow?.presence_code || details?.presence_code || "----"}
            </p>
            <p className="text-xs text-slate-400 mt-3 flex items-center justify-center gap-1.5 tabular-nums">
              <Clock className="w-3.5 h-3.5 text-slate-400" />
              Rotates cleanly in {Math.max(0, Math.ceil(secondsLeft))}s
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
          {liveWindow?.window_seconds || 15}s synchronized window
        </span>
      </div>
    </div>
  );
}
