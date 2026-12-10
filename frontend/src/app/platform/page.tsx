"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Loader2, RefreshCw, Search, Trash2, XCircle } from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import { AuthUser, fetchWithAuth, formatApiError, getStoredUser } from "@/config";

export default function PlatformAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<"institutions" | "users" | "audit">("institutions");
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState<string>("");

  const [overview, setOverview] = useState<any>(null);
  const [institutions, setInstitutions] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyInstId, setBusyInstId] = useState<number | null>(null);
  const [actionMsg, setActionMsg] = useState("");
  const [errorMsg, setErrorMsg] = useState("");

  const loadData = async (filterVal = statusFilter) => {
    setLoading(true);
    setErrorMsg("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (!meRes.ok) {
        router.push("/login");
        return;
      }
      const meData = await meRes.json();
      setUser(meData);
      if (!meData.is_platform_admin) {
        setErrorMsg("Platform Admin privileges required.");
        setLoading(false);
        return;
      }

      const [ovRes, instRes, usrRes, audRes] = await Promise.all([
        fetchWithAuth("/api/v1/platform/overview"),
        fetchWithAuth(
          `/api/v1/platform/institutions${filterVal ? `?status=${encodeURIComponent(filterVal)}` : ""}`
        ),
        fetchWithAuth("/api/v1/platform/users?limit=100"),
        fetchWithAuth("/api/v1/platform/audit-logs?limit=100"),
      ]);

      if (ovRes.ok) setOverview(await ovRes.json());
      if (instRes.ok) {
        const instPayload = await instRes.json();
        setInstitutions(Array.isArray(instPayload?.items) ? instPayload.items : []);
      }
      if (usrRes.ok) {
        const usrPayload = await usrRes.json();
        setUsers(Array.isArray(usrPayload?.items) ? usrPayload.items : []);
      }
      if (audRes.ok) {
        const audPayload = await audRes.json();
        setAuditLogs(Array.isArray(audPayload) ? audPayload : []);
      }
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

  const updateInstitutionStatus = async (instId: number, status: "ACTIVE" | "SUSPENDED", instName?: string) => {
    if (
      status === "SUSPENDED" &&
      typeof window !== "undefined" &&
      !window.confirm(`Suspend connection for ${instName || "this institution"}? Its users will not be able to sign in until reactivated.`)
    ) {
      return;
    }
    setBusyInstId(instId);
    setActionMsg("");
    setErrorMsg("");
    try {
      const res = await fetchWithAuth(`/api/v1/platform/institutions/${instId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          status,
          reason: status === "ACTIVE" ? "Approved by Platform Dev Admin" : "Connection suspended by Platform Dev Admin",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(formatApiError(data?.detail, "Failed to update institution status."));
        return;
      }
      setActionMsg(data.message || `Institution updated to ${status}`);
      await loadData(statusFilter);
    } finally {
      setBusyInstId(null);
    }
  };

  const deleteInstitution = async (instId: number, instName: string) => {
    if (
      typeof window !== "undefined" &&
      !window.confirm(`Permanently remove "${instName}" and all its associated records? This cannot be undone.`)
    ) {
      return;
    }
    setBusyInstId(instId);
    setActionMsg("");
    setErrorMsg("");
    try {
      const res = await fetchWithAuth(`/api/v1/platform/institutions/${instId}`, {
        method: "DELETE",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setErrorMsg(formatApiError(data?.detail, "Failed to remove institution."));
        return;
      }
      setActionMsg(data.message || `Removed ${instName}.`);
      await loadData(statusFilter);
    } finally {
      setBusyInstId(null);
    }
  };

  const filteredInstitutions = institutions.filter((inst) => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return true;
    return (
      (inst.name || "").toLowerCase().includes(q) ||
      (inst.slug || "").toLowerCase().includes(q) ||
      (inst.official_email || "").toLowerCase().includes(q) ||
      (inst.contact_person || "").toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <TenantNavbar user={user} sectionTitle="Dev & Platform Admin" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Multi-Institution Governance &amp; Connection Control
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-950 mt-0.5">
              College Approvals &amp; Platform Panel
            </h1>
          </div>
          <button
            type="button"
            onClick={() => loadData(statusFilter)}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-50 border border-stone-300 text-xs font-medium text-stone-700"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {actionMsg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
            {actionMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
            {errorMsg}
          </div>
        )}

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 bg-white border border-stone-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
            <div className="p-4">
              <p className="text-xs text-stone-500">Institutions</p>
              <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                {overview.total_institutions}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-stone-500">Active Campuses</p>
              <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                {overview.active_institutions}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-stone-500">Pending Approvals</p>
              <p className="font-mono text-2xl font-bold text-amber-700 mt-1 tabular-nums">
                {overview.pending_approvals}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-stone-500">Global Users</p>
              <p className="font-mono text-2xl font-bold text-blue-900 mt-1 tabular-nums">
                {overview.total_users}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-stone-500">Students</p>
              <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                {overview.total_students}
              </p>
            </div>
            <div className="p-4">
              <p className="text-xs text-stone-500">Attendance Marks</p>
              <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                {overview.total_attendance_records}
              </p>
            </div>
          </div>
        )}

        {/* Underlined Tabs */}
        <div className="flex flex-wrap gap-6 border-b border-stone-200 text-sm">
          {[
            { id: "institutions", label: `Institutions (${institutions.length})` },
            { id: "users", label: `Global Users (${users.length})` },
            { id: "audit", label: `Audit Logs (${auditLogs.length})` },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as any)}
              className={`pb-3 border-b-2 text-xs sm:text-sm font-medium transition ${
                tab === item.id
                  ? "border-blue-900 text-blue-950"
                  : "border-transparent text-stone-500 hover:text-stone-800"
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-5 h-5 animate-spin text-blue-900" />
          </div>
        ) : tab === "institutions" ? (
          <div className="space-y-4">
            {overview?.pending_approvals > 0 && statusFilter !== "PENDING" && (
              <div className="p-3.5 rounded-lg bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs font-medium text-amber-950">
                  {overview.pending_approvals} college registration{overview.pending_approvals === 1 ? "" : "s"} awaiting approval before users can connect.
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setStatusFilter("PENDING");
                    loadData("PENDING");
                  }}
                  className="px-3 py-1 rounded-md bg-amber-700 hover:bg-amber-800 text-white text-xs font-medium"
                >
                  Review Pending ({overview.pending_approvals})
                </button>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                {["", "PENDING", "ACTIVE", "SUSPENDED"].map((st) => (
                  <button
                    key={st || "ALL"}
                    type="button"
                    onClick={() => {
                      setStatusFilter(st);
                      loadData(st);
                    }}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium border transition ${
                      statusFilter === st
                        ? "bg-stone-900 border-stone-900 text-white"
                        : "bg-white border-stone-300 text-stone-600 hover:bg-stone-50"
                    }`}
                  >
                    {st || "All Colleges"}
                  </button>
                ))}
              </div>

              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-stone-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search college, slug, or email..."
                  className="w-full pl-8 pr-3 py-1.5 rounded-md border border-stone-300 bg-white text-xs text-stone-900 focus:outline-none focus:ring-2 focus:ring-blue-900/20"
                />
              </div>
            </div>

            <div className="divide-y divide-stone-200 bg-white border border-stone-200 rounded-xl overflow-hidden">
              {filteredInstitutions.length === 0 ? (
                <p className="p-8 text-center text-xs text-stone-500">
                  No institutions match the current filter.
                </p>
              ) : (
                filteredInstitutions.map((inst) => (
                <div
                  key={inst.id}
                  className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-semibold text-base text-stone-950">{inst.name}</h3>
                      <span className="text-xs font-mono text-stone-500">@{inst.slug}</span>
                      <span
                        className={`text-[11px] font-mono font-semibold px-2 py-0.5 rounded border ${
                          inst.status === "ACTIVE"
                            ? "bg-emerald-50 text-emerald-800 border-emerald-200"
                            : inst.status === "PENDING"
                            ? "bg-amber-50 text-amber-800 border-amber-200"
                            : "bg-red-50 text-red-800 border-red-200"
                        }`}
                      >
                        {inst.status}
                      </span>
                    </div>
                    <p className="text-xs text-stone-500">
                      {inst.institution_type} · {inst.official_email} · Contact:{" "}
                      {inst.contact_person || "—"} ({inst.contact_phone || "—"})
                    </p>
                    <p className="text-xs text-stone-700 tabular-nums pt-0.5">
                      {inst.usage?.students ?? 0} students · {inst.usage?.faculty ?? 0} faculty ·{" "}
                      {inst.usage?.members ?? 0} members · {inst.usage?.sessions ?? 0} sessions
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    {inst.status !== "ACTIVE" && (
                      <button
                        type="button"
                        disabled={busyInstId === inst.id}
                        onClick={() => updateInstitutionStatus(inst.id, "ACTIVE", inst.name)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white text-xs font-medium transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Approve Connection
                      </button>
                    )}
                    {inst.status !== "SUSPENDED" && (
                      <button
                        type="button"
                        disabled={busyInstId === inst.id}
                        onClick={() => updateInstitutionStatus(inst.id, "SUSPENDED", inst.name)}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-red-300 bg-red-50 hover:bg-red-100 disabled:opacity-50 text-red-900 text-xs font-medium transition"
                      >
                        <XCircle className="w-3.5 h-3.5" />
                        Suspend Connection
                      </button>
                    )}
                    {inst.slug !== "nsit-ifscs" && (
                      <button
                        type="button"
                        disabled={busyInstId === inst.id}
                        onClick={() => deleteInstitution(inst.id, inst.name)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-stone-300 bg-white hover:bg-stone-100 disabled:opacity-50 text-stone-700 text-xs font-medium transition"
                        title="Remove institution"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Remove
                      </button>
                    )}
                  </div>
                </div>
                ))
              )}
            </div>
          </div>
        ) : tab === "users" ? (
          <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] tracking-wider text-stone-500">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Platform Admin</th>
                  <th className="px-4 py-3">Memberships</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 font-medium text-stone-900">{u.full_name}</td>
                    <td className="px-4 py-2.5 text-stone-600 font-mono">{u.email}</td>
                    <td className="px-4 py-2.5 font-mono">
                      {u.is_platform_admin ? "YES" : "No"}
                    </td>
                    <td className="px-4 py-2.5 font-mono tabular-nums">{u.institutions_count}</td>
                    <td className="px-4 py-2.5 font-mono">
                      <span className={u.is_active ? "text-emerald-700" : "text-red-700"}>
                        {u.is_active ? "ACTIVE" : "INACTIVE"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-stone-200 bg-white">
            <table className="w-full text-xs text-left">
              <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] tracking-wider text-stone-500">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Inst ID</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-stone-100">
                {auditLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-stone-50/70">
                    <td className="px-4 py-2.5 text-stone-500 font-mono whitespace-nowrap tabular-nums">
                      {l.timestamp}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-stone-600">{l.institution_id ?? "—"}</td>
                    <td className="px-4 py-2.5 text-stone-900">{l.user_name}</td>
                    <td className="px-4 py-2.5 font-mono font-semibold text-blue-900">{l.action}</td>
                    <td className="px-4 py-2.5 text-stone-600">{l.details}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </main>
    </div>
  );
}
