"use client";

// Rekap Kas & Shift — riwayat sesi kas per bulan, dikelompokkan per tanggal.
// Mirror `rekap_kas_screen.dart` mobile. GET /admin/cash/sessions?month=YYYY-MM.
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, ChevronLeft, ChevronRight, Loader2, Wallet } from "lucide-react";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { reportDateCell, reportPeriodLabel, type ReportDoc } from "@/lib/report-export";
import { ReportExportButtons } from "../report-export-buttons";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

const MONTHS = [
  "",
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
];
const MONTHS_SHORT = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

type SessionRow = {
  id: string;
  opening_float: number;
  expected_amount: number;
  expected_live: number;
  counted_amount?: number | null;
  variance?: number | null;
  status: "open" | "closed";
  opened_at?: string | null;
  closed_at?: string | null;
  opened_by_name: string;
  closed_by_name: string;
  sales: number;
  cash_in: number;
  cash_out: number;
  txn_count: number;
};

const isOpen = (r: SessionRow) => r.status === "open";
const amountOf = (r: SessionRow) => (isOpen(r) ? r.expected_live : r.expected_amount || r.expected_live);
const kasirOf = (r: SessionRow) => r.opened_by_name || r.closed_by_name || "";
const sessionLabel = (r: SessionRow) => {
  const d = r.opened_at ? new Date(r.opened_at) : null;
  if (!d) return "Sesi";
  const h = d.getHours();
  if (h < 11) return "Pagi";
  if (h < 15) return "Siang";
  if (h < 18) return "Sore";
  return "Malam";
};
const SESSION_EMOJI: Record<string, string> = { Pagi: "🌅", Siang: "☀️", Sore: "🌤️", Malam: "🌙" };
const sessionEmoji = (r: SessionRow) => SESSION_EMOJI[sessionLabel(r)] || "🌙";
const clock = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

export default function CashSessionsPage() {
  const now = new Date();
  const [month, setMonth] = useState(new Date(now.getFullYear(), now.getMonth(), 1));
  const [rows, setRows] = useState<SessionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const monthQuery = `${month.getFullYear()}-${String(month.getMonth() + 1).padStart(2, "0")}`;
  const canGoNext = month < new Date(now.getFullYear(), now.getMonth(), 1);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.get(`/admin/cash/sessions?month=${monthQuery}`);
      setRows(Array.isArray(res.data?.items) ? res.data.items : []);
    } catch {
      setError("Gagal memuat rekap kas");
    } finally {
      setLoading(false);
    }
  }, [monthQuery]);

  useEffect(() => {
    void load();
  }, [load]);

  const grouped = useMemo(() => {
    const groups: { key: string; label: string; rows: SessionRow[] }[] = [];
    for (const r of rows) {
      const d = r.opened_at ? new Date(r.opened_at) : null;
      const key = d ? `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}` : "-";
      let g = groups.find((x) => x.key === key);
      if (!g) {
        const today = new Date();
        const isToday =
          d && d.getFullYear() === today.getFullYear() && d.getMonth() === today.getMonth() && d.getDate() === today.getDate();
        const label = d ? `${isToday ? "Hari ini · " : ""}${d.getDate()} ${MONTHS_SHORT[d.getMonth() + 1]}` : "-";
        g = { key, label, rows: [] };
        groups.push(g);
      }
      g.rows.push(r);
    }
    return groups;
  }, [rows]);

  const closedCount = rows.filter((r) => !isOpen(r)).length;
  const varianceSum = rows.reduce((s, r) => s + (r.variance || 0), 0);

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      <Link
        href="/admin/reports"
        className="-ml-1 inline-flex items-center gap-2 rounded-xl px-2 py-1.5 text-sm font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-white/5"
      >
        <ArrowLeft className="h-4 w-4" />
        Laporan
      </Link>
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-white">Rekap Kas &amp; Shift</h1>
            <p className="mt-1 text-xs leading-5 text-white/70">
              Riwayat sesi kas — modal awal, penjualan, kas masuk/keluar, dan selisih tutup buku.
            </p>
          </div>
          <ReportExportButtons tone="dark" disabled={rows.length === 0} buildDoc={() => cashSessionsDoc(month, rows)} />
        </div>
      </div>

      {/* Bar bulan */}
      <div className="flex items-center gap-2">
        <div className="flex flex-1 items-center gap-2 rounded-full border border-slate-200 bg-white px-3.5 py-2 text-sm font-semibold text-slate-700 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-200">
          {MONTHS[month.getMonth() + 1]} {month.getFullYear()}
        </div>
        <button
          type="button"
          onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() - 1, 1))}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button
          type="button"
          disabled={!canGoNext}
          onClick={() => setMonth((m) => new Date(m.getFullYear(), m.getMonth() + 1, 1))}
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-600 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      {loading ? (
        <div className="flex justify-center py-16">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </div>
      ) : error ? (
        <div className="rounded-2xl border border-dashed border-rose-200 p-10 text-center text-sm text-rose-500 dark:border-rose-500/30">
          {error}
        </div>
      ) : rows.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
          <Wallet className="mx-auto mb-2 h-6 w-6 text-slate-300 dark:text-slate-600" />
          Belum ada sesi kas di {MONTHS[month.getMonth() + 1]} {month.getFullYear()}.
        </div>
      ) : (
        <div className="space-y-5">
          {grouped.map((g) => (
            <div key={g.key} className="space-y-2">
              <div className="flex items-center justify-between px-1 text-xs">
                <span className="font-bold text-slate-600 dark:text-slate-300">{g.label}</span>
                <span className="text-slate-400">{g.rows.length === 1 ? "1 sesi" : `${g.rows.length} sesi`}</span>
              </div>
              <div className="divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
                {g.rows.map((r) => {
                  const variance = r.variance || 0;
                  const open = isOpen(r);
                  const status = open
                    ? { text: "Berjalan", cls: "bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300" }
                    : variance === 0
                      ? { text: "Cocok", cls: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300" }
                      : {
                          text: `${variance < 0 ? "-" : ""}${formatIDR(Math.abs(variance))}`,
                          cls: "bg-rose-50 text-rose-600 dark:bg-rose-500/10 dark:text-rose-300",
                        };
                  return (
                    <Link
                      key={r.id}
                      href={`/admin/reports/cash-sessions/${r.id}`}
                      className="flex items-center gap-3 px-4 py-3 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                    >
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-slate-100 text-base dark:bg-white/5">
                        {sessionEmoji(r)}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {sessionLabel(r)}
                          {kasirOf(r) ? ` · ${kasirOf(r)}` : ""}
                        </div>
                        <div className="text-xs text-slate-400">
                          {clock(r.opened_at)} – {open ? "berjalan" : clock(r.closed_at)} · {r.txn_count} nota
                        </div>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-1">
                        <span className="text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                          {formatIDR(amountOf(r))}
                        </span>
                        <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-bold", status.cls)}>
                          {status.text}
                        </span>
                      </div>
                    </Link>
                  );
                })}
              </div>
            </div>
          ))}

          <div className="space-y-1.5 rounded-2xl border border-slate-200 bg-white p-4 text-sm dark:border-white/10 dark:bg-[#0f0f17]">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Bulan ini</div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Sesi tutup buku</span>
              <span className="font-bold text-slate-900 dark:text-white">{closedCount} sesi</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="text-slate-500 dark:text-slate-400">Selisih terakumulasi</span>
              <span
                className={cn(
                  "font-bold",
                  varianceSum === 0 ? "text-slate-900 dark:text-white" : "text-rose-600 dark:text-rose-300",
                )}
              >
                {varianceSum < 0 ? "-" : ""}
                {formatIDR(Math.abs(varianceSum))}
              </span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

// Dokumen export Rekap Kas — sama persis dgn mobile (cashSessionsDoc di
// report_section_export.dart): satu baris per sesi pada bulan terpilih.
function cashSessionsDoc(month: Date, rows: SessionRow[]): ReportDoc {
  const iso = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const now = new Date();
  let last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  if (last > now) last = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const money = { numeric: true, money: true };
  return {
    sectionLabel: "Rekap Kas & Shift",
    periodLabel: reportPeriodLabel(iso(month), iso(last)),
    tables: [
      {
        title: "Sesi Kas",
        columns: [
          { label: "Dibuka" }, { label: "Ditutup" }, { label: "Kasir" }, { label: "Status" },
          { label: "Transaksi", numeric: true },
          { label: "Modal awal", ...money }, { label: "Penjualan tunai", ...money },
          { label: "Kas masuk", ...money }, { label: "Kas keluar", ...money },
          { label: "Kas seharusnya", ...money }, { label: "Kas dihitung", ...money }, { label: "Selisih", ...money },
        ],
        rows: rows.map((r) => [
          reportDateCell(r.opened_at), reportDateCell(r.closed_at), kasirOf(r), isOpen(r) ? "Berjalan" : "Ditutup",
          r.txn_count, r.opening_float, r.sales, r.cash_in, r.cash_out, amountOf(r),
          r.counted_amount ?? null, r.variance ?? null,
        ]),
      },
    ],
  };
}
