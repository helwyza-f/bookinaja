// Export laporan sisi-klien — mirror report_section_export.dart mobile:
// CSV (sudah ada sebelumnya), Excel (.xlsx via SheetJS), & PDF (jspdf +
// autotable). Kolom uang ditulis sebagai angka mentah di XLSX (agar bisa
// dihitung) tapi diformat "Rp x.xxx" di PDF; kolom tanggal diformat ringkas.
import { utils, writeFile } from "xlsx";
import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";

export type ReportExportMeta = {
  // Judul manusiawi untuk header PDF & nama sheet.
  title: string;
  // Nama file tanpa ekstensi, mis. "bookinaja-pendapatan".
  filenameBase: string;
  columns: string[];
  moneyColumns?: string[];
  dateColumns?: string[];
};

const formatIDR = (value: unknown) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const formatDate = (value: unknown) => {
  const raw = String(value ?? "").trim();
  if (!raw || raw === "-") return "-";
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return raw;
  return parsed.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

// Judul kolom "Title Case" dari slug (status_bayar → "Status Bayar").
const headerLabel = (col: string) =>
  col
    .replace(/_/g, " ")
    .replace(/\b\w/g, (c) => c.toUpperCase());

// Nama file tanpa ekstensi dari base; ditambah ekstensi oleh pemanggil.
const fileBase = (base: string) => base.replace(/\.(csv|xlsx|pdf)$/i, "");

/** Unduh CSV — dipertahankan apa adanya (kolom mentah, tanpa format). */
export function exportReportCsv(
  rows: Record<string, unknown>[],
  meta: ReportExportMeta,
) {
  const csv = [
    meta.columns.join(","),
    ...rows.map((row) =>
      meta.columns
        .map((col) => `"${String(row[col] ?? "").replaceAll('"', '""')}"`)
        .join(","),
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  triggerDownload(blob, `${fileBase(meta.filenameBase)}.csv`);
}

/** Unduh Excel (.xlsx) — uang sebagai angka mentah, tanggal diformat ringkas. */
export function exportReportXlsx(
  rows: Record<string, unknown>[],
  meta: ReportExportMeta,
) {
  const money = new Set(meta.moneyColumns || []);
  const dates = new Set(meta.dateColumns || []);
  const aoa: (string | number)[][] = [meta.columns.map(headerLabel)];
  for (const row of rows) {
    aoa.push(
      meta.columns.map((col) => {
        const raw = row[col];
        if (money.has(col)) return Number(raw || 0);
        if (dates.has(col)) return formatDate(raw);
        return String(raw ?? "");
      }),
    );
  }
  const sheet = utils.aoa_to_sheet(aoa);
  const book = utils.book_new();
  utils.book_append_sheet(book, sheet, sheetName(meta.title));
  // writeFile memicu unduhan di browser.
  writeFile(book, `${fileBase(meta.filenameBase)}.xlsx`, { compression: true });
}

/** Unduh PDF berisi header judul + tabel (uang & tanggal diformat). */
export function exportReportPdf(
  rows: Record<string, unknown>[],
  meta: ReportExportMeta,
) {
  const money = new Set(meta.moneyColumns || []);
  const dates = new Set(meta.dateColumns || []);
  const doc = new jsPDF({ orientation: "landscape", unit: "pt", format: "a4" });

  doc.setFontSize(14);
  doc.setTextColor(13, 21, 38);
  doc.text(meta.title, 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(138, 147, 168);
  doc.text(
    `${rows.length} baris · diekspor ${formatDate(new Date().toISOString())}`,
    40,
    56,
  );

  autoTable(doc, {
    startY: 72,
    head: [meta.columns.map(headerLabel)],
    body: rows.map((row) =>
      meta.columns.map((col) => {
        const raw = row[col];
        if (money.has(col)) return formatIDR(raw);
        if (dates.has(col)) return formatDate(raw);
        return String(raw ?? "");
      }),
    ),
    styles: { fontSize: 8, cellPadding: 4, textColor: [13, 21, 38] },
    headStyles: { fillColor: [47, 107, 255], textColor: [255, 255, 255], fontStyle: "bold" },
    alternateRowStyles: { fillColor: [243, 245, 249] },
    columnStyles: Object.fromEntries(
      meta.columns
        .map((col, i) => [i, money.has(col) ? { halign: "right" as const } : null])
        .filter(([, v]) => v),
    ),
    margin: { left: 40, right: 40 },
  });

  doc.save(`${fileBase(meta.filenameBase)}.pdf`);
}

// Nama sheet XLSX valid (≤31 char, tanpa karakter terlarang).
function sheetName(title: string) {
  const clean = title.replace(/[\\/?*[\]:]/g, " ").trim().slice(0, 31);
  return clean || "Sheet";
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}
