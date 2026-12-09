"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, QrCode as QrIcon } from "lucide-react";

interface AttendanceQRCodeProps {
  token?: string;
  size?: number;
  showLink?: boolean;
  secondsRemaining?: number | null;
  windowSeconds?: number;
  windowIndex?: number | null;
  theme?: "light" | "dark";
}

export default function AttendanceQRCode({
  token,
  size = 240,
  showLink = true,
  secondsRemaining = null,
  windowSeconds = 15,
  windowIndex = null,
  theme = "light",
}: AttendanceQRCodeProps) {
  const [dataUrl, setDataUrl] = useState<string>("");
  const [scanUrl, setScanUrl] = useState<string>("");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!token) return;

    const configuredOrigin = process.env.NEXT_PUBLIC_APP_URL;
    const origin =
      configuredOrigin ||
      (typeof window !== "undefined" && window.location.origin
        ? window.location.origin
        : "http://localhost:3000");

    const targetUrl = `${origin}/attendance/${encodeURIComponent(token)}`;
    setScanUrl(targetUrl);

    QRCode.toDataURL(targetUrl, {
      width: size * 2,
      margin: 2,
      color: {
        dark: "#111827",
        light: "#ffffff",
      },
      errorCorrectionLevel: "H",
    })
      .then((url) => setDataUrl(url))
      .catch((err) => console.error("Error generating QR code:", err));
  }, [token, size]);

  const handleCopy = () => {
    if (!scanUrl) return;
    navigator.clipboard.writeText(scanUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const isDark = theme === "dark";

  if (!token) {
    return (
      <div
        className={`flex items-center justify-center rounded-xl border ${
          isDark ? "bg-slate-900 border-slate-700" : "bg-stone-100 border-stone-200"
        }`}
        style={{ width: size, height: size }}
      >
        <QrIcon className={`w-10 h-10 ${isDark ? "text-slate-600" : "text-stone-400"}`} />
      </div>
    );
  }

  const safeSecondsRemaining =
    typeof secondsRemaining === "number" && Number.isFinite(secondsRemaining)
      ? Math.max(0, secondsRemaining)
      : null;
  const safeWindowSeconds =
    typeof windowSeconds === "number" && Number.isFinite(windowSeconds) && windowSeconds > 0
      ? windowSeconds
      : 15;

  const pct =
    safeSecondsRemaining !== null
      ? Math.max(0, Math.min(100, (safeSecondsRemaining / safeWindowSeconds) * 100))
      : null;

  const isExpiringSoon = safeSecondsRemaining !== null && safeSecondsRemaining <= 3;

  return (
    <div className="flex flex-col items-center w-full">
      <div
        className={`bg-white p-3 rounded-xl border shadow-sm flex items-center justify-center ${
          isDark ? "border-slate-700" : "border-stone-200"
        }`}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Live Attendance QR Code"
            className="rounded-md object-contain select-none"
            style={{ width: size, height: size }}
          />
        ) : (
          <div
            className="flex items-center justify-center bg-stone-50 rounded-md"
            style={{ width: size, height: size }}
          >
            <span className="text-xs font-mono text-stone-400">Generating QR...</span>
          </div>
        )}
      </div>

      {pct !== null && (
        <div className="mt-3 w-full max-w-[260px]">
          <div
            className={`flex items-center justify-between text-xs mb-1.5 ${
              isDark ? "text-slate-300" : "text-stone-600"
            }`}
          >
            <span className="font-medium">
              Window{windowIndex ? ` #${windowIndex}` : ""} · 15s sync
            </span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                isExpiringSoon
                  ? isDark
                    ? "text-amber-400"
                    : "text-amber-700"
                  : isDark
                  ? "text-emerald-400"
                  : "text-emerald-700"
              }`}
            >
              {Math.max(0, Math.ceil(safeSecondsRemaining || 0))}s
            </span>
          </div>
          <div
            className={`h-1.5 w-full rounded-full overflow-hidden ${
              isDark ? "bg-slate-800" : "bg-stone-200"
            }`}
          >
            <div
              className={`h-full transition-all duration-300 ${
                isExpiringSoon ? "bg-amber-600" : "bg-emerald-600"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {showLink && scanUrl && (
        <div className="mt-3 flex items-center gap-2 justify-center">
          <button
            type="button"
            onClick={handleCopy}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md border text-xs font-medium transition ${
              isDark
                ? "bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800"
                : "bg-white border-stone-200 text-stone-700 hover:bg-stone-50"
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-600" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy check-in URL</span>
              </>
            )}
          </button>

          <a
            href={scanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-xs font-medium underline underline-offset-2 ${
              isDark ? "text-slate-300 hover:text-white" : "text-stone-600 hover:text-stone-900"
            }`}
          >
            <span>Open</span>
            <ExternalLink className="w-3 h-3" />
          </a>
        </div>
      )}
    </div>
  );
}
