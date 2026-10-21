"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Download } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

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
  source: string;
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
    columns: ["jenis", "nomor", "pelanggan", "status_booking", "status_bayar", "total", "dibayar", "sisa", "tanggal"],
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

function exportCsv(filename: string, rows: Record<string, unknown>[], columns: string[]) {
  if (rows.length === 0) {
    toast.info("Belum ada data untuk diexport");
    return;
  }
  const headers = columns;
  const csv = [
    headers.join(","),
    ...rows.map((row) =>
      headers
        .map((header) => `"${String(row[header] ?? "").replaceAll('"', '""')}"`)
        .join(","),
    ),
  ].join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

export function ReportDetailClient({ kind }: { kind: ReportKind }) {
  const config = configs[kind];
  const [rows, setRows] = useState<Record<string, unknown>[]>([]);
  const [summary, setSummary] = useState<Record<string, number>>({});
  const [total, setTotal] = useState(0);
  const [filters, setFilters] = useState<ReportFilters>({
    search: "",
    from: "",
    to: "",
    status: "all",
    method: "all",
    source: "all",
    page: 1,
    pageSize: 50,
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const next = await fetchReportRows(kind, filters);
      setRows(next.rows);
      setSummary(next.summary || {});
      setTotal(next.total || next.rows.length);
    } catch {
      toast.error("Gagal memuat laporan");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [filters, kind]);

  useEffect(() => {
    void load();
  }, [load]);

  const metricCards = useMemo(() => buildMetrics(kind, rows, summary), [kind, rows, summary]);
  const hasStatusFilter = kind === "revenue" || kind === "transactions";
  const hasMethodFilter = kind !== "customers";
  // "Buku" — pemisahan pendapatan Booking vs Menu/POS untuk laporan transaksi.
  const hasBookFilter = kind === "transactions";
  const totalPages = Math.max(1, Math.ceil(total / filters.pageSize));

  const updateFilter = (patch: Partial<ReportFilters>) => {
    setFilters((current) => ({ ...current, page: 1, ...patch }));
  };

  return (
    <div className="mx-auto max-w-5xl space-y-4 p-4 md:p-6">
      <Button asChild variant="ghost" className="-ml-2 gap-2 rounded-xl text-slate-500">
        <Link href="/admin/reports">
          <ArrowLeft className="h-4 w-4" />
          Laporan
        </Link>
      </Button>

      {/* Hero gradient biru brand — paritas _DetailHero mobile */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-xl font-extrabold tracking-tight text-white">{config.title}</h1>
            <p className="mt-1 max-w-2xl text-xs leading-5 text-white/70">{config.description}</p>
          </div>
          <Button
            onClick={() => exportCsv(config.filename, rows, config.columns)}
            className="shrink-0 gap-2 rounded-xl border border-white/25 bg-white/15 text-white hover:bg-white/25"
          >
            <Download className="h-4 w-4" />
            <span className="hidden sm:inline">Unduh CSV</span>
          </Button>
        </div>
        <div className="mt-4 grid grid-cols-3 gap-2">
          {metricCards.map((metric) => (
            <div key={metric.label} className="min-w-0 rounded-xl bg-white/15 px-3 py-2.5">
              <p className="truncate text-[9.5px] font-semibold uppercase tracking-[0.08em] text-white/60">
                {metric.label}
              </p>
              {loading ? (
                <Skeleton className="mt-1.5 h-5 w-20 bg-white/20" />
              ) : (
                <p className="mt-0.5 truncate text-sm font-bold text-white">{metric.value}</p>
              )}
            </div>
          ))}
        </div>
      </div>

      <Card className="grid gap-3 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950 md:grid-cols-6">
        <Input
          value={filters.search}
          onChange={(event) => updateFilter({ search: event.target.value })}
          placeholder="Cari nomor, pelanggan, status"
          className="rounded-xl md:col-span-2"
        />
        <Input
          type="date"
          value={filters.from}
          onChange={(event) => updateFilter({ from: event.target.value })}
          className="rounded-xl"
        />
        <Input
          type="date"
          value={filters.to}
          onChange={(event) => updateFilter({ to: event.target.value })}
          className="rounded-xl"
        />
        {hasStatusFilter ? (
          <select
            value={filters.status}
            onChange={(event) => updateFilter({ status: event.target.value })}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">Semua status</option>
            <option value="pending">Menunggu</option>
            <option value="settled">Selesai</option>
            <option value="paid">Dibayar</option>
            <option value="partial">Sebagian</option>
            <option value="failed">Gagal</option>
            <option value="expired">Kedaluwarsa</option>
            <option value="cancelled">Dibatalkan</option>
            <option value="completed">Selesai</option>
            <option value="processed">Diproses</option>
          </select>
        ) : null}
        {hasMethodFilter ? (
          <select
            value={filters.method}
            onChange={(event) => updateFilter({ method: event.target.value })}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value="all">Semua metode</option>
            <option value="midtrans">Midtrans</option>
            <option value="qris">QRIS</option>
            <option value="cash">Tunai</option>
            <option value="transfer">Transfer</option>
            <option value="bank_transfer">Bank transfer</option>
            <option value="credit_card">Kartu kredit</option>
          </select>
        ) : null}
        {hasBookFilter ? (
          <div className="inline-flex items-center rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/10 dark:bg-white/[0.03]">
            {(
              [
                { value: "all", label: "Semua", dot: "" },
                { value: "booking_payment", label: "Booking", dot: "#2F6BFF" },
                { value: "sales_order_payment", label: "Menu", dot: "#12B76A" },
              ] as const
            ).map((opt) => {
              const active = filters.source === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  onClick={() => updateFilter({ source: opt.value })}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                    active
                      ? "bg-white text-slate-900 shadow-sm dark:bg-white/10 dark:text-white"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-white",
                  )}
                >
                  {opt.dot ? (
                    <span className="h-2 w-2 rounded-full" style={{ background: opt.dot }} />
                  ) : null}
                  {opt.label}
                </button>
              );
            })}
          </div>
        ) : null}
      </Card>

      <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-slate-950">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
          <span>
            {total} data, halaman {filters.page} dari {totalPages}
          </span>
          <span>{rows.length} tampil</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="bg-slate-50 text-[11px] uppercase tracking-[0.14em] text-slate-400 dark:bg-white/[0.03]">
              <tr>
                {config.columns.map((column) => (
                  <th key={column} className="px-4 py-3 font-semibold">
                    {column.replaceAll("_", " ")}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-white/10">
              {loading ? (
                Array.from({ length: 6 }).map((_, index) => (
                  <tr key={index}>
                    <td colSpan={config.columns.length} className="px-4 py-3">
                      <Skeleton className="h-5 w-full" />
                    </td>
                  </tr>
                ))
              ) : rows.length === 0 ? (
                <tr>
                  <td className="px-4 py-8 text-center text-slate-500" colSpan={config.columns.length}>
                    Belum ada data untuk periode ini.
                  </td>
                </tr>
              ) : (
                rows.map((row, index) => (
                  <tr key={index} className="text-slate-700 dark:text-slate-200">
                    {config.columns.map((column) => (
                      <td key={column} className="whitespace-nowrap px-4 py-3">
                        {renderCell(config, column, row[column])}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        <div className="flex flex-col gap-3 border-t border-slate-100 px-4 py-3 text-sm dark:border-white/10 md:flex-row md:items-center md:justify-between">
          <select
            value={filters.pageSize}
            onChange={(event) => updateFilter({ pageSize: Number(event.target.value) })}
            className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-blue-500 dark:border-white/10 dark:bg-slate-950 dark:text-slate-200"
          >
            <option value={25}>25 / halaman</option>
            <option value={50}>50 / halaman</option>
            <option value={100}>100 / halaman</option>
            <option value={200}>200 / halaman</option>
          </select>
          <div className="flex gap-2">
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={filters.page <= 1 || refreshing}
              onClick={() => setFilters((current) => ({ ...current, page: Math.max(1, current.page - 1) }))}
            >
              Sebelumnya
            </Button>
            <Button
              variant="outline"
              className="rounded-xl"
              disabled={filters.page >= totalPages || refreshing}
              onClick={() => setFilters((current) => ({ ...current, page: current.page + 1 }))}
            >
              Berikutnya
            </Button>
          </div>
        </div>
      </Card>
    </div>
  );
}

function renderCell(config: ReportConfig, column: string, value: unknown) {
  if (config.moneyColumns?.includes(column)) return formatIDR(Number(value || 0));
  if (config.dateColumns?.includes(column)) return formatDateTime(String(value || ""));
  return String(value ?? "-");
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
  return params;
}

async function fetchReportRows(kind: ReportKind, filters: ReportFilters): Promise<ReportFetchResult> {
  const params = buildReportParams(kind, filters);

  const res = await api.get(`/reports/${kind}`, { params });
  const rawRows = (Array.isArray(res.data?.items) ? res.data.items : []) as Record<string, unknown>[];
  const rows = rawRows.map((row) => normalizeReportRow(kind, row));
  return { rows, summary: res.data?.summary || {}, total: Number(res.data?.total || 0) };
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
      status: labelFromMap(row.status_bayar || row.status, statusLabels),
      total: Number(row.total || 0),
      dibayar: Number(row.paid || row.dibayar || 0),
      tanggal: row.tanggal || "",
    };
  }
  if (kind === "revenue" || kind === "transactions") {
    return {
      jenis: row.tipe || row.jenis || "-",
      nomor: row.ref || row.nomor || "-",
      pelanggan: row.customer || row.pelanggan || "-",
      status_booking: labelFromMap(row.status_booking || row.status, statusLabels),
      status_bayar: labelFromMap(row.status_bayar || row.payment_status, statusLabels),
      status: labelFromMap(row.status, statusLabels),
      total: Number(row.total || 0),
      dibayar: Number(row.paid || row.dibayar || 0),
      sisa: Number(row.sisa || 0),
      tanggal: row.tanggal || "",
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
    { label: "Jumlah data", value: String(entries) },
    { label: kind === "customers" ? "Total belanja" : "Total nilai", value: formatIDR(total) },
    { label: kind === "expenses" ? "Rata-rata" : "Dibayar / sisa", value: kind === "expenses" ? formatIDR(entries ? total / entries : 0) : `${formatIDR(paid)} / ${formatIDR(due)}` },
  ];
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
