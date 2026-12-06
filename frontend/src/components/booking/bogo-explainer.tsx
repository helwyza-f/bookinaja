"use client";

import { Gift, CalendarClock } from "lucide-react";

import { cn } from "@/lib/utils";

// Subset aman-publik promo BOGO dari GET /public/bogo-promos?tenant_id=.
export type PublicBogo = {
  name?: string;
  days?: number[];
  start_minute?: number;
  end_minute?: number;
  buy_qty?: number;
  get_qty?: number;
};

const DAY_LABELS = ["Min", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab"];

// Label ringkas promo (beli N gratis M di jam sama).
export function bogoLabel(p?: PublicBogo | null): string {
  const b = Number(p?.buy_qty ?? 1);
  const g = Number(p?.get_qty ?? 1);
  return b === 1 && g === 1
    ? "Beli 1 gratis 1 di jam sama"
    : `Beli ${b} gratis ${g} di jam sama`;
}

// Hari berlaku - kosong / semua 7 hari = "Setiap hari".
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

// Jam berlaku - 00:00–24:00 penuh = "sepanjang jam operasional".
function formatWindow(startMin?: number, endMin?: number): string {
  const s = Number.isFinite(startMin) ? Number(startMin) : 0;
  const e = Number.isFinite(endMin) ? Number(endMin) : 1440;
  if (s <= 0 && e >= 1440) return "sepanjang jam operasional";
  return `${clock(s)}–${clock(e)}`;
}

// Teks waktu berlaku gabungan: "<hari> · <jam>".
export function bogoValidity(p?: PublicBogo | null): string {
  return `${formatDays(p?.days)} · ${formatWindow(p?.start_minute, p?.end_minute)}`;
}

// Isi popover "cara pakai promo" BOGO - dipakai di badge landing & flow booking
// agar nama aturan, waktu berlaku, dan langkah pakai konsisten di mana-mana.
export function BogoExplainerContent({ promo }: { promo?: PublicBogo | null }) {
  const promoName = String(promo?.name ?? "").trim();
  return (
    <>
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
        Berlaku: {bogoValidity(promo)}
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
          3. Yang berikutnya otomatis GRATIS - potongan muncul di ringkasan
          sebelum bayar. Tak perlu kode.
        </li>
      </ol>
      <p className="mt-3 rounded-xl bg-emerald-50 p-2.5 text-xs font-medium text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-200">
        Cocok untuk ramai-ramai: ajak teman atau pesan 2 sekaligus di jam yang
        sama.
      </p>
    </>
  );
}
