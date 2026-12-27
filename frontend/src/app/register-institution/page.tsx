"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowLeft, Building2, CheckCircle2 } from "lucide-react";
import { API_BASE_URL, formatApiError } from "@/config";
import {
  Alert,
  Button,
  Card,
  fieldInputClass,
  fieldSelectClass,
  PasswordInput,
} from "@/components/ui/Primitives";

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

  return (
    <div className="min-h-screen bg-[#F7F8FC] text-[#171B2C] py-10 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        <div className="flex items-center justify-between">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-[#64748B] hover:text-[#171B2C]"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            Back to SmartAttend
          </Link>
          <span className="text-xs font-medium text-[#737B90]">Campus Onboarding</span>
        </div>

        <Card className="p-6 sm:p-8 space-y-6">
          <div className="space-y-2 border-b border-[#E8EAF1] pb-5">
            <div className="w-10 h-10 rounded-xl bg-[#EEF2FF] text-[#4F46E5] flex items-center justify-center">
              <Building2 className="w-5 h-5" />
            </div>
            <h1 className="font-heading text-2xl sm:text-3xl font-semibold text-[#171B2C]">
              Register your institution
            </h1>
            <p className="text-sm text-[#737B90]">
              Submit your college or university details. Once approved by a Platform Admin,
              your workspace is provisioned with complete data isolation.
            </p>
          </div>

          {successData ? (
            <div className="space-y-5">
              <div className="p-5 rounded-xl bg-[#ECFDF5] border border-[#A7F3D0] space-y-3">
                <div className="flex items-start gap-3">
                  <CheckCircle2 className="w-5 h-5 text-[#16A37A] shrink-0 mt-0.5" />
                  <div>
                    <h2 className="text-sm font-semibold text-[#0F5D46]">
                      Registration Submitted
                    </h2>
                    <p className="text-xs text-[#0F5D46]/90 mt-1">
                      {successData.message || "Your institution workspace is pending approval."}
                    </p>
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs bg-white p-4 rounded-xl border border-[#A7F3D0]">
                  <div>
                    <span className="text-[#737B90] block">Institution</span>
                    <span className="font-semibold text-[#171B2C]">
                      {successData.name || name}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737B90] block">Workspace Slug</span>
                    <span className="font-mono text-[#4F46E5]">{successData.slug || "—"}</span>
                  </div>
                  <div>
                    <span className="text-[#737B90] block">Status</span>
                    <span className="font-mono font-semibold text-[#C28121]">
                      {successData.status || "PENDING"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[#737B90] block">Official Email</span>
                    <span className="font-medium text-[#171B2C]">{officialEmail}</span>
                  </div>
                </div>
              </div>
              <Link href="/login">
                <Button size="lg">Go to Sign In</Button>
              </Link>
            </div>
          ) : (
            <form onSubmit={handleSubmit} className="space-y-5">
              {error && <Alert tone="danger">{error}</Alert>}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2 space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Institution Name *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. Horizon Institute of Technology"
                    className={fieldInputClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Workspace Slug <span className="text-[#737B90] font-normal">(optional)</span>
                  </label>
                  <input
                    type="text"
                    value={slug}
                    onChange={(e) => setSlug(e.target.value)}
                    placeholder="horizon-tech"
                    className={`${fieldInputClass} font-mono`}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Institution Type *
                  </label>
                  <select
                    value={institutionType}
                    onChange={(e) => setInstitutionType(e.target.value)}
                    className={fieldSelectClass}
                  >
                    <option value="COLLEGE">College</option>
                    <option value="UNIVERSITY">University</option>
                    <option value="INSTITUTE">Autonomous Institute</option>
                    <option value="SCHOOL">Professional School</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Official Admin Email *
                  </label>
                  <input
                    type="email"
                    required
                    value={officialEmail}
                    onChange={(e) => setOfficialEmail(e.target.value)}
                    placeholder="registrar@horizon.edu"
                    className={fieldInputClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Contact Phone *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={5}
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+91 98765 43210"
                    className={fieldInputClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Contact Person *
                  </label>
                  <input
                    type="text"
                    required
                    minLength={2}
                    value={contactPerson}
                    onChange={(e) => setContactPerson(e.target.value)}
                    placeholder="Dr. Ananya Mehta"
                    className={fieldInputClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Website <span className="text-[#737B90] font-normal">(optional)</span>
                  </label>
                  <input
                    type="url"
                    value={website}
                    onChange={(e) => setWebsite(e.target.value)}
                    placeholder="https://horizon.edu"
                    className={fieldInputClass}
                  />
                </div>

                <div className="space-y-1.5">
                  <label className="block text-xs font-medium text-[#171B2C]">
                    Admin Full Name
                  </label>
                  <input
                    type="text"
                    value={adminFullName}
                    onChange={(e) => setAdminFullName(e.target.value)}
                    placeholder="Defaults to contact person"
                    className={fieldInputClass}
                  />
                </div>

                <div>
                  <PasswordInput
                    id="reg-admin-pwd"
                    label="Admin Password (min 8 chars)"
                    minLength={8}
                    value={adminPassword}
                    onChange={(e) => setAdminPassword(e.target.value)}
                    placeholder="Optional if email already exists"
                  />
                </div>
              </div>

              <Button type="submit" loading={loading} size="lg" className="w-full">
                {loading ? "Submitting Request..." : "Submit Institution Registration"}
              </Button>
            </form>
          )}
        </Card>
      </div>
    </div>
  );
}
