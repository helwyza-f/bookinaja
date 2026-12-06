// Export laporan sisi-klien - mirror report_section_export.dart mobile:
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
  // Label periode data, mis. "1 Okt 2026 – 31 Okt 2026" (tampil di PDF & Excel).
  periodLabel?: string;
};

// Waktu ekspor, mis. "02 Nov 2026 21.45".
const exportedAt = () =>
  new Date().toLocaleString("id-ID", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });

// Baris identitas di atas tabel Excel (judul, periode, waktu ekspor) + baris kosong.
const xlsxInfoRows = (title: string, periodLabel: string | undefined, businessName?: string) => [
  [`${businessName?.trim() ? `${businessName.trim()} - ` : ""}${title}`],
  [`Periode: ${periodLabel || "Semua periode"}`],
  [`Diekspor: ${exportedAt()}`],
  [],
];

const formatIDR = (value: unknown) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

// Font standar jsPDF (Helvetica) hanya mendukung Latin-1 - karakter seperti
// en/em-dash, tanda minus matematis (−), bullet, kutip pintar & elipsis muncul
// sebagai kotak "tofu" di PDF. Petakan ke ASCII sebelum ditulis.
const pdfSafe = (s: unknown): string =>
  String(s ?? "")
    .replace(/[‒–-―−]/g, "-")
    .replace(/[‘’‛′]/g, "'")
    .replace(/[“”″]/g, '"')
    .replace(/…/g, "...")
    .replace(/[•●]/g, "-")
    .replace(/ /g, " ");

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

/** Unduh CSV - dipertahankan apa adanya (kolom mentah, tanpa format). */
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

/** Unduh Excel (.xlsx) - uang sebagai angka mentah, tanggal diformat ringkas. */
export function exportReportXlsx(
  rows: Record<string, unknown>[],
  meta: ReportExportMeta,
) {
  const money = new Set(meta.moneyColumns || []);
  const dates = new Set(meta.dateColumns || []);
  const aoa: (string | number)[][] = [
    ...xlsxInfoRows(meta.title, meta.periodLabel),
    meta.columns.map(headerLabel),
  ];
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
  doc.text(pdfSafe(meta.title), 40, 40);
  doc.setFontSize(9);
  doc.setTextColor(138, 147, 168);
  doc.text(
    pdfSafe(`Periode: ${meta.periodLabel || "Semua periode"} · ${rows.length} baris · diekspor ${exportedAt()}`),
    40,
    56,
  );

  autoTable(doc, {
    startY: 72,
    head: [meta.columns.map((c) => pdfSafe(headerLabel(c)))],
    body: rows.map((row) =>
      meta.columns.map((col) => {
        const raw = row[col];
        if (money.has(col)) return pdfSafe(formatIDR(raw));
        if (dates.has(col)) return pdfSafe(formatDate(raw));
        return pdfSafe(raw);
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

// ====================== EXPORT MULTI-TABEL (mirror ReportExportDoc mobile) ======================
// Satu dokumen berisi beberapa tabel berjudul (mis. Laporan Penjualan: Ringkasan +
// Rincian Omzet + Pemakaian Promo + …). PDF menumpuk tabel; XLSX satu sheet/tabel.

export type ReportDocColumn = { label: string; numeric?: boolean; money?: boolean };
export type ReportDocTable = { title: string; columns: ReportDocColumn[]; rows: (string | number | null)[][] };
export type ReportDoc = {
  businessName?: string;
  sectionLabel: string; // mis. "Penjualan" → judul "Laporan Penjualan"
  periodLabel: string;
  filenameBase?: string; // diabaikan - nama file seragam dari section + periode + tanggal
  tables: ReportDocTable[];
};

// Nama file seragam (paritas mobile): laporan-<section>-<periode>-<YYYY-MM-DD>.
const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");
const sectionFileBase = (d: ReportDoc) => {
  const t = new Date();
  const stamp = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  return `laporan-${slug(d.sectionLabel)}-${slug(d.periodLabel)}-${stamp}`;
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
const ymd = (v: string) => {
  const d = new Date(`${v}T00:00:00`);
  return Number.isNaN(d.getTime()) ? null : d;
};

/**
 * Label periode export - format sama dgn ReportRange.exportLabel mobile:
 * "2 Nov 2026", "1–7 Nov 2026", "28 Okt – 2 Nov 2026", "30 Des 2025 – 2 Jan 2026".
 * from/to = YYYY-MM-DD; kosong → "Semua periode".
 */
export function reportPeriodLabel(from?: string, to?: string): string {
  const f = from ? ymd(from) : null;
  const t = to ? ymd(to) : null;
  const one = (d: Date) => `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
  if (f && t) {
    if (f.getTime() === t.getTime()) return one(f);
    if (f.getFullYear() === t.getFullYear() && f.getMonth() === t.getMonth())
      return `${f.getDate()}–${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()}`;
    if (f.getFullYear() === t.getFullYear())
      return `${f.getDate()} ${MONTHS[f.getMonth()]} – ${t.getDate()} ${MONTHS[t.getMonth()]} ${t.getFullYear()}`;
    return `${one(f)} – ${one(t)}`;
  }
  if (f) return `Sejak ${one(f)}`;
  if (t) return `Sampai ${one(t)}`;
  return "Semua periode";
}

/** Label posisi saat ini (laporan tanpa rentang, mis. Piutang): "Per 2 Nov 2026". */
export function reportAsOfLabel(): string {
  const d = new Date();
  return `Per ${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

/** Sel tanggal export - format sama dgn mobile: "2026-11-02 14:42". */
export function reportDateCell(v: unknown): string {
  const d = new Date(String(v ?? ""));
  if (!v || Number.isNaN(d.getTime())) return "";
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())} ${two(d.getHours())}:${two(d.getMinutes())}`;
}

/** Label status bayar export - sama dgn pill mobile (Lunas / DP / Belum bayar). */
export function reportPayLabel(v: unknown): string {
  const s = String(v ?? "").trim().toLowerCase();
  if (["settled", "paid", "lunas", "completed"].includes(s)) return "Lunas";
  if (["partial", "dp", "sebagian"].includes(s)) return "DP";
  if (!s || s === "-") return "-";
  if (["unpaid", "pending", "belum bayar", "menunggu"].includes(s)) return "Belum bayar";
  return String(v);
}

const fmtMoney = (v: unknown) => {
  const n = Math.round(Number(v || 0));
  const num = new Intl.NumberFormat("id-ID").format(Math.abs(n));
  return n < 0 ? `-Rp ${num}` : `Rp ${num}`; // ASCII '-' (bukan U+2212) agar tak tofu
};
const cellText = (v: unknown, col: ReportDocColumn) => (v == null ? "" : col.money ? fmtMoney(v) : pdfSafe(v));

export function exportSectionsPdf(docData: ReportDoc) {
  const doc = new jsPDF({ orientation: "portrait", unit: "pt", format: "a4" });
  const pageW = doc.internal.pageSize.getWidth();
  const pageH = doc.internal.pageSize.getHeight();
  const M = 40; // margin kiri/kanan

  // --- Header dokumen ---
  let y = 44;
  if (docData.businessName?.trim()) {
    doc.setFont("helvetica", "bold");
    doc.setFontSize(9);
    doc.setTextColor(138, 147, 168);
    doc.text(pdfSafe(docData.businessName.trim().toUpperCase()), M, y);
    y += 17;
  }
  doc.setFont("helvetica", "bold");
  doc.setFontSize(19);
  doc.setTextColor(13, 21, 38);
  doc.text(pdfSafe(`Laporan ${docData.sectionLabel}`), M, y);
  y += 15;
  doc.setFont("helvetica", "normal");
  doc.setFontSize(10);
  doc.setTextColor(47, 107, 255);
  doc.text(pdfSafe(`Periode: ${docData.periodLabel}`), M, y);
  y += 12;
  doc.setFontSize(8.5);
  doc.setTextColor(138, 147, 168);
  doc.text(pdfSafe(`Diekspor ${exportedAt()}`), M, y);
  y += 12;
  // Garis pemisah tipis di bawah header.
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(1);
  doc.line(M, y, pageW - M, y);
  y += 20;

  for (const t of docData.tables) {
    if (!t.rows.length) continue;
    // Jaga agar judul tabel tak terdampar di dasar halaman tanpa isinya.
    if (y > pageH - 90) {
      doc.addPage();
      y = 48;
    }
    doc.setFont("helvetica", "bold");
    doc.setFontSize(12);
    doc.setTextColor(13, 21, 38);
    doc.text(pdfSafe(t.title), M, y + 12);
    autoTable(doc, {
      startY: y + 20,
      head: [t.columns.map((c) => pdfSafe(c.label))],
      body: t.rows.map((row) => t.columns.map((c, i) => cellText(row[i], c))),
      styles: { fontSize: 8.5, cellPadding: 5, textColor: [13, 21, 38], lineColor: [237, 240, 245], lineWidth: 0.5 },
      headStyles: { fillColor: [47, 107, 255], textColor: [255, 255, 255], fontStyle: "bold", fontSize: 8.5 },
      alternateRowStyles: { fillColor: [248, 250, 252] },
      columnStyles: Object.fromEntries(
        t.columns.map((c, i) => [i, c.numeric || c.money ? { halign: "right" as const } : null]).filter(([, v]) => v),
      ),
      margin: { left: M, right: M },
    });
    y = ((doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable?.finalY ?? y) + 24;
  }

  // --- Footer tiap halaman: tanggal ekspor (kiri) + "Halaman n/N" (kanan). ---
  const exported = pdfSafe(`Diekspor ${exportedAt()}`);
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal");
    doc.setFontSize(8);
    doc.setTextColor(148, 157, 178);
    doc.text(exported, M, pageH - 22);
    doc.text(`Halaman ${i}/${pages}`, pageW - M, pageH - 22, { align: "right" });
  }

  doc.save(`${sectionFileBase(docData)}.pdf`);
}

export function exportSectionsXlsx(docData: ReportDoc) {
  const book = utils.book_new();
  const used = new Set<string>();
  for (const t of docData.tables) {
    const aoa: (string | number)[][] = [
      ...xlsxInfoRows(`Laporan ${docData.sectionLabel} · ${t.title}`, docData.periodLabel, docData.businessName),
      t.columns.map((c) => c.label),
    ];
    for (const row of t.rows) {
      aoa.push(
        t.columns.map((c, i) => {
          const raw = row[i];
          // Uang/angka → mentah (bisa di-SUM); sisanya teks.
          if (c.money || c.numeric) {
            const n = Number(raw);
            if (Number.isFinite(n) && raw !== "" && raw != null) return n;
          }
          return String(raw ?? "");
        }),
      );
    }
    let name = sheetName(t.title);
    let n = 2;
    while (used.has(name.toLowerCase())) name = sheetName(`${t.title} ${n++}`);
    used.add(name.toLowerCase());
    utils.book_append_sheet(book, utils.aoa_to_sheet(aoa), name);
  }
  writeFile(book, `${sectionFileBase(docData)}.xlsx`, { compression: true });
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
