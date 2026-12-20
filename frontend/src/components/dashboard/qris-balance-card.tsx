"use client";

// Kartu ringkas saldo Bookinaja Pay di Beranda - paritas
// `widgets/qris_balance_card.dart` mobile. Tersembunyi bila tenant belum
// terverifikasi, tak punya izin pembayaran, atau gagal memuat.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, Wallet } from "lucide-react";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { hasPermission } from "@/lib/admin-access";
import { getBPayOverview, listBPayLedger, type BPayOverview } from "@/lib/bookinaja-pay";
import { cn } from "@/lib/utils";

const rupiah = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

export function QrisBalanceCard({
  refreshKey,
  hidden = false,
}: {
  /** Berubah setiap dashboard selesai menyegarkan data → saldo ikut dimuat ulang. */
  refreshKey?: string;
  /** Ikut tombol mata "sembunyikan omzet". */
  hidden?: boolean;
}) {
  const { user } = useAdminSession();
  const allowed = hasPermission(user, "settings.payments");
  const [data, setData] = useState<{ ov: BPayOverview; net: number; count: number } | null>(null);

  useEffect(() => {
    if (!allowed) return;
    let alive = true;
    (async () => {
      try {
        const ov = await getBPayOverview();
        if (!["verified", "suspended"].includes(ov.account.status)) {
          if (alive) setData(null);
          return;
        }
        const ledger = await listBPayLedger(100).catch(() => []);
        const today = new Date().toDateString();
        const credits = ledger.filter(
          (l) => l.direction === "credit" && new Date(l.created_at).toDateString() === today,
        );
        if (alive) setData({ ov, net: credits.reduce((sum, l) => sum + l.net, 0), count: credits.length });
      } catch {
        // Diam: kartu tak tampil / data lama dibiarkan.
      }
    })();
    return () => {
      alive = false;
    };
  }, [allowed, refreshKey]);

  if (!allowed || !data) return null;
  const { ov, net, count } = data;
  const off = !ov.online_enabled && !ov.kasir_enabled;
  const money = (n: number) => (hidden ? "Rp•••" : rupiah(n));
  const sub = [
    off ? "Nonaktif" : "",
    count > 0 ? `Hari ini +${money(net)} · ${count} transaksi` : "Belum ada transaksi hari ini",
    ov.balance.pending > 0 ? `Menunggu cair ${money(ov.balance.pending)}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <Link
      href="/admin/settings/bookinaja-pay"
      prefetch={false}
      className="flex items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 shadow-sm transition-colors hover:border-slate-300 dark:border-white/10 dark:bg-[#0f0f17] dark:hover:border-white/20"
    >
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
        <Wallet className="h-5 w-5" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-xs text-slate-500 dark:text-slate-400">Saldo Bookinaja Pay</span>
        <span className="block text-lg font-extrabold leading-tight text-slate-950 dark:text-white">
          {money(ov.balance.available + ov.balance.pending)}
        </span>
        <span className={cn("mt-0.5 block text-xs", off ? "text-rose-600 dark:text-rose-400" : "text-slate-500 dark:text-slate-400")}>
          {sub}
        </span>
      </span>
      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400" />
    </Link>
  );
}
