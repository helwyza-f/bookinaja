"use client";

// Tombol export laporan (PDF & Excel) - satu komponen untuk SEMUA laporan web,
// mirror tombol export mobile. Format dokumen seragam (lib/report-export
// exportSections*): nama bisnis, "Laporan <section>", periode, waktu ekspor,
// lalu tabel berjudul. Nama bisnis diisi otomatis dari sesi admin.

import { useState } from "react";
import { FileText, Loader2, Sheet as SheetIcon } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { exportSectionsPdf, exportSectionsXlsx, type ReportDoc } from "@/lib/report-export";

export function ReportExportButtons({
  buildDoc,
  disabled,
  tone = "light",
}: {
  buildDoc: () => ReportDoc | Promise<ReportDoc>;
  disabled?: boolean;
  /** "dark" = di atas hero biru (tombol transparan putih). */
  tone?: "light" | "dark";
}) {
  const { tenantName } = useAdminSession();
  const [busy, setBusy] = useState<"pdf" | "xlsx" | null>(null);

  const run = async (format: "pdf" | "xlsx") => {
    setBusy(format);
    try {
      const doc = await buildDoc();
      if (!doc.tables.some((t) => t.rows.length > 0)) {
        toast.info("Belum ada data untuk diexport");
        return;
      }
      const full = { ...doc, businessName: doc.businessName || tenantName };
      if (format === "pdf") exportSectionsPdf(full);
      else exportSectionsXlsx(full);
    } catch {
      toast.error("Gagal mengekspor laporan");
    } finally {
      setBusy(null);
    }
  };

  const cls =
    tone === "dark"
      ? "h-8 gap-1.5 rounded-lg border-white/25 bg-white/15 text-xs text-white hover:bg-white/25 hover:text-white"
      : "h-8 gap-1.5 rounded-lg text-xs";

  return (
    <div className="flex shrink-0 items-center gap-1.5">
      <Button type="button" variant="outline" size="sm" disabled={disabled || !!busy} onClick={() => void run("pdf")} className={cls}>
        {busy === "pdf" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <FileText className="h-3.5 w-3.5" />} PDF
      </Button>
      <Button type="button" variant="outline" size="sm" disabled={disabled || !!busy} onClick={() => void run("xlsx")} className={cls}>
        {busy === "xlsx" ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <SheetIcon className="h-3.5 w-3.5" />} Excel
      </Button>
    </div>
  );
}
