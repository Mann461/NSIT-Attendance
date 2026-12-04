"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  BookOpen,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  MailPlus,
  RefreshCw,
  Settings,
  ShieldAlert,
  UserPlus,
  Users,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import { AuthUser, fetchWithAuth, getStoredUser } from "@/config";

type AdminTab = "overview" | "onboarding" | "bulk" | "academics" | "settings";

export default function InstitutionAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  // Data slices
  const [summary, setSummary] = useState<any>(null);
  const [instInfo, setInstInfo] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Invite & Manual onboarding forms
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteName, setInviteName] = useState("");
  const [inviteRole, setInviteRole] = useState("STUDENT");
  const [lastInviteToken, setLastInviteToken] = useState<string | null>(null);

  const [manEmail, setManEmail] = useState("");
  const [manName, setManName] = useState("");
  const [manRole, setManRole] = useState("STUDENT");
  const [manEnrollment, setManEnrollment] = useState("");
  const [manRoll, setManRoll] = useState("");
  const [manClassId, setManClassId] = useState("");
  const [manEmpCode, setManEmpCode] = useState("");

  // Bulk import state
  const [bulkType, setBulkType] = useState("STUDENT");
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkPreview, setBulkPreview] = useState<any>(null);
  const [bulkLoading, setBulkLoading] = useState(false);

  // Academic creation state
  const [clsName, setClsName] = useState("");
  const [clsCode, setClsCode] = useState("");
  const [clsSem, setClsSem] = useState("I");
  const [clsRoom, setClsRoom] = useState("");

  const [subCode, setSubCode] = useState("");
  const [subName, setSubName] = useState("");
  const [subType, setSubType] = useState("THEORY");

  const [ttClassId, setTtClassId] = useState("");
  const [ttSubjectId, setTtSubjectId] = useState("");
  const [ttFacultyId, setTtFacultyId] = useState("");
  const [ttDay, setTtDay] = useState(0);
  const [ttStart, setTtStart] = useState("09:30");
  const [ttEnd, setTtEnd] = useState("10:25");
  const [ttRoom, setTtRoom] = useState("101");

  // Settings form
  const [setYear, setSetYear] = useState("2026-27");
  const [setThreshold, setSetThreshold] = useState(75);
  const [setPrimary, setSetPrimary] = useState("#2563eb");
  const [setAccent, setSetAccent] = useState("#4f46e5");
  const [setDuration, setSetDuration] = useState(10);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const meRes = await fetchWithAuth("/api/v1/auth/me");
      if (meRes.status === 401) {
        router.push("/login");
        return;
      }
      const meData = await meRes.json();
      setUser(meData);

      const [
        sumRes,
        curRes,
        clsRes,
        subRes,
        facRes,
        memRes,
        invRes,
        jobRes,
        audRes,
      ] = await Promise.all([
        fetchWithAuth("/api/v1/dashboard/admin"),
        fetchWithAuth("/api/v1/institutions/current"),
        fetchWithAuth("/api/v1/institutions/current/classes"),
        fetchWithAuth("/api/v1/institutions/current/subjects"),
        fetchWithAuth("/api/v1/institutions/current/faculty"),
        fetchWithAuth("/api/v1/onboarding/members?limit=200"),
        fetchWithAuth("/api/v1/onboarding/invites?limit=100"),
        fetchWithAuth("/api/v1/onboarding/bulk/jobs?limit=25"),
        fetchWithAuth("/api/v1/reports/audit-logs?limit=100"),
      ]);

      if (sumRes.ok) setSummary(await sumRes.json());
      if (curRes.ok) {
        const cur = await curRes.json();
        setInstInfo(cur);
        if (cur.settings) {
          setSetYear(cur.settings.academic_year || "2026-27");
          setSetThreshold(cur.settings.min_attendance_threshold ?? 75);
          setSetPrimary(cur.settings.primary_color || "#2563eb");
          setSetAccent(cur.settings.accent_color || "#4f46e5");
          setSetDuration(cur.settings.default_session_duration_minutes ?? 10);
        }
      }
      if (clsRes.ok) {
        const cl = await clsRes.json();
        setClasses(cl);
        if (cl.length > 0 && !manClassId) setManClassId(String(cl[0].id));
        if (cl.length > 0 && !ttClassId) setTtClassId(String(cl[0].id));
      }
      if (subRes.ok) {
        const sb = await subRes.json();
        setSubjects(sb);
        if (sb.length > 0 && !ttSubjectId) setTtSubjectId(String(sb[0].id));
      }
      if (facRes.ok) {
        const fc = await facRes.json();
        setFacultyList(fc);
        if (fc.length > 0 && !ttFacultyId) setTtFacultyId(String(fc[0].id));
      }
      if (memRes.ok) setMembers((await memRes.json()).items || []);
      if (invRes.ok) setInvites((await invRes.json()).items || []);
      if (jobRes.ok) setJobs((await jobRes.json()).items || []);
      if (audRes.ok) setAuditLogs(await audRes.json());
    } catch {
      setError("Error loading Institution Admin workspace.");
    } finally {
      setLoading(false);
    }
  }, [router]);

  useEffect(() => {
    setUser(getStoredUser());
    loadAll();
  }, [loadAll]);

  const handleDownloadReport = async (fmt: "excel" | "csv") => {
    const res = await fetchWithAuth(`/api/v1/reports/export/${fmt}`);
    if (!res.ok) {
      setError(`Unable to export ${fmt.toUpperCase()} report.`);
      return;
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `attendance_report.${fmt === "excel" ? "xlsx" : "csv"}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setError("");
    const res = await fetchWithAuth("/api/v1/onboarding/invites", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: inviteEmail.trim(),
        full_name: inviteName.trim() || undefined,
        role: inviteRole,
        expires_hours: 72,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.detail || "Failed to issue invite.");
      return;
    }
    setLastInviteToken(data.invite_token || null);
    setInviteEmail("");
    setInviteName("");
    setMsg(`Invitation issued for ${data.email}. Copy the onboarding link below.`);
    await loadAll();
  };

  const handleManualCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    setError("");
    const payload: Record<string, any> = {
      email: manEmail.trim(),
      full_name: manName.trim(),
      role: manRole,
    };
    if (manRole === "STUDENT") {
      payload.enrollment_no = manEnrollment.trim() || undefined;
      payload.roll_no = manRoll.trim() || undefined;
      if (manClassId) payload.class_id = Number(manClassId);
    } else if (manRole === "FACULTY") {
      payload.employee_code = manEmpCode.trim() || undefined;
    }
    const res = await fetchWithAuth("/api/v1/onboarding/accounts/manual", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(data.detail || "Failed to create manual account invite.");
      return;
    }
    setLastInviteToken(data.invite_token || null);
    setManEmail("");
    setManName("");
    setMsg(`Invitation-backed account prepared for ${data.email}.`);
    await loadAll();
  };

  const handleMemberRoleChange = async (membershipId: number, role: string) => {
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/role`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      setMsg("Member role updated.");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || "Unable to update member role.");
    }
  };

  const handleMemberToggleStatus = async (membershipId: number, currentStatus: string) => {
    const action = currentStatus === "ACTIVE" ? "suspend" : "reactivate";
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/${action}`, {
      method: "POST",
    });
    if (res.ok) {
      setMsg(`Member ${action}d.`);
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || `Unable to ${action} member.`);
    }
  };

  const handleRevokeInvite = async (inviteId: number) => {
    const res = await fetchWithAuth(`/api/v1/onboarding/invites/${inviteId}/revoke`, {
      method: "POST",
    });
    if (res.ok) {
      setMsg("Invitation revoked.");
      await loadAll();
    }
  };

  const handleBulkPreview = async () => {
    if (!bulkFile) return;
    setBulkLoading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.append("file", bulkFile);
      fd.append("import_type", bulkType);
      const res = await fetchWithAuth("/api/v1/onboarding/bulk/preview", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.detail || "Bulk preview failed.");
        return;
      }
      setBulkPreview(data);
    } finally {
      setBulkLoading(false);
    }
  };

  const handleBulkCommit = async () => {
    if (!bulkFile) return;
    setBulkLoading(true);
    setError("");
    setMsg("");
    try {
      const fd = new FormData();
      fd.append("file", bulkFile);
      fd.append("import_type", bulkType);
      fd.append("async_mode", "false");
      const res = await fetchWithAuth("/api/v1/onboarding/bulk/commit", {
        method: "POST",
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.detail || "Bulk import commit failed.");
        return;
      }
      setMsg(
        `Bulk import completed: ${data.created_count ?? 0} created, ${data.skipped_count ?? 0} skipped, ${data.error_count ?? 0} errors.`
      );
      setBulkPreview(null);
      await loadAll();
    } finally {
      setBulkLoading(false);
    }
  };

  const handleCreateClass = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithAuth("/api/v1/institutions/current/classes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: clsName.trim(),
        code: clsCode.trim(),
        semester: clsSem.trim(),
        room_no: clsRoom.trim(),
        academic_year: setYear,
        term_start: "2026-08-01",
        term_end: "2027-05-31",
      }),
    });
    if (res.ok) {
      setClsName("");
      setClsCode("");
      setClsRoom("");
      setMsg("Class cohort created.");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || "Unable to create class.");
    }
  };

  const handleCreateSubject = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithAuth("/api/v1/institutions/current/subjects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        code: subCode.trim(),
        name: subName.trim(),
        credits: 3,
        subject_type: subType,
      }),
    });
    if (res.ok) {
      setSubCode("");
      setSubName("");
      setMsg("Subject added.");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || "Unable to add subject.");
    }
  };

  const handleCreateTimetable = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithAuth("/api/v1/institutions/current/timetable", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        class_id: Number(ttClassId),
        subject_id: Number(ttSubjectId),
        faculty_id: Number(ttFacultyId),
        day_of_week: Number(ttDay),
        start_time: ttStart,
        end_time: ttEnd,
        room: ttRoom.trim(),
        effective_from: "2026-08-01",
        effective_until: "2027-05-31",
      }),
    });
    if (res.ok) {
      setMsg("Timetable slot added.");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || "Unable to create timetable entry.");
    }
  };

  const handleSaveSettings = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetchWithAuth("/api/v1/institutions/current/settings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        academic_year: setYear,
        min_attendance_threshold: Number(setThreshold),
        primary_color: setPrimary,
        accent_color: setAccent,
        default_session_duration_minutes: Number(setDuration),
      }),
    });
    if (res.ok) {
      setMsg("Institution settings saved.");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      setError(d.detail || "Unable to save settings.");
    }
  };

  const inviteUrl =
    lastInviteToken && typeof window !== "undefined"
      ? `${window.location.origin}/invite?token=${encodeURIComponent(lastInviteToken)}`
      : "";

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100">
      <TenantNavbar user={user} sectionTitle="Institution Administration" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-white">
              {instInfo?.name || "Institution"} Admin Console
            </h1>
            <p className="text-sm text-slate-400">
              Manage cohorts, invitations, bulk CSV/Excel onboarding, attendance reports, and governance policies.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadReport("excel")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-700 hover:bg-emerald-600 text-xs font-semibold text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport("csv")}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-semibold text-slate-200"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 text-xs font-semibold text-slate-200"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3.5 rounded-xl bg-emerald-950/40 border border-emerald-500/40 text-emerald-200 text-sm">
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3.5 rounded-xl bg-red-950/40 border border-red-500/40 text-red-200 text-sm">
            {error}
          </div>
        )}

        {/* Navigation Tabs */}
        <div className="flex flex-wrap gap-2 border-b border-slate-800 pb-3">
          {[
            { id: "overview", label: "Overview & Reports", icon: BarChart3 },
            { id: "onboarding", label: "Members & Invites", icon: Users },
            { id: "bulk", label: "Bulk CSV / Excel Import", icon: FileSpreadsheet },
            { id: "academics", label: "Classes & Timetable", icon: BookOpen },
            { id: "settings", label: "Settings & Audit Logs", icon: Settings },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as AdminTab)}
                className={`inline-flex items-center gap-2 px-4 py-2 rounded-xl text-xs sm:text-sm font-semibold transition ${
                  tab === item.id
                    ? "bg-blue-600 text-white"
                    : "bg-slate-900 text-slate-400 hover:text-white"
                }`}
              >
                <Icon className="w-4 h-4" />
                {item.label}
              </button>
            );
          })}
        </div>

        {loading ? (
          <div className="py-16 flex items-center justify-center">
            <Loader2 className="w-6 h-6 animate-spin text-blue-500" />
          </div>
        ) : tab === "overview" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-4">
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                <p className="text-xs text-slate-400">Students</p>
                <p className="text-2xl font-bold text-white mt-1">{summary?.total_students ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                <p className="text-xs text-slate-400">Faculty</p>
                <p className="text-2xl font-bold text-white mt-1">{summary?.total_faculty ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                <p className="text-xs text-slate-400">Classes</p>
                <p className="text-2xl font-bold text-blue-400 mt-1">{summary?.total_classes ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                <p className="text-xs text-slate-400">Subjects</p>
                <p className="text-2xl font-bold text-indigo-400 mt-1">{summary?.total_subjects ?? 0}</p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800">
                <p className="text-xs text-slate-400">Class Attendance Avg</p>
                <p className="text-2xl font-bold text-emerald-400 mt-1">
                  {summary?.overall_class_attendance ?? 0}%
                </p>
              </div>
            </div>

            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <h2 className="font-bold text-white flex items-center gap-2 text-base">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                Below Minimum Threshold ({summary?.min_attendance_threshold ?? 75}%)
              </h2>
              {(summary?.low_attendance_students || []).length === 0 ? (
                <p className="text-xs text-slate-400">No students currently flagged below threshold.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-slate-950 uppercase text-slate-400">
                      <tr>
                        <th className="px-3 py-2">Roll No</th>
                        <th className="px-3 py-2">Student</th>
                        <th className="px-3 py-2">Enrollment</th>
                        <th className="px-3 py-2">Attendance %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-800">
                      {summary.low_attendance_students.map((s: any, idx: number) => (
                        <tr key={idx}>
                          <td className="px-3 py-2 font-mono">{s.roll_no}</td>
                          <td className="px-3 py-2 font-semibold text-white">{s.name}</td>
                          <td className="px-3 py-2 font-mono text-slate-400">{s.enrollment_no}</td>
                          <td className="px-3 py-2 text-amber-400 font-bold">{s.percentage}%</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        ) : tab === "onboarding" ? (
          <div className="space-y-6">
            {inviteUrl && (
              <div className="p-4 rounded-2xl bg-blue-950/40 border border-blue-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-bold text-blue-300 uppercase">Generated Invitation Link</p>
                  <p className="text-xs font-mono text-slate-200 truncate">{inviteUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(inviteUrl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 text-xs font-semibold text-white shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Link
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              {/* Issue Invitation */}
              <form
                onSubmit={handleCreateInvite}
                className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
              >
                <h2 className="font-bold text-white flex items-center gap-2 text-base">
                  <MailPlus className="w-4 h-4 text-blue-400" />
                  Send Invitation
                </h2>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="user@institution.edu"
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Full Name (optional)"
                    className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="FACULTY">FACULTY</option>
                    <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
                >
                  Generate Secure Invite Token
                </button>
              </form>

              {/* Manual Profiled Onboarding */}
              <form
                onSubmit={handleManualCreate}
                className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
              >
                <h2 className="font-bold text-white flex items-center gap-2 text-base">
                  <UserPlus className="w-4 h-4 text-emerald-400" />
                  Manual Roster Onboarding
                </h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="email"
                    required
                    value={manEmail}
                    onChange={(e) => setManEmail(e.target.value)}
                    placeholder="Email"
                    className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                  <input
                    type="text"
                    required
                    value={manName}
                    onChange={(e) => setManName(e.target.value)}
                    placeholder="Full Name"
                    className="px-3.5 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={manRole}
                    onChange={(e) => setManRole(e.target.value)}
                    className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="FACULTY">FACULTY</option>
                    <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                  </select>
                  {manRole === "STUDENT" ? (
                    <>
                      <input
                        type="text"
                        value={manEnrollment}
                        onChange={(e) => setManEnrollment(e.target.value)}
                        placeholder="Enrollment No."
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                      <input
                        type="text"
                        value={manRoll}
                        onChange={(e) => setManRoll(e.target.value)}
                        placeholder="Roll No."
                        className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                      />
                    </>
                  ) : (
                    <input
                      type="text"
                      value={manEmpCode}
                      onChange={(e) => setManEmpCode(e.target.value)}
                      placeholder="Employee Code"
                      className="col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                    />
                  )}
                </div>
                {manRole === "STUDENT" && classes.length > 0 && (
                  <select
                    value={manClassId}
                    onChange={(e) => setManClassId(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                  >
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.code})
                      </option>
                    ))}
                  </select>
                )}
                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
                >
                  Create Profile &amp; Issue Invite
                </button>
              </form>
            </div>

            {/* Members Table */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-800 font-bold text-sm text-white">
                Institution Members ({members.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Name</th>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3 text-right">Governance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {members.map((m) => (
                    <tr key={m.membership_id} className="hover:bg-slate-800/30">
                      <td className="px-4 py-2.5 font-semibold text-white">{m.full_name}</td>
                      <td className="px-4 py-2.5 font-mono text-slate-300">{m.email}</td>
                      <td className="px-4 py-2.5">
                        <select
                          aria-label={`Role for ${m.full_name}`}
                          value={m.role}
                          onChange={(e) => handleMemberRoleChange(m.membership_id, e.target.value)}
                          className="px-2 py-1 rounded bg-slate-950 border border-slate-700 text-xs text-white"
                        >
                          <option value="STUDENT">STUDENT</option>
                          <option value="FACULTY">FACULTY</option>
                          <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className={`px-2 py-0.5 rounded font-semibold ${
                            m.status === "ACTIVE"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-red-500/15 text-red-300"
                          }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleMemberToggleStatus(m.membership_id, m.status)}
                          className="px-2.5 py-1 rounded bg-slate-800 hover:bg-slate-700 text-slate-200"
                        >
                          {m.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {/* Invites Table */}
            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-800 font-bold text-sm text-white">
                Invitations ({invites.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">Email</th>
                    <th className="px-4 py-3">Role</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Expires</th>
                    <th className="px-4 py-3 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5 font-mono text-white">{inv.email}</td>
                      <td className="px-4 py-2.5">{inv.role}</td>
                      <td className="px-4 py-2.5">{inv.status}</td>
                      <td className="px-4 py-2.5 text-slate-400">{inv.expires_at}</td>
                      <td className="px-4 py-2.5 text-right">
                        {inv.status === "PENDING" && (
                          <button
                            type="button"
                            onClick={() => handleRevokeInvite(inv.id)}
                            className="px-2.5 py-1 rounded bg-red-950 text-red-300 border border-red-500/30"
                          >
                            Revoke
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "bulk" ? (
          <div className="space-y-6">
            <div className="p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
              <h2 className="font-bold text-white text-base flex items-center gap-2">
                <FileSpreadsheet className="w-5 h-5 text-emerald-400" />
                Bulk CSV / Excel Onboarding
              </h2>
              <p className="text-xs text-slate-400">
                Upload `.csv` or `.xlsx` files to validate headers and row schemas before committing idempotent invitations.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={bulkType}
                  onChange={(e) => setBulkType(e.target.value)}
                  className="px-3.5 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                >
                  <option value="STUDENT">STUDENT Roster</option>
                  <option value="FACULTY">FACULTY Roster</option>
                  <option value="TIMETABLE">TIMETABLE Entries</option>
                </select>

                <input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => {
                    setBulkFile(e.target.files?.[0] || null);
                    setBulkPreview(null);
                  }}
                  className="sm:col-span-2 px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-300"
                />
              </div>

              <div className="flex gap-3">
                <button
                  type="button"
                  disabled={!bulkFile || bulkLoading}
                  onClick={handleBulkPreview}
                  className="px-4 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 disabled:opacity-50 text-xs font-semibold text-white"
                >
                  {bulkLoading ? "Validating..." : "1. Preview & Validate"}
                </button>
                <button
                  type="button"
                  disabled={!bulkFile || bulkLoading}
                  onClick={handleBulkCommit}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-xs font-semibold text-white inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  2. Commit Bulk Import
                </button>
              </div>

              {bulkPreview && (
                <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 space-y-2 text-xs">
                  <p className="font-semibold text-white">
                    Preview: {bulkPreview.total_rows} rows · {bulkPreview.valid_rows} valid ·{" "}
                    {bulkPreview.error_count} errors
                  </p>
                  {bulkPreview.errors?.length > 0 && (
                    <pre className="text-red-300 overflow-x-auto">
                      {JSON.stringify(bulkPreview.errors.slice(0, 5), null, 2)}
                    </pre>
                  )}
                </div>
              )}
            </div>

            <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-800 font-bold text-sm text-white">
                Import Job History ({jobs.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-3">File</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Created</th>
                    <th className="px-4 py-3">Skipped</th>
                    <th className="px-4 py-3">Errors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {jobs.map((j) => (
                    <tr key={j.id}>
                      <td className="px-4 py-2.5 font-mono text-white">{j.filename}</td>
                      <td className="px-4 py-2.5">{j.import_type}</td>
                      <td className="px-4 py-2.5">{j.status}</td>
                      <td className="px-4 py-2.5 text-emerald-400">{j.created_count}</td>
                      <td className="px-4 py-2.5 text-slate-400">{j.skipped_count}</td>
                      <td className="px-4 py-2.5 text-red-400">{j.error_count}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : tab === "academics" ? (
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <form
              onSubmit={handleCreateClass}
              className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
            >
              <h2 className="font-bold text-white text-sm">Create Class Cohort</h2>
              <input
                type="text"
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="Class Name (e.g. CSE-A)"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <input
                type="text"
                required
                value={clsCode}
                onChange={(e) => setClsCode(e.target.value)}
                placeholder="Unique Code (e.g. CSEA-2026)"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={clsSem}
                  onChange={(e) => setClsSem(e.target.value)}
                  placeholder="Semester"
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <input
                  type="text"
                  required
                  value={clsRoom}
                  onChange={(e) => setClsRoom(e.target.value)}
                  placeholder="Room No."
                  className="px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Add Class
              </button>
            </form>

            <form
              onSubmit={handleCreateSubject}
              className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
            >
              <h2 className="font-bold text-white text-sm">Create Subject</h2>
              <input
                type="text"
                required
                value={subCode}
                onChange={(e) => setSubCode(e.target.value)}
                placeholder="Subject Code"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <input
                type="text"
                required
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Subject Name"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <select
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                <option value="THEORY">THEORY</option>
                <option value="LAB">LAB</option>
              </select>
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Add Subject
              </button>
            </form>

            <form
              onSubmit={handleCreateTimetable}
              className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
            >
              <h2 className="font-bold text-white text-sm">Add Timetable Slot</h2>
              <select
                value={ttClassId}
                onChange={(e) => setTtClassId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <select
                value={ttSubjectId}
                onChange={(e) => setTtSubjectId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                {subjects.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.code} · {s.name}
                  </option>
                ))}
              </select>
              <select
                value={ttFacultyId}
                onChange={(e) => setTtFacultyId(e.target.value)}
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              >
                {facultyList.map((f) => (
                  <option key={f.id} value={f.id}>
                    {f.full_name}
                  </option>
                ))}
              </select>
              <div className="grid grid-cols-3 gap-2">
                <select
                  value={ttDay}
                  onChange={(e) => setTtDay(Number(e.target.value))}
                  className="px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                >
                  <option value={0}>Mon</option>
                  <option value={1}>Tue</option>
                  <option value={2}>Wed</option>
                  <option value={3}>Thu</option>
                  <option value={4}>Fri</option>
                  <option value={5}>Sat</option>
                </select>
                <input
                  type="text"
                  value={ttStart}
                  onChange={(e) => setTtStart(e.target.value)}
                  className="px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
                <input
                  type="text"
                  value={ttEnd}
                  onChange={(e) => setTtEnd(e.target.value)}
                  className="px-2 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
                />
              </div>
              <input
                type="text"
                value={ttRoom}
                onChange={(e) => setTtRoom(e.target.value)}
                placeholder="Room"
                className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs text-white"
              />
              <button
                type="submit"
                className="w-full py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-xs font-semibold text-white"
              >
                Create Timetable Entry
              </button>
            </form>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-5 p-6 rounded-2xl bg-slate-900 border border-slate-800 space-y-4"
            >
              <h2 className="font-bold text-white text-base">Institution Branding &amp; Policies</h2>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Academic Year</label>
                <input
                  type="text"
                  value={setYear}
                  onChange={(e) => setSetYear(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Minimum Attendance Threshold (%)</label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={setThreshold}
                  onChange={(e) => setSetThreshold(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
              </div>
              <div>
                <label className="block text-xs text-slate-400 mb-1">Default Session Duration (minutes)</label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={setDuration}
                  onChange={(e) => setSetDuration(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-sm text-white"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Primary Color</label>
                  <input
                    type="text"
                    value={setPrimary}
                    onChange={(e) => setSetPrimary(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs text-slate-400 mb-1">Accent Color</label>
                  <input
                    type="text"
                    value={setAccent}
                    onChange={(e) => setSetAccent(e.target.value)}
                    className="w-full px-3 py-2 rounded-xl bg-slate-950 border border-slate-800 text-xs font-mono text-white"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-xs font-semibold text-white"
              >
                Save Institution Settings
              </button>
            </form>

            <div className="lg:col-span-7 rounded-2xl bg-slate-900 border border-slate-800 overflow-x-auto">
              <div className="px-4 py-3 border-b border-slate-800 font-bold text-sm text-white">
                Institution Audit Trail ({auditLogs.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-slate-950 uppercase text-slate-400">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">Actor</th>
                    <th className="px-4 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2 text-slate-400 font-mono whitespace-nowrap">{l.timestamp}</td>
                      <td className="px-4 py-2 text-white">{l.user_name}</td>
                      <td className="px-4 py-2 text-blue-300 font-semibold">{l.action}</td>
                      <td className="px-4 py-2 text-slate-300">{l.details}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
