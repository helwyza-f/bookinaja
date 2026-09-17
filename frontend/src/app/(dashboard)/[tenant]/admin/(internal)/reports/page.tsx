"use client";

import Link from "next/link";
import {
  ChevronRight,
  ReceiptText,
  Users,
  Wallet,
  Calculator,
  TrendingUp,
  type LucideIcon,
} from "lucide-react";
import { Card } from "@/components/ui/card";

type ReportMenu = {
  title: string;
  description: string;
  href: string;
  icon: LucideIcon;
};

const reportMenus: ReportMenu[] = [
  {
    title: "Pendapatan",
    description: "Ringkasan pemasukan dari booking dan penjualan langsung, lengkap dengan total dibayar dan sisa tagihan.",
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
    title: "Semua transaksi",
    description: "Gabungan booking dan penjualan langsung untuk melihat arus transaksi harian.",
    href: "/admin/reports/transactions",
    icon: ReceiptText,
  },
  {
    title: "Pelanggan",
    description: "Daftar pelanggan, kontak, total kunjungan, belanja, dan aktivitas terakhir.",
    href: "/admin/reports/customers",
    icon: Users,
  },
  {
    title: "Rekap Kas & Shift",
    description: "Riwayat sesi kas (shift) per hari — modal awal, penjualan, kas masuk/keluar, dan selisih tutup buku.",
    href: "/admin/reports/cash-sessions",
    icon: Calculator,
  },
];

export default function ReportsIndexPage() {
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
          Pantau pemasukan, pengeluaran, pelanggan, dan rekap kas dalam satu tempat.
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
