export const API_BASE_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000";

export interface InstitutionSummary {
  id: number;
  name: string;
  slug: string;
  institution_type: string;
  logo_url?: string | null;
  status: string;
  academic_year: string;
  primary_color: string;
  accent_color: string;
  min_attendance_threshold: number;
  qr_rotation_seconds: number;
}

export interface MembershipSummary {
  id: number;
  institution_id: number;
  institution_name: string;
  institution_slug: string;
  institution_logo_url?: string | null;
  role: string;
  status: string;
  is_default: boolean;
}

export interface AuthUser {
  id: number;
  email: string;
  full_name: string;
  role: string;
  is_platform_admin: boolean;
  email_verified: boolean;
  active_institution?: InstitutionSummary | null;
  active_role?: string | null;
  memberships: MembershipSummary[];
  student_profile?: {
    id: number;
    roll_no: string;
    enrollment_no: string;
    class_id: number;
    device_bound: boolean;
  } | null;
  faculty_profile?: {
    id: number;
    employee_code: string;
    department?: string | null;
  } | null;
}

export const getWsUrl = (sessionId: number | string) => {
  const isHttps = API_BASE_URL.startsWith("https");
  const wsProtocol = isHttps ? "wss" : "ws";
  const host = API_BASE_URL.replace(/^https?:\/\//, "");
  return `${wsProtocol}://${host}/ws/attendance/${sessionId}`;
};

export function saveAuthSession(data: {
  access_token?: string;
  refresh_token?: string;
  user?: AuthUser;
}) {
  if (typeof window === "undefined") return;
  if (data.access_token) {
    localStorage.setItem("token", data.access_token);
  }
  if (data.refresh_token) {
    localStorage.setItem("refresh_token", data.refresh_token);
  }
  if (data.user) {
    localStorage.setItem("user", JSON.stringify(data.user));
    if (data.user.active_institution?.id) {
      localStorage.setItem("active_institution_id", String(data.user.active_institution.id));
    }
  }
}

export function clearAuthSession() {
  if (typeof window === "undefined") return;
  localStorage.removeItem("token");
  localStorage.removeItem("refresh_token");
  localStorage.removeItem("user");
  localStorage.removeItem("active_institution_id");
}

export function getStoredUser(): AuthUser | null {
  if (typeof window === "undefined") return null;
  const raw = localStorage.getItem("user");
  if (!raw) return null;
  try {
    return JSON.parse(raw) as AuthUser;
  } catch {
    return null;
  }
}

export function getActiveInstitutionId(): string | null {
  if (typeof window === "undefined") return null;
  const explicit = localStorage.getItem("active_institution_id");
  if (explicit) return explicit;
  const user = getStoredUser();
  return user?.active_institution?.id ? String(user.active_institution.id) : null;
}

export function resolveHomeRoute(user: AuthUser | null): string {
  if (!user) return "/login";
  const role = (user.active_role || user.role || "").toUpperCase();
  if (role === "PLATFORM_ADMIN" || (user.is_platform_admin && !user.active_institution)) {
    return "/platform";
  }
  if (role === "INSTITUTION_ADMIN" || role === "ADMIN") {
    return "/admin";
  }
  if (role === "FACULTY") {
    return "/faculty";
  }
  return "/student";
}

export async function fetchWithAuth(
  path: string,
  options: RequestInit = {}
): Promise<Response> {
  const url = path.startsWith("http") ? path : `${API_BASE_URL}${path}`;
  const buildHeaders = (): Record<string, string> => {
    const h: Record<string, string> = {};
    if (options.headers) {
      const provided = new Headers(options.headers);
      provided.forEach((v, k) => {
        h[k] = v;
      });
    }
    const token = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (token && !h["Authorization"]) {
      h["Authorization"] = `Bearer ${token}`;
    }
    const instId = getActiveInstitutionId();
    if (instId && !h["X-Institution-Id"]) {
      h["X-Institution-Id"] = instId;
    }
    return h;
  };

  let res = await fetch(url, {
    ...options,
    headers: buildHeaders(),
    credentials: "include",
  });

  if (res.status === 401 && typeof window !== "undefined") {
    const refreshTok = localStorage.getItem("refresh_token");
    try {
      const refRes = await fetch(`${API_BASE_URL}/api/v1/auth/refresh`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify(refreshTok ? { refresh_token: refreshTok } : {}),
      });
      if (refRes.ok) {
        const refData = await refRes.json();
        saveAuthSession(refData);
        res = await fetch(url, {
          ...options,
          headers: buildHeaders(),
          credentials: "include",
        });
      }
    } catch {
      // Refresh failed; return original 401
    }
  }

  return res;
}

export function formatApiError(detail: unknown, fallback = "Request failed."): string {
  if (typeof detail === "string" && detail.trim()) {
    return detail;
  }
  if (Array.isArray(detail)) {
    const msgs = detail
      .map((item) => {
        if (typeof item === "string") return item;
        if (item && typeof item === "object") {
          const obj = item as { msg?: string; loc?: unknown[] };
          const msg = obj.msg || JSON.stringify(obj);
          if (Array.isArray(obj.loc) && obj.loc.length > 0) {
            const field = String(obj.loc[obj.loc.length - 1]);
            return field && field !== "body" ? `${field}: ${msg}` : msg;
          }
          return msg;
        }
        return String(item);
      })
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join(" · ");
  }
  if (detail && typeof detail === "object") {
    const obj = detail as { msg?: string; message?: string };
    if (obj.msg) return String(obj.msg);
    if (obj.message) return String(obj.message);
    return JSON.stringify(detail);
  }
  return fallback;
}

export async function downloadSubjectAttendanceReport(
  format: "excel" | "csv",
  classId?: string | number | null,
  subjectId?: string | number | null,
  subjectCode?: string
): Promise<{ ok: boolean; error?: string }> {
  const params = new URLSearchParams();
  if (classId) params.set("class_id", String(classId));
  if (subjectId) params.set("subject_id", String(subjectId));
  const qs = params.toString();
  const path = `/api/v1/reports/export/${format}${qs ? `?${qs}` : ""}`;

  const res = await fetchWithAuth(path);
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    return {
      ok: false,
      error: formatApiError(
        err?.detail,
        `Unable to export ${format.toUpperCase()} attendance sheet.`
      ),
    };
  }

  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const ext = format === "excel" ? "xlsx" : "csv";
  const safeSub = (subjectCode || (subjectId ? `Sub_${subjectId}` : "Subject")).replace(
    /[^A-Za-z0-9_-]+/g,
    "_"
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = `Attendance_Sheet_${safeSub}.${ext}`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
  return { ok: true };
}
