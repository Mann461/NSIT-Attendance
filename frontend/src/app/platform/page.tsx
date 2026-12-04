"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Building2,
  Users,
  ShieldAlert,
  CheckCircle2,
  XCircle,
  Activity,
  Loader2,
  RefreshCw,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import { AuthUser, fetchWithAuth, getStoredUser } from "@/config";

export default function PlatformAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<"institutions" | "users" | "audit">("institutions");
  const [statusFilter, setStatusFilter] = useState<string>("");

  const [overview, setOverview] = useState<any>(null);
  const [institutions, setInstitutions] = useState<any[]>([]);
  const [users, setUsers] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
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
      if (instRes.ok) setInstitutions((await instRes.json()).items || []);
      if (usrRes.ok) setUsers((await usrRes.json()).items || []);
      if (audRes.ok) setAuditLogs(await audRes.json());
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
    setActionMsg("");
    setErrorMsg("");
    const res = await fetchWithAuth(`/api/v1/platform/institutions/${instId}/status`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status,
        reason: status === "ACTIVE" ? "Approved by Platform Admin" : "Suspended by Platform Admin",
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setErrorMsg(data.detail || "Failed to update institution status.");
      return;
    }
    setActionMsg(data.message || `Institution updated to ${status}`);
    await loadData(statusFilter);
  };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TenantNavbar user={user} sectionTitle="Platform Governance" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">Platform Administration Console</h1>
            <p className="text-sm text-slate-400">
              Approve onboarding colleges &amp; universities, monitor usage telemetry, and audit platform events.
            </p>
          </div>
          <button
            type="button"
            onClick={() => loadData(statusFilter)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 border border-slate-700 text-xs font-semibold text-slate-200"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            Refresh
          </button>
        </div>

        {actionMsg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-sm">
            {actionMsg}
          </div>
        )}
        {errorMsg && (
          <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-sm">
            {errorMsg}
          </div>
        )}

        {overview && (
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-6 gap-4">
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Institutions</p>
              <p className="text-2xl font-bold text-white mt-1">{overview.total_institutions}</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Active Campuses</p>
              <p className="text-2xl font-bold text-emerald-400 mt-1">{overview.active_institutions}</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Pending Approvals</p>
              <p className="text-2xl font-bold text-amber-400 mt-1">{overview.pending_approvals}</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Global Users</p>
              <p className="text-2xl font-bold text-blue-400 mt-1">{overview.total_users}</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Enrolled Students</p>
              <p className="text-2xl font-bold text-white mt-1">{overview.total_students}</p>
            </div>
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
              <p className="text-xs text-slate-400">Marks Recorded</p>
              <p className="text-2xl font-bold text-indigo-400 mt-1">{overview.total_attendance_records}</p>
            </div>
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          <button
            type="button"
            onClick={() => setTab("institutions")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
              tab === "institutions"
                ? "bg-blue-600 text-white"
                : "bg-slate-900 text-slate-400 hover:text-white"
            }`}
          >
            <Building2 className="w-4 h-4" />
            Institutions ({institutions.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("users")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
              tab === "users" ? "bg-blue-600 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
            }`}
          >
            <Users className="w-4 h-4" />
            Global Users ({users.length})
          </button>
          <button
            type="button"
            onClick={() => setTab("audit")}
            className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold transition ${
              tab === "audit" ? "bg-blue-600 text-white" : "bg-slate-900 text-slate-400 hover:text-white"
            }`}
          >
            <ShieldAlert className="w-4 h-4" />
            Audit Logs ({auditLogs.length})
          </button>
        </div>

        {loading ? (
          <div className="flex items-center justify-center py-16">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          </div>
        ) : tab === "institutions" ? (
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              {["", "PENDING", "ACTIVE", "SUSPENDED"].map((st) => (
                <button
                  key={st || "ALL"}
                  type="button"
                  onClick={() => {
                    setStatusFilter(st);
                    loadData(st);
                  }}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition ${
                    statusFilter === st
                      ? "bg-slate-800 border-blue-500 text-white"
                      : "bg-slate-900 border-slate-800 text-slate-400 hover:text-white"
                  }`}
                >
                  {st || "ALL"}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 gap-4">
              {institutions.map((inst) => (
                <div
                  key={inst.id}
                  className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 flex-wrap">
                      <h3 className="font-bold text-lg text-white">{inst.name}</h3>
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-slate-800 text-blue-300">
                        @{inst.slug}
                      </span>
                      <span
                        className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${
                          inst.status === "ACTIVE"
                            ? "bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                            : inst.status === "PENDING"
                            ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                            : "bg-red-500/15 text-red-300 border border-red-500/30"
                        }`}
                      >
                        {inst.status}
                      </span>
                    </div>
                    <p className="text-xs text-slate-400">
                      {inst.institution_type} · {inst.official_email} · Contact: {inst.contact_person || "-"} (
                      {inst.contact_phone || "-"})
                    </p>
                    <p className="text-xs text-slate-300 pt-1">
                      Usage: {inst.usage?.students ?? 0} students · {inst.usage?.faculty ?? 0} faculty ·{" "}
                      {inst.usage?.members ?? 0} members · {inst.usage?.sessions ?? 0} sessions
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {inst.status !== "ACTIVE" && (
                      <button
                        type="button"
                        onClick={() => updateInstitutionStatus(inst.id, "ACTIVE")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold transition"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        Approve / Activate
                      </button>
                    )}
                    {inst.status !== "SUSPENDED" && inst.slug !== "nsit-ifscs" && (
                      <button
                        type="button"
                        onClick={() => updateInstitutionStatus(inst.id, "SUSPENDED")}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-red-600/80 hover:bg-red-500 text-white text-xs font-semibold transition"
                      >
                        <XCircle className="w-4 h-4" />
                        Suspend
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : tab === "users" ? (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-sm text-left">
              <thead className="bg-slate-950 text-xs uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">User</th>
                  <th className="px-4 py-3">Email</th>
                  <th className="px-4 py-3">Platform Admin</th>
                  <th className="px-4 py-3">Institutions</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-3 font-medium text-white">{u.full_name}</td>
                    <td className="px-4 py-3 text-slate-300 font-mono text-xs">{u.email}</td>
                    <td className="px-4 py-3">
                      {u.is_platform_admin ? (
                        <span className="px-2 py-0.5 rounded bg-indigo-500/20 text-indigo-300 text-xs font-semibold">
                          YES
                        </span>
                      ) : (
                        <span className="text-slate-500 text-xs">No</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-slate-300">{u.institutions_count}</td>
                    <td className="px-4 py-3">
                      <span className={u.is_active ? "text-emerald-400 text-xs font-semibold" : "text-red-400 text-xs"}>
                        {u.is_active ? "ACTIVE" : "INACTIVE"}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900">
            <table className="w-full text-xs text-left">
              <thead className="bg-slate-950 uppercase text-slate-400">
                <tr>
                  <th className="px-4 py-3">Timestamp</th>
                  <th className="px-4 py-3">Inst ID</th>
                  <th className="px-4 py-3">Actor</th>
                  <th className="px-4 py-3">Action</th>
                  <th className="px-4 py-3">Details</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {auditLogs.map((l) => (
                  <tr key={l.id} className="hover:bg-slate-800/40">
                    <td className="px-4 py-2.5 text-slate-400 font-mono whitespace-nowrap">{l.timestamp}</td>
                    <td className="px-4 py-2.5 text-slate-300">{l.institution_id ?? "-"}</td>
                    <td className="px-4 py-2.5 text-white">{l.user_name}</td>
                    <td className="px-4 py-2.5 font-semibold text-blue-300">{l.action}</td>
                    <td className="px-4 py-2.5 text-slate-300">{l.details}</td>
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
