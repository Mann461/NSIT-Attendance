"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  ArrowLeft,
  StopCircle,
  CheckCircle2,
  Clock,
  ShieldCheck,
  RefreshCw,
} from "lucide-react";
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
        const nowMs = Date.now();
        setLiveWindow({
          ...data,
          fetched_at_ms: nowMs,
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
        const rem = Math.max(0, prev.seconds_remaining - elapsed);
        setSecondsLeft(rem);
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
          // ignore invalid frame
        }
      };
    } catch {
      // ignore WS failure; HTTP fallback active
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
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center gap-2">
        <RefreshCw className="w-5 h-5 animate-spin text-blue-400" />
        Loading classroom projector view...
      </div>
    );
  }

  const lecture = details?.lecture;
  const stats = details?.stats;
  const isActive = details?.status === "ACTIVE";

  return (
    <div className="min-h-screen bg-slate-950 text-white flex flex-col justify-between p-6 sm:p-8">
      {/* Top Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-800 pb-6">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={() => router.push("/faculty")}
            className="p-3 bg-slate-900 hover:bg-slate-800 rounded-xl border border-slate-800 transition"
          >
            <ArrowLeft className="w-6 h-6 text-slate-300" />
          </button>
          <div>
            <h1 className="text-2xl sm:text-3xl font-extrabold text-white tracking-tight">
              {lecture?.subject_name || "Attendance Session"}
            </h1>
            <p className="text-sm text-slate-400 font-medium">
              {lecture?.class_name} · Room {lecture?.room} · {lecture?.scheduled_start} -{" "}
              {lecture?.scheduled_end}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-2 px-4 py-2 bg-emerald-500/10 border border-emerald-500/30 rounded-xl">
            <span className="w-3 h-3 bg-emerald-400 rounded-full animate-ping" />
            <span className="text-sm font-bold text-emerald-400 uppercase tracking-wider">
              {isActive ? "15s Synced QR Active" : "Attendance Closed"}
            </span>
          </div>

          {isActive && (
            <button
              type="button"
              onClick={handleCloseSession}
              className="px-5 py-2.5 bg-red-600 hover:bg-red-500 text-white font-bold text-sm rounded-xl shadow-lg shadow-red-600/30 transition flex items-center gap-2"
            >
              <StopCircle className="w-5 h-5" />
              Close Attendance
            </button>
          )}
        </div>
      </div>

      {/* Main Centered Projector Stage */}
      <div className="flex-1 flex flex-col lg:flex-row items-center justify-center gap-12 py-8">
        <div className="flex flex-col items-center">
          <AttendanceQRCode
            token={liveWindow?.rotating_token}
            size={340}
            showLink={true}
            secondsRemaining={isActive ? secondsLeft : 0}
            windowSeconds={liveWindow?.window_seconds || 15}
            windowIndex={liveWindow?.window_index}
          />
          <p className="mt-4 text-base text-slate-400 font-medium flex items-center gap-2">
            <ShieldCheck className="w-5 h-5 text-blue-400" />
            Scan the live QR code and enter the classroom code shown alongside
          </p>
        </div>

        <div className="flex flex-col gap-6 w-full max-w-sm">
          {/* Synchronized Classroom Presence Code */}
          <div className="bg-slate-900 border-2 border-indigo-500/40 p-6 rounded-3xl shadow-xl text-center">
            <p className="text-xs font-bold uppercase tracking-widest text-indigo-300">
              Synchronized Classroom Code
            </p>
            <p className="text-6xl font-black font-mono tracking-[0.25em] text-white mt-3">
              {liveWindow?.presence_code || details?.presence_code || "----"}
            </p>
            <p className="text-xs text-slate-400 mt-3 flex items-center justify-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-amber-400" />
              Rotates cleanly with QR in {Math.max(0, Math.ceil(secondsLeft))}s
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl">
            <p className="text-sm font-bold text-slate-400 uppercase tracking-wider">
              Live Verification Count
            </p>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="text-6xl font-extrabold text-emerald-400">
                {stats?.present_count || 0}
              </span>
              <span className="text-2xl font-bold text-slate-500">
                / {stats?.total_students || 0}
              </span>
            </div>
            <p className="text-xs text-slate-400 mt-2">
              Students Checked In Successfully
            </p>
          </div>

          <div className="bg-slate-900 border border-slate-800 p-6 rounded-3xl shadow-xl">
            <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-3 flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-400" />
              Latest Verified Check-ins
            </p>
            <div className="space-y-2 max-h-44 overflow-y-auto">
              {(details?.students || [])
                .filter((s: any) => s.status === "PRESENT")
                .slice(0, 6)
                .map((s: any) => (
                  <div
                    key={s.id}
                    className="flex items-center justify-between text-xs p-2.5 bg-slate-950/60 border border-slate-800/80 rounded-xl"
                  >
                    <span className="font-semibold text-white truncate max-w-[180px]">
                      {s.roll_no} · {s.name}
                    </span>
                    <span className="text-emerald-400 font-mono">{s.timestamp}</span>
                  </div>
                ))}
              {(details?.students || []).filter((s: any) => s.status === "PRESENT").length === 0 && (
                <p className="text-xs text-slate-500 italic">Waiting for first scan...</p>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Bottom Footer */}
      <div className="border-t border-slate-800 pt-4 flex items-center justify-between text-xs text-slate-500">
        <span>SmartAttend Multi-Institution Classroom Projector Display</span>
        <span className="flex items-center gap-1">
          <Clock className="w-3.5 h-3.5" />
          Window duration: {liveWindow?.window_seconds || 15}s synchronized
        </span>
      </div>
    </div>
  );
}
