"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertCircle, ArrowLeft, CheckCircle2, Loader2 } from "lucide-react";
import { API_BASE_URL, formatApiError } from "@/config";

export default function RegisterInstitutionPage() {
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [institutionType, setInstitutionType] = useState("COLLEGE");
  const [officialEmail, setOfficialEmail] = useState("");
  const [contactPerson, setContactPerson] = useState("");
  const [phone, setPhone] = useState("");
  const [website, setWebsite] = useState("");
  const [adminFullName, setAdminFullName] = useState("");
  const [adminPassword, setAdminPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [successData, setSuccessData] = useState<any>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    setLoading(true);
    try {
      const payload: Record<string, any> = {
        name: name.trim(),
        official_email: officialEmail.trim(),
        contact_person: contactPerson.trim(),
        phone: phone.trim(),
        institution_type: institutionType,
      };
      if (slug.trim()) payload.slug = slug.trim().toLowerCase();
      if (website.trim()) payload.website = website.trim();
      if (adminFullName.trim()) payload.admin_full_name = adminFullName.trim();
      if (adminPassword) payload.admin_password = adminPassword;

      const res = await fetch(`${API_BASE_URL}/api/v1/institutions/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(formatApiError(data?.detail, "Unable to submit institution registration."));
        return;
      }
      setSuccessData(data);
    } catch {
      setError("Network error while submitting institution request.");
    } finally {
      setLoading(false);
    }
  };

  const inputCls =
    "w-full px-3 py-2 rounded-md bg-white border border-stone-300 text-sm text-stone-900 placeholder:text-stone-400 focus:outline-none focus:border-blue-900 focus:ring-1 focus:ring-blue-900";

  return (
    <div className="min-h-screen bg-[#F7F7F5] text-stone-900 py-10 px-4">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-stone-600 hover:text-stone-900"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to SmartAttend
          </Link>
          <span className="text-xs font-medium text-stone-500">Institutional Onboarding</span>
        </div>

        <div className="bg-white border border-stone-200 rounded-xl p-6 sm:p-8 shadow-sm space-y-6">
          <div className="space-y-1.5 border-b border-stone-200 pb-5">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-blue-900">
              Campus Registration
            </p>
            <h1 className="font-serif text-2xl sm:text-3xl font-medium text-stone-950">
              Register an institution workspace
            </h1>
            <p className="text-sm text-stone-600">
              Submit your college or university details. Once approved by a Platform Admin,
              your designated administrator can configure classes and invite faculty &amp; students.
            </p>
          </div>

          {successData ? (
            <div className="p-5 rounded-lg bg-emerald-50 border border-emerald-200 space-y-4">
              <div className="flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-700 shrink-0 mt-0.5" />
                <div>
                  <h2 className="text-base font-semibold text-emerald-950">
                    Registration Submitted
                  </h2>
                  <p className="text-sm text-emerald-900 mt-0.5">
                    {successData.message || "Your institution workspace is pending approval."}
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white p-4 rounded-md border border-emerald-200">
                <div>
                  <span className="text-stone-500 block">Institution</span>
                  <span className="font-semibold text-stone-900">
                    {successData.institution?.name || successData.name || name}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block">Slug</span>
                  <span className="font-mono text-blue-900">
                    {successData.institution?.slug || successData.slug || "—"}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block">Approval Status</span>
                  <span className="font-mono font-semibold text-amber-800">
                    {successData.institution?.status || successData.status || "PENDING"}
                  </span>
                </div>
                <div>
                  <span className="text-stone-500 block">Official Admin Email</span>
                  <span className="font-medium text-stone-900">{officialEmail}</span>
                </div>
              </div>
              <Link
                href="/login"
                className="inline-flex px-4 py-2 rounded-md bg-blue-900 hover:bg-blue-950 text-white text-xs font-medium"
              >
                Go to Sign In
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div className="flex items-start gap-2.5 p-3 rounded-lg bg-red-50 border border-red-200 text-red-900 text-xs">
                  <AlertCircle className="w-4 h-4 text-red-600 shrink-0 mt-0.5" />
                  <span>{error}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Institution Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Horizon Institute of Technology"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Workspace Slug <span className="text-stone-400">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="horizon-tech"
                    className={`${inputCls} font-mono`}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Institution Type *
                  </label>
                  <select
                    value={institutionType}
                    onChange={(e) => setInstitutionType(e.target.value)}
                    className={inputCls}
                  >
                    <option value="COLLEGE">College</option>
                    <option value="UNIVERSITY">University</option>
                    <option value="INSTITUTE">Autonomous Institute</option>
                    <option value="SCHOOL">Professional School</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Official Admin Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={officialEmail}
                    onChange={(e) => setOfficialEmail(e.target.value)}
                    placeholder="registrar@horizon.edu"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Contact Phone *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Contact Person *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="Dr. Ananya Mehta"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Website <span className="text-stone-400">(optional)</span>
                  </label>
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://horizon.edu"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Initial Admin Full Name
                  </label>
                  <input
                    type="text"
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="Defaults to contact person"
                    className={inputCls}
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-stone-700 mb-1">
                    Admin Password <span className="text-stone-400">(min 8 chars)</span>
                  </label>
                  <input
                    type="password"
                    minLength={8}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Leave blank if email already has an account"
                    className={inputCls}
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full py-2.5 rounded-md bg-blue-900 hover:bg-blue-950 disabled:opacity-60 text-white text-sm font-medium flex items-center justify-center gap-2 transition"
              >
                {loading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    Submitting Request...
                  </>
                ) : (
                  "Submit Institution Registration"
                )}
              </button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
