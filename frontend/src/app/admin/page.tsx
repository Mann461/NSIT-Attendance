"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  BookOpen,
  Calendar,
  CheckCircle2,
  Copy,
  Download,
  FileSpreadsheet,
  FileText,
  GraduationCap,
  KeyRound,
  LayoutDashboard,
  RefreshCw,
  Search,
  Settings,
  Smartphone,
  Trash2,
  UserPlus,
  Users,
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
  fieldSelectClass,
  Modal,
  Skeleton,
  StatCard,
} from "@/components/ui/Primitives";
import { useToast } from "@/components/ui/Toast";
import SubjectReportExportBar from "@/components/SubjectReportExportBar";
import {
  AuthUser,
  fetchWithAuth,
  formatApiError,
  getStoredUser,
  sanitizeCsvCell,
} from "@/config";

type AdminTab =
  | "overview"
  | "students"
  | "faculty"
  | "devices"
  | "onboarding"
  | "bulk"
  | "academics"
  | "settings";

interface CredentialSnapshot {
  full_name: string;
  email: string;
  role: string;
  temporary_password: string;
  context?: string;
}

const DAY_NAMES = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export default function InstitutionAdminPage() {
  const router = useRouter();
  const toast = useToast();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [tab, setTab] = useState<AdminTab>("overview");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  // Data
  const [summary, setSummary] = useState<any>(null);
  const [instInfo, setInstInfo] = useState<any>(null);
  const [classes, setClasses] = useState<any[]>([]);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [facultyList, setFacultyList] = useState<any[]>([]);
  const [students, setStudents] = useState<any[]>([]);
  const [studentTotal, setStudentTotal] = useState(0);
  const [studentSearch, setStudentSearch] = useState("");
  const [studentClassFilter, setStudentClassFilter] = useState("");
  const [studentPage, setStudentPage] = useState(0);
  const [facultySearch, setFacultySearch] = useState("");
  const [timetable, setTimetable] = useState<any[]>([]);
  const [members, setMembers] = useState<any[]>([]);
  const [invites, setInvites] = useState<any[]>([]);
  const [jobs, setJobs] = useState<any[]>([]);
  const [devices, setDevices] = useState<any[]>([]);
  const [deviceRequests, setDeviceRequests] = useState<any[]>([]);
  const [auditLogs, setAuditLogs] = useState<any[]>([]);

  // Credential one-time modal
  const [credModal, setCredModal] = useState<CredentialSnapshot | null>(null);

  // Confirm dialogs
  const [confirmDeviceReset, setConfirmDeviceReset] = useState<{ id: number; name: string } | null>(null);

  // Onboarding forms
  const [onboardMode, setOnboardMode] = useState<"direct" | "invite">("direct");
  const [manEmail, setManEmail] = useState("");
  const [manName, setManName] = useState("");
  const [manRole, setManRole] = useState("STUDENT");
  const [manEnrollment, setManEnrollment] = useState("");
  const [manRoll, setManRoll] = useState("");
  const [manClassId, setManClassId] = useState("");
  const [manEmpCode, setManEmpCode] = useState("");
  const [manDept, setManDept] = useState("");
  const [lastInviteToken, setLastInviteToken] = useState<string | null>(null);
  const [submittingAcct, setSubmittingAcct] = useState(false);

  // Bulk import
  const [bulkType, setBulkType] = useState<"STUDENT" | "FACULTY" | "TIMETABLE">("STUDENT");
  const [bulkMode, setBulkMode] = useState<"direct" | "invite">("direct");
  const [bulkOnExisting, setBulkOnExisting] = useState<"create_only" | "upsert">("upsert");
  const [replaceTimetable, setReplaceTimetable] = useState<boolean>(false);
  const [bulkFile, setBulkFile] = useState<File | null>(null);
  const [bulkPreview, setBulkPreview] = useState<any>(null);
  const [bulkLoading, setBulkLoading] = useState(false);
  const [generatedInvites, setGeneratedInvites] = useState<any[]>([]);
  const [generatedCreds, setGeneratedCreds] = useState<any[]>([]);

  // Academics forms
  const [clsName, setClsName] = useState("");
  const [clsCode, setClsCode] = useState("");
  const [clsSem, setClsSem] = useState("I");
  const [clsRoom, setClsRoom] = useState("");
  const [confirmDeleteClass, setConfirmDeleteClass] = useState<{
    id: number;
    name: string;
    code: string;
    studentCount: number;
    slotCount: number;
  } | null>(null);
  const [forceDeleteConfirmChecked, setForceDeleteConfirmChecked] = useState(false);
  const [deletingClassId, setDeletingClassId] = useState<number | null>(null);
  const [confirmRemoveMember, setConfirmRemoveMember] = useState<{
    kind: "student" | "faculty";
    id: number;
    name: string;
    detail: string;
  } | null>(null);
  const [removingMemberId, setRemovingMemberId] = useState<number | null>(null);
  const [crModalClass, setCrModalClass] = useState<{
    id: number;
    name: string;
    code: string;
  } | null>(null);
  const [crEmail, setCrEmail] = useState("");
  const [crName, setCrName] = useState("");
  const [submittingCr, setSubmittingCr] = useState(false);
  const [promoteModalClass, setPromoteModalClass] = useState<any>(null);
  const [promoteMode, setPromoteMode] = useState<"new" | "existing">("new");
  const [promoteTargetId, setPromoteTargetId] = useState("");
  const [promoteName, setPromoteName] = useState("");
  const [promoteCode, setPromoteCode] = useState("");
  const [promoteSem, setPromoteSem] = useState("");
  const [promoteRoom, setPromoteRoom] = useState("");
  const [promoteYear, setPromoteYear] = useState("2026-27");
  const [promoteStart, setPromoteStart] = useState(() => new Date().toISOString().slice(0, 10));
  const [promoteEnd, setPromoteEnd] = useState(() => {
    const d = new Date();
    d.setMonth(d.getMonth() + 6);
    return d.toISOString().slice(0, 10);
  });
  const [promoteTtAction, setPromoteTtAction] = useState<"end" | "copy" | "keep">("end");
  const [promoteTransferCr, setPromoteTransferCr] = useState(false);
  const [promoting, setPromoting] = useState(false);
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

  // Settings
  const [setYear, setSetYear] = useState("2026-27");
  const [setThreshold, setSetThreshold] = useState(75);
  const [setPrimary, setSetPrimary] = useState("#4F46E5");
  const [setAccent, setSetAccent] = useState("#6366F1");
  const [setDuration, setSetDuration] = useState(5);

  const loadStudents = useCallback(
    async (page = studentPage, search = studentSearch, classId = studentClassFilter) => {
      const qs = new URLSearchParams();
      qs.set("limit", "25");
      qs.set("offset", String(page * 25));
      if (search.trim()) qs.set("search", search.trim());
      if (classId) qs.set("class_id", classId);
      const res = await fetchWithAuth(`/api/v1/institutions/current/students?${qs.toString()}`);
      if (res.ok) {
        const d = await res.json();
        setStudents(d.items || []);
        setStudentTotal(d.total || 0);
      }
    },
    [studentPage, studentSearch, studentClassFilter]
  );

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
        setError(formatApiError(errData?.detail, "Institution access is inactive."));
        return;
      }
      const meData = (await meRes.json()) as AuthUser;
      if (meData.must_change_password) {
        router.push("/change-password");
        return;
      }
      setUser(meData);

      const [
        sumRes,
        curRes,
        clsRes,
        subRes,
        facRes,
        ttRes,
        memRes,
        invRes,
        jobRes,
        devRes,
        reqRes,
        audRes,
      ] = await Promise.all([
        fetchWithAuth("/api/v1/dashboard/admin"),
        fetchWithAuth("/api/v1/institutions/current"),
        fetchWithAuth("/api/v1/institutions/current/classes"),
        fetchWithAuth("/api/v1/institutions/current/subjects"),
        fetchWithAuth("/api/v1/institutions/current/faculty"),
        fetchWithAuth("/api/v1/institutions/current/timetable"),
        fetchWithAuth("/api/v1/onboarding/members?limit=200"),
        fetchWithAuth("/api/v1/onboarding/invites?limit=100"),
        fetchWithAuth("/api/v1/onboarding/bulk/jobs?limit=25"),
        fetchWithAuth("/api/v1/devices"),
        fetchWithAuth("/api/v1/devices/requests"),
        fetchWithAuth("/api/v1/reports/audit-logs?limit=100"),
      ]);

      if (sumRes.ok) setSummary(await sumRes.json());
      if (curRes.ok) {
        const cur = await curRes.json();
        setInstInfo(cur);
        if (cur.settings) {
          setSetYear(cur.settings.academic_year || "2026-27");
          setSetThreshold(cur.settings.min_attendance_threshold ?? 75);
          setSetPrimary(cur.settings.primary_color || "#4F46E5");
          setSetAccent(cur.settings.accent_color || "#6366F1");
          setSetDuration(cur.settings.default_session_duration_minutes ?? 5);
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
      if (ttRes.ok) setTimetable(await ttRes.json());
      if (memRes.ok) setMembers((await memRes.json()).items || []);
      if (invRes.ok) setInvites((await invRes.json()).items || []);
      if (jobRes.ok) setJobs(await jobRes.json());
      if (devRes.ok) setDevices(await devRes.json());
      if (reqRes.ok) setDeviceRequests(await reqRes.json());
      if (audRes.ok) setAuditLogs(await audRes.json());

      await loadStudents(0, "", "");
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

  useEffect(() => {
    if (!loading) {
      const t = setTimeout(() => loadStudents(studentPage, studentSearch, studentClassFilter), 220);
      return () => clearTimeout(t);
    }
  }, [studentPage, studentSearch, studentClassFilter]);

  const handleCopyText = (text: string, label = "Copied to clipboard") => {
    navigator.clipboard.writeText(text);
    toast.success(label);
  };

  const buildInviteLink = (token: string) =>
    typeof window !== "undefined"
      ? `${window.location.origin}/invite?token=${encodeURIComponent(token)}`
      : `/invite?token=${encodeURIComponent(token)}`;

  const downloadCsvRows = (headers: string[], rows: unknown[][], filename: string) => {
    const lines = [
      headers.map(sanitizeCsvCell).join(","),
      ...rows.map((r) => r.map(sanitizeCsvCell).join(",")),
    ];
    const blob = new Blob([lines.join("\n")], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleCreateAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittingAcct(true);
    try {
      const payload: Record<string, any> = {
        email: manEmail.trim(),
        full_name: manName.trim(),
        role: manRole,
        onboarding_mode: onboardMode,
      };
      if (manRole === "STUDENT") {
        payload.enrollment_no = manEnrollment.trim() || undefined;
        payload.roll_no = manRoll.trim() || undefined;
        if (manClassId) payload.class_id = Number(manClassId);
      } else if (manRole === "FACULTY") {
        payload.employee_code = manEmpCode.trim() || undefined;
        payload.department = manDept.trim() || "General";
      }

      const res = await fetchWithAuth("/api/v1/onboarding/accounts/manual", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Account creation failed", formatApiError(data?.detail));
        return;
      }

      if (onboardMode === "direct") {
        if (data.temporary_password) {
          setCredModal({
            full_name: data.full_name,
            email: data.email,
            role: data.role,
            temporary_password: data.temporary_password,
            context: "Account created with mandatory first-login password change.",
          });
        } else {
          toast.success("Existing user linked", `${data.email} added to this institution.`);
        }
      } else {
        setLastInviteToken(data.invite_token || null);
        toast.success("Invite issued", `Activation link generated for ${data.email}.`);
      }

      setManEmail("");
      setManName("");
      setManEnrollment("");
      setManRoll("");
      setManEmpCode("");
      await loadAll();
    } finally {
      setSubmittingAcct(false);
    }
  };

  const handleResetMemberPassword = async (membershipId: number | null, fullName: string, email: string) => {
    if (!membershipId) {
      toast.error("Cannot reset", "Membership record not found.");
      return;
    }
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/reset-password`, {
      method: "POST",
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error("Password reset failed", formatApiError(data?.detail));
      return;
    }
    setCredModal({
      full_name: fullName || data.full_name,
      email: email || data.email,
      role: data.role,
      temporary_password: data.temporary_password,
      context: "Temporary password reset issued. Previous sessions were revoked.",
    });
  };

  const handleMemberRoleChange = async (membershipId: number, role: string) => {
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/role`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ role }),
    });
    if (res.ok) {
      toast.success("Role updated");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Update failed", formatApiError(d?.detail));
    }
  };

  const handleMemberToggleStatus = async (membershipId: number, currentStatus: string) => {
    const action = currentStatus === "ACTIVE" ? "suspend" : "reactivate";
    const res = await fetchWithAuth(`/api/v1/onboarding/members/${membershipId}/${action}`, {
      method: "POST",
    });
    if (res.ok) {
      toast.success(`Member ${action}d`);
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Action failed", formatApiError(d?.detail));
    }
  };

  const handleReviewDeviceRequest = async (requestId: number, decision: "APPROVE" | "REJECT") => {
    const res = await fetchWithAuth(`/api/v1/devices/requests/${requestId}/review`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        decision,
        review_note: decision === "APPROVE" ? "Approved by Institution Admin" : "Rejected by Institution Admin",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error("Review failed", formatApiError(data?.detail));
      return;
    }
    toast.success(
      decision === "APPROVE" ? "Replacement approved" : "Request rejected",
      data.message
    );
    await loadAll();
  };

  const executeDeviceReset = async () => {
    if (!confirmDeviceReset) return;
    const res = await fetchWithAuth("/api/v1/devices/reset", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        student_id: confirmDeviceReset.id,
        reason: "Administrator authorized device reset",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      toast.success("Device revoked", `${confirmDeviceReset.name} may now register a new phone.`);
      await loadAll();
    } else {
      toast.error("Reset failed", formatApiError(data?.detail));
    }
    setConfirmDeviceReset(null);
  };

  const handleBulkPreview = async () => {
    if (!bulkFile) return;
    setBulkLoading(true);
    try {
      const fd = new FormData();
      fd.append("file", bulkFile);
      fd.append("import_type", bulkType);
      fd.append("on_existing", bulkOnExisting);
      fd.append("replace_existing_timetable", String(bulkType === "TIMETABLE" && replaceTimetable));
      const res = await fetchWithAuth("/api/v1/onboarding/bulk/preview", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Preview failed", formatApiError(data?.detail));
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
    try {
      const fd = new FormData();
      fd.append("file", bulkFile);
      fd.append("import_type", bulkType);
      fd.append("onboarding_mode", bulkType === "TIMETABLE" ? "invite" : bulkMode);
      fd.append("on_existing", bulkOnExisting);
      fd.append("replace_existing_timetable", String(bulkType === "TIMETABLE" && replaceTimetable));
      fd.append("async_mode", "false");
      const res = await fetchWithAuth("/api/v1/onboarding/bulk/commit", { method: "POST", body: fd });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Bulk import failed", formatApiError(data?.detail));
        return;
      }
      if (data.idempotent_replay) {
        toast.info(
          "Already imported",
          `This exact file was already committed (${data.success_count ?? 0} created, ${data.skipped_count ?? 0} skipped).`
        );
      } else {
        toast.success(
          "Import completed",
          `${data.created_count ?? data.success_count ?? 0} created, ${data.updated_count ?? 0} promoted/updated, ${data.skipped_count ?? 0} skipped.`
        );
      }
      if (Array.isArray(data.generated_credentials) && data.generated_credentials.length > 0) {
        setGeneratedCreds(data.generated_credentials);
      }
      if (Array.isArray(data.generated_invites) && data.generated_invites.length > 0) {
        setGeneratedInvites(data.generated_invites);
      }
      setBulkPreview(null);
      await loadAll();
    } finally {
      setBulkLoading(false);
    }
  };

  const handleReissueInvite = async (inviteId: number) => {
    const res = await fetchWithAuth(`/api/v1/onboarding/invites/${inviteId}/reissue`, { method: "POST" });
    const data = await res.json().catch(() => ({}));
    if (res.ok) {
      setLastInviteToken(data.invite_token || null);
      toast.success("Activation link reissued", data.email);
      await loadAll();
    }
  };

  const handleRevokeInvite = async (inviteId: number) => {
    const res = await fetchWithAuth(`/api/v1/onboarding/invites/${inviteId}/revoke`, { method: "POST" });
    if (res.ok) {
      toast.success("Invitation revoked");
      await loadAll();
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
      setClsName(""); setClsCode(""); setClsRoom("");
      toast.success("Class cohort created");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Failed to create class", formatApiError(d?.detail));
    }
  };

  const executeDeleteClass = async () => {
    if (!confirmDeleteClass) return;
    const isForce = confirmDeleteClass.studentCount > 0 || confirmDeleteClass.slotCount > 0;
    setDeletingClassId(confirmDeleteClass.id);
    try {
      const qs = isForce ? "?force=true" : "";
      const res = await fetchWithAuth(`/api/v1/institutions/current/classes/${confirmDeleteClass.id}${qs}`, {
        method: "DELETE",
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Cannot remove class", formatApiError(d?.detail));
        return;
      }
      toast.success("Class removed", d.message || `Removed ${confirmDeleteClass.name}.`);
      await loadAll();
    } finally {
      setDeletingClassId(null);
      setConfirmDeleteClass(null);
      setForceDeleteConfirmChecked(false);
    }
  };

  const executeRemoveMember = async () => {
    if (!confirmRemoveMember) return;
    setRemovingMemberId(confirmRemoveMember.id);
    try {
      const endpoint =
        confirmRemoveMember.kind === "student"
          ? `/api/v1/institutions/current/students/${confirmRemoveMember.id}`
          : `/api/v1/institutions/current/faculty/${confirmRemoveMember.id}`;
      const res = await fetchWithAuth(endpoint, { method: "DELETE" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Remove failed", formatApiError(d?.detail));
        return;
      }
      toast.success(
        confirmRemoveMember.kind === "student" ? "Student removed" : "Faculty removed",
        d.message || `Removed ${confirmRemoveMember.name}.`
      );
      await loadAll();
    } finally {
      setRemovingMemberId(null);
      setConfirmRemoveMember(null);
    }
  };

  const handleAssignClassCr = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!crModalClass) return;
    setSubmittingCr(true);
    try {
      const res = await fetchWithAuth(`/api/v1/institutions/current/classes/${crModalClass.id}/cr`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          email: crEmail.trim(),
          full_name: crName.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Failed to assign Class CR", formatApiError(d?.detail));
        return;
      }
      setCrModalClass(null);
      setCrEmail("");
      setCrName("");
      if (d.temporary_password) {
        setCredModal({
          full_name: d.full_name,
          email: d.email,
          role: `CLASS_CR (${d.class_code})`,
          temporary_password: d.temporary_password,
          context: `Class CR assigned for ${d.class_name} (${d.class_code}). Mandatory password change on first login.`,
        });
      } else {
        toast.success("Class CR assigned", `${d.email} assigned to ${d.class_code}.`);
      }
      await loadAll();
    } finally {
      setSubmittingCr(false);
    }
  };

  const handleRemoveClassCr = async (classId: number, classCode: string) => {
    const res = await fetchWithAuth(`/api/v1/institutions/current/classes/${classId}/cr`, {
      method: "DELETE",
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      toast.error("Failed to remove CR", formatApiError(d?.detail));
      return;
    }
    toast.success("Class CR removed", d.message || `Removed CR from ${classCode}.`);
    await loadAll();
  };

  const handlePromoteClass = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!promoteModalClass) return;
    setPromoting(true);
    try {
      const payload: Record<string, any> = {
        cr_action: promoteTransferCr ? "transfer" : "reset",
        timetable_action: promoteTtAction,
      };
      if (promoteMode === "existing") {
        payload.target_class_id = Number(promoteTargetId);
      } else {
        payload.new_name = promoteName.trim() || promoteCode.trim();
        payload.new_code = promoteCode.trim();
        payload.new_semester = promoteSem.trim();
        payload.new_room_no = promoteRoom.trim() || promoteModalClass.room_no || "TBD";
        payload.new_academic_year = promoteYear.trim() || "2026-27";
        payload.new_term_start = promoteStart;
        payload.new_term_end = promoteEnd;
      }
      const res = await fetchWithAuth(`/api/v1/institutions/current/classes/${promoteModalClass.id}/promote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error("Promote failed", formatApiError(d?.detail));
        return;
      }
      toast.success("Class promoted", d.message);
      setPromoteModalClass(null);
      await loadAll();
    } finally {
      setPromoting(false);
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
      setSubCode(""); setSubName("");
      toast.success("Subject added");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Failed to add subject", formatApiError(d?.detail));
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
      toast.success("Timetable slot added");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Failed to add slot", formatApiError(d?.detail));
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
      toast.success("Institution settings saved");
      await loadAll();
    } else {
      const d = await res.json().catch(() => ({}));
      toast.error("Save failed", formatApiError(d?.detail));
    }
  };

  const pendingDevReqs = deviceRequests.filter((r) => r.status === "PENDING").length;
  const filteredFaculty = facultyList.filter((f) => {
    const q = facultySearch.trim().toLowerCase();
    if (!q) return true;
    return (
      (f.full_name || "").toLowerCase().includes(q) ||
      (f.email || "").toLowerCase().includes(q) ||
      (f.employee_code || "").toLowerCase().includes(q) ||
      (f.department || "").toLowerCase().includes(q)
    );
  });

  const navItems: NavItem[] = [
    { id: "overview", label: "Overview", icon: LayoutDashboard },
    { id: "students", label: "Students", icon: GraduationCap, badge: studentTotal || undefined },
    { id: "faculty", label: "Faculty", icon: Users, badge: facultyList.length || undefined },
    { id: "devices", label: "Devices & Requests", icon: Smartphone, badge: pendingDevReqs || undefined },
    { id: "onboarding", label: "Onboarding & Access", icon: UserPlus },
    { id: "bulk", label: "Bulk Import", icon: FileSpreadsheet },
    { id: "academics", label: "Classes & Timetable", icon: BookOpen },
    { id: "settings", label: "Settings & Audit", icon: Settings },
  ];

  const inviteUrl = lastInviteToken ? buildInviteLink(lastInviteToken) : "";
  const totalPages = Math.max(1, Math.ceil(studentTotal / 25));

  return (
    <AppShell
      user={user}
      sectionTitle="Institution Admin"
      navItems={navItems}
      activeId={tab}
      onSelectNav={(id) => setTab(id as AdminTab)}
      headerActions={
        <Button variant="outline" size="sm" onClick={loadAll}>
          <RefreshCw className="w-3.5 h-3.5" />
          <span className="hidden sm:inline">Refresh</span>
        </Button>
      }
    >
      <div className="space-y-6">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <p className="text-xs font-medium text-[#737B90]">
              {instInfo?.institution_type || "Institution"} Workspace
            </p>
            <h1 className="font-heading text-2xl sm:text-[26px] font-semibold text-[#171B2C] mt-0.5">
              {instInfo?.name || "Administration"}
            </h1>
          </div>
          <Button size="sm" onClick={() => setTab("onboarding")}>
            <UserPlus className="w-3.5 h-3.5" />
            Add User
          </Button>
        </div>

        {error && <Alert tone="danger">{error}</Alert>}

        {loading ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
            <Skeleton className="h-28" />
          </div>
        ) : tab === "overview" ? (
          <div className="space-y-6">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Total Students"
                value={summary?.total_students ?? 0}
                hint={`${summary?.total_classes ?? 0} active classes`}
                icon={GraduationCap}
                tone="primary"
              />
              <StatCard
                label="Total Faculty"
                value={summary?.total_faculty ?? 0}
                hint={`${summary?.total_subjects ?? 0} subjects`}
                icon={Users}
                tone="primary"
              />
              <StatCard
                label="Average Attendance"
                value={`${summary?.overall_class_attendance ?? 0}%`}
                hint={`${summary?.conducted_lectures_count ?? 0}/${summary?.today_lectures_count ?? 0} lectures today`}
                icon={CheckCircle2}
                tone="success"
              />
              <StatCard
                label={`Below ${summary?.min_attendance_threshold ?? 75}%`}
                value={(summary?.low_attendance_students || []).length}
                hint="Students needing attention"
                icon={AlertTriangle}
                tone={(summary?.low_attendance_students || []).length > 0 ? "warning" : "success"}
              />
            </div>

            <SubjectReportExportBar
              classes={classes}
              subjects={subjects}
              onError={(m) => toast.error("Export failed", m)}
              onSuccess={(m) => toast.success("Export ready", m)}
            />

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <Card className="lg:col-span-7 overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#171B2C]">
                    Students Below {summary?.min_attendance_threshold ?? 75}% Threshold
                  </h2>
                  <Badge tone="warning">
                    {(summary?.low_attendance_students || []).length} flagged
                  </Badge>
                </div>
                {(summary?.low_attendance_students || []).length === 0 ? (
                  <EmptyState
                    icon={CheckCircle2}
                    title="All students on track"
                    description="No students currently fall below the minimum institutional attendance threshold."
                  />
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left">
                      <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                        <tr>
                          <th className="px-4 py-2.5">Roll</th>
                          <th className="px-4 py-2.5">Student</th>
                          <th className="px-4 py-2.5">Enrollment</th>
                          <th className="px-4 py-2.5">Department</th>
                          <th className="px-4 py-2.5">Course</th>
                          <th className="px-4 py-2.5 text-right">Attendance</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#F1F3F9]">
                        {summary.low_attendance_students.map((s: any, idx: number) => (
                          <tr key={s.id || idx} className="hover:bg-[#F7F8FC]/60">
                            <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{s.roll_no}</td>
                            <td className="px-4 py-3 font-medium text-[#171B2C]">{s.name}</td>
                            <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{s.enrollment_no}</td>
                            <td className="px-4 py-3 text-[#64748B]">{s.department || s.branch || "—"}</td>
                            <td className="px-4 py-3 text-[#64748B]">
                              {s.course_name || "—"}
                              {s.class_code && s.class_code !== s.course_name ? (
                                <span className="ml-1 text-[11px] font-mono text-[#737B90]">({s.class_code})</span>
                              ) : null}
                            </td>
                            <td className="px-4 py-3 text-right">
                              <Badge tone="warning">
                                {s.overall_percentage ?? s.percentage ?? 0}%
                              </Badge>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <Card className="lg:col-span-5 overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                  <h2 className="text-sm font-semibold text-[#171B2C]">Recent Activity</h2>
                  <button
                    type="button"
                    onClick={() => setTab("settings")}
                    className="text-xs font-medium text-[#4F46E5] hover:underline"
                  >
                    Audit log
                  </button>
                </div>
                {auditLogs.length === 0 ? (
                  <EmptyState
                    icon={FileText}
                    title="No activity yet"
                    description="Account, device, and attendance events appear here."
                  />
                ) : (
                  <div className="divide-y divide-[#F1F3F9] max-h-80 overflow-y-auto">
                    {auditLogs.slice(0, 8).map((l) => (
                      <div key={l.id} className="px-5 py-3 text-xs space-y-0.5">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono font-semibold text-[#4F46E5] truncate">
                            {l.action}
                          </span>
                          <span className="text-[10px] font-mono text-[#737B90] whitespace-nowrap tabular-nums">
                            {l.timestamp}
                          </span>
                        </div>
                        <p className="text-[#64748B] truncate">{l.details}</p>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            </div>
          </div>
        ) : tab === "students" ? (
          <Card className="overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E8EAF1] flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-0">
                <div className="relative w-full sm:w-72">
                  <Search className="w-3.5 h-3.5 text-[#737B90] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={studentSearch}
                    onChange={(e) => {
                      setStudentSearch(e.target.value);
                      setStudentPage(0);
                    }}
                    placeholder="Search name, email, enrollment..."
                    className={`${fieldInputClass} !pl-9 !py-2 !text-xs`}
                  />
                </div>
                <select
                  aria-label="Filter by class"
                  value={studentClassFilter}
                  onChange={(e) => {
                    setStudentClassFilter(e.target.value);
                    setStudentPage(0);
                  }}
                  className={`${fieldSelectClass} !w-auto !py-2 !text-xs`}
                >
                  <option value="">All Classes</option>
                  {classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <span className="text-xs text-[#737B90] tabular-nums">{studentTotal} students</span>
            </div>

            {students.length === 0 ? (
              <EmptyState
                icon={GraduationCap}
                title="No students found"
                description="Add students individually or run a bulk CSV/Excel import."
                action={<Button onClick={() => setTab("onboarding")}>Add Student</Button>}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Roll</th>
                      <th className="px-4 py-3">Student</th>
                      <th className="px-4 py-3">Enrollment</th>
                      <th className="px-4 py-3">Class</th>
                      <th className="px-4 py-3">Device</th>
                      <th className="px-4 py-3">Password</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {students.map((s) => (
                      <tr key={s.id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3 font-mono text-[#737B90] tabular-nums">{s.roll_no}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#171B2C]">{s.full_name}</p>
                          <p className="text-[11px] font-mono text-[#737B90]">{s.email}</p>
                        </td>
                        <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums">{s.enrollment_no}</td>
                        <td className="px-4 py-3 text-[#64748B]">{s.class_name}</td>
                        <td className="px-4 py-3">
                          <Badge tone={s.device_status === "BOUND" ? "success" : "neutral"}>
                            {s.device_status}
                          </Badge>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={s.must_change_password ? "warning" : "success"}>
                            {s.must_change_password ? "TEMP" : "ACTIVE"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleResetMemberPassword(s.membership_id, s.full_name, s.email)
                            }
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset Pwd
                          </Button>
                          {s.device_status === "BOUND" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => setConfirmDeviceReset({ id: s.id, name: s.full_name })}
                            >
                              <Smartphone className="w-3 h-3" />
                              Reset Phone
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={removingMemberId === s.id}
                            onClick={() =>
                              setConfirmRemoveMember({
                                kind: "student",
                                id: s.id,
                                name: s.full_name,
                                detail: s.enrollment_no,
                              })
                            }
                          >
                            <Trash2 className="w-3 h-3 text-[#DC5555]" />
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}

            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#E8EAF1] flex items-center justify-between text-xs">
                <span className="text-[#737B90] tabular-nums">
                  Page {studentPage + 1} of {totalPages}
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={studentPage === 0}
                    onClick={() => setStudentPage((p) => Math.max(0, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={studentPage + 1 >= totalPages}
                    onClick={() => setStudentPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </Card>
        ) : tab === "faculty" ? (
          <Card className="overflow-hidden">
            <div className="p-4 sm:p-5 border-b border-[#E8EAF1] flex flex-wrap items-center justify-between gap-3">
              <div className="relative w-full sm:w-72">
                <Search className="w-3.5 h-3.5 text-[#737B90] absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={facultySearch}
                  onChange={(e) => setFacultySearch(e.target.value)}
                  placeholder="Search faculty name, code, dept..."
                  className={`${fieldInputClass} !pl-9 !py-2 !text-xs`}
                />
              </div>
              <span className="text-xs text-[#737B90] tabular-nums">
                {filteredFaculty.length} faculty members
              </span>
            </div>
            {filteredFaculty.length === 0 ? (
              <EmptyState
                icon={Users}
                title="No faculty found"
                description="Add faculty accounts in Onboarding & Access or via Bulk Import."
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase tracking-wider text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Code</th>
                      <th className="px-4 py-3">Faculty</th>
                      <th className="px-4 py-3">Department</th>
                      <th className="px-4 py-3">Password</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {filteredFaculty.map((f) => (
                      <tr key={f.id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3 font-mono text-[#737B90]">{f.employee_code}</td>
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#171B2C]">{f.full_name}</p>
                          <p className="text-[11px] font-mono text-[#737B90]">{f.email}</p>
                        </td>
                        <td className="px-4 py-3 text-[#64748B]">{f.department}</td>
                        <td className="px-4 py-3">
                          <Badge tone={f.must_change_password ? "warning" : "success"}>
                            {f.must_change_password ? "TEMP" : "ACTIVE"}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleResetMemberPassword(f.membership_id, f.full_name, f.email)
                            }
                          >
                            <KeyRound className="w-3 h-3" />
                            Reset Pwd
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            loading={removingMemberId === f.id}
                            onClick={() =>
                              setConfirmRemoveMember({
                                kind: "faculty",
                                id: f.id,
                                name: f.full_name,
                                detail: f.employee_code,
                              })
                            }
                          >
                            <Trash2 className="w-3 h-3 text-[#DC5555]" />
                            Remove
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        ) : tab === "devices" ? (
          <div className="space-y-6">
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#171B2C]">
                  Device Replacement Requests
                </h2>
                <Badge tone={pendingDevReqs > 0 ? "warning" : "neutral"}>
                  {pendingDevReqs} pending
                </Badge>
              </div>
              {deviceRequests.length === 0 ? (
                <EmptyState
                  icon={Smartphone}
                  title="No replacement requests"
                  description="When a student requests a phone replacement, it appears here for approval."
                />
              ) : (
                <div className="divide-y divide-[#F1F3F9]">
                  {deviceRequests.map((r) => (
                    <div key={r.id} className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      <div className="space-y-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <p className="text-sm font-semibold text-[#171B2C]">{r.student_name}</p>
                          <span className="text-xs font-mono text-[#737B90]">{r.enrollment_no}</span>
                          <Badge
                            tone={
                              r.status === "APPROVED"
                                ? "success"
                                : r.status === "REJECTED"
                                ? "danger"
                                : "warning"
                            }
                          >
                            {r.status}
                          </Badge>
                        </div>
                        <p className="text-xs text-[#64748B]">{r.reason}</p>
                      </div>
                      {r.status === "PENDING" && (
                        <div className="flex gap-2 shrink-0">
                          <Button
                            size="sm"
                            variant="success"
                            onClick={() => handleReviewDeviceRequest(r.id, "APPROVE")}
                          >
                            Approve &amp; Revoke Old
                          </Button>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => handleReviewDeviceRequest(r.id, "REJECT")}
                          >
                            Reject
                          </Button>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">
                  Registered Devices ({devices.length})
                </h2>
              </div>
              {devices.length === 0 ? (
                <EmptyState
                  icon={Smartphone}
                  title="No devices registered yet"
                  description="Student device bindings appear here once enrolled."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                      <tr>
                        <th className="px-4 py-3">Student</th>
                        <th className="px-4 py-3">Device ID</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Registered</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F9]">
                      {devices.map((d) => (
                        <tr key={d.id} className="hover:bg-[#F7F8FC]/60">
                          <td className="px-4 py-3">
                            <p className="font-medium text-[#171B2C]">{d.student_name}</p>
                            <p className="text-[11px] font-mono text-[#737B90]">{d.enrollment_no}</p>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#64748B]">{d.device_token_masked}</td>
                          <td className="px-4 py-3">
                            <Badge tone={d.status === "ACTIVE" ? "success" : "neutral"}>
                              {d.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 font-mono text-[#737B90]">
                            {d.registered_at?.slice(0, 10) || "—"}
                          </td>
                          <td className="px-4 py-3 text-right">
                            {d.status === "ACTIVE" && d.student_id && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() =>
                                  setConfirmDeviceReset({ id: d.student_id, name: d.student_name })
                                }
                              >
                                Revoke
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ) : tab === "onboarding" ? (
          <div className="space-y-6">
            {inviteUrl && (
              <Alert tone="info">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="font-semibold">Generated Activation Link</p>
                    <p className="font-mono text-[11px] truncate">{inviteUrl}</p>
                  </div>
                  <Button
                    size="sm"
                    onClick={() => handleCopyText(inviteUrl, "Activation link copied")}
                  >
                    <Copy className="w-3.5 h-3.5" />
                    Copy Link
                  </Button>
                </div>
              </Alert>
            )}

            <Card className="p-6 space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-base font-semibold text-[#171B2C]">
                    Create Student, Faculty, or Admin Account
                  </h2>
                  <p className="text-xs text-[#737B90] mt-0.5">
                    Direct mode generates a unique temporary password with mandatory first-login change.
                  </p>
                </div>
                <div className="inline-flex rounded-[10px] p-1 bg-[#F1F3F9] border border-[#E8EAF1]">
                  {(
                    [
                      { id: "direct", label: "Temp Password" },
                      { id: "invite", label: "Invite Link" },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => setOnboardMode(m.id)}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                        onboardMode === m.id
                          ? "bg-white text-[#4F46E5] shadow-xs"
                          : "text-[#64748B]"
                      }`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
              </div>

              <form onSubmit={handleCreateAccount} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                <input
                  type="email"
                  required
                  value={manEmail}
                  onChange={(e) => setManEmail(e.target.value)}
                  placeholder="Email address *"
                  className={fieldInputClass}
                />
                <input
                  type="text"
                  required
                  value={manName}
                  onChange={(e) => setManName(e.target.value)}
                  placeholder="Full name *"
                  className={fieldInputClass}
                />
                <select
                  value={manRole}
                  onChange={(e) => setManRole(e.target.value)}
                  className={fieldSelectClass}
                >
                  <option value="STUDENT">Student</option>
                  <option value="FACULTY">Faculty</option>
                  <option value="INSTITUTION_ADMIN">Institution Admin</option>
                </select>

                {manRole === "STUDENT" && (
                  <>
                    <input
                      type="text"
                      value={manEnrollment}
                      onChange={(e) => setManEnrollment(e.target.value)}
                      placeholder="Enrollment No."
                      className={fieldInputClass}
                    />
                    <input
                      type="text"
                      value={manRoll}
                      onChange={(e) => setManRoll(e.target.value)}
                      placeholder="Roll No."
                      className={fieldInputClass}
                    />
                    <select
                      value={manClassId}
                      onChange={(e) => setManClassId(e.target.value)}
                      className={fieldSelectClass}
                    >
                      {classes.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code})
                        </option>
                      ))}
                    </select>
                  </>
                )}
                {manRole === "FACULTY" && (
                  <>
                    <input
                      type="text"
                      value={manEmpCode}
                      onChange={(e) => setManEmpCode(e.target.value)}
                      placeholder="Employee Code"
                      className={fieldInputClass}
                    />
                    <input
                      type="text"
                      value={manDept}
                      onChange={(e) => setManDept(e.target.value)}
                      placeholder="Department"
                      className={fieldInputClass}
                    />
                  </>
                )}
                <div className="sm:col-span-2 lg:col-span-3 flex justify-end">
                  <Button type="submit" loading={submittingAcct}>
                    <KeyRound className="w-4 h-4" />
                    {onboardMode === "direct"
                      ? "Create Account & Generate Password"
                      : "Issue Activation Invite"}
                  </Button>
                </div>
              </form>
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">
                  Institution Members ({members.length})
                </h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Member</th>
                      <th className="px-4 py-3">Role</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {members.map((m) => (
                      <tr key={m.membership_id} className="hover:bg-[#F7F8FC]/60">
                        <td className="px-4 py-3">
                          <p className="font-medium text-[#171B2C]">{m.full_name}</p>
                          <p className="text-[11px] font-mono text-[#737B90]">{m.email}</p>
                        </td>
                        <td className="px-4 py-3">
                          <select
                            aria-label={`Role for ${m.full_name}`}
                            value={m.role}
                            onChange={(e) => handleMemberRoleChange(m.membership_id, e.target.value)}
                            className="px-2 py-1 rounded-lg bg-white border border-[#E8EAF1] text-xs"
                          >
                            <option value="STUDENT">STUDENT</option>
                            <option value="FACULTY">FACULTY</option>
                            <option value="INSTITUTION_ADMIN">INSTITUTION_ADMIN</option>
                          </select>
                        </td>
                        <td className="px-4 py-3">
                          <Badge tone={m.status === "ACTIVE" ? "success" : "danger"}>{m.status}</Badge>
                        </td>
                        <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleResetMemberPassword(m.membership_id, m.full_name, m.email)
                            }
                          >
                            Reset Pwd
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => handleMemberToggleStatus(m.membership_id, m.status)}
                          >
                            {m.status === "ACTIVE" ? "Suspend" : "Reactivate"}
                          </Button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>

            {invites.length > 0 && (
              <Card className="overflow-hidden">
                <div className="px-5 py-4 border-b border-[#E8EAF1]">
                  <h2 className="text-sm font-semibold text-[#171B2C]">
                    Invitations ({invites.length})
                  </h2>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                      <tr>
                        <th className="px-4 py-3">Email</th>
                        <th className="px-4 py-3">Role</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3 text-right">Actions</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F9]">
                      {invites.map((inv) => (
                        <tr key={inv.id}>
                          <td className="px-4 py-3 font-mono text-[#171B2C]">{inv.email}</td>
                          <td className="px-4 py-3 font-mono text-[#64748B]">{inv.role}</td>
                          <td className="px-4 py-3">
                            <Badge tone={inv.status === "ACCEPTED" ? "success" : inv.status === "PENDING" ? "warning" : "neutral"}>
                              {inv.status}
                            </Badge>
                          </td>
                          <td className="px-4 py-3 text-right space-x-1.5">
                            {(inv.status === "PENDING" || inv.status === "EXPIRED") && (
                              <Button size="sm" variant="outline" onClick={() => handleReissueInvite(inv.id)}>
                                Reissue
                              </Button>
                            )}
                            {inv.status === "PENDING" && (
                              <Button size="sm" variant="ghost" onClick={() => handleRevokeInvite(inv.id)}>
                                Revoke
                              </Button>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            )}
          </div>
        ) : tab === "bulk" ? (
          <div className="space-y-6">
            <Card className="p-6 space-y-5">
              <div>
                <h2 className="text-base font-semibold text-[#171B2C]">
                  Bulk CSV / Excel Onboarding
                </h2>
                <p className="text-xs text-[#737B90] mt-0.5">
                  Upload `.csv` or `.xlsx` (max 10 MB). Every newly created account gets a unique
                  cryptographically secure temporary password.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <select
                  value={bulkType}
                  onChange={(e) => {
                    setBulkType(e.target.value as any);
                    setBulkPreview(null);
                  }}
                  className={fieldSelectClass}
                >
                  <option value="STUDENT">Student Roster</option>
                  <option value="FACULTY">Faculty Roster</option>
                  <option value="TIMETABLE">Timetable Slots</option>
                </select>
                {bulkType !== "TIMETABLE" && (
                  <select
                    value={bulkMode}
                    onChange={(e) => setBulkMode(e.target.value as any)}
                    className={fieldSelectClass}
                  >
                    <option value="direct">Generate Unique Temp Passwords</option>
                    <option value="invite">Generate Activation Invite Links</option>
                  </select>
                )}
                <select
                  aria-label="Conflict handling mode"
                  value={bulkOnExisting}
                  onChange={(e) => {
                    setBulkOnExisting(e.target.value as any);
                    setBulkPreview(null);
                  }}
                  className={fieldSelectClass}
                >
                  <option value="upsert">Update &amp; Promote Existing (Keep History)</option>
                  <option value="create_only">Skip / Reject Duplicates (Create Only)</option>
                </select>
                <input
                  type="file"
                  accept=".csv,.xlsx"
                  onChange={(e) => {
                    setBulkFile(e.target.files?.[0] || null);
                    setBulkPreview(null);
                  }}
                  className={`${fieldInputClass} !py-1.5 !text-xs file:mr-3 file:rounded-lg file:border-0 file:bg-[#EEF2FF] file:px-3 file:py-1 file:text-xs file:font-medium file:text-[#4F46E5] hover:file:bg-[#E0E7FF]`}
                />
              </div>

              {bulkType === "TIMETABLE" && (
                <label className="inline-flex items-center gap-2 text-xs text-[#171B2C] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={replaceTimetable}
                    onChange={(e) => {
                      setReplaceTimetable(e.target.checked);
                      setBulkPreview(null);
                    }}
                    className="rounded border-[#CBD5E1] text-[#4F46E5]"
                  />
                  Close previous timetable slots for these classes (sets end date to 1 day before new effective_from)
                </label>
              )}

              <div className="flex flex-wrap gap-2.5">
                <Button variant="outline" loading={bulkLoading} disabled={!bulkFile} onClick={handleBulkPreview}>
                  1. Validate File
                </Button>
                <Button
                  variant="success"
                  loading={bulkLoading}
                  disabled={!bulkFile || (bulkPreview !== null && bulkPreview.valid_count === 0)}
                  onClick={handleBulkCommit}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  2. Commit Import
                </Button>
              </div>

              {bulkPreview && (
                <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] text-xs space-y-2">
                  <p className="font-semibold text-[#171B2C] tabular-nums flex flex-wrap gap-x-3 gap-y-1">
                    <span>Preview: {bulkPreview.total_rows} rows</span>
                    <span className="text-[#16A37A]">{bulkPreview.new_count ?? bulkPreview.valid_count} new</span>
                    {(bulkPreview.update_count ?? 0) > 0 && (
                      <span className="text-[#4F46E5]">{bulkPreview.update_count} promote / update</span>
                    )}
                    {(bulkPreview.unchanged_count ?? 0) > 0 && (
                      <span className="text-[#64748B]">{bulkPreview.unchanged_count} unchanged</span>
                    )}
                    <span className="text-[#DC5555]">{bulkPreview.error_count} errors</span>
                  </p>
                  {bulkPreview.auto_create_classes?.length > 0 && (
                    <p className="text-[#4F46E5] font-medium">
                      Will auto-create missing class cohort(s) on commit:{" "}
                      <span className="font-mono">{bulkPreview.auto_create_classes.join(", ")}</span>
                    </p>
                  )}
                  {bulkPreview.errors?.length > 0 && (
                    <pre className="p-3 rounded-lg bg-white border border-[#FECACA] text-[#9B2C2C] overflow-x-auto text-[11px]">
                      {JSON.stringify(bulkPreview.errors.slice(0, 6), null, 2)}
                    </pre>
                  )}
                </div>
              )}

              {generatedCreds.length > 0 && (
                <div className="p-4 rounded-xl bg-[#EEF2FF] border border-[#C7D2FE] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[#171B2C]">
                        One-Time Temporary Credentials ({generatedCreds.length})
                      </p>
                      <p className="text-xs text-[#64748B]">
                        Save these now—passwords are hashed in the database and never shown again.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      onClick={() =>
                        downloadCsvRows(
                          ["Full Name", "Email", "Role", "Temporary Password", "Must Change"],
                          generatedCreds.map((c) => [
                            c.full_name,
                            c.email,
                            c.role,
                            c.temporary_password || "(Existing Account)",
                            c.must_change_password ? "YES" : "NO",
                          ]),
                          `smartattend_credentials_${new Date().toISOString().slice(0, 10)}.csv`
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV
                    </Button>
                  </div>
                  <div className="max-h-56 overflow-y-auto bg-white rounded-xl border border-[#E8EAF1] divide-y divide-[#F1F3F9]">
                    {generatedCreds.map((c, i) => (
                      <div key={i} className="px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-[#171B2C] truncate">
                            {c.full_name} · <span className="text-[#737B90]">{c.email}</span>
                          </p>
                          <p className="font-mono text-[#4F46E5] font-semibold">
                            {c.temporary_password || "Existing account linked"}
                          </p>
                        </div>
                        {c.temporary_password && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() =>
                              handleCopyText(`${c.email} | ${c.temporary_password}`, `Copied credentials for ${c.email}`)
                            }
                          >
                            <Copy className="w-3 h-3" />
                            Copy
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {generatedInvites.length > 0 && (
                <div className="p-4 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-[#0F5D46]">
                      Generated Activation Links ({generatedInvites.length})
                    </p>
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() =>
                        downloadCsvRows(
                          ["Full Name", "Email", "Role", "Activation Link", "Expires At"],
                          generatedInvites.map((g) => [
                            g.full_name || "",
                            g.email,
                            g.role,
                            buildInviteLink(g.invite_token),
                            g.expires_at,
                          ]),
                          `activation_links_${new Date().toISOString().slice(0, 10)}.csv`
                        )
                      }
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV
                    </Button>
                  </div>
                </div>
              )}
            </Card>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">Import History</h2>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">File</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3">Status</th>
                      <th className="px-4 py-3">Success</th>
                      <th className="px-4 py-3">Skipped</th>
                      <th className="px-4 py-3">Errors</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9] tabular-nums">
                    {jobs.map((j) => (
                      <tr key={j.job_id}>
                        <td className="px-4 py-3 font-mono text-[#171B2C]">{j.filename}</td>
                        <td className="px-4 py-3 font-mono text-[#64748B]">{j.import_type}</td>
                        <td className="px-4 py-3"><Badge tone={j.status === "COMPLETED" ? "success" : "warning"}>{j.status}</Badge></td>
                        <td className="px-4 py-3 font-mono text-[#16A37A]">{j.success_count}</td>
                        <td className="px-4 py-3 font-mono text-[#737B90]">{j.skipped_count}</td>
                        <td className="px-4 py-3 font-mono text-[#DC5555]">{j.error_count}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        ) : tab === "academics" ? (
          <div className="space-y-6">
            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1] flex items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-[#171B2C]">
                    Classes ({classes.length})
                  </h2>
                  <p className="text-xs text-[#737B90] mt-0.5">
                    Manage academic cohorts. Only classes with 0 students and 0 timetable slots can be removed.
                  </p>
                </div>
              </div>
              {classes.length === 0 ? (
                <EmptyState
                  icon={BookOpen}
                  title="No classes yet"
                  description="Create your first class cohort using the form below."
                />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                      <tr>
                        <th className="px-4 py-3">Class Name</th>
                        <th className="px-4 py-3">Code</th>
                        <th className="px-4 py-3">Semester</th>
                        <th className="px-4 py-3">Room</th>
                        <th className="px-4 py-3">Year</th>
                        <th className="px-4 py-3 text-right">Students</th>
                        <th className="px-4 py-3 text-right">Slots</th>
                        <th className="px-4 py-3">Class CR</th>
                        <th className="px-4 py-3 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F9]">
                      {classes.map((c) => {
                        const inUse = (c.student_count ?? 0) > 0 || (c.timetable_count ?? 0) > 0;
                        return (
                          <tr key={c.id} className="hover:bg-[#F7F8FC]/60">
                            <td className="px-4 py-3 font-medium text-[#171B2C]">{c.name}</td>
                            <td className="px-4 py-3 font-mono text-[#4F46E5]">{c.code}</td>
                            <td className="px-4 py-3 text-[#64748B]">{c.semester}</td>
                            <td className="px-4 py-3 font-mono text-[#737B90]">{c.room_no}</td>
                            <td className="px-4 py-3 font-mono text-[#737B90]">{c.academic_year}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{c.student_count ?? 0}</td>
                            <td className="px-4 py-3 text-right font-mono tabular-nums">{c.timetable_count ?? 0}</td>
                            <td className="px-4 py-3">
                              {c.cr_email ? (
                                <div className="space-y-1">
                                  <p className="font-medium text-[#171B2C] text-xs">{c.cr_name}</p>
                                  <p className="font-mono text-[11px] text-[#737B90]">{c.cr_email}</p>
                                  <div className="flex flex-wrap gap-1 pt-0.5">
                                    <Button
                                      size="sm"
                                      variant="outline"
                                      onClick={() =>
                                        handleResetMemberPassword(c.cr_membership_id, c.cr_name, c.cr_email)
                                      }
                                    >
                                      <KeyRound className="w-3 h-3" />
                                      Reset Pwd
                                    </Button>
                                    <Button
                                      size="sm"
                                      variant="ghost"
                                      onClick={() => handleRemoveClassCr(c.id, c.code)}
                                    >
                                      <Trash2 className="w-3 h-3 text-[#DC5555]" />
                                      Remove CR
                                    </Button>
                                  </div>
                                </div>
                              ) : (
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => {
                                    setCrModalClass({ id: c.id, name: c.name, code: c.code });
                                    setCrEmail("");
                                    setCrName("");
                                  }}
                                >
                                  <UserPlus className="w-3 h-3" />
                                  Assign CR
                                </Button>
                              )}
                            </td>
                            <td className="px-4 py-3 text-right space-x-1.5 whitespace-nowrap">
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => {
                                  setPromoteModalClass(c);
                                  setPromoteMode("new");
                                  const other = classes.find((x) => x.id !== c.id);
                                  setPromoteTargetId(other ? String(other.id) : "");
                                  setPromoteName(c.name || "");
                                  setPromoteCode("");
                                  setPromoteSem("");
                                  setPromoteRoom(c.room_no || "");
                                  setPromoteYear(c.academic_year || "2026-27");
                                  setPromoteTtAction("end");
                                  setPromoteTransferCr(false);
                                }}
                              >
                                Promote
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                loading={deletingClassId === c.id}
                                onClick={() => {
                                  setForceDeleteConfirmChecked(false);
                                  setConfirmDeleteClass({
                                    id: c.id,
                                    name: c.name,
                                    code: c.code,
                                    studentCount: c.student_count ?? 0,
                                    slotCount: c.timetable_count ?? 0,
                                  });
                                }}
                              >
                                <Trash2 className="w-3.5 h-3.5 text-[#DC5555]" />
                                Remove
                              </Button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
              <Card className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#171B2C]">Add Class</h2>
                <form onSubmit={handleCreateClass} className="space-y-3">
                  <input required value={clsName} onChange={(e) => setClsName(e.target.value)} placeholder="Class Name (e.g. B.Tech-M.Tech CSE)" className={fieldInputClass} />
                  <input required value={clsCode} onChange={(e) => setClsCode(e.target.value)} placeholder="Class Code (e.g. CSE-SEM3)" className={fieldInputClass} />
                  <div className="grid grid-cols-2 gap-2">
                    <input required value={clsSem} onChange={(e) => setClsSem(e.target.value)} placeholder="Semester (e.g. III)" className={fieldInputClass} />
                    <input required value={clsRoom} onChange={(e) => setClsRoom(e.target.value)} placeholder="Room (e.g. 109)" className={fieldInputClass} />
                  </div>
                  <Button type="submit" className="w-full">Add Class</Button>
                </form>
              </Card>

              <Card className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#171B2C]">Create Subject</h2>
                <form onSubmit={handleCreateSubject} className="space-y-3">
                  <input required value={subCode} onChange={(e) => setSubCode(e.target.value)} placeholder="Subject Code" className={fieldInputClass} />
                  <input required value={subName} onChange={(e) => setSubName(e.target.value)} placeholder="Subject Name" className={fieldInputClass} />
                  <select value={subType} onChange={(e) => setSubType(e.target.value)} className={fieldSelectClass}>
                    <option value="THEORY">THEORY</option>
                    <option value="LABORATORY">LABORATORY</option>
                  </select>
                  <Button type="submit" className="w-full">Add Subject</Button>
                </form>
              </Card>

              <Card className="p-5 space-y-3">
                <h2 className="text-sm font-semibold text-[#171B2C]">Add Timetable Slot</h2>
                <form onSubmit={handleCreateTimetable} className="space-y-2.5">
                  <select value={ttClassId} onChange={(e) => setTtClassId(e.target.value)} className={fieldSelectClass}>
                    {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({c.code})</option>)}
                  </select>
                  <select value={ttSubjectId} onChange={(e) => setTtSubjectId(e.target.value)} className={fieldSelectClass}>
                    {subjects.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
                  </select>
                  <select value={ttFacultyId} onChange={(e) => setTtFacultyId(e.target.value)} className={fieldSelectClass}>
                    {facultyList.map((f) => <option key={f.id} value={f.id}>{f.full_name}</option>)}
                  </select>
                  <div className="grid grid-cols-3 gap-2">
                    <select value={ttDay} onChange={(e) => setTtDay(Number(e.target.value))} className={fieldSelectClass}>
                      {DAY_NAMES.slice(0, 6).map((d, i) => <option key={d} value={i}>{d}</option>)}
                    </select>
                    <input value={ttStart} onChange={(e) => setTtStart(e.target.value)} className={fieldInputClass} />
                    <input value={ttEnd} onChange={(e) => setTtEnd(e.target.value)} className={fieldInputClass} />
                  </div>
                  <input value={ttRoom} onChange={(e) => setTtRoom(e.target.value)} placeholder="Room" className={fieldInputClass} />
                  <Button type="submit" variant="success" className="w-full">Save Slot</Button>
                </form>
              </Card>
            </div>

            <Card className="overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">
                  Timetable Entries ({timetable.length})
                </h2>
              </div>
              {timetable.length === 0 ? (
                <EmptyState icon={Calendar} title="No timetable entries" description="Add slots above or upload a timetable CSV." />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs text-left">
                    <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                      <tr>
                        <th className="px-4 py-3">Day</th>
                        <th className="px-4 py-3">Time</th>
                        <th className="px-4 py-3">Class</th>
                        <th className="px-4 py-3">Subject</th>
                        <th className="px-4 py-3">Faculty</th>
                        <th className="px-4 py-3">Room</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#F1F3F9]">
                      {timetable.map((t) => (
                        <tr key={t.id} className="hover:bg-[#F7F8FC]/60">
                          <td className="px-4 py-3 font-medium text-[#4F46E5]">{DAY_NAMES[t.day_of_week] || t.day_of_week}</td>
                          <td className="px-4 py-3 font-mono tabular-nums">{t.start_time}–{t.end_time}</td>
                          <td className="px-4 py-3 text-[#64748B]">{t.class_name}</td>
                          <td className="px-4 py-3 font-medium text-[#171B2C]">{t.subject_code} · {t.subject_name}</td>
                          <td className="px-4 py-3 text-[#64748B]">{t.faculty_name}</td>
                          <td className="px-4 py-3 font-mono text-[#737B90]">{t.room}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <Card className="lg:col-span-5 p-6">
              <h2 className="text-sm font-semibold text-[#171B2C] mb-4">
                Institution Branding &amp; Policy
              </h2>
              <form onSubmit={handleSaveSettings} className="space-y-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#171B2C]">Academic Year</label>
                  <input value={setYear} onChange={(e) => setSetYear(e.target.value)} className={fieldInputClass} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#171B2C]">Min Attendance Threshold (%)</label>
                  <input type="number" min={0} max={100} value={setThreshold} onChange={(e) => setSetThreshold(Number(e.target.value))} className={fieldInputClass} />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-[#171B2C]">Default Session Duration (mins)</label>
                  <input type="number" min={1} max={120} value={setDuration} onChange={(e) => setSetDuration(Number(e.target.value))} className={fieldInputClass} />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#171B2C]">Primary Color</label>
                    <input value={setPrimary} onChange={(e) => setSetPrimary(e.target.value)} className={`${fieldInputClass} font-mono`} />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-[#171B2C]">Accent Color</label>
                    <input value={setAccent} onChange={(e) => setSetAccent(e.target.value)} className={`${fieldInputClass} font-mono`} />
                  </div>
                </div>
                <Button type="submit" className="w-full">Save Settings</Button>
              </form>
            </Card>

            <Card className="lg:col-span-7 overflow-hidden">
              <div className="px-5 py-4 border-b border-[#E8EAF1]">
                <h2 className="text-sm font-semibold text-[#171B2C]">
                  Institution Audit Trail ({auditLogs.length})
                </h2>
              </div>
              <div className="overflow-x-auto max-h-[520px]">
                <table className="w-full text-xs text-left">
                  <thead className="bg-[#F7F8FC] border-b border-[#E8EAF1] text-[11px] uppercase text-[#737B90]">
                    <tr>
                      <th className="px-4 py-3">Time</th>
                      <th className="px-4 py-3">Actor</th>
                      <th className="px-4 py-3">Action</th>
                      <th className="px-4 py-3">Details</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F1F3F9]">
                    {auditLogs.map((l) => (
                      <tr key={l.id}>
                        <td className="px-4 py-2.5 font-mono text-[#737B90] whitespace-nowrap tabular-nums">{l.timestamp}</td>
                        <td className="px-4 py-2.5 text-[#171B2C]">{l.user_name}</td>
                        <td className="px-4 py-2.5 font-mono font-semibold text-[#4F46E5]">{l.action}</td>
                        <td className="px-4 py-2.5 text-[#64748B]">{l.details}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          </div>
        )}
      </div>

      {/* Promote Class Cohort Modal */}
      <Modal
        open={Boolean(promoteModalClass)}
        onClose={() => setPromoteModalClass(null)}
        title={`Promote Class · ${promoteModalClass?.code || ""}`}
        subtitle="Moves students to the next semester/class while preserving all passwords, bound devices, and past attendance history."
        maxWidth="max-w-lg"
      >
        <form onSubmit={handlePromoteClass} className="space-y-4 text-xs">
          <div className="inline-flex rounded-[10px] p-1 bg-[#F1F3F9] border border-[#E8EAF1]">
            <button
              type="button"
              onClick={() => setPromoteMode("new")}
              className={`px-3 py-1.5 rounded-lg font-medium transition ${
                promoteMode === "new" ? "bg-white text-[#4F46E5] shadow-xs" : "text-[#64748B]"
              }`}
            >
              Create New Class
            </button>
            <button
              type="button"
              disabled={classes.filter((x) => x.id !== promoteModalClass?.id).length === 0}
              onClick={() => setPromoteMode("existing")}
              className={`px-3 py-1.5 rounded-lg font-medium transition disabled:opacity-40 ${
                promoteMode === "existing" ? "bg-white text-[#4F46E5] shadow-xs" : "text-[#64748B]"
              }`}
            >
              Move to Existing Class
            </button>
          </div>

          {promoteMode === "existing" ? (
            <div className="space-y-1.5">
              <label className="font-medium text-[#171B2C]">Target Class *</label>
              <select
                required
                value={promoteTargetId}
                onChange={(e) => setPromoteTargetId(e.target.value)}
                className={fieldSelectClass}
              >
                {classes
                  .filter((x) => x.id !== promoteModalClass?.id)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      Sem {c.semester} · {c.name} ({c.code})
                    </option>
                  ))}
              </select>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="grid grid-cols-2 gap-2.5">
                <input
                  required
                  value={promoteCode}
                  onChange={(e) => setPromoteCode(e.target.value)}
                  placeholder="New Code (e.g. CSE-SEM4) *"
                  className={fieldInputClass}
                />
                <input
                  required
                  value={promoteSem}
                  onChange={(e) => setPromoteSem(e.target.value)}
                  placeholder="New Semester (e.g. IV) *"
                  className={fieldInputClass}
                />
              </div>
              <div className="grid grid-cols-3 gap-2.5">
                <input
                  required
                  value={promoteName}
                  onChange={(e) => setPromoteName(e.target.value)}
                  placeholder="Class Name"
                  className={fieldInputClass}
                />
                <input
                  value={promoteRoom}
                  onChange={(e) => setPromoteRoom(e.target.value)}
                  placeholder="Room"
                  className={fieldInputClass}
                />
                <input
                  value={promoteYear}
                  onChange={(e) => setPromoteYear(e.target.value)}
                  placeholder="Academic Year"
                  className={fieldInputClass}
                />
              </div>
              <div className="grid grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="text-[11px] text-[#737B90]">New Term Start</label>
                  <input
                    type="date"
                    required
                    value={promoteStart}
                    onChange={(e) => setPromoteStart(e.target.value)}
                    className={fieldInputClass}
                  />
                </div>
                <div className="space-y-1">
                  <label className="text-[11px] text-[#737B90]">New Term End</label>
                  <input
                    type="date"
                    required
                    value={promoteEnd}
                    onChange={(e) => setPromoteEnd(e.target.value)}
                    className={fieldInputClass}
                  />
                </div>
              </div>
            </div>
          )}

          <div className="space-y-1.5 pt-1">
            <label className="font-medium text-[#171B2C] block">Timetable Handling</label>
            <div className="space-y-1.5">
              {[
                { id: "end", label: "End old timetable & start fresh (recommended)" },
                { id: "copy", label: "Copy timetable slots to new class & end old" },
                { id: "keep", label: "Leave old timetable untouched" },
              ].map((opt) => (
                <label key={opt.id} className="flex items-center gap-2 cursor-pointer text-[#171B2C]">
                  <input
                    type="radio"
                    name="ttAction"
                    checked={promoteTtAction === opt.id}
                    onChange={() => setPromoteTtAction(opt.id as any)}
                  />
                  {opt.label}
                </label>
              ))}
            </div>
          </div>

          {promoteModalClass?.cr_email && (
            <label className="flex items-center gap-2 cursor-pointer pt-1 text-[#171B2C]">
              <input
                type="checkbox"
                checked={promoteTransferCr}
                onChange={(e) => setPromoteTransferCr(e.target.checked)}
              />
              Transfer existing Class CR ({promoteModalClass.cr_email}) to new class (unchecked resets CR to Student)
            </label>
          )}

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setPromoteModalClass(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={promoting}>
              Promote Cohort
            </Button>
          </div>
        </form>
      </Modal>

      {/* Assign Class CR Modal */}
      <Modal
        open={Boolean(crModalClass)}
        onClose={() => setCrModalClass(null)}
        title={`Assign Class CR · ${crModalClass?.code || ""}`}
        subtitle="Creates a Class Representative account with full class management & QR attendance rights scoped strictly to this class."
        maxWidth="max-w-md"
      >
        <form onSubmit={handleAssignClassCr} className="space-y-4">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#171B2C]">CR Full Name *</label>
            <input
              type="text"
              required
              value={crName}
              onChange={(e) => setCrName(e.target.value)}
              placeholder="e.g. Class Representative - Sem III"
              className={fieldInputClass}
            />
          </div>
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-[#171B2C]">CR Email (Login ID) *</label>
            <input
              type="email"
              required
              value={crEmail}
              onChange={(e) => setCrEmail(e.target.value)}
              placeholder="e.g. cr.sem3@nsit.ac.in"
              className={fieldInputClass}
            />
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setCrModalClass(null)}>
              Cancel
            </Button>
            <Button type="submit" loading={submittingCr}>
              Create &amp; Assign CR
            </Button>
          </div>
        </form>
      </Modal>

      {/* One-Time Credential Delivery Modal */}
      <Modal
        open={Boolean(credModal)}
        onClose={() => setCredModal(null)}
        title="One-Time Account Credentials"
        subtitle="Share these securely with the user. Passwords are never stored in plaintext or audit logs."
        maxWidth="max-w-md"
      >
        {credModal && (
          <div className="space-y-4">
            <Alert tone="warning">{credModal.context || "Mandatory password change required on first login."}</Alert>
            <div className="p-4 rounded-xl bg-[#F7F8FC] border border-[#E8EAF1] space-y-2 text-xs">
              <div>
                <span className="text-[#737B90]">User:</span>{" "}
                <strong className="text-[#171B2C]">{credModal.full_name}</strong> ({credModal.role})
              </div>
              <div>
                <span className="text-[#737B90]">Email:</span>{" "}
                <span className="font-mono text-[#171B2C]">{credModal.email}</span>
              </div>
              <div>
                <span className="text-[#737B90] block mb-1">Temporary Password:</span>
                <div className="px-3 py-2 rounded-lg bg-white border border-[#C7D2FE] font-mono text-base font-semibold text-[#4F46E5] select-all tracking-wider">
                  {credModal.temporary_password}
                </div>
              </div>
            </div>
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() =>
                  handleCopyText(
                    `Email: ${credModal.email}\nTemporary Password: ${credModal.temporary_password}\n(You will be prompted to set a new password on first login.)`,
                    "Credentials copied"
                  )
                }
              >
                <Copy className="w-3.5 h-3.5" />
                Copy Credentials
              </Button>
              <Button onClick={() => setCredModal(null)}>Done</Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmDeviceReset)}
        title="Revoke Trusted Device"
        message={`Revoke the currently bound device for ${confirmDeviceReset?.name}? They will be allowed to register a replacement phone on next login.`}
        confirmLabel="Revoke Device"
        onCancel={() => setConfirmDeviceReset(null)}
        onConfirm={executeDeviceReset}
      />

      <Modal
        open={Boolean(confirmDeleteClass)}
        onClose={() => {
          setConfirmDeleteClass(null);
          setForceDeleteConfirmChecked(false);
        }}
        title={
          confirmDeleteClass && (confirmDeleteClass.studentCount > 0 || confirmDeleteClass.slotCount > 0)
            ? "Force Remove In-Use Class"
            : "Remove Class Cohort"
        }
        maxWidth="max-w-md"
      >
        {confirmDeleteClass && (
          <div className="space-y-4 text-xs">
            {confirmDeleteClass.studentCount > 0 || confirmDeleteClass.slotCount > 0 ? (
              <>
                <Alert tone="danger">
                  <strong>{confirmDeleteClass.name} ({confirmDeleteClass.code})</strong> currently has{" "}
                  <strong>{confirmDeleteClass.studentCount}</strong> student(s) and{" "}
                  <strong>{confirmDeleteClass.slotCount}</strong> timetable slot(s). Force deleting will
                  permanently erase this class, its students (unless enrolled elsewhere), devices, CR
                  assignment, timetable slots, lectures, QR sessions, and attendance records.
                </Alert>
                <label className="flex items-start gap-2 cursor-pointer text-[#171B2C]">
                  <input
                    type="checkbox"
                    checked={forceDeleteConfirmChecked}
                    onChange={(e) => setForceDeleteConfirmChecked(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    I understand this permanently deletes all linked students, timetable slots, and
                    attendance history for this class.
                  </span>
                </label>
              </>
            ) : (
              <p className="text-[#64748B]">
                Permanently remove unused class{" "}
                <strong className="text-[#171B2C]">
                  {confirmDeleteClass.name} ({confirmDeleteClass.code})
                </strong>
                ?
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button
                variant="outline"
                onClick={() => {
                  setConfirmDeleteClass(null);
                  setForceDeleteConfirmChecked(false);
                }}
              >
                Cancel
              </Button>
              <Button
                variant="danger"
                loading={deletingClassId !== null}
                disabled={
                  (confirmDeleteClass.studentCount > 0 || confirmDeleteClass.slotCount > 0) &&
                  !forceDeleteConfirmChecked
                }
                onClick={executeDeleteClass}
              >
                {confirmDeleteClass.studentCount > 0 || confirmDeleteClass.slotCount > 0
                  ? "Force Delete Permanently"
                  : "Delete Class"}
              </Button>
            </div>
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={Boolean(confirmRemoveMember)}
        title={confirmRemoveMember?.kind === "student" ? "Remove Student" : "Remove Faculty"}
        message={
          confirmRemoveMember?.kind === "student"
            ? `Remove student "${confirmRemoveMember?.name}" (${confirmRemoveMember?.detail}) and their device/attendance records from this institution?`
            : `Remove faculty "${confirmRemoveMember?.name}" (${confirmRemoveMember?.detail}) from this institution? (Faculty assigned to timetable slots cannot be removed until slots are cleared.)`
        }
        confirmLabel="Remove"
        loading={removingMemberId !== null}
        onCancel={() => setConfirmRemoveMember(null)}
        onConfirm={executeRemoveMember}
      />
    </AppShell>
  );
}
