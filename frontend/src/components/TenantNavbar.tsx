"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronDown, LogOut, RefreshCw, Shield } from "lucide-react";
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
  const activeRole = (user?.active_role || user?.role || "").replace(/_/g, " ");

  const handleLogout = async () => {
    try {
      await fetchWithAuth("/api/v1/auth/logout", { method: "POST" });
    } catch {
      // clear local state regardless
    }
    clearAuthSession();
    router.push("/login");
  };

  const handleSwitchInstitution = async (newInstId: number) => {
    if (!newInstId || newInstId === inst?.id) return;
    setSwitching(true);
    try {
      const tok = typeof window !== "undefined" ? localStorage.getItem("token") : null;
      const res = await fetch(`${API_BASE_URL}/api/v1/auth/select-institution`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(tok ? { Authorization: `Bearer ${tok}` } : {}),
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
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-[#E8EAF1]">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-16 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <Link
            href="/"
            className="w-8 h-8 rounded-[10px] bg-[#4F46E5] text-white flex items-center justify-center shrink-0 font-heading text-sm font-bold shadow-sm"
          >
            S
          </Link>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-[#171B2C] truncate">
                {inst?.name || "SmartAttend"}
              </span>
              {sectionTitle && (
                <>
                  <span className="hidden md:inline text-[#CBD5E1]">/</span>
                  <span className="hidden md:inline text-xs font-medium text-[#737B90]">
                    {sectionTitle}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-[#737B90] truncate">
              {user?.full_name || user?.email}
              {activeRole ? ` · ${activeRole}` : ""}
              {inst?.academic_year ? ` · ${inst.academic_year}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
          {user?.is_platform_admin && (
            <Link
              href="/platform"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#C7D2FE] bg-[#EEF2FF] hover:bg-[#E0E7FF] text-[#4F46E5] text-xs font-medium transition"
            >
              <Shield className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Platform</span>
            </Link>
          )}

          {memberships.length > 1 && (
            <div className="relative flex items-center">
              <Building2 className="w-3.5 h-3.5 text-[#737B90] absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Switch active institution"
                disabled={switching}
                value={inst?.id || ""}
                onChange={(e) => handleSwitchInstitution(Number(e.target.value))}
                className="pl-8 pr-7 py-1.5 rounded-[10px] bg-[#F7F8FC] border border-[#E8EAF1] text-xs text-[#171B2C] font-medium appearance-none focus:outline-none focus:border-[#4F46E5]"
              >
                {memberships.map((m) => (
                  <option key={m.institution_id} value={m.institution_id}>
                    {m.institution_name}
                  </option>
                ))}
              </select>
              {switching ? (
                <RefreshCw className="w-3.5 h-3.5 text-[#4F46E5] animate-spin absolute right-2 pointer-events-none" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-[#737B90] absolute right-2 pointer-events-none" />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[10px] border border-[#E8EAF1] bg-white hover:bg-[#FEF2F2] hover:border-[#FECACA] text-xs font-medium text-[#64748B] hover:text-[#DC5555] transition"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
