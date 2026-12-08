"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Check } from "lucide-react";
import { getStoredUser, resolveHomeRoute } from "@/config";

export default function LandingPage() {
  const [dashboardHref, setDashboardHref] = useState<string | null>(null);
  const [tickSeconds, setTickSeconds] = useState(11);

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
    { roll: "001", name: "Aarav Sharma", device: "Verified iPhone", time: "09:32:04", status: "PRESENT" },
    { roll: "002", name: "Diya Patel", device: "Verified Android", time: "09:32:09", status: "PRESENT" },
    { roll: "003", name: "Kabir Verma", device: "Verified Android", time: "09:32:12", status: "PRESENT" },
    { roll: "004", name: "Meera Nair", device: "Pending check-in", time: "—", status: "PENDING" },
  ];

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 flex flex-col">
      {/* Navigation */}
      <header className="border-b border-stone-200 bg-white/90 backdrop-blur-sm sticky top-0 z-30">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="w-7 h-7 rounded-md bg-blue-900 text-white flex items-center justify-center font-serif font-bold text-sm">
              S
            </div>
            <span className="font-semibold text-base tracking-tight text-stone-900">
              SmartAttend
            </span>
          </Link>

          <nav className="flex items-center gap-2 sm:gap-4 text-sm">
            <Link
              href="/invite"
              className="hidden sm:inline-block px-2.5 py-1.5 text-stone-600 hover:text-stone-900 font-medium transition"
            >
              Accept invite
            </Link>
            <Link
              href="/register-institution"
              className="px-3 py-1.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 font-medium transition"
            >
              Onboard institution
            </Link>
            {dashboardHref ? (
              <Link
                href={dashboardHref}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white font-medium transition"
              >
                Open workspace
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            ) : (
              <Link
                href="/login"
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white font-medium transition"
              >
                Sign in
                <ArrowRight className="w-3.5 h-3.5" />
              </Link>
            )}
          </nav>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="max-w-6xl mx-auto px-4 sm:px-6 py-14 sm:py-20 grid grid-cols-1 lg:grid-cols-12 gap-12 items-center">
          <div className="lg:col-span-6 space-y-6">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-blue-900">
              Multi-Institution Academic Platform
            </p>

            <h1 className="font-serif text-4xl sm:text-5xl font-medium tracking-tight text-stone-950 leading-[1.12]">
              Accurate classroom attendance without proxy abuse.
            </h1>

            <p className="text-base sm:text-lg text-stone-600 leading-relaxed max-w-xl">
              SmartAttend gives registrars, department heads, and faculty an isolated
              workspace per campus—combining 15-second synchronized QR and presence
              codes with one-device-per-student binding and spreadsheet onboarding.
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <Link
                href={dashboardHref || "/login"}
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 text-white text-sm font-medium transition"
              >
                {dashboardHref ? "Go to your workspace" : "Sign in to campus portal"}
                <ArrowRight className="w-4 h-4" />
              </Link>
              <Link
                href="/register-institution"
                className="inline-flex items-center gap-2 px-5 py-2.5 rounded-md border border-stone-300 bg-white hover:bg-stone-50 text-stone-800 text-sm font-medium transition"
              >
                Register an institution
              </Link>
            </div>

            <div className="pt-2 flex flex-wrap gap-x-6 gap-y-2 text-xs text-stone-500">
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                Tenant-isolated PostgreSQL RLS
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                CSV &amp; Excel roster import
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Check className="w-3.5 h-3.5 text-emerald-700" />
                No per-seat billing gates
              </span>
            </div>
          </div>

          {/* Grounded Product Ledger Preview */}
          <div className="lg:col-span-6">
            <div className="bg-white border border-stone-200 rounded-xl shadow-sm overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/80 flex items-center justify-between">
                <div>
                  <p className="text-xs font-mono text-stone-500">CS-301 · LECTURE 14</p>
                  <p className="text-sm font-semibold text-stone-900">
                    Operating Systems · Room 204
                  </p>
                </div>
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 px-2.5 py-0.5 rounded-full">
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-600" />
                  Live session
                </span>
              </div>

              <div className="p-5 border-b border-stone-200 grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
                <div className="space-y-1">
                  <p className="text-[11px] font-medium uppercase tracking-wider text-stone-500">
                    Classroom Code
                  </p>
                  <p className="font-mono text-3xl font-bold tracking-[0.22em] text-stone-950 tabular-nums">
                    4819
                  </p>
                  <p className="text-xs text-stone-500">
                    Paired with HMAC QR window
                  </p>
                </div>
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-stone-600 font-medium">Next rotation</span>
                    <span className="font-mono font-semibold text-stone-900 tabular-nums">
                      {tickSeconds}s
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-stone-200 overflow-hidden">
                    <div
                      className="h-full bg-blue-900 transition-all duration-500"
                      style={{ width: `${(tickSeconds / 15) * 100}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-stone-500">
                    Old screenshots expire at 15s boundary
                  </p>
                </div>
              </div>

              <div className="divide-y divide-stone-100 text-xs">
                <div className="px-5 py-2 bg-stone-50/50 text-[11px] font-semibold uppercase tracking-wider text-stone-500 grid grid-cols-12">
                  <span className="col-span-2">Roll</span>
                  <span className="col-span-4">Student</span>
                  <span className="col-span-4">Device Check</span>
                  <span className="col-span-2 text-right">Status</span>
                </div>
                {demoRows.map((r) => (
                  <div
                    key={r.roll}
                    className="px-5 py-2.5 grid grid-cols-12 items-center text-stone-700"
                  >
                    <span className="col-span-2 font-mono text-stone-500 tabular-nums">
                      {r.roll}
                    </span>
                    <span className="col-span-4 font-medium text-stone-900 truncate">
                      {r.name}
                    </span>
                    <span className="col-span-4 text-stone-500 truncate">
                      {r.device}
                    </span>
                    <span
                      className={`col-span-2 text-right font-mono font-semibold text-[11px] ${
                        r.status === "PRESENT" ? "text-emerald-700" : "text-stone-400"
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

        {/* Architecture Breakdown */}
        <section className="border-t border-stone-200 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 py-14 grid grid-cols-1 md:grid-cols-3 gap-10">
            <div className="space-y-2">
              <p className="font-mono text-xs font-semibold text-blue-900">01 / GOVERNANCE</p>
              <h2 className="text-base font-semibold text-stone-900">
                Multi-Campus Isolation
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Each institution holds its own isolated rosters, timetables, devices, and
                audit logs. Faculty teaching at multiple colleges switch contexts under one login.
              </p>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-xs font-semibold text-blue-900">02 / ANTI-PROXY</p>
              <h2 className="text-base font-semibold text-stone-900">
                15-Second Sync &amp; Device Binding
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Students check in using their single bound phone, a signed 15-second QR window,
                and the matching classroom code projected in the hall.
              </p>
            </div>

            <div className="space-y-2">
              <p className="font-mono text-xs font-semibold text-blue-900">03 / ONBOARDING</p>
              <h2 className="text-base font-semibold text-stone-900">
                Invitation &amp; Spreadsheet Ingestion
              </h2>
              <p className="text-sm text-stone-600 leading-relaxed">
                Zero unauthorized self-registration. Administrators validate and import student,
                faculty, and timetable sheets in bulk or issue expiring single-use invites.
              </p>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-stone-200 bg-[#F7F7F5] py-6">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 flex flex-col sm:flex-row items-center justify-between gap-2 text-xs text-stone-500">
          <span>SmartAttend Multi-Institution Academic Attendance</span>
          <span>Invitation-only institutional access · Excel &amp; CSV audit reporting</span>
        </div>
      </footer>
    </div>
  );
}
