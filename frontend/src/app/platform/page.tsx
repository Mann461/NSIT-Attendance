"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  Building2,
  CheckCircle2,
  Clock,
  FileText,
  RefreshCw,
  Search,
  Trash2,
  Users,
  XCircle,
} from "lucide-react";
import AppShell, { NavItem } from "@/components/ui/AppShell";
import {
  Alert,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  fieldInputClass,
  Skeleton,
  StatCard,
} from "@/components/ui/Primitives";
import { useToast } from "@/components/ui/Toast";
import { API_BASE_URL, AuthUser, fetchWithAuth, formatApiError, getStoredUser } from "@/config";

type PlatformTab = "institutions" | "users" | "audit" | "health";

export default function PlatformAdminPage() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<PlatformTab>("institutions");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [overview, setOverview] = useState<any>(null);
  const [institutions, setInstitutions] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [health, setHealth] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [busyInstId, setBusyInstId] = useState<number | null>(null);
  const [errorMsg, setErrorMsg] = useState("");
  const [pendingAction, setPendingAction] = useState<{
    kind: "suspend" | "delete" | "delete-user";
    instId?: number;
    instName?: string;
    userId?: number;
    userEmail?: string;
  } | null>(null);
  const [busyUserId, setBusyUserId] = useState<number | null>(null);

  const loadData = async (filterVal = statusFilter) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (!meRes.ok) {
        router.push("/login");
        return;
      }
      const meData = (await meRes.json()) as AuthUser;
      if (meData.must_change_password) {
        router.push("/change-password");
        return;
      }
      setUser(meData);
      if (!meData.is_platform_admin) {
        setErrorMsg("Platform Administrator privileges required.");
        setLoading(false);
        return;
      }

      const [ovRes, instRes, usrRes, audRes, hlRes] = await Promise.all([
        fetchWithAuth("/api/v1/platform/overview"),
        fetchWithAuth(
          `/api/v1/platform/institutions${filterVal ? `?status=${encodeURIComponent(filterVal)}` : ""}`
        ),
        fetchWithAuth("/api/v1/platform/users?limit=150"),
        fetchWithAuth("/api/v1/platform/audit-logs?limit=150"),
        fetch(`${API_BASE_URL}/health`).catch(() => null),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (instRes.ok) {
        const p = await instRes.json();
        setInstitutions(Array.isArray(p?.items) ? p.items : []);
      }
      if (usrRes.ok) {
        const p = await usrRes.json();
        setUsers(Array.isArray(p?.items) ? p.items : []);
      }
      if (audRes.ok) {
        const p = await audRes.json();
        setAuditLogs(Array.isArray(p) ? p : []);
      }
      if (hlRes) setHealth(await hlRes.json().catch(() => null));
    } catch {
      setErrorMsg("Unable to load platform administration console.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    setUser(getStoredUser());
    loadData("");
  }, []);

  const updateInstitutionStatus = async (instId: number, status: "ACTIVE" | "SUSPENDED") => {
    setBusyInstId(instId);
    try {
      const res = await fetchWithAuth(`/api/v1/platform/institutions/${instId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          reason: status === "ACTIVE" ? "Approved by Platform Admin" : "Suspended by Platform Admin",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Update failed", formatApiError(data?.detail));
        return;
      }
      toast.success("Status updated", data.message || `Institution is now ${status}.`);
      await loadData(statusFilter);
    } finally {
      setBusyInstId(null);
      setPendingAction(null);
    }
  };

  const deleteInstitution = async (instId: number, instName: string) => {
    setBusyInstId(instId);
    try {
      const res = await fetchWithAuth(`/api/v1/platform/institutions/${instId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Delete failed", formatApiError(data?.detail));
        return;
      }
      toast.success("Institution removed", data.message || `Removed ${instName}.`);
      await loadData(statusFilter);
    } finally {
      setBusyInstId(null);
      setPendingAction(null);
    }
  };

  const deleteUser = async (userId: number, userEmail: string) => {
    setBusyUserId(userId);
    try {
      const res = await fetchWithAuth(`/api/v1/platform/users/${userId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Delete failed", formatApiError(data?.detail));
        return;
      }
      toast.success("User removed", data.message || `Removed ${userEmail}.`);
      await loadData(statusFilter);
    } finally {
      setBusyUserId(null);
      setPendingAction(null);
    }
  };

  const filteredInstitutions = institutions.filter((inst) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (inst.name || "").toLowerCase().includes(q) ||
      (inst.slug || "").toLowerCase().includes(q) ||
      (inst.official_email || "").toLowerCase().includes(q)
    );
  });

  const navItems: NavItem[] = [
    { id: "institutions", label: "Institutions", icon: Building2, badge: overview?.pending_approvals || undefined },
    { id: "users", label: "Global Users", icon: Users, badge: users.length || undefined },
    { id: "audit", label: "Audit Logs", icon: FileText },
    { id: "health", label: "Platform Health", icon: Activity },
  ];

  return (
    <AppShell
      user={user}
      sectionTitle="Platform Governance"
      navItems={navItems}
      activeId={tab}
      onSelectNav={(id) => setTab(id as PlatformTab)}
      headerActions={
        <Button variant="outline" size="sm" onClick={() => loadData(statusFilter)}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <div className="space-y-6">
        <div>
          <p className="text-xs font-medium text-[#737B90]">Multi-Institution Control Plane</p>
          <h1 className="font-heading text-2xl sm:text-[26px] font-semibold text-[#171B2C] mt-0.5">
            Platform Administration
          </h1>
        </div>

        {errorMsg && <Alert tone="danger">{errorMsg}</Alert>}

        {overview && (
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Total Institutions"
              value={overview.total_institutions}
              hint={`${overview.active_institutions} active`}
              icon={Building2}
              tone="primary"
            />
            <StatCard
              label="Pending Approvals"
              value={overview.pending_approvals}
              hint={`${overview.suspended_institutions} suspended`}
              icon={Clock}
              tone={overview.pending_approvals > 0 ? "warning" : "neutral"}
            />
            <StatCard
              label="Registered Users"
              value={overview.total_users}
              hint={`${overview.total_students} students · ${overview.total_faculty} faculty`}
              icon={Users}
              tone="primary"
            />
            <StatCard
              label="Attendance Records"
              value={overview.total_attendance_records}
              hint={`${overview.total_sessions} sessions conducted`}
              icon={Activity}
              tone="success"
            />
          </div>
        )}

        {loading ? (
          <div className="space-y-3">
            <Skeleton className="h-24" />
            <Skeleton className="h-24" />
          </div>
        ) : tab === "institutions" ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap gap-2">
                {["", "PENDING", "ACTIVE", "SUSPENDED"].map((st) => (
                  <button
                    key={st || "ALL"}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      loadData(st);
                    }}
                    className={`px-3 py-1.5 rounded-[10px] text-xs font-medium border transition ${
                      statusFilter === st
                        ? "bg-[#4F46E5] border-[#4F46E5] text-white"
                        : "bg-white border-[#E8EAF1] text-[#64748B] hover:text-[#171B2C]"
                    }`}
                  >
                    {st || "All"}
                  </button>
                ))}
              </div>
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-[#737B90] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search institution, slug, email..."
                  className={`${fieldInputClass} !pl-9 !py-2 !text-xs`}
                />
              </div>
            </div>

            <Card className="overflow-hidden divide-y divide-[#F1F3F9]">
              {filteredInstitutions.length === 0 ? (
                <EmptyState
                  icon={Building2}
                  title="No institutions found"
                  description="Adjust your search or status filter."
                />
              ) : (
                filteredInstitutions.map((inst) => (
                  <div
                    key={inst.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2.5 flex-wrap">
                        <h3 className="text-sm font-semibold text-[#171B2C]">{inst.name}</h3>
                        <span className="text-xs font-mono text-[#737B90]">@{inst.slug}</span>
                        <Badge
                          tone={
                            inst.status === "ACTIVE"
                              ? "success"
                              : inst.status === "PENDING"
                              ? "warning"
                              : "danger"
                          }
                        >
                          {inst.status}
                        </Badge>
                      </div>
                      <p className="text-xs text-[#737B90]">
                        {inst.institution_type} · {inst.official_email} · {inst.contact_person || "—"}
                      </p>
                      <p className="text-xs text-[#64748B] tabular-nums">
                        {inst.usage?.students ?? 0} students · {inst.usage?.faculty ?? 0} faculty ·{" "}
                        {inst.usage?.sessions ?? 0} sessions
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      {inst.status !== "ACTIVE" && (
                        <Button
                          size="sm"
                          variant="success"
                          loading={busyInstId === inst.id}
                          onClick={() => updateInstitutionStatus(inst.id, "ACTIVE")}
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Approve
                        </Button>
                      )}
                      {inst.status !== "SUSPENDED" && (
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            setPendingAction({ kind: "suspend", instId: inst.id, instName: inst.name })
                          }
                        >
                          <XCircle className="w-3.5 h-3.5 text-[#DC5555]" />
                          Suspend
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() =>
                          setPendingAction({ kind: "delete", instId: inst.id, instName: inst.name })
                        }
                      >
                        <Trash2 className="w-3.5 h-3.5 text-[#DC5555]" />
                        Remove
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </Card>
          </div>
        ) : tab === "users" ? (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                  <tr>
                    <th className="px-5 py-3">User</th>
                    <th className="px-5 py-3">Email</th>
                    <th className="px-5 py-3">Platform Admin</th>
                    <th className="px-5 py-3">Institutions</th>
                    <th className="px-5 py-3 text-right">Status</th>
                    <th className="px-5 py-3 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {users.map((u) => (
                    <tr key={u.id} className="hover:bg-[#F7F8FC]/60">
                      <td className="px-5 py-3 font-medium text-[#171B2C]">{u.full_name}</td>
                      <td className="px-5 py-3 font-mono text-[#64748B]">{u.email}</td>
                      <td className="px-5 py-3">
                        {u.is_platform_admin ? <Badge tone="primary">ADMIN</Badge> : "—"}
                      </td>
                      <td className="px-5 py-3 font-mono tabular-nums">{u.institutions_count}</td>
                      <td className="px-5 py-3 text-right">
                        <Badge tone={u.is_active ? "success" : "danger"}>
                          {u.is_active ? "ACTIVE" : "INACTIVE"}
                        </Badge>
                      </td>
                      <td className="px-5 py-3 text-right">
                        {user?.id === u.id ? (
                          <span className="text-[11px] text-[#737B90]">Current</span>
                        ) : (
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={busyUserId === u.id}
                            onClick={() =>
                              setPendingAction({
                                kind: "delete-user",
                                userId: u.id,
                                userEmail: u.email,
                              })
                            }
                          >
                            <Trash2 className="w-3.5 h-3.5 text-[#DC5555]" />
                            Remove
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : tab === "audit" ? (
          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-xs text-left">
                <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                  <tr>
                    <th className="px-4 py-3">Timestamp</th>
                    <th className="px-4 py-3">Inst</th>
                    <th className="px-4 py-3">Actor</th>
                    <th className="px-4 py-3">Action</th>
                    <th className="px-4 py-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F3F9]">
                  {auditLogs.map((l) => (
                    <tr key={l.id} className="hover:bg-[#F7F8FC]/60">
                      <td className="px-4 py-3 font-mono text-[#737B90] whitespace-nowrap tabular-nums">
                        {l.timestamp}
                      </td>
                      <td className="px-4 py-3 font-mono text-[#737B90]">{l.institution_id ?? "—"}</td>
                      <td className="px-4 py-3 text-[#171B2C]">{l.user_name}</td>
                      <td className="px-4 py-3 font-mono font-semibold text-[#4F46E5]">{l.action}</td>
                      <td className="px-4 py-3 text-[#64748B]">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <StatCard
              label="API Status"
              value={health?.status === "healthy" ? "Healthy" : health ? "Degraded" : "Unknown"}
              hint="Live backend probe"
              icon={Activity}
              tone={health?.status === "healthy" ? "success" : "warning"}
            />
            <StatCard
              label="Database"
              value={health?.database || "Unknown"}
              hint="PostgreSQL / SQLAlchemy"
              icon={Building2}
              tone={health?.database === "connected" ? "success" : "danger"}
            />
            <StatCard
              label="Redis Coordinator"
              value={health?.redis || "not_configured"}
              hint="Rate limiting & WS pub/sub"
              icon={RefreshCw}
              tone={health?.redis === "connected" ? "success" : "neutral"}
            />
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(pendingAction)}
        title={
          pendingAction?.kind === "delete-user"
            ? "Remove User"
            : pendingAction?.kind === "delete"
            ? "Remove Institution"
            : "Suspend Institution"
        }
        message={
          pendingAction?.kind === "delete-user"
            ? `Permanently delete user "${pendingAction?.userEmail}"? This cannot be undone.`
            : pendingAction?.kind === "delete"
            ? `Permanently delete "${pendingAction?.instName}" and all of its associated records? This cannot be undone.`
            : `Suspend access for "${pendingAction?.instName}"? Users will be unable to sign in until reactivated.`
        }
        confirmLabel={pendingAction?.kind === "suspend" ? "Suspend Access" : "Delete Permanently"}
        loading={busyInstId !== null || busyUserId !== null}
        onCancel={() => setPendingAction(null)}
        onConfirm={() => {
          if (!pendingAction) return;
          if (pendingAction.kind === "delete-user" && pendingAction.userId && pendingAction.userEmail) {
            deleteUser(pendingAction.userId, pendingAction.userEmail);
          } else if (pendingAction.kind === "delete" && pendingAction.instId && pendingAction.instName) {
            deleteInstitution(pendingAction.instId, pendingAction.instName);
          } else if (pendingAction.instId) {
            updateInstitutionStatus(pendingAction.instId, "SUSPENDED");
          }
        }}
      />
    </AppShell>
  );
}
