"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  Loader2,
  RefreshCw,
} from "lucide-react";
import TenantNavbar from "@/components/TenantNavbar";
import SubjectReportExportBar from "@/components/SubjectReportExportBar";
import {
  AuthUser,
  downloadSubjectAttendanceReport,
  fetchWithAuth,
  formatApiError,
  getStoredUser,
} from "@/config";

type AdminTab = "overview" | "onboarding" | "bulk" | "academics" | "settings";

export default function InstitutionAdminPage() {
  const router = useRouter();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");

  const [summary, setSummary] = useState<any>(null);
  const [instInfo, setInstInfo] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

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

  const [bulkType, setBulkType] = useState("STUDENT");
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkPreview, setBulkPreview] = useState<any>(null);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedInvites, setGeneratedInvites] = useState<any[]>([]);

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

  const [setYear, setSetYear] = useState("2026-27");
  const [setThreshold, setSetThreshold] = useState(75);
  const [setPrimary, setSetPrimary] = useState("#1E3A8A");
  const [setAccent, setSetAccent] = useState("#1D4ED8");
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
      if (!meRes.ok) {
        const errData = await meRes.json().catch(() => ({}));
        setError(formatApiError(errData?.detail, "Institution access is inactive or suspended."));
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
          setSetPrimary(cur.settings.primary_color || "#1E3A8A");
          setSetAccent(cur.settings.accent_color || "#1D4ED8");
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
      if (jobRes.ok) setJobs(await jobRes.json());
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
    const res = await downloadSubjectAttendanceReport(
      fmt,
      classes[0]?.id ?? null,
      subjects[0]?.id ?? null,
      subjects[0]?.code
    );
    if (!res.ok) {
      setError(res.error || `Unable to export ${fmt.toUpperCase()} report.`);
    }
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
      setError(formatApiError(data?.detail, "Failed to issue invite."));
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
      setError(formatApiError(data?.detail, "Failed to create manual account invite."));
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
      setError(formatApiError(d?.detail, "Unable to update member role."));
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
      setError(formatApiError(d?.detail, `Unable to ${action} member.`));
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

  const buildInviteLink = (token: string) =>
    typeof window !== "undefined"
      ? `${window.location.origin}/invite?token=${encodeURIComponent(token)}`
      : `/invite?token=${encodeURIComponent(token)}`;

  const downloadInvitesCsv = (rows: any[], prefix = "activation_links") => {
    if (!rows || rows.length === 0) return;
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [
      ["Full Name", "Email", "Role", "Activation Link", "Expires At"].map(esc).join(","),
      ...rows.map((r) =>
        [r.full_name || "", r.email, r.role, buildInviteLink(r.invite_token), r.expires_at]
          .map(esc)
          .join(",")
      ),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${prefix}_${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleReissueInvite = async (inviteId: number) => {
    setError("");
    const res = await fetchWithAuth(`/api/v1/onboarding/invites/${inviteId}/reissue`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiError(data?.detail, "Unable to reissue activation link."));
      return;
    }
    setLastInviteToken(data.invite_token || null);
    setMsg(`Fresh activation link generated for ${data.email}. Copy it from the green banner above.`);
    await loadAll();
  };

  const handleReissueAllPending = async () => {
    setError("");
    const res = await fetchWithAuth("/api/v1/onboarding/invites/reissue-pending", {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setError(formatApiError(data?.detail, "Unable to reissue pending links."));
      return;
    }
    const list = Array.isArray(data?.invites) ? data.invites : [];
    if (list.length === 0) {
      setMsg("No pending invitations found to reissue.");
      return;
    }
    setGeneratedInvites(list);
    downloadInvitesCsv(list, "pending_activation_links");
    setMsg(`Reissued ${list.length} pending activation links and downloaded CSV.`);
    await loadAll();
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
        setError(formatApiError(data?.detail, "Bulk preview failed."));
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
        setError(formatApiError(data?.detail, "Bulk import commit failed."));
        return;
      }
      setMsg(
        `Bulk import completed: ${data.success_count ?? 0} created, ${data.skipped_count ?? 0} skipped, ${data.error_count ?? 0} errors.`
      );
      if (Array.isArray(data.generated_invites) && data.generated_invites.length > 0) {
        setGeneratedInvites(data.generated_invites);
      }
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
      setError(formatApiError(d?.detail, "Unable to create class."));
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
      setError(formatApiError(d?.detail, "Unable to add subject."));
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
      setError(formatApiError(d?.detail, "Unable to create timetable entry."));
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
      setError(formatApiError(d?.detail, "Unable to save settings."));
    }
  };

  const inviteUrl =
    lastInviteToken && typeof window !== "undefined"
      ? `${window.location.origin}/invite?token=${encodeURIComponent(lastInviteToken)}`
      : "";

  const inputCls =
    "w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-xs sm:text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-blue-900";

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900">
      <TenantNavbar user={user} sectionTitle="Registrar & Admin" />

      <main className="max-w-7xl mx-auto px-4 sm:px-6 py-8 space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4 border-b border-stone-200 pb-5">
          <div>
            <p className="text-xs font-medium uppercase tracking-wider text-stone-500">
              Institution Workspace
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-950 mt-0.5">
              {instInfo?.name || "Institution"} Administration
            </h1>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => handleDownloadReport("excel")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-medium text-white"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
            <button
              type="button"
              onClick={() => handleDownloadReport("csv")}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-50 border border-stone-300 text-xs font-medium text-stone-700"
            >
              <Download className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              onClick={loadAll}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-50 border border-stone-300 text-xs font-medium text-stone-700"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {msg && (
          <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-medium">
            {msg}
          </div>
        )}
        {error && (
          <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs font-medium">
            {error}
          </div>
        )}

        {/* Underlined Tabs */}
        <div className="flex flex-wrap gap-6 border-b border-stone-200 text-sm">
          {[
            { id: "overview", label: "Overview & Reports" },
            { id: "onboarding", label: "Members & Invites" },
            { id: "bulk", label: "Bulk CSV / Excel" },
            { id: "academics", label: "Classes & Timetable" },
            { id: "settings", label: "Settings & Audit" },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id as AdminTab)}
              className={`pb-3 border-b-2 text-xs sm:text-sm font-medium transition ${tab === item.id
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
        ) : tab === "overview" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 bg-white border border-stone-200 rounded-xl divide-y sm:divide-y-0 sm:divide-x divide-stone-200">
              <div className="p-4">
                <p className="text-xs text-stone-500">Enrolled Students</p>
                <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                  {summary?.total_students ?? 0}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-stone-500">Faculty</p>
                <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                  {summary?.total_faculty ?? 0}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-stone-500">Classes</p>
                <p className="font-mono text-2xl font-bold text-blue-900 mt-1 tabular-nums">
                  {summary?.total_classes ?? 0}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-stone-500">Subjects</p>
                <p className="font-mono text-2xl font-bold text-stone-950 mt-1 tabular-nums">
                  {summary?.total_subjects ?? 0}
                </p>
              </div>
              <div className="p-4">
                <p className="text-xs text-stone-500">Attendance Average</p>
                <p className="font-mono text-2xl font-bold text-emerald-700 mt-1 tabular-nums">
                  {summary?.overall_class_attendance ?? 0}%
                </p>
              </div>
            </div>

            <SubjectReportExportBar
              classes={classes}
              subjects={subjects}
              onError={(m) => {
                setMsg("");
                setError(m);
              }}
              onSuccess={(m) => {
                setError("");
                setMsg(m);
              }}
            />

            <div className="bg-white border border-stone-200 rounded-xl overflow-hidden">
              <div className="px-5 py-3.5 border-b border-stone-200 bg-stone-50/70">
                <h2 className="font-semibold text-sm text-stone-900">
                  Students Below Minimum Threshold ({summary?.min_attendance_threshold ?? 75}%)
                </h2>
              </div>
              {(summary?.low_attendance_students || []).length === 0 ? (
                <p className="p-5 text-xs text-stone-500">
                  No students currently fall below the institutional threshold.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] tracking-wider text-stone-500">
                      <tr>
                        <th className="px-4 py-2.5">Roll No</th>
                        <th className="px-4 py-2.5">Student</th>
                        <th className="px-4 py-2.5">Enrollment</th>
                        <th className="px-4 py-2.5 text-right">Attendance %</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-stone-100">
                      {summary.low_attendance_students.map((s: any, idx: number) => (
                        <tr key={idx} className="hover:bg-stone-50/70">
                          <td className="px-4 py-2.5 font-mono text-stone-600 tabular-nums">
                            {s.roll_no}
                          </td>
                          <td className="px-4 py-2.5 font-medium text-stone-900">{s.name}</td>
                          <td className="px-4 py-2.5 font-mono text-stone-500 tabular-nums">
                            {s.enrollment_no}
                          </td>
                          <td className="px-4 py-2.5 text-right font-mono font-semibold text-amber-700 tabular-nums">
                            {s.percentage}%
                          </td>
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
              <div className="p-4 rounded-xl bg-blue-50 border border-blue-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-900">
                    Generated Invitation Link
                  </p>
                  <p className="text-xs font-mono text-stone-800 truncate">{inviteUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(inviteUrl)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-blue-900 text-xs font-medium text-white shrink-0"
                >
                  <Copy className="w-3.5 h-3.5" />
                  Copy Link
                </button>
              </div>
            )}

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <form
                onSubmit={handleCreateInvite}
                className="p-5 rounded-xl bg-white border border-stone-200 space-y-3"
              >
                <h2 className="font-semibold text-stone-900 text-sm">Send Invitation</h2>
                <input
                  type="email"
                  required
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  placeholder="user@institution.edu"
                  className={inputCls}
                />
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={inviteName}
                    onChange={(e) => setInviteName(e.target.value)}
                    placeholder="Full Name (optional)"
                    className={inputCls}
                  />
                  <select
                    value={inviteRole}
                    onChange={(e) => setInviteRole(e.target.value)}
                    className={inputCls}
                  >
                    <option value="STUDENT">STUDENT</option>
                    <option value="FACULTY">FACULTY</option>
                    <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                  </select>
                </div>
                <button
                  type="submit"
                  className="w-full py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
                >
                  Issue Invite Token
                </button>
              </form>

              <form
                onSubmit={handleManualCreate}
                className="p-5 rounded-xl bg-white border border-stone-200 space-y-3"
              >
                <h2 className="font-semibold text-stone-900 text-sm">Manual Roster Onboarding</h2>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="email"
                    required
                    value={manEmail}
                    onChange={(e) => setManEmail(e.target.value)}
                    placeholder="Email"
                    className={inputCls}
                  />
                  <input
                    type="text"
                    required
                    value={manName}
                    onChange={(e) => setManName(e.target.value)}
                    placeholder="Full Name"
                    className={inputCls}
                  />
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <select
                    value={manRole}
                    onChange={(e) => setManRole(e.target.value)}
                    className={inputCls}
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
                        className={inputCls}
                      />
                      <input
                        type="text"
                        value={manRoll}
                        onChange={(e) => setManRoll(e.target.value)}
                        placeholder="Roll No."
                        className={inputCls}
                      />
                    </>
                  ) : (
                    <input
                      type="text"
                      value={manEmpCode}
                      onChange={(e) => setManEmpCode(e.target.value)}
                      placeholder="Employee Code"
                      className={`col-span-2 ${inputCls}`}
                    />
                  )}
                </div>
                {manRole === "STUDENT" && classes.length > 0 && (
                  <select
                    value={manClassId}
                    onChange={(e) => setManClassId(e.target.value)}
                    className={inputCls}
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
                  className="w-full py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-medium text-white"
                >
                  Create Profile &amp; Issue Invite
                </button>
              </form>
            </div>

            <div className="rounded-xl bg-white border border-stone-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-stone-200 bg-stone-50/70 font-semibold text-xs uppercase tracking-wider text-stone-600">
                Institution Members ({members.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5">Name</th>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {members.map((m) => (
                    <tr key={m.membership_id} className="hover:bg-stone-50/70">
                      <td className="px-4 py-2.5 font-medium text-stone-900">{m.full_name}</td>
                      <td className="px-4 py-2.5 font-mono text-stone-600">{m.email}</td>
                      <td className="px-4 py-2.5">
                        <select
                          aria-label={`Role for ${m.full_name}`}
                          value={m.role}
                          onChange={(e) => handleMemberRoleChange(m.membership_id, e.target.value)}
                          className="px-2 py-1 rounded bg-white border border-stone-300 text-xs text-stone-800"
                        >
                          <option value="STUDENT">STUDENT</option>
                          <option value="FACULTY">FACULTY</option>
                          <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                        </select>
                      </td>
                      <td className="px-4 py-2.5 font-mono">
                        <span
                          className={`px-2 py-0.5 rounded text-[11px] font-semibold ${m.status === "ACTIVE"
                              ? "bg-emerald-50 text-emerald-800 border border-emerald-200"
                              : "bg-red-50 text-red-800 border border-red-200"
                            }`}
                        >
                          {m.status}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => handleMemberToggleStatus(m.membership_id, m.status)}
                          className="px-2.5 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 text-stone-700"
                        >
                          {m.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="rounded-xl bg-white border border-stone-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-stone-200 bg-stone-50/70 flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-xs uppercase tracking-wider text-stone-600">
                  Invitations ({invites.length}) — Users choose their own password via their activation link
                </span>
                {invites.some((inv) => inv.status === "PENDING") && (
                  <button
                    type="button"
                    onClick={handleReissueAllPending}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900 text-xs font-medium"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Reissue &amp; Export Pending Links (.csv)
                  </button>
                )}
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5">Email</th>
                    <th className="px-4 py-2.5">Role</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Expires</th>
                    <th className="px-4 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {invites.map((inv) => (
                    <tr key={inv.id}>
                      <td className="px-4 py-2.5 font-mono text-stone-900">{inv.email}</td>
                      <td className="px-4 py-2.5 font-mono">{inv.role}</td>
                      <td className="px-4 py-2.5 font-mono">{inv.status}</td>
                      <td className="px-4 py-2.5 font-mono text-stone-500">{inv.expires_at}</td>
                      <td className="px-4 py-2.5 text-right space-x-1.5 whitespace-nowrap">
                        {(inv.status === "PENDING" || inv.status === "EXPIRED") && (
                          <button
                            type="button"
                            onClick={() => handleReissueInvite(inv.id)}
                            className="px-2.5 py-1 rounded border border-blue-200 bg-blue-50 hover:bg-blue-100 text-blue-900"
                          >
                            Reissue Link
                          </button>
                        )}
                        {inv.status === "PENDING" && (
                          <button
                            type="button"
                            onClick={() => handleRevokeInvite(inv.id)}
                            className="px-2.5 py-1 rounded border border-red-200 bg-red-50 hover:bg-red-100 text-red-800"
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
            <div className="p-6 rounded-xl bg-white border border-stone-200 space-y-4">
              <div className="flex items-center gap-2">
                <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
                <h2 className="font-semibold text-stone-900 text-sm">
                  Bulk CSV / Excel Onboarding
                </h2>
              </div>
              <p className="text-xs text-stone-600">
                Upload a `.csv` or `.xlsx` file to validate column headers and row values before
                committing idempotent institutional invitations.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <select
                  value={bulkType}
                  onChange={(e) => setBulkType(e.target.value)}
                  className={inputCls}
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
                  className="sm:col-span-2 px-3 py-1.5 rounded-md bg-white border border-stone-300 text-xs text-stone-700"
                />
              </div>

              <div className="flex gap-2.5">
                <button
                  type="button"
                  disabled={!bulkFile || bulkLoading}
                  onClick={handleBulkPreview}
                  className="px-3.5 py-2 rounded-md border border-stone-300 bg-white hover:bg-stone-50 disabled:opacity-50 text-xs font-medium text-stone-800"
                >
                  {bulkLoading ? "Validating..." : "1. Preview & Validate"}
                </button>
                <button
                  type="button"
                  disabled={!bulkFile || bulkLoading}
                  onClick={handleBulkCommit}
                  className="px-3.5 py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-xs font-medium text-white inline-flex items-center gap-1.5"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  2. Commit Bulk Import
                </button>
              </div>

              {bulkPreview && (
                <div className="p-4 rounded-lg bg-stone-50 border border-stone-200 space-y-2 text-xs">
                  <p className="font-semibold text-stone-900 tabular-nums">
                    Preview: {bulkPreview.total_rows} rows · {bulkPreview.valid_count} valid ·{" "}
                    {bulkPreview.error_count} errors
                  </p>
                  {bulkPreview.errors?.length > 0 && (
                    <pre className="text-red-800 overflow-x-auto bg-white p-2 rounded border border-red-200">
                      {JSON.stringify(bulkPreview.errors.slice(0, 5), null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {generatedInvites.length > 0 && (
                <div className="p-4 rounded-lg bg-emerald-50 border border-emerald-200 space-y-3 text-xs">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="font-semibold text-emerald-950">
                        Generated Activation Links ({generatedInvites.length})
                      </p>
                      <p className="text-emerald-800">
                        SmartAttend has no shared default passwords—share each link so students/faculty set their own password.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          const txt = generatedInvites
                            .map((g) => `${g.full_name || g.email} (${g.role}) - ${g.email}: ${buildInviteLink(g.invite_token)}`)
                            .join("\n");
                          navigator.clipboard.writeText(txt);
                          setMsg(`Copied ${generatedInvites.length} activation links to clipboard.`);
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-emerald-700 bg-white hover:bg-emerald-100 text-emerald-900 font-medium"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy All Links
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadInvitesCsv(generatedInvites, "bulk_activation_links")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 text-white font-medium"
                      >
                        <Download className="w-3.5 h-3.5" />
                        Download All Links (.csv)
                      </button>
                    </div>
                  </div>
                  <div className="max-h-52 overflow-y-auto bg-white border border-emerald-200 rounded divide-y divide-stone-100">
                    {generatedInvites.map((g, i) => {
                      const url = buildInviteLink(g.invite_token);
                      return (
                        <div key={`${g.email}-${i}`} className="px-3 py-2 flex items-center justify-between gap-3">
                          <div className="min-w-0">
                            <p className="font-medium text-stone-900 truncate">
                              {g.full_name || g.email} <span className="font-mono text-stone-500">({g.role})</span>
                            </p>
                            <p className="font-mono text-[11px] text-blue-900 truncate">{url}</p>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(url);
                              setMsg(`Copied invite link for ${g.email}.`);
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded border border-stone-300 bg-white hover:bg-stone-50 text-stone-700 shrink-0"
                          >
                            <Copy className="w-3 h-3" />
                            Copy
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="rounded-xl bg-white border border-stone-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-stone-200 bg-stone-50/70 font-semibold text-xs uppercase tracking-wider text-stone-600">
                Import Job History ({jobs.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5">File</th>
                    <th className="px-4 py-2.5">Type</th>
                    <th className="px-4 py-2.5">Status</th>
                    <th className="px-4 py-2.5">Created</th>
                    <th className="px-4 py-2.5">Skipped</th>
                    <th className="px-4 py-2.5">Errors</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100 tabular-nums">
                  {jobs.map((j) => (
                    <tr key={j.job_id}>
                      <td className="px-4 py-2.5 font-mono text-stone-900">{j.filename}</td>
                      <td className="px-4 py-2.5 font-mono">{j.import_type}</td>
                      <td className="px-4 py-2.5 font-mono">{j.status}</td>
                      <td className="px-4 py-2.5 font-mono text-emerald-700">{j.success_count}</td>
                      <td className="px-4 py-2.5 font-mono text-stone-500">{j.skipped_count}</td>
                      <td className="px-4 py-2.5 font-mono text-red-700">{j.error_count}</td>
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
              className="p-5 rounded-xl bg-white border border-stone-200 space-y-3"
            >
              <h2 className="font-semibold text-stone-900 text-sm">Create Class Cohort</h2>
              <input
                type="text"
                required
                value={clsName}
                onChange={(e) => setClsName(e.target.value)}
                placeholder="Class Name (e.g. CSE-A)"
                className={inputCls}
              />
              <input
                type="text"
                required
                value={clsCode}
                onChange={(e) => setClsCode(e.target.value)}
                placeholder="Unique Code (e.g. CSEA-2026)"
                className={inputCls}
              />
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="text"
                  required
                  value={clsSem}
                  onChange={(e) => setClsSem(e.target.value)}
                  placeholder="Semester"
                  className={inputCls}
                />
                <input
                  type="text"
                  required
                  value={clsRoom}
                  onChange={(e) => setClsRoom(e.target.value)}
                  placeholder="Room No."
                  className={inputCls}
                />
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
              >
                Add Class
              </button>
            </form>

            <form
              onSubmit={handleCreateSubject}
              className="p-5 rounded-xl bg-white border border-stone-200 space-y-3"
            >
              <h2 className="font-semibold text-stone-900 text-sm">Create Subject</h2>
              <input
                type="text"
                required
                value={subCode}
                onChange={(e) => setSubCode(e.target.value)}
                placeholder="Subject Code"
                className={inputCls}
              />
              <input
                type="text"
                required
                value={subName}
                onChange={(e) => setSubName(e.target.value)}
                placeholder="Subject Name"
                className={inputCls}
              />
              <select
                value={subType}
                onChange={(e) => setSubType(e.target.value)}
                className={inputCls}
              >
                <option value="THEORY">THEORY</option>
                <option value="LAB">LAB</option>
              </select>
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
              >
                Add Subject
              </button>
            </form>

            <form
              onSubmit={handleCreateTimetable}
              className="p-5 rounded-xl bg-white border border-stone-200 space-y-3"
            >
              <h2 className="font-semibold text-stone-900 text-sm">Add Timetable Slot</h2>
              <select
                value={ttClassId}
                onChange={(e) => setTtClassId(e.target.value)}
                className={inputCls}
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
                className={inputCls}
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
                className={inputCls}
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
                  className={inputCls}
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
                  className={inputCls}
                />
                <input
                  type="text"
                  value={ttEnd}
                  onChange={(e) => setTtEnd(e.target.value)}
                  className={inputCls}
                />
              </div>
              <input
                type="text"
                value={ttRoom}
                onChange={(e) => setTtRoom(e.target.value)}
                placeholder="Room"
                className={inputCls}
              />
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-emerald-700 hover:bg-emerald-800 text-xs font-medium text-white"
              >
                Create Timetable Entry
              </button>
            </form>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <form
              onSubmit={handleSaveSettings}
              className="lg:col-span-5 p-6 rounded-xl bg-white border border-stone-200 space-y-4"
            >
              <h2 className="font-semibold text-stone-900 text-sm">
                Institution Branding &amp; Policies
              </h2>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Academic Year
                </label>
                <input
                  type="text"
                  value={setYear}
                  onChange={(e) => setSetYear(e.target.value)}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Minimum Attendance Threshold (%)
                </label>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={setThreshold}
                  onChange={(e) => setSetThreshold(Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-stone-700 mb-1">
                  Default Session Duration (minutes)
                </label>
                <input
                  type="number"
                  min={1}
                  max={120}
                  value={setDuration}
                  onChange={(e) => setSetDuration(Number(e.target.value))}
                  className={inputCls}
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Primary Color
                  </label>
                  <input
                    type="text"
                    value={setPrimary}
                    onChange={(e) => setSetPrimary(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Accent Color
                  </label>
                  <input
                    type="text"
                    value={setAccent}
                    onChange={(e) => setSetAccent(e.target.value)}
                    className={`${inputCls} font-mono`}
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-xs font-medium text-white"
              >
                Save Institution Settings
              </button>
            </form>

            <div className="lg:col-span-7 rounded-xl bg-white border border-stone-200 overflow-x-auto">
              <div className="px-4 py-3 border-b border-stone-200 bg-stone-50/70 font-semibold text-xs uppercase tracking-wider text-stone-600">
                Institution Audit Trail ({auditLogs.length})
              </div>
              <table className="w-full text-xs text-left">
                <thead className="bg-stone-50 border-b border-stone-200 uppercase text-[11px] text-stone-500">
                  <tr>
                    <th className="px-4 py-2.5">Timestamp</th>
                    <th className="px-4 py-2.5">Actor</th>
                    <th className="px-4 py-2.5">Action</th>
                    <th className="px-4 py-2.5">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-stone-100">
                  {auditLogs.map((l) => (
                    <tr key={l.id}>
                      <td className="px-4 py-2 text-stone-500 font-mono whitespace-nowrap tabular-nums">
                        {l.timestamp}
                      </td>
                      <td className="px-4 py-2 text-stone-900">{l.user_name}</td>
                      <td className="px-4 py-2 font-mono text-blue-900 font-semibold">
                        {l.action}
                      </td>
                      <td className="px-4 py-2 text-stone-600">{l.details}</td>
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
