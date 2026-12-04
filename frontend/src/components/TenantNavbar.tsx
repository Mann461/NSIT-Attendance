"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ShieldCheck,
  Building2,
  LogOut,
  RefreshCw,
  ChevronDown,
} from "lucide-react";
import {
  API_BASE_URL,
  AuthUser,
  clearAuthSession,
  fetchWithAuth,
  resolveHomeRoute,
  saveAuthSession,
} from "@/config";

interface TenantNavbarProps {
  user: AuthUser | null;
  sectionTitle?: string;
}

export default function TenantNavbar({ user, sectionTitle }: TenantNavbarProps) {
  const router = useRouter();
  const [switching, setSwitching] = useState(false);

  const inst = user?.active_institution;
  const memberships = user?.memberships || [];
  const activeRole = user?.active_role || user?.role || "";

  const handleLogout = async () => {
    try {
      await fetchWithAuth("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // Clear local session regardless
    }
    clearAuthSession();
    router.push("/login");
  };

  const handleSwitchInstitution = async (newInstId: number) => {
    if (!newInstId || newInstId === inst?.id) return;
    setSwitching(true);
    try {
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/select-institution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(localStorage.getItem("token")
            ? { Authorization: `Bearer ${localStorage.getItem("token")}` }
            : {}),
        },
        credentials: "include",
        body: JSON.stringify({ institution_id: newInstId }),
      });
      if (res.ok) {
        const data = await res.json();
        saveAuthSession(data);
        window.location.href = resolveHomeRoute(data.user);
      }
    } finally {
      setSwitching(false);
    }
  };

  return (
    <header className="sticky top-0 z-30 border-b border-slate-800 bg-slate-950/90 backdrop-blur-md">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border border-slate-700"
            style={{
              backgroundColor: inst?.primary_color ? `${inst.primary_color}22` : "#2563eb22",
              color: inst?.primary_color || "#60a5fa",
            }}
          >
            {inst?.logo_url ? (
              <img
                src={inst.logo_url}
                alt={inst.name}
                className="w-6 h-6 rounded object-cover"
              />
            ) : (
              <ShieldCheck className="w-5 h-5" />
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-bold text-white truncate">
                {inst?.name || "SmartAttend Platform"}
              </span>
              {sectionTitle && (
                <span className="hidden md:inline-block text-xs px-2 py-0.5 rounded-full bg-slate-800 text-slate-300 border border-slate-700">
                  {sectionTitle}
                </span>
              )}
            </div>
            <p className="text-[11px] text-slate-400 truncate">
              {user?.full_name || user?.email} · {activeRole}
              {inst?.academic_year ? ` · ${inst.academic_year}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {user?.is_platform_admin && (
            <Link
              href="/platform"
              className="hidden sm:inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-indigo-950/60 border border-indigo-500/40 text-indigo-300 hover:bg-indigo-900/50 text-xs font-semibold"
            >
              Platform Console
            </Link>
          )}

          {memberships.length > 1 && (
            <div className="relative flex items-center">
              <Building2 className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Switch active institution"
                disabled={switching}
                value={inst?.id || ""}
                onChange={(e) => handleSwitchInstitution(Number(e.target.value))}
                className="pl-8 pr-7 py-1.5 rounded-lg bg-slate-900 border border-slate-700 text-xs text-slate-200 font-medium appearance-none focus:outline-none focus:border-blue-500"
              >
                {memberships.map((m) => (
                  <option key={m.institution_id} value={m.institution_id}>
                    {m.institution_name} ({m.role})
                  </option>
                ))}
              </select>
              {switching ? (
                <RefreshCw className="w-3.5 h-3.5 text-blue-400 animate-spin absolute right-2 pointer-events-none" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-slate-400 absolute right-2 pointer-events-none" />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-300 hover:text-white transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign Out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
