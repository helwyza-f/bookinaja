"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  CalendarCheck,
  CalendarX,
  ChevronRight,
  Receipt,
  ShoppingCart,
  Trash2,
  Users,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import {
  reportDateCell,
  reportPayLabel,
  reportPeriodLabel,
  type ReportDoc,
} from "@/lib/report-export";
import { ReportExportButtons } from "./report-export-buttons";
import { prevRange, useReportPeriod } from "@/lib/report-period";
import { deltaPct, ReportCard, ReportHeader, ReportHero, ReportPage, ReportSection } from "./report-shell";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";
import { ReportChannelFilter, useReportChannel } from "@/components/reports/report-channel";

export type ReportKind =
  | "revenue"
  | "expenses"
  | "transactions"
  | "customers"
  | "cancellations"
  | "deleted";

type ReportConfig = {
  title: string;
  description: string;
  filename: string;
  columns: string[];
  moneyColumns?: string[];
  dateColumns?: string[];
};

type ReportFilters = {
  search: string;
  from: string;
  to: string;
  status: string;
  method: string;
  kasir: string; // nama kasir/staf ("all" = semua) — Pendapatan & Transaksi
  source: string;
  discount: string; // all | promo | any — filter transaksi berdiskon
  promo: string; // kode promo (legacy) — dipakai hanya bila promoId kosong
  promoId: string; // id promo (kunci stabil, tahan rename) — utamakan ini
  promoLabel: string; // nama promo utk ditampilkan di chip (id tak ramah dibaca)
  page: number;
  pageSize: number;
};

type ReportFetchResult = {
  rows: Record<string, unknown>[];
  summary?: Record<string, number>;
  total?: number;
};

const configs: Record<ReportKind, ReportConfig> = {
  revenue: {
    title: "Laporan pendapatan",
    description: "Booking dan POS dengan total bayar, sisa tagihan, dan status pembayaran.",
    filename: "bookinaja-pendapatan.csv",
    columns: ["jenis", "nomor", "pelanggan", "status", "total", "dibayar", "sisa", "tanggal"],
    moneyColumns: ["total", "dibayar", "sisa"],
    dateColumns: ["tanggal"],
  },
  expenses: {
    title: "Laporan pengeluaran",
    description: "Catatan biaya operasional berdasarkan kategori, supplier, tanggal, dan jumlah.",
    filename: "bookinaja-pengeluaran.csv",
    columns: ["tanggal", "judul", "kategori", "supplier", "jumlah"],
    moneyColumns: ["jumlah"],
    dateColumns: ["tanggal"],
  },
  transactions: {
    title: "Semua transaksi",
    description: "Gabungan booking dan penjualan langsung untuk memantau arus transaksi harian.",
    filename: "bookinaja-semua-transaksi.csv",
    columns: ["jenis", "nomor", "pelanggan", "kasir", "item", "status_booking", "status_bayar", "total", "dibayar", "sisa", "tanggal"],
    moneyColumns: ["total", "dibayar", "sisa"],
    dateColumns: ["tanggal"],
  },
  customers: {
    title: "Laporan pelanggan",
    description: "Daftar pelanggan, kontak, total kunjungan, belanja, dan aktivitas terakhir.",
    filename: "bookinaja-pelanggan.csv",
    columns: ["nama", "telepon", "email", "kunjungan", "belanja", "terakhir"],
    moneyColumns: ["belanja"],
    dateColumns: ["terakhir"],
  },
  cancellations: {
    title: "Pembatalan & refund",
    description: "Nota yang dibatalkan, no-show, atau perlu refund dalam periode ini.",
    filename: "bookinaja-pembatalan.csv",
    columns: ["jenis", "nomor", "pelanggan", "jenis_batal", "status", "total", "dibayar", "tanggal"],
    moneyColumns: ["total", "dibayar"],
    dateColumns: ["tanggal"],
  },
  deleted: {
    title: "Transaksi dihapus",
    description: "Audit nota yang dihapus (soft-delete) — booking & penjualan langsung.",
    filename: "bookinaja-transaksi-dihapus.csv",
    columns: ["jenis", "nomor", "pelanggan", "status", "total", "dibayar", "tanggal"],
    moneyColumns: ["total", "dibayar"],
    dateColumns: ["tanggal"],
  },
};

const formatIDR = (value?: number) => `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const statusLabels: Record<string, string> = {
  pending: "Menunggu",
  settled: "Selesai",
  paid: "Dibayar",
  partial: "Sebagian",
  failed: "Gagal",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
  completed: "Selesai",
  processed: "Diproses",
  received: "Diterima",
  ignored: "Diabaikan",
  denied: "Ditolak",
  challenge: "Perlu dicek",
  accept: "Aman",
};

function labelFromMap(value: unknown, map: Record<string, string>) {
  const key = String(value || "").trim().toLowerCase();
  if (!key || key === "-") return "-";
  return map[key] || String(value);
}

const formatDateTime = (value?: string) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return parsed.toLocaleString("id-ID", {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export function ReportDetailClient({
  kind,
  initial,
}: {
  kind: ReportKind;
  /** Filter awal dari URL (mis. drill dari "Pemakaian promo"). */
  initial?: { promo?: string; promoId?: string; promoLabel?: string; from?: string; to?: string };
}) {
  const config = configs[kind];
  // Periode bersama semua laporan (mirror ReportsController mobile); from/to
  // dari URL drill-down menang atas periode tersimpan.
  const period = useReportPeriod({ from: initial?.from, to: initial?.to });
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<ReportFilters>({
    search: "",
    from: period.range.from,
    to: period.range.to,
    promo: initial?.promo || "",
    promoId: initial?.promoId || "",
    promoLabel: initial?.promoLabel || "",
    status: "all",
    method: "all",
    kasir: "all",
    source: "all",
    discount: "all",
    page: 1,
    pageSize: 50,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  // Kanal penjualan (Semua/Booking/Kasir) untuk laporan transaksi/omzet —
  // dari izin + mode; terkunci bila staf hanya punya satu izin kanal.
  const ch = useReportChannel();
  const salesKind = kind === "revenue" || kind === "transactions";
  useEffect(() => {
    if (!salesKind) return;
    setFilters((f) => (f.source === ch.channel ? f : { ...f, source: ch.channel, page: 1 }));
  }, [salesKind, ch.channel]);
  useEffect(() => {
    setFilters((f) =>
      f.from === period.range.from && f.to === period.range.to
        ? f
        : { ...f, from: period.range.from, to: period.range.to, page: 1 },
    );
  }, [period.range.from, period.range.to]);
  // Tren harian (server-agregat) — hanya untuk laporan bernilai uang & berperiode.
  const [series, setSeries] = useState<SeriesPoint[]>([]);
  const hasTrend = kind === "revenue";
  // Filter kasir & metode memakai opsi dinamis (dulu ikut hasTrend).
  const hasFilterOpts = kind === "revenue" || kind === "transactions";
  // Pilihan filter dinamis (kasir & metode yang benar-benar dipakai pada periode).
  const [filterOpts, setFilterOpts] = useState<{ kasir: string[]; methods: { code: string; label: string }[] }>({
    kasir: [],
    methods: [],
  });
  useEffect(() => {
    if (!hasFilterOpts) return;
    const params: Record<string, string> = {};
    if (filters.from) params.from = filters.from;
    if (filters.to) params.to = filters.to;
    if (filters.source !== "all") params.source = filters.source;
    api
      .get("/reports/transaction-filters", { params })
      .then((res) => {
        const kasir = (Array.isArray(res.data?.kasir) ? res.data.kasir : []) as string[];
        const methods = (Array.isArray(res.data?.methods) ? res.data.methods : []) as Record<string, unknown>[];
        setFilterOpts({
          kasir: kasir.filter(Boolean),
          methods: methods
            .map((m) => ({ code: String(m.code || ""), label: String(m.label || m.code || "") }))
            .filter((m) => m.code),
        });
      })
      .catch(() => {});
  }, [hasFilterOpts, filters.from, filters.to, filters.source]);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const trendPromise = hasTrend ? fetchTrend(kind, filters) : Promise.resolve<SeriesPoint[]>([]);
      const next = await fetchReportRows(kind, filters);
      setRows(next.rows);
      setSummary(next.summary || {});
      setTotal(next.total || next.rows.length);
      setSeries(await trendPromise);
    } catch {
      toast.error("Gagal memuat laporan");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filters, kind, hasTrend]);

  useEffect(() => {
    void load();
  }, [load]);

  // Ringkasan periode sebelumnya (span sama) untuk Δ% di hero — mirror prevSummary mobile.
  const [prevSummary, setPrevSummary] = useState<Record<string, number> | null>(null);
  useEffect(() => {
    if (!["transactions", "revenue", "expenses"].includes(kind) || !filters.from || !filters.to) return;
    const p = prevRange({ from: filters.from, to: filters.to, preset: "custom" });
    let alive = true;
    fetchReportRows(kind, { ...filters, from: p.from, to: p.to, page: 1, pageSize: 1 })
      .then((r) => alive && setPrevSummary(r.summary || {}))
      .catch(() => alive && setPrevSummary(null));
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind, filters.from, filters.to]);

  const metricCards = useMemo(() => buildMetrics(kind, rows, summary), [kind, rows, summary]);
  const hasStatusFilter = kind === "revenue" || kind === "transactions";
  const hasMethodFilter = kind !== "customers";
  const hasDiscountFilter = kind === "revenue" || kind === "transactions";
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  const updateFilter = (patch: Partial<ReportFilters>) => {
    setFilters((current) => ({ ...current, page: 1, ...patch }));
  };

  // Unduh laporan — SEMUA baris sesuai filter (bukan cuma halaman termuat), format
  // dokumen sama dgn laporan lain & mobile (lihat buildExportDoc).
  const buildDoc = async (): Promise<ReportDoc> => {
    const all: Record<string, unknown>[] = [];
    for (let page = 1; page <= 20; page++) {
      const res = await fetchReportRows(kind, { ...filters, page, pageSize: 500 });
      all.push(...res.rows);
      if (res.rows.length < 500 || all.length >= (res.total || 0)) break;
    }
    return buildExportDoc(kind, all, filters);
  };

  const sel =
    "h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200";
  const hero = heroFor(kind, summary, rows, total, prevSummary);
  const extraMetrics = metricCards.slice(3);

  return (
    <ReportPage>
      <ReportHeader
        title={salesKind && ch.label ? `${config.title} ${ch.label}` : config.title}
        actions={<ReportExportButtons buildDoc={buildDoc} />}
      />
      <ReportPeriodBar period={period} />
      {salesKind && ch.selectable && <ReportChannelFilter channel={ch.channel} onChange={ch.setChannel} />}
      <ReportHero caption={hero.caption} value={hero.value} sub={hero.sub} delta={hero.delta} loading={loading} />

      {extraMetrics.length ? (
        <ReportSection label="Rincian">
          <ReportCard className="space-y-2 py-3">
            {extraMetrics.map((m) => (
              <div key={m.label} className="flex items-center justify-between gap-3 text-sm">
                <span className="text-slate-500">{m.label}</span>
                <span className="text-right font-bold text-slate-900 dark:text-white">{m.value}</span>
              </div>
            ))}
          </ReportCard>
        </ReportSection>
      ) : null}

      <ReportRichSection
        kind={kind}
        rows={rows}
        summary={summary}
        series={series}
        loading={loading}
        from={filters.from}
        to={filters.to}
      />
      {kind === "cancellations" || kind === "deleted" ? (
        <AuditInsight kind={kind} from={filters.from} to={filters.to} source={filters.source} />
      ) : null}

      <ReportSection label="Daftar" count={total}>
        {/* Filter — mirror _filterBar mobile (grid 2 kolom) + cari (tambahan web). */}
        <div className="space-y-2">
          <Input
            value={filters.search}
            onChange={(event) => updateFilter({ search: event.target.value })}
            placeholder="Cari nomor, pelanggan, status"
            className="h-10 rounded-xl bg-white dark:bg-slate-950"
          />
          {hasStatusFilter || hasMethodFilter ? (
            <div className="grid grid-cols-2 gap-2">
              {hasStatusFilter ? (
                <select value={filters.status} onChange={(e) => updateFilter({ status: e.target.value })} className={sel}>
                  <option value="all">Semua status</option>
                  <option value="pending">Menunggu</option>
                  <option value="paid">Dibayar</option>
                  <option value="partial">Sebagian</option>
                  <option value="settled">Selesai</option>
                  <option value="failed">Gagal</option>
                  <option value="expired">Kedaluwarsa</option>
                  <option value="cancelled">Dibatalkan</option>
                </select>
              ) : null}
              {hasStatusFilter ? (
                <select value={filters.kasir} onChange={(e) => updateFilter({ kasir: e.target.value })} className={sel}>
                  <option value="all">Semua kasir</option>
                  {filterOpts.kasir.map((k) => (
                    <option key={k} value={k}>
                      {k}
                    </option>
                  ))}
                </select>
              ) : null}
              {hasMethodFilter ? (
                <select value={filters.method} onChange={(e) => updateFilter({ method: e.target.value })} className={sel}>
                  <option value="all">Semua metode</option>
                  {filterOpts.methods.length > 0 ? (
                    filterOpts.methods.map((m) => (
                      <option key={m.code} value={m.code}>
                        {m.label}
                      </option>
                    ))
                  ) : (
                    <>
                      <option value="cash">Tunai</option>
                      <option value="qris">QRIS</option>
                      <option value="transfer">Transfer</option>
                      <option value="midtrans">Online</option>
                    </>
                  )}
                </select>
              ) : null}
            </div>
          ) : null}
          {hasDiscountFilter && (filters.promoId || filters.promo) ? (
            <button
              type="button"
              onClick={() => updateFilter({ promoId: "", promo: "", promoLabel: "" })}
              className="inline-flex h-8 items-center gap-2 rounded-full border border-emerald-200 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
              title="Hapus filter promo"
            >
              Promo: {filters.promoLabel || filters.promo} <span aria-hidden>×</span>
            </button>
          ) : null}
        </div>

        <div className="px-1 pt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
          Menampilkan {rows.length} dari {total}
        </div>

        <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white px-3 dark:border-white/10 dark:bg-[#0f0f17]">
          {loading ? (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {Array.from({ length: 5 }).map((_, index) => (
                <div key={index} className="flex items-center gap-3 py-3.5">
                  <Skeleton className="h-9 w-9 shrink-0 rounded-xl" />
                  <div className="flex-1 space-y-1.5">
                    <Skeleton className="h-4 w-1/2" />
                    <Skeleton className="h-3 w-1/3" />
                  </div>
                  <Skeleton className="h-4 w-16" />
                </div>
              ))}
            </div>
          ) : rows.length === 0 ? (
            <p className="px-2 py-10 text-center text-sm text-slate-500">Belum ada data untuk periode ini.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/10">
              {rows.map((row, index) => (
                <ReportRowTile key={index} view={rowView(kind, row)} />
              ))}
            </div>
          )}
        </div>

        {totalPages > 1 ? (
          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-xs text-slate-500">
              Halaman {filters.page} / {totalPages}
            </span>
            <div className="flex gap-2">
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={filters.page <= 1 || refreshing}
                onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))}
              >
                Sebelumnya
              </Button>
              <Button
                variant="outline"
                size="sm"
                className="rounded-xl"
                disabled={filters.page >= totalPages || refreshing}
                onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
              >
                Berikutnya
              </Button>
            </div>
          </div>
        ) : null}
      </ReportSection>
    </ReportPage>
  );
}

/** Hero per laporan — SATU angka utama + konteks (mirror _DetailHero mobile). */
function heroFor(
  kind: ReportKind,
  summary: Record<string, number>,
  rows: Record<string, unknown>[],
  totalCount: number,
  prev: Record<string, number> | null,
): { caption: string; value: string; sub?: string; delta?: number | null } {
  const entries = Number(summary.entries ?? totalCount ?? rows.length);
  const amount = Number(summary.total ?? summary.total_spent ?? 0);
  const paid = Number(summary.paid ?? 0);
  const due = Number(summary.outstanding ?? 0);
  const prevEntries = prev ? Number(prev.entries ?? 0) : 0;
  const prevAmount = prev ? Number(prev.total ?? 0) : 0;
  switch (kind) {
    case "transactions":
      return {
        caption: "Transaksi",
        value: `${entries} nota`,
        sub: entries ? `${formatIDR(amount)} · rata ${formatIDR(amount / entries)}` : `Total ${formatIDR(amount)}`,
        delta: deltaPct(entries, prevEntries),
      };
    case "revenue":
      return {
        caption: "Pendapatan",
        value: formatIDR(amount),
        sub: `Diterima ${formatIDR(paid)} · sisa ${formatIDR(due)} · ${entries} transaksi`,
        delta: deltaPct(amount, prevAmount),
      };
    case "expenses":
      return { caption: "Total biaya", value: formatIDR(amount), sub: `${entries} pengeluaran`, delta: deltaPct(amount, prevAmount) };
    case "customers":
      return { caption: "Pelanggan", value: `${entries}`, sub: `Total belanja ${formatIDR(amount)}` };
    case "cancellations": {
      // Sama dgn hero mobile: batal + no-show, dirinci per jenis + perlu refund.
      const cancelled = Number(summary.cancelled_count ?? 0);
      const noshow = Number(summary.noshow_count ?? 0);
      const refund = Number(summary.refund_value ?? 0);
      return {
        caption: "Pembatalan & refund",
        value: `${cancelled + noshow || entries} nota`,
        sub: `${cancelled} batal · ${noshow} no-show · perlu refund ${formatIDR(refund)}`,
      };
    }
    case "deleted":
      return { caption: "Transaksi dihapus", value: `${entries} nota`, sub: `Nilai ${formatIDR(amount)} · siapa menghapus, kapan & alasannya` };
    default:
      return { caption: "Total", value: formatIDR(amount) };
  }
}

type RowTone = "blue" | "amber" | "red" | "green" | "slate";
type PillTone = "green" | "amber" | "slate" | "red";

type RowView = {
  icon: LucideIcon;
  tone: RowTone;
  title: string;
  subtitle: string;
  note?: string; // baris tambahan (mis. promo & potongan)
  amount: string;
  amountTone?: "default" | "red" | "amber";
  pill?: { label: string; tone: PillTone };
  /** Tujuan saat baris diklik (detail transaksi) — mirror _openTxn mobile. */
  href?: string;
};

const toneClasses: Record<RowTone, string> = {
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300",
  red: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300",
  slate: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300",
};

const pillClasses: Record<PillTone, string> = {
  green: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300",
  amber: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300",
  slate: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
  red: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300",
};

// Pil status bayar — paritas _payPill mobile.
function payPill(status: unknown): { label: string; tone: PillTone } {
  const s = String(status || "").trim().toLowerCase();
  if (["settled", "paid", "lunas", "selesai", "dibayar"].includes(s)) return { label: "Lunas", tone: "green" };
  if (["partial", "dp", "sebagian"].includes(s)) return { label: "DP", tone: "amber" };
  if (!s || s === "-") return { label: "-", tone: "slate" };
  if (["unpaid", "pending", "belum bayar", "menunggu"].includes(s)) return { label: "Belum bayar", tone: "slate" };
  return { label: String(status), tone: "slate" };
}

function ReportRowTile({ view }: { view: RowView }) {
  const Icon = view.icon;
  const amountColor =
    view.amountTone === "red"
      ? "text-rose-600 dark:text-rose-400"
      : view.amountTone === "amber"
        ? "text-amber-600 dark:text-amber-400"
        : "text-slate-900 dark:text-white";
  const inner = (
    <>
      <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", toneClasses[view.tone])}>
        <Icon className="h-[18px] w-[18px]" />
      </span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{view.title}</p>
        <p className="truncate text-xs text-slate-400 dark:text-slate-500">{view.subtitle}</p>
        {view.note ? (
          <p className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">{view.note}</p>
        ) : null}
      </div>
      <div className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn("text-sm font-bold", amountColor)}>{view.amount}</span>
        {view.pill ? (
          <span className={cn("rounded-full px-2 py-0.5 text-[10px] font-semibold", pillClasses[view.pill.tone])}>
            {view.pill.label}
          </span>
        ) : null}
      </div>
      {view.href ? <ChevronRight className="h-4 w-4 shrink-0 text-slate-300 dark:text-slate-600" /> : null}
    </>
  );
  return view.href ? (
    <Link href={view.href} className="-mx-3 flex items-center gap-3 px-3 py-3.5 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]">
      {inner}
    </Link>
  ) : (
    <div className="flex items-center gap-3 py-3.5">{inner}</div>
  );
}

// ====================== RICH SECTIONS (paritas section mobile) ======================

function Section({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="space-y-2">
      <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">{label}</p>
      {children}
    </section>
  );
}

function ChartEmpty({ children }: { children: ReactNode }) {
  return (
    <Card className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-5 text-center text-xs text-slate-400 dark:border-white/10 dark:bg-white/5">
      {children}
    </Card>
  );
}

// Baris label + bar proporsional + nilai + persen (paritas _barRow mobile).
function BarRow({ label, value, total, suffix, color }: { label: string; value: number; total: number; suffix: string; color: string }) {
  const frac = total > 0 ? Math.min(1, Math.max(0, value / total)) : 0;
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="flex items-center gap-2">
        <span className="flex-1 truncate text-sm font-semibold text-slate-700 dark:text-slate-200">{label}</span>
        <span className="text-sm font-extrabold text-slate-950 dark:text-white">{suffix}</span>
        <span className="w-9 text-right text-xs text-slate-400">{pct}%</span>
      </div>
      <div className="mt-1.5 h-[7px] w-full overflow-hidden rounded-full bg-slate-100 dark:bg-white/10">
        <div className={cn("h-full rounded-full", color)} style={{ width: `${frac * 100}%` }} />
      </div>
    </div>
  );
}

// Bar chart kolom sederhana (tren harian) — paritas _TrendChart mobile.
function ColumnChart({ bars, color }: { bars: { value: number; label: string; hint: string }[]; color: string }) {
  if (bars.length === 0) return <ChartEmpty>Belum ada transaksi pada periode ini.</ChartEmpty>;
  const max = Math.max(...bars.map((b) => b.value), 0);
  const showLabels = bars.length <= 31;
  // Nilai di atas batang bila batang sedikit (selain itu cukup tooltip).
  const showValues = bars.length <= 14;
  return (
    <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
      <div className="flex h-[136px] items-end gap-[3px]">
        {bars.map((b, i) => {
          const h = max > 0 ? Math.min(96, Math.max(b.value > 0 ? 3 : 1, (b.value / max) * 96)) : 1;
          return (
            <div key={i} className="group relative flex flex-1 flex-col items-center justify-end gap-1" title={b.hint}>
              {showValues && b.value > 0 ? (
                <span className="text-[9px] font-semibold text-slate-500 dark:text-slate-400">{compactIDR(b.value)}</span>
              ) : null}
              <div
                className={cn("w-full rounded-t transition group-hover:opacity-80", b.value > 0 ? color : "bg-slate-200 dark:bg-white/10")}
                style={{ height: `${h}px` }}
              />
              {showLabels ? <span className="text-[9px] text-slate-400">{b.label}</span> : null}
            </div>
          );
        })}
      </div>
    </Card>
  );
}

// Strip ringkasan 2–3 kotak (paritas aging buckets / kartu ringkas mobile).
function StatStrip({ cells }: { cells: { label: string; value: string; count?: string; color: string }[] }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {cells.map((c) => (
        <Card key={c.label} className="rounded-xl border border-slate-200 bg-white p-3 shadow-sm dark:border-white/10 dark:bg-slate-950">
          <div className="flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ background: c.color }} />
            <p className="truncate text-[10px] font-semibold uppercase tracking-[0.06em] text-slate-400">{c.label}</p>
          </div>
          <p className="mt-1.5 truncate text-sm font-extrabold text-slate-900 dark:text-white">{c.value}</p>
          {c.count ? <p className="text-[11px] text-slate-400">{c.count}</p> : null}
        </Card>
      ))}
    </div>
  );
}

function ReportRichSection({
  kind,
  rows,
  summary,
  series,
  loading,
  from,
  to,
}: {
  kind: ReportKind;
  rows: Record<string, unknown>[];
  summary: Record<string, number>;
  series: SeriesPoint[];
  loading: boolean;
  from: string;
  to: string;
}) {
  if (loading) {
    return <Skeleton className="h-[164px] w-full rounded-2xl" />;
  }

  // Tren harian omzet — Pendapatan & Transaksi.
  if (kind === "revenue" || kind === "transactions") {
    // Isi hari tanpa transaksi (server hanya kirim hari yang ada datanya) supaya
    // jarak antar batang mencerminkan waktu sebenarnya.
    const bars = fillDays(series, from, to).map((p) => ({
      value: p.revenue,
      label: labelDay(p.day),
      hint: `${labelDay(p.day)} · ${formatIDR(p.revenue)} · ${p.txn} transaksi`,
    }));
    return (
      <Section label="Tren harian">
        <ColumnChart bars={bars} color="bg-[var(--bookinaja-500)]" />
      </Section>
    );
  }

  // Pengeluaran per kategori (dari baris termuat pada periode).
  if (kind === "expenses") {
    const byCat = new Map<string, number>();
    for (const r of rows) {
      const key = String(r.kategori || "-").trim() || "-";
      byCat.set(key, (byCat.get(key) || 0) + Number(r.jumlah || 0));
    }
    const lines = [...byCat.entries()].map(([label, value]) => ({ label, value })).sort((a, b) => b.value - a.value).slice(0, 8);
    const grand = lines.reduce((s, l) => s + l.value, 0);
    if (lines.length === 0) return null;
    return (
      <Section label="Per kategori">
        <Card className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950">
          {lines.map((l) => (
            <BarRow key={l.label} label={l.label} value={l.value} total={grand} suffix={formatIDR(l.value)} color="bg-rose-500" />
          ))}
        </Card>
      </Section>
    );
  }

  // Pembatalan per jenis (batal / no-show / refund) — dari baris termuat.
  if (kind === "cancellations") {
    const order: { key: string; label: string; color: string }[] = [
      { key: "Dibatalkan", label: "Dibatalkan", color: "#F04438" },
      { key: "No-show", label: "No-show", color: "#F79009" },
      { key: "Refund", label: "Refund", color: "#6938EF" },
    ];
    const counts = new Map<string, number>();
    for (const r of rows) counts.set(String(r.jenis_batal || "-"), (counts.get(String(r.jenis_batal || "-")) || 0) + 1);
    return (
      <Section label="Ringkasan periode">
        <StatStrip
          cells={order.map((o) => ({ label: o.label, value: `${counts.get(o.key) || 0}`, count: "nota", color: o.color }))}
        />
      </Section>
    );
  }

  // Transaksi dihapus — jumlah & nilai (dari ringkasan server).
  if (kind === "deleted") {
    const dibayar = Number(summary.paid || rows.reduce((s, r) => s + Number(r.dibayar || 0), 0));
    const bookingCount = Number(summary.booking_count ?? 0);
    const posCount = Number(summary.pos_count ?? 0);
    // Paritas mobile: satu kartu bergaris, bukan 3 kotak sejajar yg terpotong.
    // Jumlah & nilai total sudah di hero.
    const items: Array<{ dot: string; label: string; sub?: string; value: string; warn?: boolean }> = [
      { dot: "bg-[var(--bookinaja-600)]", label: "Booking", value: `${bookingCount} nota` },
      { dot: "bg-slate-400", label: "Kasir", value: `${posCount} nota` },
      { dot: "bg-amber-500", label: "Sudah dibayar", sub: "Uang masuk yang perlu ditinjau refund", value: formatIDR(dibayar), warn: dibayar > 0 },
    ];
    return (
      <Section label="Rincian">
        <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white px-4 dark:divide-white/5 dark:border-white/10 dark:bg-[#0f0f17]">
          {items.map((it) => (
            <div key={it.label} className="flex items-center gap-3 py-3">
              <span className={`h-2 w-2 shrink-0 rounded-full ${it.dot}`} />
              <div className="min-w-0 flex-1">
                <p className="text-sm text-slate-900 dark:text-white">{it.label}</p>
                {it.sub ? <p className="text-xs text-slate-400">{it.sub}</p> : null}
              </div>
              <p className={`shrink-0 text-sm font-semibold ${it.warn ? "text-amber-600" : "text-slate-900 dark:text-white"}`}>{it.value}</p>
            </div>
          ))}
        </div>
      </Section>
    );
  }

  return null;
}

// Rupiah ringkas untuk label batang: 1,2jt / 850rb.
function compactIDR(v: number): string {
  if (v >= 1_000_000) return `${(v / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })}jt`;
  if (v >= 1_000) return `${Math.round(v / 1_000)}rb`;
  return String(Math.round(v));
}

// Lengkapi deret harian dgn hari kosong (0) dari from..to (atau rentang data),
// maksimal 92 hari agar grafik tetap terbaca.
function fillDays(series: SeriesPoint[], from: string, to: string): SeriesPoint[] {
  if (series.length === 0) return series;
  const key = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const byDay = new Map<string, SeriesPoint>();
  for (const p of series) {
    const d = new Date(p.day);
    if (!Number.isNaN(d.getTime())) byDay.set(key(d), p);
  }
  const days = [...byDay.keys()].sort();
  const start = new Date(`${from || days[0]}T00:00:00`);
  const end = new Date(`${to || days[days.length - 1]}T00:00:00`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || end < start) return series;
  if ((end.getTime() - start.getTime()) / 86_400_000 > 92) return series;
  const out: SeriesPoint[] = [];
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    const k = key(d);
    out.push(byDay.get(k) || { day: k, revenue: 0, txn: 0 });
  }
  return out;
}

// Label hari ringkas (DD/MM) dari string tanggal server.
function labelDay(day: string): string {
  const d = new Date(day);
  if (Number.isNaN(d.getTime())) return day;
  return `${d.getDate()}/${d.getMonth() + 1}`;
}

function rowView(kind: ReportKind, row: Record<string, unknown>): RowView {
  const s = (v: unknown) => String(v ?? "").trim();
  const date = formatDateTime(s(row.tanggal) || s(row.terakhir));

  if (kind === "revenue" || kind === "transactions") {
    const isPos = s(row.jenis).toLowerCase() === "pos";
    const resource = s(row.resource);
    const customer = s(row.pelanggan);
    const title = !customer || customer === "-" ? (isPos ? "Order kasir" : "Booking") : customer;
    const items = Number(row.item || 0);
    const kasir = s(row.kasir);
    const sub = [
      resource && resource !== "-" ? resource : "",
      isPos && items > 0 ? `${items} item` : "",
      kasir && kasir !== "-" && kasir !== "—" ? kasir : "",
      date,
    ]
      .filter(Boolean)
      .join(" · ");
    return {
      icon: isPos ? ShoppingCart : CalendarCheck,
      tone: isPos ? "amber" : "blue",
      title,
      subtitle: sub,
      note:
        Number(row.diskon || 0) > 0
          ? Number(row.promo_diskon || 0) > 0 && s(row.promo)
            ? `Promo ${s(row.promo)} · −${formatIDR(Number(row.diskon))}`
            : `Diskon −${formatIDR(Number(row.diskon))}`
          : undefined,
      amount: formatIDR(Number(row.total || 0)),
      pill: payPill(row.status_bayar),
      href: s(row.id) ? (isPos ? `/admin/kasir/pesanan/${s(row.id)}` : `/admin/bookings/${s(row.id)}`) : undefined,
    };
  }

  if (kind === "expenses") {
    const kategori = s(row.kategori);
    return {
      icon: Receipt,
      tone: "red",
      title: s(row.judul) || "Biaya",
      subtitle: `${kategori && kategori !== "-" ? `${kategori} · ` : ""}${date}`,
      amount: `− ${formatIDR(Number(row.jumlah || 0))}`,
      amountTone: "red",
    };
  }

  if (kind === "customers") {
    const phone = s(row.telepon);
    const visits = Number(row.kunjungan || 0);
    return {
      icon: Users,
      tone: "blue",
      title: s(row.nama) || "-",
      subtitle: `${phone && phone !== "-" ? `${phone} · ` : ""}${visits}× kunjungan`,
      amount: formatIDR(Number(row.belanja || 0)),
    };
  }

  if (kind === "cancellations") {
    const batal = s(row.jenis_batal);
    return {
      icon: CalendarX,
      tone: "red",
      title: s(row.pelanggan) || "-",
      subtitle: `${batal && batal !== "-" ? `${batal} · ` : ""}${date}`,
      amount: formatIDR(Number(row.total || 0)),
      pill: payPill(row.status),
    };
  }

  // deleted
  const jenis = s(row.jenis).toLowerCase() === "pos" ? "Order kasir" : "Booking";
  return {
    icon: Trash2,
    tone: "slate",
    title: s(row.pelanggan) || jenis,
    subtitle: `${jenis} · ${date}`,
    amount: formatIDR(Number(row.total || 0)),
    pill: payPill(row.status),
  };
}

function buildReportParams(kind: ReportKind, filters: ReportFilters) {
  const params: Record<string, string | number> = {
    page: filters.page,
    page_size: filters.pageSize,
  };
  if (filters.search) params.search = filters.search;
  if (filters.from) params.from = filters.from;
  if (filters.to) params.to = filters.to;
  if (filters.status !== "all" && (kind === "revenue" || kind === "transactions")) {
    params.status = filters.status;
  }
  if (filters.method !== "all" && kind !== "customers") params.method = filters.method;
  if (filters.kasir !== "all" && (kind === "revenue" || kind === "transactions")) params.kasir = filters.kasir;
  if (filters.discount !== "all" && (kind === "revenue" || kind === "transactions")) {
    params.discount = filters.discount;
  }
  if (filters.source !== "all" && (kind === "revenue" || kind === "transactions")) {
    params.source = filters.source;
  }
  // Kunci stabil promo_id (tahan rename); fallback ke kode promo bila id kosong.
  if (kind === "revenue" || kind === "transactions") {
    if (filters.promoId) params.promo_id = filters.promoId;
    else if (filters.promo) params.promo = filters.promo;
  }
  return params;
}

async function fetchReportRows(kind: ReportKind, filters: ReportFilters): Promise<ReportFetchResult> {
  const params = buildReportParams(kind, filters);

  const res = await api.get(`/reports/${kind}`, { params });
  const rawRows = (Array.isArray(res.data?.items) ? res.data.items : []) as Record<string, unknown>[];
  const rows = rawRows.map((row) => normalizeReportRow(kind, row));
  return { rows, summary: res.data?.summary || {}, total: Number(res.data?.total || 0) };
}

type SeriesPoint = { day: string; revenue: number; txn: number };

// Tren harian server-agregat (/reports/timeseries) — ikut filter aktif.
async function fetchTrend(kind: ReportKind, filters: ReportFilters): Promise<SeriesPoint[]> {
  try {
    const params = buildReportParams(kind, filters);
    delete params.page;
    delete params.page_size;
    const res = await api.get(`/reports/timeseries`, { params });
    const items = (Array.isArray(res.data?.items) ? res.data.items : []) as Record<string, unknown>[];
    return items.map((it) => ({
      day: String(it.day ?? ""),
      revenue: Number(it.revenue || 0),
      txn: Number(it.txn || 0),
    }));
  } catch {
    return [];
  }
}

const cancellationKindLabels: Record<string, string> = {
  cancelled: "Dibatalkan",
  no_show: "No-show",
  refund: "Refund",
};

function normalizeReportRow(kind: ReportKind, row: Record<string, unknown>) {
  if (kind === "cancellations" || kind === "deleted") {
    return {
      jenis: row.tipe || row.jenis || "-",
      nomor: row.ref || row.nomor || "-",
      pelanggan: row.customer || row.pelanggan || "-",
      jenis_batal: labelFromMap(row.kind, cancellationKindLabels),
      alasan: row.reason || row.deleted_reason || "",
      dihapus_oleh: row.deleted_by || "",
      status: labelFromMap(row.status_bayar || row.status, statusLabels),
      total: Number(row.total || 0),
      dibayar: Number(row.paid || row.dibayar || 0),
      tanggal: row.tanggal || "",
    };
  }
  if (kind === "revenue" || kind === "transactions") {
    return {
      jenis: row.tipe || row.jenis || "-",
      resource: row.resource || "-",
      nomor: row.ref || row.nomor || "-",
      pelanggan: row.customer || row.pelanggan || "-",
      kasir: row.kasir || "-",
      metode: row.payment_method_label || row.payment_method || "-",
      item: Number(row.item_count || 0),
      status_booking: labelFromMap(row.status_booking || row.status, statusLabels),
      status_bayar: labelFromMap(row.status_bayar || row.payment_status, statusLabels),
      status: labelFromMap(row.status, statusLabels),
      total: Number(row.total || 0),
      dibayar: Number(row.paid || row.dibayar || 0),
      sisa: Number(row.sisa || 0),
      tanggal: row.tanggal || "",
      promo_diskon: Number(row.promo_discount || 0),
      diskon:
        Number(row.promo_discount || 0) +
        Number(row.reward_discount || 0) +
        Number(row.points_discount || 0) +
        Number(row.other_discount || 0),
      promo: row.promo_name || row.promo_code || "",
    };
  }
  if (kind === "customers") {
    return {
      nama: row.nama || row.name || "-",
      telepon: row.phone || row.telepon || "-",
      email: row.email || "-",
      kunjungan: row.kunjungan || row.visits || 0,
      belanja: Number(row.belanja || row.total_spent || 0),
      terakhir: row.terakhir || row.last_activity || "",
    };
  }
  if (kind === "expenses") {
    return {
      tanggal: row.tanggal || "",
      nomor: row.ref || "",
      judul: row.judul || row.title || "-",
      kategori: row.kategori || row.category || "-",
      supplier: row.vendor || row.supplier || "-",
      jumlah: Number(row.jumlah || row.amount || 0),
    };
  }
  return row;
}

function buildMetrics(kind: ReportKind, rows: Record<string, unknown>[], summary: Record<string, number>) {
  const pageTotal = rows.reduce((sum, row) => sum + Number(row.total || row.jumlah || row.belanja || 0), 0);
  const total = Number(summary.total || summary.total_spent || pageTotal);
  const paid = Number(summary.paid || rows.reduce((sum, row) => sum + Number(row.dibayar || row.paid || 0), 0));
  const due = Number(summary.outstanding || rows.reduce((sum, row) => sum + Number(row.sisa || 0), 0));
  const entries = Number(summary.entries || rows.length);
  const metrics = [
    {
      label:
        kind === "customers" ? "Jumlah pelanggan" : kind === "expenses" ? "Jumlah biaya" : kind === "deleted" || kind === "cancellations" ? "Jumlah nota" : "Jumlah transaksi",
      value: String(entries),
    },
    { label: kind === "customers" ? "Total belanja" : "Total nilai", value: formatIDR(total) },
    { label: kind === "expenses" ? "Rata-rata" : "Dibayar / sisa", value: kind === "expenses" ? formatIDR(entries ? total / entries : 0) : `${formatIDR(paid)} / ${formatIDR(due)}` },
  ];
  // Rekonsiliasi: omzet = kotor + aturan harga − diskon. Tampil hanya bila ada selisih.
  const discountTotal = Number(summary.discount_total || 0);
  const grossTotal = Number(summary.gross_total || 0);
  if ((kind === "revenue" || kind === "transactions") && grossTotal > 0 && discountTotal > 0) {
    metrics.push({ label: "Penjualan kotor", value: formatIDR(grossTotal) });
    const parts = [
      Number(summary.promo_discount || 0) > 0 ? `promo ${formatIDR(Number(summary.promo_discount))}` : "",
      Number(summary.reward_discount || 0) > 0 ? `reward ${formatIDR(Number(summary.reward_discount))}` : "",
      Number(summary.points_discount || 0) > 0 ? `poin ${formatIDR(Number(summary.points_discount))}` : "",
      Number(summary.other_discount || 0) > 0 ? `lainnya ${formatIDR(Number(summary.other_discount))}` : "",
    ].filter(Boolean);
    metrics.push({
      label: "Total diskon",
      value: `− ${formatIDR(discountTotal)}${parts.length ? ` (${parts.join(", ")})` : ""}`,
    });
  }
  // No-show: sisa tak ditagih (hanya DP terbayar yg diakui sebagai omzet).
  const noshowForfeit = Number(summary.noshow_forfeit || 0);
  if ((kind === "revenue" || kind === "transactions") && noshowForfeit > 0) {
    metrics.push({ label: "Hangus (batal / tidak hadir)", value: `− ${formatIDR(noshowForfeit)}` });
  }
  // Diskon loyalti (tukar poin) — terpisah dari diskon promo. Hanya tampil bila ada.
  const loyaltyDiscount = Number(summary.loyalty_discount || 0);
  const loyaltyPoints = Number(summary.loyalty_points_redeemed || 0);
  if (loyaltyDiscount > 0 || loyaltyPoints > 0) {
    metrics.push({
      label: "Diskon loyalti",
      value: `${formatIDR(loyaltyDiscount)} · ${loyaltyPoints.toLocaleString("id-ID")} poin`,
    });
  }
  return metrics;
}

// Insight audit (server-agregat, ikut periode & kanal):
//  - cancellations: ringkas alasan batal + pelanggan yang no-show (calon wajib DP).
//  - deleted: penghapusan per staf (deteksi pola mencurigakan).
function AuditInsight({
  kind,
  from,
  to,
  source,
}: {
  kind: "cancellations" | "deleted";
  from: string;
  to: string;
  source: string;
}) {
  const [data, setData] = useState<{ a: Record<string, unknown>[]; b: Record<string, unknown>[] } | null>(null);
  useEffect(() => {
    const params: Record<string, string> = {};
    if (from) params.from = from;
    if (to) params.to = to;
    if (source && source !== "all") params.source = source;
    const url = kind === "cancellations" ? "/reports/cancellation-insight" : "/reports/deleted-by-staff";
    api
      .get(url, { params })
      .then((res) => {
        const arr = (v: unknown) => (Array.isArray(v) ? (v as Record<string, unknown>[]) : []);
        setData(
          kind === "cancellations"
            ? { a: arr(res.data?.reasons), b: arr(res.data?.noshow_customers) }
            : { a: arr(res.data?.items), b: [] },
        );
      })
      .catch(() => setData({ a: [], b: [] }));
  }, [kind, from, to, source]);

  if (!data || (data.a.length === 0 && data.b.length === 0)) return null;
  const card = "space-y-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950";

  if (kind === "deleted") {
    const grand = data.a.reduce((s, r) => s + Number(r.count || 0), 0);
    return (
      <Section label="Dihapus per staf">
        <Card className={card}>
          {data.a.map((r) => (
            <BarRow
              key={String(r.deleted_by)}
              label={String(r.deleted_by || "-")}
              value={Number(r.count || 0)}
              total={grand}
              suffix={`${Number(r.count || 0)} nota · ${formatIDR(Number(r.total || 0))}${Number(r.paid || 0) > 0 ? ` · dibayar ${formatIDR(Number(r.paid))}` : ""}`}
              color="bg-slate-500"
            />
          ))}
        </Card>
      </Section>
    );
  }

  const grand = data.a.reduce((s, r) => s + Number(r.count || 0), 0);
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {data.a.length > 0 ? (
        <Section label="Alasan pembatalan">
          <Card className={card}>
            {data.a.map((r) => (
              <BarRow
                key={String(r.reason)}
                label={String(r.reason || "-")}
                value={Number(r.count || 0)}
                total={grand}
                suffix={`${Number(r.count || 0)}× · ${formatIDR(Number(r.value || 0))}`}
                color="bg-rose-500"
              />
            ))}
          </Card>
        </Section>
      ) : null}
      {data.b.length > 0 ? (
        <Section label="Pelanggan no-show">
          <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-4 shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-slate-950">
            {data.b.map((r) => {
              const phone = String(r.phone || "");
              return (
                <div key={String(r.customer_id)} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">{String(r.customer || "-")}</p>
                    <p className="text-xs text-slate-500">
                      {Number(r.count || 0)}× no-show · terakhir {formatDateTime(String(r.last || ""))}
                    </p>
                  </div>
                  {phone ? <span className="shrink-0 text-xs text-slate-400">{phone}</span> : null}
                </div>
              );
            })}
          </Card>
        </Section>
      ) : null}
    </div>
  );
}

// Dokumen export per jenis — kolom & judul sama persis dgn export mobile
// (reports_screen.dart _buildDoc), tanggal "YYYY-MM-DD HH:mm", status bayar
// Lunas/DP/Belum bayar, kanal Booking/Kasir.
function buildExportDoc(kind: ReportKind, rows: Record<string, unknown>[], filters: ReportFilters): ReportDoc {
  const s = (v: unknown) => String(v ?? "").trim();
  const n = (v: unknown) => Number(v || 0);
  const kanal = (r: Record<string, unknown>) => (s(r.jenis).toLowerCase() === "pos" ? "Kasir" : "Booking");
  const periodLabel = reportPeriodLabel(filters.from, filters.to);
  const money = { numeric: true, money: true };
  switch (kind) {
    case "expenses":
      return {
        sectionLabel: "Biaya",
        periodLabel,
        tables: [
          {
            title: "Biaya Operasional",
            columns: [{ label: "Tanggal" }, { label: "Ref" }, { label: "Judul" }, { label: "Kategori" }, { label: "Vendor" }, { label: "Jumlah", ...money }],
            rows: rows.map((r) => [reportDateCell(r.tanggal), s(r.nomor), s(r.judul), s(r.kategori), s(r.supplier), n(r.jumlah)]),
          },
        ],
      };
    case "customers":
      return {
        sectionLabel: "Pelanggan",
        periodLabel,
        tables: [
          {
            title: "Pelanggan",
            columns: [{ label: "Nama" }, { label: "Telepon" }, { label: "Kunjungan", numeric: true }, { label: "Belanja", ...money }, { label: "Terakhir" }],
            rows: rows.map((r) => [s(r.nama), s(r.telepon), n(r.kunjungan), n(r.belanja), reportDateCell(r.terakhir)]),
          },
        ],
      };
    case "cancellations":
      return {
        sectionLabel: "Pembatalan & Refund",
        periodLabel,
        tables: [
          {
            title: "Pembatalan & Refund",
            columns: [{ label: "Tanggal" }, { label: "Jenis" }, { label: "Ref" }, { label: "Pelanggan" }, { label: "Alasan" }, { label: "Total", ...money }, { label: "Dibayar", ...money }],
            rows: rows.map((r) => [reportDateCell(r.tanggal), s(r.jenis_batal), s(r.nomor), s(r.pelanggan), s(r.alasan), n(r.total), n(r.dibayar)]),
          },
        ],
      };
    case "deleted":
      return {
        sectionLabel: "Transaksi Dihapus",
        periodLabel,
        tables: [
          {
            title: "Transaksi Dihapus",
            columns: [
              { label: "Dihapus" }, { label: "Kanal" }, { label: "Ref" }, { label: "Pelanggan" }, { label: "Status" },
              { label: "Dihapus oleh" }, { label: "Alasan" }, { label: "Total", ...money }, { label: "Dibayar", ...money },
            ],
            rows: rows.map((r) => [
              reportDateCell(r.tanggal), kanal(r), s(r.nomor), s(r.pelanggan), s(r.status),
              s(r.dihapus_oleh), s(r.alasan), n(r.total), n(r.dibayar),
            ]),
          },
        ],
      };
    default:
      // revenue & transactions
      return {
        sectionLabel: "Transaksi",
        periodLabel,
        tables: [
          {
            title: "Transaksi",
            columns: [
              { label: "Tanggal" }, { label: "Kanal" }, { label: "Ref" }, { label: "Pelanggan" }, { label: "Resource" },
              { label: "Kasir" }, { label: "Item", numeric: true }, { label: "Metode" }, { label: "Status" },
              { label: "Total", ...money }, { label: "Dibayar", ...money }, { label: "Sisa", ...money },
            ],
            rows: rows.map((r) => [
              reportDateCell(r.tanggal), kanal(r), s(r.nomor), s(r.pelanggan), s(r.resource) === "-" ? "" : s(r.resource),
              s(r.kasir), n(r.item), s(r.metode), reportPayLabel(r.status_bayar),
              n(r.total), n(r.dibayar), n(r.sisa),
            ]),
          },
        ],
      };
  }
}
