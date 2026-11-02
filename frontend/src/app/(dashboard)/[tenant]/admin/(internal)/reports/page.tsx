"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Boxes,
  CalendarDays,
  CheckCircle2,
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
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { canAccessAdminRoute, hasPermission } from "@/lib/admin-access";

type ReportMenu = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
};

const formatIDR = (value?: number) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const isoDate = (d: Date) => {
  const tzOffset = d.getTimezoneOffset() * 60000;
  return new Date(d.getTime() - tzOffset).toISOString().slice(0, 10);
};

// Preset periode — paritas _PeriodHeader mobile (today/yesterday/7d/30d/bulan ini).
type PresetKey = "today" | "yesterday" | "week" | "days30" | "month" | "custom";
const PRESETS: { key: PresetKey; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "yesterday", label: "Kemarin" },
  { key: "week", label: "7 hari" },
  { key: "days30", label: "30 hari" },
  { key: "month", label: "Bulan ini" },
];

function rangeForPreset(key: PresetKey): { from: string; to: string } {
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const minus = (days: number) =>
    new Date(today.getFullYear(), today.getMonth(), today.getDate() - days);
  switch (key) {
    case "today":
      return { from: isoDate(today), to: isoDate(today) };
    case "yesterday":
      return { from: isoDate(minus(1)), to: isoDate(minus(1)) };
    case "week":
      return { from: isoDate(minus(6)), to: isoDate(today) };
    case "days30":
      return { from: isoDate(minus(29)), to: isoDate(today) };
    case "month":
    default:
      return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(today) };
  }
}

export default function ReportsIndexPage() {
  const { appMode, kasirEnabled, user } = useAdminSession();
  const bookingEnabled = appMode !== "pos_only";
  const posActive = appMode !== "booking_only";
  // Audit "Transaksi dihapus" hanya utk yg dipercaya menghapus (owner/staf
  // berizin) — selaras gating endpoint /reports/deleted.
  const canSeeDeleted = hasPermission(user, ["bookings.delete", "orders.delete"]);
  // "Stok" = akses modul Inventory yang sudah ada (gated plan + izin baca).
  const canSeeStock = canAccessAdminRoute("/admin/inventory", user);

  // Ringkasan periode (mirror reports_screen.dart: hero Laba + grid KPI).
  const [preset, setPreset] = useState<PresetKey>("month");
  const [range, setRange] = useState(() => rangeForPreset("month"));
  const [revenue, setRevenue] = useState({ total: 0, paid: 0, outstanding: 0, entries: 0 });
  const [expense, setExpense] = useState({ total: 0 });
  const [loading, setLoading] = useState(true);
  const [, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    try {
      setRefreshing(true);
      const params = { from: range.from, to: range.to, page: 1, page_size: 1 };
      const [rev, exp] = await Promise.all([
        api.get("/reports/revenue", { params }),
        api.get("/reports/expenses", { params }),
      ]);
      const rs = rev.data?.summary || {};
      const es = exp.data?.summary || {};
      setRevenue({
        total: Number(rs.total || 0),
        paid: Number(rs.paid || 0),
        outstanding: Number(rs.outstanding || 0),
        entries: Number(rs.entries || 0),
      });
      setExpense({ total: Number(es.total || 0) });
    } catch {
      // Diamkan: hero/KPI opsional; daftar laporan tetap bisa dibuka.
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [range.from, range.to]);

  useEffect(() => {
    void load();
  }, [load]);

  // Laba kotor = pendapatan DITERIMA − biaya (paritas report.dart: laba = diterima − biaya).
  // Dulu pakai omzet (revenue.total) → angka web lebih besar dari mobile saat ada piutang,
  // dan tak konsisten dgn subtitle hero yang sudah menulis "Diterima − Biaya".
  const laba = useMemo(() => revenue.paid - expense.total, [revenue.paid, expense.total]);
  const labaPositive = laba >= 0;

  // KPI — paritas _kpi mobile: ikon berwarna + label + nilai. Tanpa oranye:
  // Piutang pakai biru brand (bukan amber) sesuai arah palet terbaru.
  const kpis: { label: string; value: string; icon: LucideIcon; color: string }[] = [
    { label: "Omzet", value: formatIDR(revenue.total), icon: TrendingUp, color: "text-[var(--bookinaja-600)]" },
    { label: "Diterima", value: formatIDR(revenue.paid), icon: CheckCircle2, color: "text-emerald-600" },
    { label: "Piutang", value: formatIDR(revenue.outstanding), icon: Hourglass, color: "text-[var(--bookinaja-600)]" },
    { label: "Transaksi", value: String(revenue.entries), icon: ReceiptText, color: "text-slate-700 dark:text-slate-200" },
  ];

  // Deskripsi & ketersediaan tile mengikuti mode (mirror reports_screen.dart):
  // sumber pemasukan = booking vs penjualan langsung; Rekap Kas hanya saat ada
  // aktivitas POS (pos_only / booking_pos dgn walk-in) — booking_only murni
  // tanpa kasir tak punya sesi laci.
  const incomeSource =
    bookingEnabled && posActive
      ? "booking dan penjualan langsung"
      : bookingEnabled
        ? "booking"
        : "penjualan langsung";
  const showCash = posActive || kasirEnabled;

  // Urutan & isi mengikuti daftar _Home mobile (reports_screen.dart):
  // Ringkasan Penjualan → Rekap Kas → Transaksi → Piutang → Pengeluaran →
  // Pelanggan → Pembatalan → Laba rugi → Okupansi → Transaksi dihapus → Stok.
  // Terlaris tidak jadi tile tersendiri — digabung ke dalam Ringkasan Penjualan.
  const reportMenus: ReportMenu[] = [
    {
      title: "Laporan Penjualan",
      description: `Omzet, penerimaan per metode, tren harian & produk/layanan terlaris dari ${incomeSource}.`,
      href: "/admin/reports/sales",
      icon: TrendingUp,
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
              "Riwayat sesi kas (shift) per hari — modal awal, penjualan, kas masuk/keluar, dan selisih tutup buku.",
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
      description: "Umur sisa tagihan saat ini per rentang 0–7 / 8–30 / >30 hari.",
      href: "/admin/reports/receivables",
      icon: Coins,
    },
    {
      title: "Pengeluaran",
      description: "Catatan biaya operasional berdasarkan kategori, supplier, tanggal, dan nominal.",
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
      description: "Pendapatan diterima dikurangi biaya untuk periode terpilih, lengkap dengan margin.",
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
            description: "Audit nota yang dihapus (soft-delete) untuk pemeriksaan.",
            href: "/admin/reports/deleted",
            icon: Trash2,
          } satisfies ReportMenu,
        ]
      : []),
    ...(canSeeStock
      ? [
          {
            title: "Stok",
            description: "Posisi stok, nilai persediaan, dan pergerakan di modul Inventory.",
            href: "/admin/inventory",
            icon: Boxes,
          } satisfies ReportMenu,
        ]
      : []),
  ];

  const selectPreset = (key: PresetKey) => {
    setPreset(key);
    setRange(rangeForPreset(key));
  };

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 md:p-6">
      {/* Judul + pemilih periode (preset chips + rentang khusus) — paritas mobile */}
      <header className="space-y-3">
        <h1 className="text-2xl font-extrabold tracking-tight text-slate-950 dark:text-white">
          Laporan
        </h1>
        <div className="flex flex-wrap items-center gap-2">
          {PRESETS.map((p) => (
            <button
              key={p.key}
              type="button"
              onClick={() => selectPreset(p.key)}
              className={cn(
                "rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                preset === p.key
                  ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
              )}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1.5 text-xs font-medium text-slate-400">
            <CalendarDays className="h-3.5 w-3.5" />
            Rentang
          </div>
          <Input
            type="date"
            value={range.from}
            onChange={(e) => {
              setPreset("custom");
              setRange((r) => ({ ...r, from: e.target.value }));
            }}
            className="h-9 w-auto rounded-lg text-xs"
          />
          <span className="text-sm text-slate-400">—</span>
          <Input
            type="date"
            value={range.to}
            onChange={(e) => {
              setPreset("custom");
              setRange((r) => ({ ...r, to: e.target.value }));
            }}
            className="h-9 w-auto rounded-lg text-xs"
          />
        </div>
      </header>

      {/* Hero Laba — gradient biru brand (paritas _labaHero mobile) */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-center gap-2">
          <Wallet className="h-4 w-4 text-white/70" />
          <span className="text-xs font-medium text-white/70">
            {labaPositive ? "Laba kotor" : "Rugi"}
          </span>
        </div>
        {loading ? (
          <Skeleton className="mt-3 h-9 w-56 bg-white/20" />
        ) : (
          <>
            <p className="mt-2 text-3xl font-extrabold text-white">{formatIDR(laba)}</p>
            <p className="mt-1 text-xs text-white/70">
              Diterima {formatIDR(revenue.paid)} − Biaya {formatIDR(expense.total)}
            </p>
          </>
        )}
      </div>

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
                <p className="truncate text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {kpi.label}
                </p>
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
