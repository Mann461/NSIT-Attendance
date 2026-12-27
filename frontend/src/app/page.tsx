"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ArrowRight,
  Check,
  KeyRound,
  Layers,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { getStoredUser, resolveHomeRoute } from "@/config";

export default function LandingPage() {
  const [dashboardHref, setDashboardHref] = useState<string | null>(null);
  const [tickSeconds, setTickSeconds] = useState(12);

  useEffect(() => {
    const user = getStoredUser();
    if (user) {
      setDashboardHref(resolveHomeRoute(user));
    }
    const timer = setInterval(() => {
      setTickSeconds((s) => (s <= 1 ? 15 : s - 1));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const demoRows = [
    { roll: "001", name: "Aarav Sharma", device: "Verified Device", time: "09:32:04", status: "PRESENT" },
    { roll: "002", name: "Diya Patel", device: "Verified Device", time: "09:32:09", status: "PRESENT" },
    { roll: "003", name: "Kabir Verma", device: "Verified Device", time: "09:32:12", status: "PRESENT" },
    { roll: "004", name: "Meera Nair", device: "Awaiting scan", time: "—", status: "PENDING" },
  ];

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex flex-col">
      {/* Header */}
      <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-sm border-b border-[#E8EAF1]">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-[10px] bg-[#4F46E5] text-white flex items-center justify-center font-heading font-bold text-sm shadow-sm">
              S
            </div>
            <span className="font-heading font-semibold text-base tracking-tight text-[#171B2C]">
              SmartAttend
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3 text-sm">
            <Link
              href="/invite"
              className="hidden sm:inline-flex px-3 py-1.5 text-xs font-medium text-[#64748B] hover:text-[#171B2C] transition"
            >
              Accept invite
            </Link>
            <Link
              href="/register-institution"
              className="px-3 py-1.5 rounded-[10px] border border-[#E8EAF1] bg-white hover:bg-[#F7F8FC] text-[#171B2C] text-xs font-medium transition"
            >
              Register campus
            </Link>
            <Link
              href={dashboardHref || "/login"}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-[10px] bg-[#4F46E5] hover:bg-[#4338CA] text-white text-xs font-medium shadow-sm transition"
            >
              {dashboardHref ? "Open workspace" : "Sign in"}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-14 sm:py-22 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#EEF2FF] border border-[#C7D2FE] text-[11px] font-semibold text-[#4F46E5]">
              <span className="w-1.5 h-1.5 rounded-full bg-[#4F46E5]" />
              Enterprise Multi-Institution Platform
            </div>

            <h1 className="font-heading text-4xl sm:text-[48px] font-semibold tracking-tight text-[#171B2C] leading-[1.12]">
              Classroom attendance engineered for institutional integrity.
            </h1>

            <p className="text-base sm:text-[17px] text-[#737B90] leading-relaxed max-w-xl">
              Isolated workspaces for colleges and universities—combining 15-second
              synchronized QR verification, cryptographic device binding, secure
              credential provisioning, and audit-ready Excel reporting.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={dashboardHref || "/login"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] bg-[#4F46E5] hover:bg-[#4338CA] text-white text-sm font-medium shadow-sm transition"
              >
                {dashboardHref ? "Go to your dashboard" : "Sign in to campus portal"}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/register-institution"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-[10px] border border-[#E8EAF1] bg-white hover:bg-[#F7F8FC] text-[#171B2C] text-sm font-medium transition"
              >
                Onboard an institution
              </Link>
            </div>

            <div className="pt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-[#64748B]">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A37A]" />
                PostgreSQL Row-Level Security
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A37A]" />
                Unique temporary credentials
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-[#16A37A]" />
                CSV &amp; Excel bulk onboarding
              </span>
            </div>
          </div>

          {/* Product Ledger Preview */}
          <div className="lg:col-span-6">
            <div className="bg-white border border-[#E8EAF1] rounded-2xl shadow-soft overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between bg-[#FAFBFE]">
                <div>
                  <p className="text-[11px] font-mono text-[#737B90]">CS-301 · LIVE LECTURE</p>
                  <p className="text-sm font-semibold text-[#171B2C] mt-0.5">
                    Operating Systems · Room 204
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[#16A37A] bg-[#ECFDF5] border border-[#A7F3D0] px-2.5 py-1 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#16A37A]" />
                  Live session
                </span>
              </div>

              <div className="p-5 border-b border-[#E8EAF1] grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
                <div>
                  <p className="text-[11px] font-medium uppercase tracking-wider text-[#737B90]">
                    Classroom Code
                  </p>
                  <p className="font-mono text-3xl font-bold tracking-[0.22em] text-[#171B2C] tabular-nums mt-1">
                    4819
                  </p>
                  <p className="text-[11px] text-[#737B90] mt-1">
                    Paired with HMAC QR window
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[#64748B] font-medium">Next rotation</span>
                    <span className="font-mono font-semibold text-[#4F46E5] tabular-nums">
                      {tickSeconds}s
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-[#EEF2FF] overflow-hidden">
                    <div
                      className="h-full bg-[#4F46E5] rounded-full transition-all duration-500"
                      style={{ width: `${(tickSeconds / 15) * 100}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-[#737B90]">
                    Screenshots expire on every 15s boundary
                  </p>
                </div>
              </div>

              <div className="divide-y divide-[#F1F3F9] text-xs">
                <div className="px-5 py-2.5 bg-[#F7F8FC] text-[10px] font-semibold uppercase tracking-wider text-[#737B90] grid grid-cols-12">
                  <span className="col-span-2">Roll</span>
                  <span className="col-span-4">Student</span>
                  <span className="col-span-4">Device Verification</span>
                  <span className="col-span-2 text-right">Status</span>
                </div>
                {demoRows.map((r) => (
                  <div
                    key={r.roll}
                    className="px-5 py-3 grid grid-cols-12 items-center text-[#171B2C]"
                  >
                    <span className="col-span-2 font-mono text-[#737B90] tabular-nums">
                      {r.roll}
                    </span>
                    <span className="col-span-4 font-medium truncate">{r.name}</span>
                    <span className="col-span-4 text-[#737B90] truncate">{r.device}</span>
                    <span
                      className={`col-span-2 text-right font-mono font-semibold text-[11px] ${
                        r.status === "PRESENT" ? "text-[#16A37A]" : "text-[#9CA3B5]"
                      }`}
                    >
                      {r.status}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section className="border-t border-[#E8EAF1] bg-white">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                icon: Layers,
                title: "Strict Tenant Isolation",
                desc: "Every campus has isolated students, faculty, devices, sessions, and audit logs enforced by PostgreSQL RLS.",
              },
              {
                icon: Smartphone,
                title: "Trusted Device Binding",
                desc: "Atomic one-phone-per-student binding with CSPRNG secrets and audited admin replacement requests.",
              },
              {
                icon: KeyRound,
                title: "Secure Credential Flow",
                desc: "Unique temporary passwords per user, mandatory first-login change, and zero plaintext password storage.",
              },
              {
                icon: ShieldCheck,
                title: "15-Second Synced QR",
                desc: "Server-time HMAC rotating tokens paired with live classroom presence codes block remote proxy sharing.",
              },
            ].map((feat) => {
              const Icon = feat.icon;
              return (
                <div
                  key={feat.title}
                  className="p-5 rounded-2xl bg-[#F7F8FC] border border-[#E8EAF1] space-y-3"
                >
                  <div className="w-9 h-9 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
                    <Icon className="w-[18px] h-[18px]" />
                  </div>
                  <h2 className="text-sm font-semibold text-[#171B2C]">{feat.title}</h2>
                  <p className="text-xs text-[#737B90] leading-relaxed">{feat.desc}</p>
                </div>
              );
            })}
          </div>
        </section>
      </main>

      <footer className="border-t border-[#E8EAF1] bg-[#F7F8FC] py-6">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-[#737B90]">
          <span>SmartAttend · Multi-Institution Attendance Management</span>
          <span>Secure multi-tenant SaaS · Exportable Excel &amp; CSV ledgers</span>
        </div>
      </footer>
    </div>
  );
}
