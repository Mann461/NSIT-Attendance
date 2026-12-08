"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { downloadSubjectAttendanceReport } from "@/config";

interface ClassOption {
  id: number;
  name: string;
  code: string;
}

interface SubjectOption {
  id: number;
  code: string;
  name: string;
}

interface SubjectReportExportBarProps {
  classes: ClassOption[];
  subjects: SubjectOption[];
  onError?: (msg: string) => void;
  onSuccess?: (msg: string) => void;
}

export default function SubjectReportExportBar({
  classes,
  subjects,
  onError,
  onSuccess,
}: SubjectReportExportBarProps) {
  const [selectedClassId, setSelectedClassId] = useState<string>("");
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>("");
  const [downloading, setDownloading] = useState<"excel" | "csv" | null>(null);

  useEffect(() => {
    if (!selectedClassId && classes.length > 0) {
      setSelectedClassId(String(classes[0].id));
    }
  }, [classes, selectedClassId]);

  useEffect(() => {
    if (!selectedSubjectId && subjects.length > 0) {
      setSelectedSubjectId(String(subjects[0].id));
    }
  }, [subjects, selectedSubjectId]);

  const handleExport = async (fmt: "excel" | "csv") => {
    setDownloading(fmt);
    try {
      const subObj = subjects.find((s) => String(s.id) === selectedSubjectId);
      const res = await downloadSubjectAttendanceReport(
        fmt,
        selectedClassId || null,
        selectedSubjectId || null,
        subObj?.code
      );
      if (!res.ok) {
        onError?.(res.error || "Export failed.");
      } else {
        onSuccess?.(
          `Downloaded ${fmt === "excel" ? "Excel (.xlsx)" : "CSV"} sheet for ${
            subObj ? `${subObj.code} · ${subObj.name}` : "selected subject"
          }.`
        );
      }
    } finally {
      setDownloading(null);
    }
  };

  return (
    <div className="bg-white border border-stone-200 rounded-xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-stone-900">
          <FileSpreadsheet className="w-4 h-4 text-emerald-700" />
          Subject-Wise Attendance Sheet Export
        </div>
        <p className="text-xs text-stone-500">
          Select a class cohort and subject to download the full lecture-by-lecture matrix as Excel (.xlsx) or CSV.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <div>
          <label className="block text-[11px] font-medium text-stone-600 mb-1">Class</label>
          <select
            aria-label="Export class"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className="px-2.5 py-1.5 rounded-md bg-white border border-stone-300 text-xs text-stone-800 min-w-[140px]"
          >
            {classes.length === 0 ? (
              <option value="">Default class</option>
            ) : (
              classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.code})
                </option>
              ))
            )}
          </select>
        </div>

        <div>
          <label className="block text-[11px] font-medium text-stone-600 mb-1">Subject</label>
          <select
            aria-label="Export subject"
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className="px-2.5 py-1.5 rounded-md bg-white border border-stone-300 text-xs text-stone-800 min-w-[190px]"
          >
            {subjects.length === 0 ? (
              <option value="">Default subject</option>
            ) : (
              subjects.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.code} · {s.name}
                </option>
              ))
            )}
          </select>
        </div>

        <button
          type="button"
          disabled={downloading !== null}
          onClick={() => handleExport("excel")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-xs font-medium text-white"
        >
          <Download className="w-3.5 h-3.5" />
          {downloading === "excel" ? "Exporting..." : "Download Excel (.xlsx)"}
        </button>

        <button
          type="button"
          disabled={downloading !== null}
          onClick={() => handleExport("csv")}
          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-white hover:bg-stone-50 border border-stone-300 disabled:opacity-50 text-xs font-medium text-stone-700"
        >
          <Download className="w-3.5 h-3.5" />
          {downloading === "csv" ? "Exporting..." : "Download CSV"}
        </button>
      </div>
    </div>
  );
}
