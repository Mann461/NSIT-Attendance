"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  Building2,
  ChevronDown,
  KeyRound,
  LogOut,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  Shield,
  X,
} from "lucide-react";
import {
  API_BASE_URL,
  AuthUser,
  clearAuthSession,
  fetchWithAuth,
  resolveHomeRoute,
  saveAuthSession,
} from "@/config";

export interface NavItem {
  id: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  badge?: number | string;
}

interface AppShellProps {
  user: AuthUser | null;
  sectionTitle: string;
  navItems: NavItem[];
  activeId: string;
  onSelectNav: (id: string) => void;
  headerActions?: React.ReactNode;
  children: React.ReactNode;
}

export default function AppShell({
  user,
  sectionTitle,
  navItems,
  activeId,
  onSelectNav,
  headerActions,
  children,
}: AppShellProps) {
  const router = useRouter();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [switching, setSwitching] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);

  const inst = user?.active_institution;
  const memberships = user?.memberships || [];
  const activeRole = (user?.active_role || user?.role || "").replace(/_/g, " ");
  const userInitials = (user?.full_name || user?.email || "SA")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");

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

  const renderSidebarContent = (isMobile = false) => (
    <div className="flex flex-col h-full bg-white border-r border-[#E8EAF1]">
      {/* Brand */}
      <div
        className={`h-16 px-4 flex items-center border-b border-[#E8EAF1] ${
          collapsed && !isMobile ? "justify-center" : "justify-between"
        }`}
      >
        <Link href="/" className="flex items-center gap-2.5 min-w-0">
          <div className="w-8 h-8 rounded-[10px] bg-[#4F46E5] text-white flex items-center justify-center font-heading font-bold text-sm shrink-0 shadow-sm">
            S
          </div>
          {(!collapsed || isMobile) && (
            <div className="min-w-0">
              <p className="font-heading font-semibold text-sm text-[#171B2C] leading-tight truncate">
                SmartAttend
              </p>
              <p className="text-[11px] text-[#737B90] truncate">{sectionTitle}</p>
            </div>
          )}
        </Link>
        {isMobile ? (
          <button
            type="button"
            onClick={() => setMobileOpen(false)}
            aria-label="Close navigation menu"
            className="p-1.5 rounded-lg text-[#737B90] hover:bg-[#F7F8FC]"
          >
            <X className="w-4 h-4" />
          </button>
        ) : (
          !collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              aria-label="Collapse sidebar"
              className="p-1.5 rounded-lg text-[#737B90] hover:bg-[#F7F8FC] hover:text-[#171B2C] transition"
            >
              <PanelLeftClose className="w-4 h-4" />
            </button>
          )
        )}
      </div>

      {/* Nav Items */}
      <nav aria-label="Workspace navigation" className="flex-1 overflow-y-auto p-3 space-y-1">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeId === item.id;
          return (
            <button
              key={item.id}
              type="button"
              title={collapsed && !isMobile ? item.label : undefined}
              onClick={() => {
                onSelectNav(item.id);
                setMobileOpen(false);
              }}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-[13px] font-medium transition-all ${
                active
                  ? "bg-[#EEF2FF] text-[#4F46E5]"
                  : "text-[#64748B] hover:bg-[#F7F8FC] hover:text-[#171B2C]"
              } ${collapsed && !isMobile ? "justify-center px-0" : ""}`}
            >
              <Icon
                className={`w-[18px] h-[18px] shrink-0 ${
                  active ? "text-[#4F46E5]" : "text-[#737B90]"
                }`}
              />
              {(!collapsed || isMobile) && (
                <>
                  <span className="flex-1 text-left truncate">{item.label}</span>
                  {item.badge !== undefined && item.badge !== 0 && (
                    <span
                      className={`px-1.5 py-0.5 rounded-full text-[10px] font-semibold tabular-nums ${
                        active
                          ? "bg-[#4F46E5] text-white"
                          : "bg-[#F1F3F9] text-[#64748B]"
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </>
              )}
            </button>
          );
        })}

        {user?.is_platform_admin && (
          <div className="pt-3 mt-3 border-t border-[#E8EAF1]">
            <Link
              href={sectionTitle === "Platform Governance" ? resolveHomeRoute({ ...user, active_role: user.active_role }) : "/platform"}
              className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-[10px] text-[13px] font-medium text-[#64748B] hover:bg-[#EEF2FF]/70 hover:text-[#4F46E5] transition ${
                collapsed && !isMobile ? "justify-center px-0" : ""
              }`}
            >
              <Shield className="w-[18px] h-[18px] shrink-0 text-[#4F46E5]" />
              {(!collapsed || isMobile) && (
                <span className="truncate">
                  {sectionTitle === "Platform Governance" ? "Institution Portal" : "Platform Admin"}
                </span>
              )}
            </Link>
          </div>
        )}
      </nav>

      {/* Bottom Controls */}
      <div className="p-3 border-t border-[#E8EAF1] space-y-2">
        {!isMobile && collapsed && (
          <button
            type="button"
            onClick={() => setCollapsed(false)}
            aria-label="Expand sidebar"
            className="w-full flex justify-center p-2 rounded-[10px] text-[#737B90] hover:bg-[#F7F8FC] hover:text-[#171B2C]"
          >
            <PanelLeftOpen className="w-4 h-4" />
          </button>
        )}
        {(!collapsed || isMobile) && inst && (
          <div className="px-3 py-2.5 rounded-[10px] bg-[#F7F8FC] border border-[#E8EAF1]">
            <p className="text-[11px] font-semibold text-[#171B2C] truncate">{inst.name}</p>
            <p className="text-[10px] text-[#737B90] font-mono mt-0.5">
              AY {inst.academic_year || "2026-27"} · @{inst.slug}
            </p>
          </div>
        )}
        <button
          type="button"
          onClick={handleLogout}
          className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-[10px] text-xs font-medium text-[#64748B] hover:bg-[#FEF2F2] hover:text-[#DC5555] transition ${
            collapsed && !isMobile ? "justify-center px-0" : ""
          }`}
        >
          <LogOut className="w-4 h-4 shrink-0" />
          {(!collapsed || isMobile) && <span>Sign out</span>}
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] flex">
      {/* Desktop Collapsible Sidebar */}
      <aside
        className={`hidden lg:block sticky top-0 h-screen shrink-0 transition-[width] duration-200 ${
          collapsed ? "w-[72px]" : "w-[248px]"
        }`}
      >
        {renderSidebarContent(false)}
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div
          className="fixed inset-0 z-50 lg:hidden bg-[#171B2C]/45 backdrop-blur-[2px]"
          onClick={() => setMobileOpen(false)}
        >
          <aside
            className="w-[268px] max-w-[85vw] h-full shadow-modal"
            onClick={(e) => e.stopPropagation()}
          >
            {renderSidebarContent(true)}
          </aside>
        </div>
      )}

      {/* Main Column */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-16 bg-white/95 backdrop-blur-sm border-b border-[#E8EAF1] px-4 sm:px-6 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-[10px] border border-[#E8EAF1] bg-white hover:bg-[#F7F8FC] text-[#171B2C]"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <p className="text-sm font-semibold text-[#171B2C] truncate">
                {inst?.name || "SmartAttend"}
              </p>
              <p className="text-[11px] text-[#737B90] truncate hidden sm:block">
                {sectionTitle}
                {activeRole ? ` · ${activeRole}` : ""}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-2.5 shrink-0">
            {headerActions}

            {memberships.length > 1 && (
              <div className="relative hidden md:flex items-center">
                <Building2 className="w-3.5 h-3.5 text-[#737B90] absolute left-2.5 pointer-events-none" />
                <select
                  aria-label="Switch institution"
                  disabled={switching}
                  value={inst?.id || ""}
                  onChange={(e) => handleSwitchInstitution(Number(e.target.value))}
                  className="pl-8 pr-7 py-1.5 rounded-[10px] bg-[#F7F8FC] border border-[#E8EAF1] text-xs font-medium text-[#171B2C] appearance-none focus:outline-none focus:border-[#4F46E5]"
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

            {/* Profile Menu */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setProfileOpen((p) => !p)}
                aria-label="Account menu"
                className="flex items-center gap-2 pl-1 pr-2.5 py-1 rounded-full border border-[#E8EAF1] bg-white hover:bg-[#F7F8FC] transition"
              >
                <div className="w-7 h-7 rounded-full bg-[#4F46E5] text-white text-[11px] font-semibold flex items-center justify-center">
                  {userInitials}
                </div>
                <span className="hidden sm:inline text-xs font-medium text-[#171B2C] max-w-[120px] truncate">
                  {user?.full_name?.split(" ")[0] || "Account"}
                </span>
                <ChevronDown className="w-3.5 h-3.5 text-[#737B90]" />
              </button>

              {profileOpen && (
                <>
                  <div
                    className="fixed inset-0 z-40"
                    onClick={() => setProfileOpen(false)}
                  />
                  <div className="absolute right-0 mt-2 w-56 z-50 sa-animate-in bg-white border border-[#E8EAF1] rounded-xl shadow-modal py-1.5 text-xs">
                    <div className="px-3.5 py-2.5 border-b border-[#E8EAF1]">
                      <p className="font-semibold text-[#171B2C] truncate">
                        {user?.full_name || "User"}
                      </p>
                      <p className="text-[#737B90] truncate">{user?.email}</p>
                    </div>
                    <Link
                      href="/change-password"
                      onClick={() => setProfileOpen(false)}
                      className="flex items-center gap-2.5 px-3.5 py-2 text-[#171B2C] hover:bg-[#F7F8FC]"
                    >
                      <KeyRound className="w-3.5 h-3.5 text-[#737B90]" />
                      Change password
                    </Link>
                    <button
                      type="button"
                      onClick={() => {
                        setProfileOpen(false);
                        handleLogout();
                      }}
                      className="w-full flex items-center gap-2.5 px-3.5 py-2 text-[#DC5555] hover:bg-[#FEF2F2]"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Sign out
                    </button>
                  </div>
                </>
              )}
            </div>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-[1440px] w-full mx-auto">
          {children}
        </main>
      </div>
    </div>
  );
}
