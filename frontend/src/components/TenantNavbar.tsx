"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Building2, ChevronDown, LogOut, RefreshCw } from "lucide-react";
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
  const accentColor = inst?.primary_color || "#1E3A8A";
  const initials = (inst?.name || "SA")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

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
    <header className="sticky top-0 z-30 bg-white/95 backdrop-blur-sm border-b border-stone-200">
      <div className="h-[3px] w-full" style={{ backgroundColor: accentColor }} />
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-8 h-8 rounded-md flex items-center justify-center shrink-0 text-xs font-bold text-white tracking-tight"
            style={{ backgroundColor: accentColor }}
          >
            {inst?.logo_url ? (
              <img
                src={inst.logo_url}
                alt={inst.name}
                className="w-8 h-8 rounded-md object-cover"
              />
            ) : (
              initials
            )}
          </div>

          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="font-semibold text-sm text-stone-900 truncate">
                {inst?.name || "SmartAttend"}
              </span>
              {sectionTitle && (
                <>
                  <span className="hidden md:inline text-stone-300">/</span>
                  <span className="hidden md:inline text-xs font-medium text-stone-600">
                    {sectionTitle}
                  </span>
                </>
              )}
            </div>
            <p className="text-[11px] text-stone-500 truncate">
              {user?.full_name || user?.email}
              {activeRole ? ` · ${activeRole}` : ""}
              {inst?.academic_year ? ` · ${inst.academic_year}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3 shrink-0">
          {user?.active_institution && (
            <Link
              href={resolveHomeRoute(user)}
              className="inline-flex items-center px-2.5 py-1.5 rounded-md border border-stone-200 bg-white hover:bg-stone-50 text-stone-700 text-xs font-medium transition"
            >
              Workspace
            </Link>
          )}
          {user?.is_platform_admin && (
            <Link
              href="/platform"
              className="inline-flex items-center px-2.5 py-1.5 rounded-md border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-medium transition"
            >
              Platform Governance
            </Link>
          )}

          {memberships.length > 1 && (
            <div className="relative flex items-center">
              <Building2 className="w-3.5 h-3.5 text-stone-400 absolute left-2.5 pointer-events-none" />
              <select
                aria-label="Switch active institution"
                disabled={switching}
                value={inst?.id || ""}
                onChange={(e) => handleSwitchInstitution(Number(e.target.value))}
                className="pl-7 pr-7 py-1.5 rounded-md bg-white border border-stone-300 text-xs text-stone-800 font-medium appearance-none focus:outline-none focus:border-blue-800"
              >
                {memberships.map((m) => (
                  <option key={m.institution_id} value={m.institution_id}>
                    {m.institution_name} ({m.role})
                  </option>
                ))}
              </select>
              {switching ? (
                <RefreshCw className="w-3.5 h-3.5 text-blue-700 animate-spin absolute right-2 pointer-events-none" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5 text-stone-400 absolute right-2 pointer-events-none" />
              )}
            </div>
          )}

          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-stone-200 hover:bg-stone-100 text-xs font-medium text-stone-700 transition"
          >
            <LogOut className="w-3.5 h-3.5 text-stone-500" />
            <span className="hidden sm:inline">Sign out</span>
          </button>
        </div>
      </div>
    </header>
  );
}
