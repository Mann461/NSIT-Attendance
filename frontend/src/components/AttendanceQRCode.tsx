"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { Check, Copy, ExternalLink, QrCode as QrIcon, ShieldCheck } from "lucide-react";

interface AttendanceQRCodeProps {
  token?: string;
  size?: number;
  showLink?: boolean;
  secondsRemaining?: number | null;
  windowSeconds?: number;
  windowIndex?: number | null;
}

export default function AttendanceQRCode({
  token,
  size = 260,
  showLink = true,
  secondsRemaining = null,
  windowSeconds = 15,
  windowIndex = null,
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
        dark: "#090d16",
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

  if (!token) {
    return (
      <div
        className="flex items-center justify-center bg-slate-100 dark:bg-slate-800 rounded-2xl animate-pulse"
        style={{ width: size, height: size }}
      >
        <QrIcon className="w-12 h-12 text-slate-400" />
      </div>
    );
  }

  const pct =
    secondsRemaining !== null && windowSeconds > 0
      ? Math.max(0, Math.min(100, (secondsRemaining / windowSeconds) * 100))
      : null;

  return (
    <div className="flex flex-col items-center w-full">
      <div className="bg-white p-3 sm:p-4 rounded-2xl shadow-xl border-2 border-slate-200 flex flex-col items-center justify-center">
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Live Attendance QR Code"
            className="rounded-xl object-contain select-none"
            style={{ width: size, height: size }}
          />
        ) : (
          <div
            className="flex items-center justify-center bg-slate-100 rounded-xl animate-pulse"
            style={{ width: size, height: size }}
          >
            <span className="text-xs font-mono text-slate-500 font-medium">Generating QR...</span>
          </div>
        )}
      </div>

      {pct !== null && (
        <div className="mt-3 w-full max-w-xs">
          <div className="flex items-center justify-between text-xs font-semibold mb-1 text-slate-300">
            <span className="inline-flex items-center gap-1 text-emerald-400">
              <ShieldCheck className="w-3.5 h-3.5" />
              15s Synced Window{windowIndex ? ` #${windowIndex}` : ""}
            </span>
            <span className={secondsRemaining !== null && secondsRemaining <= 3 ? "text-amber-400 font-mono" : "text-slate-300 font-mono"}>
              {Math.max(0, Math.ceil(secondsRemaining || 0))}s
            </span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                secondsRemaining !== null && secondsRemaining <= 3 ? "bg-amber-500" : "bg-emerald-500"
              }`}
              style={{ width: `${pct}%` }}
            />
          </div>
        </div>
      )}

      {showLink && scanUrl && (
        <div className="mt-3 w-full max-w-sm flex flex-col items-center space-y-1.5">
          <div className="flex items-center gap-2 w-full justify-center">
            <button
              type="button"
              onClick={handleCopy}
              className="inline-flex items-center gap-1.5 px-3 py-1 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-medium rounded-lg transition"
              title="Copy attendance URL"
            >
              {copied ? (
                <>
                  <Check className="w-3.5 h-3.5 text-emerald-400" />
                  <span className="text-emerald-400 font-semibold">Link Copied!</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>Copy Attendance Link</span>
                </>
              )}
            </button>

            <a
              href={scanUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 px-2.5 py-1 text-xs text-blue-400 hover:text-blue-300 hover:underline"
              title="Open attendance page directly"
            >
              <span>Open</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      )}
    </div>
  );
}
