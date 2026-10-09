"use client";

"use client";

import Link from "next/link";
import {
  Ban,
  Boxes,
  ChevronRight,
  Coins,
  Gauge,
  ReceiptText,
  Scale,
  Trash2,
  Users,
  Wallet,
  Calculator,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { canAccessAdminRoute, hasPermission } from "@/lib/admin-access";

type ReportMenu = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
};

export default function ReportsIndexPage() {
  const { appMode, kasirEnabled, user } = useAdminSession();
  const bookingEnabled = appMode !== "pos_only";
  const posActive = appMode !== "booking_only";
  // Audit "Transaksi dihapus" hanya utk yg dipercaya menghapus (owner/staf
  // berizin) — selaras gating endpoint /reports/deleted.
  const canSeeDeleted = hasPermission(user, ["bookings.delete", "orders.delete"]);
  // "Stok" = akses modul Inventory yang sudah ada (gated plan + izin baca).
  const canSeeStock = canAccessAdminRoute("/admin/inventory", user);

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
      <header className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-slate-950">
        <p className="text-[11px] font-semibold uppercase tracking-[0.2em] text-slate-500">
          Operasional
        </p>
        <h1 className="mt-2 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Laporan
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-slate-500 dark:text-slate-400">
          {showCash
            ? "Pantau pemasukan, pengeluaran, pelanggan, dan rekap kas dalam satu tempat."
            : "Pantau pemasukan, pengeluaran, dan pelanggan dalam satu tempat."}
        </p>
      </header>

      <p className="px-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400">
        Laporan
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
