"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownToLine,
  ArrowLeftRight,
  Sparkles,
  Ban,
  Boxes,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Coins,
  Gauge,
  Hourglass,
  ReceiptText,
  Scale,
  Tag,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  Calculator,
  type LucideIcon,
} from "lucide-react";
import api from "@/lib/api";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { canAccessAdminRoute, hasPermission } from "@/lib/admin-access";
import { prevRange, useReportPeriod } from "@/lib/report-period";
import { ReportPeriodBar } from "@/components/reports/report-period-bar";
import { ReportChannelFilter, useReportChannel } from "@/components/reports/report-channel";
import { deltaPct } from "./report-shell";

type ReportMenu = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
};

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

type Revenue = {
  total: number;
  paid: number;
  outstanding: number;
  entries: number;
  customers: number;
};

const toRevenue = (s: Record<string, unknown>): Revenue => ({
  total: Number(s.total || 0),
  paid: Number(s.paid || 0),
  outstanding: Number(s.outstanding || 0),
  entries: Number(s.entries || 0),
  customers: Number(s.customers_count || 0),
});

// Pembelian stok (restock) sudah dihitung lewat HPP → bukan biaya operasional.
const toExpense = (s: Record<string, unknown>) =>
  Number(s.total || 0) - Number(s.stock_total || 0);

/** Persen naik/turun vs periode lalu; hijau = membaik, merah = memburuk. */
function DeltaText({ pct, invert }: { pct: number; invert?: boolean }) {
  return (
    <span
      className={cn(
        "shrink-0 text-[11px] font-semibold tabular-nums",
        (invert ? pct <= 0 : pct >= 0) ? "text-emerald-600" : "text-rose-600",
      )}
    >
      {pct >= 0 ? "▲" : "▼"}
      {Math.abs(pct).toFixed(0)}%
    </span>
  );
}

type CompareRow = {
  label: string;
  cur: number;
  prev: number;
  money?: boolean;
  invert?: boolean;
};

/** Periode ini vs periode lalu, dapat dilipat (paritas _CompareCard mobile). */
function CompareCard({ rows }: { rows: CompareRow[] }) {
  const [open, setOpen] = useState(false);
  const fmt = (r: CompareRow, v: number) => (r.money ? formatIDR(v) : String(v));
  return (
    <Card className="gap-0 rounded-2xl border border-slate-200 bg-white p-0 shadow-sm dark:border-white/10 dark:bg-slate-950">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2.5 px-4 py-3.5 text-left"
      >
        <ArrowLeftRight className="h-4 w-4 shrink-0 text-slate-500" />
        <span className="flex-1 text-sm font-semibold text-slate-950 dark:text-white">
          Bandingkan dengan periode lalu
        </span>
        <ChevronDown
          className={cn("h-5 w-5 shrink-0 text-slate-400 transition", open && "rotate-180")}
        />
      </button>
      {open && (
        <table className="w-full border-t border-slate-100 text-xs tabular-nums dark:border-white/10 sm:text-sm">
          <thead>
            <tr className="text-[11px] text-slate-400">
              <th className="py-2 pl-4 text-left font-medium">
                <span className="sr-only">Angka</span>
              </th>
              <th className="py-2 pl-2 text-right font-medium">Periode ini</th>
              <th className="py-2 pl-2 text-right font-medium">Periode lalu</th>
              <th className="w-16 py-2 pr-4">
                <span className="sr-only">Perubahan</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const pct = deltaPct(r.cur, r.prev);
              return (
                <tr key={r.label} className="border-t border-slate-100 dark:border-white/5">
                  <th scope="row" className="py-2.5 pl-4 text-left font-medium text-slate-600 dark:text-slate-300">
                    {r.label}
                  </th>
                  <td className="whitespace-nowrap py-2.5 pl-2 text-right font-bold text-slate-950 dark:text-white">
                    {fmt(r, r.cur)}
                  </td>
                  <td className="whitespace-nowrap py-2.5 pl-2 text-right text-slate-500 dark:text-slate-400">
                    {fmt(r, r.prev)}
                  </td>
                  <td className="w-16 py-2.5 pr-4 text-right">
                    {pct == null ? (
                      <span className="text-slate-400">-</span>
                    ) : (
                      <DeltaText pct={pct} invert={r.invert} />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </Card>
  );
}

export default function ReportsIndexPage() {
  const { user } = useAdminSession();
  // Kanal laporan (Semua/Booking/Kasir) - dari izin + mode; terkunci bila staf
  // hanya punya satu izin penjualan per kanal.
  const ch = useReportChannel();
  const bookingEnabled = ch.showBooking;
  const posActive = ch.showPos;
  // Audit "Transaksi dihapus" hanya utk yg dipercaya menghapus (owner/staf
  // berizin) - selaras gating endpoint /reports/deleted.
  const canSeeDeleted = hasPermission(user, [
    "bookings.delete",
    "orders.delete",
  ]);
  // "Stok" = akses modul Inventory yang sudah ada (gated plan + izin baca).
  const canSeeStock = canAccessAdminRoute("/admin/reports/stock", user);
  // Staf dgn izin laporan penjualan per kanal saja: cuma Penjualan/Transaksi/
  // Uang Masuk, tanpa laba/biaya (endpoint lain ditolak backend).
  const fullReports = ch.full;
  // Hero laba = diterima − biaya seluruh bisnis → kanal Semua, atau bisnis yang
  // memang cuma punya satu kanal (booking saja / kasir saja).
  const showLaba = fullReports && (ch.channel === "all" || !ch.selectable);

  // Ringkasan periode (mirror reports_screen.dart: hero Laba + grid KPI).
  // Periode bersama semua laporan (mirror ReportsController mobile).
  const period = useReportPeriod();
  const range = period.range;
  const [revenue, setRevenue] = useState<Revenue>(() => toRevenue({}));
  // Periode lalu dengan panjang yang sama; null = tak ada pembanding.
  const [prev, setPrev] = useState<Revenue | null>(null);
  const [prevExpense, setPrevExpense] = useState<number | null>(null);
  const [expense, setExpense] = useState({ total: 0 });
  // Rekap Kas & Shift hanya relevan bila tenant mengaktifkan laci/sesi kas
  // (opt-in, default mati) - paritas mobile cash.anyFeatureOn.
  const [cashOn, setCashOn] = useState(false);
  useEffect(() => {
    api
      .get("/admin/cash/settings")
      .then((r) =>
        setCashOn(
          Boolean(r.data?.cash_session_enabled || r.data?.cash_drawer_enabled),
        ),
      )
      .catch(() => setCashOn(false));
  }, []);
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const params = { from: range.from, to: range.to, page: 1, page_size: 1 };
      const p = prevRange({ from: range.from, to: range.to, preset: "custom" });
      const [rev, exp, prevExp] = await Promise.all([
        api.get("/reports/revenue", {
          params: { ...params, prev_from: p.from, prev_to: p.to, ...ch.params },
        }),
        showLaba
          ? api.get("/reports/expenses", { params })
          : Promise.resolve({ data: {} }),
        // Biaya periode lalu supaya laba dibandingkan dengan laba. Gagal →
        // pembanding laba disembunyikan, laporan tetap tampil.
        showLaba
          ? api
              .get("/reports/expenses", { params: { ...params, from: p.from, to: p.to } })
              .catch(() => null)
          : Promise.resolve(null),
      ]);
      const rs = rev.data?.summary || {};
      const es = exp.data?.summary || {};
      setRevenue(toRevenue(rs));
      setExpense({ total: toExpense(es) });
      setPrev(rs.prev_summary ? toRevenue(rs.prev_summary) : null);
      setPrevExpense(prevExp ? toExpense(prevExp.data?.summary || {}) : null);
    } catch {
      // Diamkan: hero/KPI opsional; daftar laporan tetap bisa dibuka.
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [range.from, range.to, showLaba, ch.channel]);

  useEffect(() => {
    void load();
  }, [load]);

  // Laba kotor = pendapatan DITERIMA − biaya (paritas report.dart: laba = diterima − biaya).
  // Dulu pakai omzet (revenue.total) → angka web lebih besar dari mobile saat ada piutang,
  // dan tak konsisten dgn subtitle hero yang sudah menulis "Diterima − Biaya".
  const laba = useMemo(
    () => revenue.paid - expense.total,
    [revenue.paid, expense.total],
  );
  const labaPositive = laba >= 0;
  const prevLaba = prev && prevExpense != null ? prev.paid - prevExpense : null;
  const labaDelta = prevLaba != null ? deltaPct(laba, prevLaba) : null;
  const compareRows: CompareRow[] = prev
    ? [
        { label: "Omzet", cur: revenue.total, prev: prev.total, money: true },
        { label: "Diterima", cur: revenue.paid, prev: prev.paid, money: true },
        ...(showLaba && prevLaba != null && prevExpense != null
          ? [
              { label: "Laba kotor", cur: laba, prev: prevLaba, money: true },
              { label: "Biaya", cur: expense.total, prev: prevExpense, money: true, invert: true },
            ]
          : []),
        { label: "Transaksi", cur: revenue.entries, prev: prev.entries },
        ...(revenue.customers > 0 || prev.customers > 0
          ? [{ label: "Pelanggan", cur: revenue.customers, prev: prev.customers }]
          : []),
      ]
    : [];

  // KPI - paritas _kpi mobile: ikon berwarna + label + nilai. Tanpa oranye:
  // Piutang pakai biru brand (bukan amber) sesuai arah palet terbaru.
  const kpis: {
    label: string;
    value: string;
    icon: LucideIcon;
    color: string;
    delta: number | null;
    invert?: boolean;
  }[] = [
    {
      label: "Omzet",
      value: formatIDR(revenue.total),
      icon: TrendingUp,
      color: "text-[var(--bookinaja-600)]",
      delta: prev && deltaPct(revenue.total, prev.total),
    },
    {
      label: "Diterima",
      value: formatIDR(revenue.paid),
      icon: CheckCircle2,
      color: "text-emerald-600",
      delta: prev && deltaPct(revenue.paid, prev.paid),
    },
    {
      label: "Piutang",
      value: formatIDR(revenue.outstanding),
      icon: Hourglass,
      color: "text-[var(--bookinaja-600)]",
      delta: prev && deltaPct(revenue.outstanding, prev.outstanding),
      invert: true,
    },
    {
      label: "Transaksi",
      value: String(revenue.entries),
      icon: ReceiptText,
      color: "text-slate-700 dark:text-slate-200",
      delta: prev && deltaPct(revenue.entries, prev.entries),
    },
  ];

  // Deskripsi & ketersediaan tile mengikuti mode (mirror reports_screen.dart):
  // sumber pemasukan = booking vs penjualan langsung; Rekap Kas hanya saat
  // laci/sesi kas diaktifkan tenant (tanpa itu laporannya selalu kosong).
  const incomeSource =
    bookingEnabled && posActive
      ? "booking dan penjualan langsung"
      : bookingEnabled
        ? "booking"
        : "penjualan langsung";
  const showCash = cashOn;

  // Urutan & isi mengikuti daftar _Home mobile (reports_screen.dart):
  // Ringkasan Penjualan → Rekap Kas → Transaksi → Piutang → Pengeluaran →
  // Pelanggan → Pembatalan → Laba rugi → Okupansi → Transaksi dihapus → Stok.
  // Terlaris disatukan ke Laporan Penjualan (section Produk/Layanan) - paritas mobile.
  const allReportMenus: ReportMenu[] = [
    {
      title: "Laporan Penjualan",
      description: `Omzet, penerimaan per metode, tren harian & terlaris dari ${incomeSource}.`,
      href: "/admin/reports/sales",
      icon: TrendingUp,
    },
    {
      title: "Uang Masuk",
      description:
        "Semua pembayaran yang diterima per tanggal bayar, termasuk DP untuk jadwal mendatang.",
      href: "/admin/reports/cash-in",
      icon: ArrowDownToLine,
    },
    {
      title: "Promo & Voucher",
      description: "Potongan promo, pemakaian per kode & transaksi berpromo.",
      href: "/admin/reports/promo",
      icon: Tag,
    },
    ...(showCash
      ? [
          {
            title: "Rekap Kas & Shift",
            description:
              "Riwayat sesi kas (shift) per hari, modal awal, penjualan, kas masuk/keluar, dan selisih tutup buku.",
            href: "/admin/reports/cash-sessions",
            icon: Calculator,
          } satisfies ReportMenu,
        ]
      : []),
    {
      title: "Transaksi",
      description: `Semua nota & status bayar dari ${incomeSource}.`,
      href: "/admin/reports/transactions",
      icon: ReceiptText,
    },
    {
      title: "Piutang",
      description:
        "Umur sisa tagihan saat ini per rentang 0–7 / 8–30 / >30 hari.",
      href: "/admin/reports/receivables",
      icon: Coins,
    },
    {
      title: "Pengeluaran",
      description:
        "Catatan biaya operasional berdasarkan kategori, supplier, tanggal, dan nominal.",
      href: "/admin/reports/expenses",
      icon: Wallet,
    },
    {
      title: "Pelanggan",
      description: bookingEnabled
        ? "Daftar pelanggan, kontak, total kunjungan, belanja, dan aktivitas terakhir."
        : "Daftar pelanggan, kontak, total belanja, dan aktivitas terakhir.",
      href: "/admin/reports/customers",
      icon: Users,
    },
    {
      title: "Pembatalan & refund",
      description: "Nota yang dibatalkan, no-show, atau perlu refund.",
      href: "/admin/reports/cancellations",
      icon: Ban,
    },
    {
      title: "Laba & rugi",
      description:
        "Pendapatan diterima dikurangi biaya untuk periode terpilih, lengkap dengan margin.",
      href: "/admin/reports/profit-loss",
      icon: Scale,
    },
    {
      title: "Okupansi",
      description:
        bookingEnabled && posActive
          ? "Pemakaian resource & meja per periode."
          : bookingEnabled
            ? "Pemakaian resource per periode."
            : "Pemakaian meja per periode.",
      href: "/admin/reports/occupancy",
      icon: Gauge,
    },
    ...(canSeeDeleted
      ? [
          {
            title: "Transaksi dihapus",
            description:
              "Audit nota yang dihapus (soft-delete) untuk pemeriksaan.",
            href: "/admin/reports/deleted",
            icon: Trash2,
          } satisfies ReportMenu,
        ]
      : []),
    ...(canSeeStock
      ? [
          {
            title: "Stok",
            description: "Sisa, nilai stok & status",
            href: "/admin/reports/stock",
            icon: Boxes,
          } satisfies ReportMenu,
        ]
      : []),
  ];
  const SALES_REPORTS = [
    "/admin/reports/sales",
    "/admin/reports/transactions",
    "/admin/reports/cash-in",
  ];
  const reportMenus = fullReports
    ? allReportMenus
    : allReportMenus.filter((m) => SALES_REPORTS.includes(m.href));

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      {/* Judul + pemilih periode (preset chips + rentang khusus) - paritas mobile */}
      <header className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
            Laporan
          </h1>
          {fullReports && (
            <Link
              href="/admin/reports/recap"
              className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bookinaja-50)] px-3 py-1.5 text-sm font-bold text-[var(--bookinaja-600)] transition hover:bg-[var(--bookinaja-100)] dark:bg-white/10 dark:text-white"
            >
              <Sparkles className="h-4 w-4" />
              Rekap
            </Link>
          )}
        </div>
        <ReportPeriodBar period={period} />
        {ch.selectable && <ReportChannelFilter channel={ch.channel} onChange={ch.setChannel} />}
      </header>

      {/* Hero Laba - gradient biru brand (paritas _labaHero mobile) */}
      {showLaba && (
        <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
          <div className="flex items-center gap-2">
            <Wallet className="h-4 w-4 text-white/70" />
            <span className="text-xs font-medium text-white/70">
              {labaPositive ? "Laba kotor" : "Rugi"}
            </span>
            {!loading && labaDelta != null && (
              <span className="ml-auto rounded-full bg-white/20 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white">
                {labaDelta >= 0 ? "▲" : "▼"} {Math.abs(labaDelta).toFixed(0)}%
              </span>
            )}
          </div>
          {loading ? (
            <Skeleton className="mt-3 h-9 w-56 bg-white/20" />
          ) : (
            <>
              <p className="mt-2 text-3xl font-extrabold text-white">
                {formatIDR(laba)}
              </p>
              <p className="mt-1 text-xs text-white/70">
                Diterima {formatIDR(revenue.paid)} − Biaya{" "}
                {formatIDR(expense.total)}
              </p>
            </>
          )}
        </div>
      )}

      {/* KPI grid (paritas _kpi mobile: ikon berwarna + label + nilai) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi) => {
          const Icon = kpi.icon;
          return (
            <Card
              key={kpi.label}
              className="@container rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm dark:border-white/10 dark:bg-slate-950"
            >
              <div className="flex items-center gap-1.5">
                <Icon className={cn("h-4 w-4 shrink-0", kpi.color)} />
                <p className="min-w-0 flex-1 truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </p>
                {!loading && kpi.delta != null && (
                  <DeltaText pct={kpi.delta} invert={kpi.invert} />
                )}
              </div>
              {loading ? (
                <Skeleton className="mt-2.5 h-6 w-20" />
              ) : (
                // Nilai menyusut mengikuti lebar kartu (container query) → tak
                // terpotong & tak melipat, selaras FittedBox di mobile.
                <p className="mt-2 whitespace-nowrap text-[clamp(0.8rem,9cqi,1.125rem)] font-bold tabular-nums text-slate-950 dark:text-white">
                  {kpi.value}
                </p>
              )}
            </Card>
          );
        })}
      </section>

      {!loading && prev && <CompareCard rows={compareRows} />}

      <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
        Laporan
      </p>

      <section className="flex flex-col gap-3">
        {reportMenus.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href} className="block">
              <Card className="group rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:hover:border-white/20">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-500)]/15 dark:text-[var(--bookinaja-300)]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                      {item.title}
                    </h2>
                    <p className="mt-0.5 truncate text-xs leading-5 text-slate-500 dark:text-slate-400">
                      {item.description}
                    </p>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-slate-600 dark:group-hover:text-slate-200" />
                </div>
              </Card>
            </Link>
          );
        })}
      </section>
    </div>
  );
}
