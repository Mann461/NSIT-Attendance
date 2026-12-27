"use client";

import { useEffect, useState } from "react";
import { Download, FileSpreadsheet } from "lucide-react";
import { downloadSubjectAttendanceReport } from "@/config";
import { Button, Card, fieldSelectClass } from "@/components/ui/Primitives";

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
    <Card className="p-4 sm:p-5 flex flex-col lg:flex-row lg:items-end justify-between gap-4">
      <div className="space-y-1">
        <div className="flex items-center gap-2 text-sm font-semibold text-[#171B2C]">
          <div className="w-7 h-7 rounded-lg bg-[#ECFDF5] text-[#16A37A] flex items-center justify-center">
            <FileSpreadsheet className="w-4 h-4" />
          </div>
          Subject-Wise Attendance Export
        </div>
        <p className="text-xs text-[#737B90]">
          Download the full lecture-by-lecture matrix as Excel (.xlsx) or sanitized CSV.
        </p>
      </div>

      <div className="flex flex-wrap items-end gap-2.5">
        <div className="min-w-[150px]">
          <label className="block text-[11px] font-medium text-[#737B90] mb-1">Class</label>
          <select
            aria-label="Export class"
            value={selectedClassId}
            onChange={(e) => setSelectedClassId(e.target.value)}
            className={`${fieldSelectClass} !py-2 !text-xs`}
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

        <div className="min-w-[200px]">
          <label className="block text-[11px] font-medium text-[#737B90] mb-1">Subject</label>
          <select
            aria-label="Export subject"
            value={selectedSubjectId}
            onChange={(e) => setSelectedSubjectId(e.target.value)}
            className={`${fieldSelectClass} !py-2 !text-xs`}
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

        <Button
          variant="success"
          size="sm"
          loading={downloading === "excel"}
          disabled={downloading !== null}
          onClick={() => handleExport("excel")}
        >
          <Download className="w-3.5 h-3.5" />
          Excel (.xlsx)
        </Button>

        <Button
          variant="outline"
          size="sm"
          loading={downloading === "csv"}
          disabled={downloading !== null}
          onClick={() => handleExport("csv")}
        >
          <Download className="w-3.5 h-3.5" />
          CSV
        </Button>
      </div>
    </Card>
  );
}
