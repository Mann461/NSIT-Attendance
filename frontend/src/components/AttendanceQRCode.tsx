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
        dark: "#171B2C",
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
        className={`flex items-center justify-center rounded-2xl border ${
          isDark ? "bg-slate-900 border-slate-700" : "bg-[#F7F8FC] border-[#E8EAF1]"
        }`}
        style={{ width: size, height: size }}
      >
        <QrIcon className={`w-10 h-10 ${isDark ? "text-slate-600" : "text-[#9CA3B5]"}`} />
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
        className={`bg-white p-3.5 rounded-2xl border shadow-soft flex items-center justify-center ${
          isDark ? "border-white/15" : "border-[#E8EAF1]"
        }`}
      >
        {dataUrl ? (
          <img
            src={dataUrl}
            alt="Live Attendance QR Code"
            className="rounded-lg object-contain select-none"
            style={{ width: size, height: size }}
          />
        ) : (
          <div
            className="flex items-center justify-center bg-[#F7F8FC] rounded-lg"
            style={{ width: size, height: size }}
          >
            <span className="text-xs font-mono text-[#737B90]">Generating QR...</span>
          </div>
        )}
      </div>

      {pct !== null && (
        <div className="mt-3.5 w-full max-w-[280px]">
          <div
            className={`flex items-center justify-between text-xs mb-1.5 ${
              isDark ? "text-slate-300" : "text-[#737B90]"
            }`}
          >
            <span className="font-medium">
              Window{windowIndex ? ` #${windowIndex}` : ""} · 15s sync
            </span>
            <span
              className={`font-mono font-semibold tabular-nums ${
                isExpiringSoon ? "text-[#E9A23B]" : "text-[#16A37A]"
              }`}
            >
              {Math.max(0, Math.ceil(safeSecondsRemaining || 0))}s
            </span>
          </div>
          <div
            className={`h-1.5 w-full rounded-full overflow-hidden ${
              isDark ? "bg-slate-800" : "bg-[#E8EAF1]"
            }`}
          >
            <div
              className={`h-full transition-all duration-300 ${
                isExpiringSoon ? "bg-[#E9A23B]" : "bg-[#4F46E5]"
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
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border text-xs font-medium transition ${
              isDark
                ? "bg-slate-900 border-slate-700 text-slate-200 hover:bg-slate-800"
                : "bg-white border-[#E8EAF1] text-[#171B2C] hover:bg-[#F7F8FC]"
            }`}
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-[#16A37A]" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span>Copy link</span>
              </>
            )}
          </button>

          <a
            href={scanUrl}
            target="_blank"
            rel="noopener noreferrer"
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium transition ${
              isDark ? "text-slate-300 hover:text-white" : "text-[#4F46E5] hover:underline"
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
