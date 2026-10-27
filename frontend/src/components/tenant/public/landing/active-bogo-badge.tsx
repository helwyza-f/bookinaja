"use client";

import { useEffect, useState } from "react";
import { Gift, Info, CalendarClock } from "lucide-react";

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
type PublicBogo = {
  name?: string;
  days?: number[];
  start_minute?: number;
  end_minute?: number;
  buy_qty?: number;
  get_qty?: number;
};

const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

// Label ringkas promo (beli N gratis M).
function promoLabel(p: PublicBogo): string {
  const b = Number(p.buy_qty ?? 1);
  const g = Number(p.get_qty ?? 1);
  return b === 1 && g === 1
    ? "Beli 1 gratis 1 di jam sama"
    : `Beli ${b} gratis ${g} di jam sama`;
}

// Hari berlaku — kosong / semua 7 hari = "Setiap hari".
function formatDays(days?: number[]): string {
  const list = (days ?? []).filter((d) => d >= 0 && d <= 6);
  if (list.length === 0 || list.length >= 7) return "Setiap hari";
  const sorted = [...new Set(list)].sort((a, b) => a - b);
  return sorted.map((d) => DAY_LABELS[d]).join(", ");
}

function clock(min: number): string {
  const h = Math.floor(min / 60);
  const m = min % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

// Jam berlaku — 00:00–24:00 penuh = "sepanjang jam operasional".
function formatWindow(startMin?: number, endMin?: number): string {
  const s = Number.isFinite(startMin) ? Number(startMin) : 0;
  const e = Number.isFinite(endMin) ? Number(endMin) : 1440;
  if (s <= 0 && e >= 1440) return "sepanjang jam operasional";
  return `${clock(s)}–${clock(e)}`;
}

export function ActiveBogoBadge({
  tenantId,
  className,
}: {
  tenantId?: string;
  className?: string;
}) {
  const [promo, setPromo] = useState<PublicBogo | null>(null);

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
        setPromo(items[0]);
      } catch {
        /* diam-diam: badge opsional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!promo) return null;

  const label = promoLabel(promo);
  const promoName = String(promo.name ?? "").trim();
  const berlaku = `${formatDays(promo.days)} · ${formatWindow(promo.start_minute, promo.end_minute)}`;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            "flex w-full items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-center transition-colors hover:bg-emerald-100 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:hover:bg-emerald-500/15",
            className,
          )}
        >
          <Gift className="h-5 w-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
          <span className="flex-1 text-center text-sm font-bold text-emerald-800 dark:text-emerald-200">
            {label}
          </span>
          <Info className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="center" className="w-80 text-sm">
        {promoName && (
          <p className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
            <Gift className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
            {promoName}
          </p>
        )}
        <p
          className={cn(
            "flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400",
            promoName ? "mt-1" : "",
          )}
        >
          <CalendarClock className="h-3.5 w-3.5 shrink-0" />
          Berlaku: {berlaku}
        </p>
        <p className="mb-2 mt-3 text-xs font-bold uppercase tracking-wide text-slate-400 dark:text-slate-500">
          Cara pakai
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
