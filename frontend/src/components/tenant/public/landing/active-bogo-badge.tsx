"use client";

import { useEffect, useState } from "react";
import { Gift, Info } from "lucide-react";

import api from "@/lib/api";
import { cn } from "@/lib/utils";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

// Badge promo BOGO (beli 1 gratis 1 di jam sama) yang sedang aktif untuk tenant.
// Informasional di landing — detail & harga pastinya muncul di ringkasan booking.
// Sumber: GET /public/bogo-promos?tenant_id=.
type PublicBogo = { buy_qty?: number; get_qty?: number };

export function ActiveBogoBadge({
  tenantId,
  className,
}: {
  tenantId?: string;
  className?: string;
}) {
  const [label, setLabel] = useState<string>("");

  useEffect(() => {
    if (!tenantId) return;
    let alive = true;
    (async () => {
      try {
        const res = await api.get(`/public/bogo-promos?tenant_id=${tenantId}`);
        if (!alive) return;
        const items: PublicBogo[] = Array.isArray(res.data?.items)
          ? res.data.items
          : [];
        if (items.length === 0) return;
        const b = Number(items[0]?.buy_qty ?? 1);
        const g = Number(items[0]?.get_qty ?? 1);
        setLabel(
          b === 1 && g === 1
            ? "Beli 1 gratis 1 di jam sama"
            : `Beli ${b} gratis ${g} di jam sama`,
        );
      } catch {
        /* diam-diam: badge opsional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!label) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-left transition-colors hover:bg-emerald-100 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15",
            className,
          )}
        >
          <Gift className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="flex-1 text-sm font-bold text-emerald-800 dark:text-emerald-200">
            {label}
          </span>
          <Info className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-80 text-sm">
        <p className="mb-3 flex items-center gap-2 font-bold text-slate-900 dark:text-white">
          <Gift className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
          Cara pakai promo
        </p>
        <ol className="space-y-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
          <li>1. Pesan yang pertama seperti biasa.</li>
          <li>
            2. Pesan lagi di tanggal, jam mulai & durasi yang sama persis (boleh
            pilih yang beda).
          </li>
          <li>
            3. Yang berikutnya otomatis GRATIS — potongan muncul di ringkasan
            sebelum bayar. Tak perlu kode.
          </li>
        </ol>
        <p className="mt-3 rounded-xl bg-emerald-50 p-2.5 text-xs font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
          Cocok untuk ramai-ramai: ajak teman atau pesan 2 sekaligus di jam yang
          sama.
        </p>
      </PopoverContent>
    </Popover>
  );
}
