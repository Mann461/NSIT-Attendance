"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  ShieldCheck,
  QrCode,
  Building2,
  Smartphone,
  FileSpreadsheet,
  ArrowRight,
  Lock,
  Clock,
  CheckCircle2,
  LayoutDashboard,
} from "lucide-react";
import { getStoredUser, resolveHomeRoute } from "@/config";

export default function LandingPage() {
  const [dashboardHref, setDashboardHref] = useState<string | null>(null);

  useEffect(() => {
    const user = getStoredUser();
    if (user) {
      setDashboardHref(resolveHomeRoute(user));
    }
  }, []);

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Navbar */}
      <header className="border-b border-slate-800/80 bg-slate-950/90 backdrop-blur-md sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-blue-600/20 border border-blue-500/40 flex items-center justify-center text-blue-400">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <span className="font-bold text-lg tracking-tight text-white">SmartAttend</span>
              <span className="hidden sm:inline-block ml-2 text-[11px] font-semibold uppercase tracking-wider px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                Enterprise Campus
              </span>
            </div>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-3">
            <Link
              href="/invite"
              className="hidden sm:inline-flex px-3.5 py-2 rounded-lg text-sm font-medium text-slate-300 hover:text-white hover:bg-slate-800/70 transition"
            >
              Accept Invite
            </Link>
            <Link
              href="/register-institution"
              className="px-3.5 py-2 rounded-lg text-sm font-medium text-slate-200 bg-slate-900 border border-slate-700 hover:bg-slate-800 transition"
            >
              Onboard Institution
            </Link>
            {dashboardHref ? (
              <Link
                href={dashboardHref}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/30 transition"
              >
                <LayoutDashboard className="w-4 h-4" />
                Open Workspace
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-900/30 transition"
              >
                Sign In
                <ArrowRight className="w-4 h-4" />
              </Link>
            )}
          </nav>
        </div>
      </header>

      {/* Hero Section */}
      <main className="flex-1">
        <section className="relative overflow-hidden border-b border-slate-900">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 py-16 sm:py-24 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
            <div className="lg:col-span-7 space-y-6">
              <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-blue-950/60 border border-blue-500/30 text-blue-300 text-xs font-semibold">
                <Lock className="w-3.5 h-3.5" />
                Multi-Institution Academic Attendance Platform
              </div>

              <h1 className="text-4xl sm:text-5xl lg:text-6xl font-extrabold tracking-tight text-white leading-[1.1]">
                Tamper-resistant attendance for colleges &amp; universities.
              </h1>

              <p className="text-lg text-slate-400 max-w-2xl leading-relaxed">
                Isolate every campus in its own tenant workspace with global single-identity access,
                15-second synchronized rotating QR &amp; classroom codes, cryptographic trusted-device
                binding, and bulk CSV/Excel onboarding.
              </p>

              <div className="flex flex-wrap items-center gap-3 pt-2">
                <Link
                  href={dashboardHref || "/login"}
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-semibold shadow-xl shadow-blue-900/30 transition"
                >
                  {dashboardHref ? "Go to Dashboard" : "Sign In with Institutional Account"}
                  <ArrowRight className="w-4 h-4" />
                </Link>
                <Link
                  href="/register-institution"
                  className="inline-flex items-center gap-2 px-5 py-3 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-slate-200 font-semibold transition"
                >
                  <Building2 className="w-4 h-4 text-blue-400" />
                  Register an Institution
                </Link>
              </div>
            </div>

            {/* Security Architecture Card */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl bg-slate-900/90 border border-slate-800 p-6 shadow-2xl space-y-5">
                <div className="flex items-center justify-between border-b border-slate-800 pb-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-wider text-blue-400">
                      Synchronized Anti-Proxy Protocol
                    </p>
                    <h2 className="text-lg font-bold text-white mt-0.5">
                      4-Layer Classroom Verification
                    </h2>
                  </div>
                  <span className="px-2.5 py-1 rounded-md bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 text-xs font-mono font-bold">
                    15s SYNC
                  </span>
                </div>

                <div className="space-y-3.5 text-sm">
                  <div className="flex items-start gap-3">
                    <Clock className="w-5 h-5 text-blue-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-100">15-Second Rotating QR Token</p>
                      <p className="text-slate-400 text-xs">
                        HMAC-signed server time windows expire rapidly; static screenshots fail automatically.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <QrCode className="w-5 h-5 text-indigo-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-100">Synchronized Classroom Code</p>
                      <p className="text-slate-400 text-xs">
                        Independent 4-digit presence code locked to the exact same 15-second server window.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <Smartphone className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-100">Cryptographic Device Binding</p>
                      <p className="text-slate-400 text-xs">
                        One active verified device per student enrollment; phone changes require faculty reset audit.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-3">
                    <CheckCircle2 className="w-5 h-5 text-amber-400 shrink-0 mt-0.5" />
                    <div>
                      <p className="font-semibold text-slate-100">Tenant-Isolated Governance</p>
                      <p className="text-slate-400 text-xs">
                        PostgreSQL Row-Level Security and scoped APIs ensure zero cross-campus data leakage.
                      </p>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Capabilities Grid */}
        <section className="max-w-7xl mx-auto px-4 sm:px-6 py-16">
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2.5">
              <Building2 className="w-6 h-6 text-blue-400" />
              <h3 className="font-bold text-white text-lg">Multi-Institution Identity</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                One verified email can hold distinct roles across multiple partner institutions with explicit tenant switching.
              </p>
            </div>
            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2.5">
              <FileSpreadsheet className="w-6 h-6 text-emerald-400" />
              <h3 className="font-bold text-white text-lg">Invitation &amp; CSV/Excel Onboarding</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Zero unauthorized self-signups. Onboard cohorts in bulk via spreadsheet preview/commit or signed invite links.
              </p>
            </div>
            <div className="p-6 rounded-2xl bg-slate-900/70 border border-slate-800 space-y-2.5">
              <ShieldCheck className="w-6 h-6 text-indigo-400" />
              <h3 className="font-bold text-white text-lg">Audit-Ready Compliance</h3>
              <p className="text-sm text-slate-400 leading-relaxed">
                Export subject matrices to Excel/CSV, inspect suspicious proxy attempts, and review immutable audit logs.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-900 py-6 text-center text-xs text-slate-500">
        SmartAttend Multi-Institution Academic Attendance Platform
      </footer>
    </div>
  );
}
