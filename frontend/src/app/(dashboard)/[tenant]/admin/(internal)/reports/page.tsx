"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import {
  Ban,
  Boxes,
  ChevronRight,
  Coins,
  Gauge,
  Hourglass,
  ReceiptText,
  RefreshCcw,
  Scale,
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

const isoDate = (d: Date) => d.toISOString().slice(0, 10);
function monthRange() {
  const now = new Date();
  return { from: isoDate(new Date(now.getFullYear(), now.getMonth(), 1)), to: isoDate(now) };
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
  const [range, setRange] = useState(monthRange);
  const [revenue, setRevenue] = useState({ total: 0, paid: 0, outstanding: 0, entries: 0 });
  const [expense, setExpense] = useState({ total: 0 });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);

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

  const laba = useMemo(() => revenue.total - expense.total, [revenue.total, expense.total]);
  const labaPositive = laba >= 0;

  const kpis = [
    { label: "Omzet", value: formatIDR(revenue.total) },
    { label: "Diterima", value: formatIDR(revenue.paid) },
    { label: "Piutang", value: formatIDR(revenue.outstanding) },
    { label: "Transaksi", value: String(revenue.entries) },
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

  const reportMenus: ReportMenu[] = [
    {
      title: "Pendapatan",
      description: `Ringkasan pemasukan dari ${incomeSource}, lengkap dengan total dibayar dan sisa tagihan.`,
      href: "/admin/reports/revenue",
      icon: TrendingUp,
    },
    {
      title: "Pengeluaran",
      description: "Catatan biaya operasional berdasarkan kategori, supplier, tanggal, dan nominal.",
      href: "/admin/reports/expenses",
      icon: Wallet,
    },
    {
      title: "Laba rugi",
      description: "Omzet dikurangi pengeluaran untuk periode terpilih, lengkap dengan margin.",
      href: "/admin/reports/profit-loss",
      icon: Scale,
    },
    {
      title: "Semua transaksi",
      description: `Arus transaksi harian dari ${incomeSource}.`,
      href: "/admin/reports/transactions",
      icon: ReceiptText,
    },
    {
      title: "Piutang (belum lunas)",
      description: "Umur sisa tagihan saat ini per rentang 0–7 / 8–30 / >30 hari.",
      href: "/admin/reports/receivables",
      icon: Coins,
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
    {
      title: "Pembatalan & refund",
      description: "Nota yang dibatalkan, no-show, atau perlu refund.",
      href: "/admin/reports/cancellations",
      icon: Ban,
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
  ];

  return (
    <div className="space-y-4 p-4 md:p-6">
      <header className="flex flex-col gap-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-slate-950 md:flex-row md:items-end md:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
            Operasional
          </p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
            Laporan
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Input
            type="date"
            value={range.from}
            onChange={(e) => setRange((r) => ({ ...r, from: e.target.value }))}
            className="rounded-xl"
          />
          <span className="text-sm text-slate-400">—</span>
          <Input
            type="date"
            value={range.to}
            onChange={(e) => setRange((r) => ({ ...r, to: e.target.value }))}
            className="rounded-xl"
          />
          <button
            type="button"
            onClick={load}
            disabled={refreshing}
            className="flex h-10 items-center gap-2 rounded-xl border border-slate-200 px-3 text-sm font-medium text-slate-600 transition hover:bg-slate-50 disabled:opacity-60 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5"
          >
            <RefreshCcw className={cn("h-4 w-4", refreshing && "animate-spin")} />
            Muat ulang
          </button>
        </div>
      </header>

      {/* Hero Laba (mirror _labaHero mobile) */}
      <Card
        className={cn(
          "rounded-2xl border p-5 shadow-sm",
          labaPositive
            ? "border-emerald-200 bg-emerald-50 dark:border-emerald-500/20 dark:bg-emerald-500/10"
            : "border-rose-200 bg-rose-50 dark:border-rose-500/20 dark:bg-rose-500/10",
        )}
      >
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
          {labaPositive ? "Laba kotor" : "Rugi"} periode ini
        </p>
        {loading ? (
          <Skeleton className="mt-3 h-9 w-56" />
        ) : (
          <>
            <p
              className={cn(
                "mt-2 text-3xl font-semibold",
                labaPositive
                  ? "text-emerald-700 dark:text-emerald-300"
                  : "text-rose-700 dark:text-rose-300",
              )}
            >
              {formatIDR(laba)}
            </p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              Diterima {formatIDR(revenue.paid)} − Biaya {formatIDR(expense.total)}
            </p>
          </>
        )}
      </Card>

      {/* KPI grid (mirror grid _kpi mobile) */}
      <section className="grid grid-cols-2 gap-3 md:grid-cols-4">
        {kpis.map((kpi, index) => (
          <Card
            key={kpi.label}
            className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-slate-950"
          >
            <div className="flex items-center justify-between">
              <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                {kpi.label}
              </p>
              {index === 0 ? (
                <TrendingUp className="h-3.5 w-3.5 text-slate-400" />
              ) : index === 2 ? (
                <Hourglass className="h-3.5 w-3.5 text-slate-400" />
              ) : null}
            </div>
            {loading ? (
              <Skeleton className="mt-3 h-6 w-20" />
            ) : (
              <p className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
                {kpi.value}
              </p>
            )}
          </Card>
        ))}
      </section>

      <p className="px-1 pt-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
        Semua laporan
      </p>

      <section className="space-y-2">
        {reportMenus.map((item) => {
          const Icon = item.icon;
          return (
            <Link key={item.href} href={item.href}>
              <Card className="group rounded-2xl border border-slate-200 bg-white p-3 shadow-sm transition hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-slate-950 dark:hover:border-white/20">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-orange-500/10 text-orange-600 dark:text-orange-400">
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
