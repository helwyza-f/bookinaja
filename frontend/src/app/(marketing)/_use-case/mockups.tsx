// Mockup UI produk (murni kode, tanpa gambar) untuk hero halaman Solusi.
import { cn } from "@/lib/utils";
import type { UseCaseMode } from "./data";

function Frame({
  title,
  children,
  className,
}: {
  title: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-2xl shadow-blue-900/10 dark:border-slate-800 dark:bg-slate-950",
        className,
      )}
      aria-hidden
    >
      <div className="flex items-center gap-1.5 border-b border-slate-100 px-4 py-2.5 dark:border-slate-800">
        <span className="h-2.5 w-2.5 rounded-full bg-rose-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-amber-400" />
        <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" />
        <span className="ml-3 text-xs font-semibold text-slate-500">{title}</span>
      </div>
      {children}
    </div>
  );
}

const MENU = [
  ["Kopi Susu Aren", "22.000", "from-amber-200 to-orange-300"],
  ["Americano", "18.000", "from-stone-300 to-amber-400"],
  ["Matcha Latte", "25.000", "from-lime-200 to-emerald-300"],
  ["Croissant", "20.000", "from-yellow-200 to-amber-300"],
  ["Red Velvet", "25.000", "from-rose-200 to-red-300"],
  ["French Fries", "18.000", "from-yellow-100 to-yellow-300"],
] as const;

export function PosMockup({ className }: { className?: string }) {
  return (
    <Frame title="Kasir" className={className}>
      <div className="grid grid-cols-[1fr_150px] sm:grid-cols-[1fr_180px]">
        <div className="p-3">
          <div className="mb-3 flex gap-1.5">
            {["Semua", "Kopi", "Non-kopi", "Makanan"].map((c, i) => (
              <span
                key={c}
                className={cn(
                  "rounded-full px-2.5 py-1 text-[10px] font-semibold",
                  i === 0
                    ? "bg-blue-600 text-white"
                    : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
                )}
              >
                {c}
              </span>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-2">
            {MENU.map(([name, price, g]) => (
              <div
                key={name}
                className="rounded-lg border border-slate-100 p-1.5 dark:border-slate-800"
              >
                <div className={cn("aspect-square rounded-md bg-gradient-to-br", g)} />
                <div className="mt-1 truncate text-[10px] font-semibold text-slate-800 dark:text-slate-100">
                  {name}
                </div>
                <div className="text-[10px] text-slate-500">{price}</div>
              </div>
            ))}
          </div>
        </div>
        <div className="flex flex-col border-l border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
          <div className="text-[11px] font-bold text-slate-800 dark:text-slate-100">
            Pesanan · Meja 4
          </div>
          {[
            ["2× Kopi Susu Aren", "44.000"],
            ["1× Croissant", "20.000"],
            ["1× Matcha Latte", "25.000"],
          ].map(([n, p]) => (
            <div key={n} className="mt-2 flex justify-between gap-2 text-[10px]">
              <span className="truncate text-slate-600 dark:text-slate-300">{n}</span>
              <span className="font-semibold text-slate-800 dark:text-slate-100">{p}</span>
            </div>
          ))}
          <div className="mt-auto border-t border-dashed border-slate-300 pt-2 dark:border-slate-700">
            <div className="flex justify-between text-[11px] font-bold text-slate-900 dark:text-white">
              <span>Total</span>
              <span>89.000</span>
            </div>
            <div className="mt-2 rounded-lg bg-blue-600 py-1.5 text-center text-[11px] font-bold text-white">
              Bayar · QRIS
            </div>
          </div>
        </div>
      </div>
    </Frame>
  );
}

const HOURS = ["09", "10", "11", "12", "13", "14", "15", "16"];
// [mulai, durasi, label, warna] per unit
const SLOTS: [number, number, string, string][][] = [
  [[0, 2, "Rina · Prewed", "bg-blue-600"], [4, 2, "Dimas", "bg-blue-600"]],
  [[1, 1, "Sesi 1 jam", "bg-emerald-500"], [3, 3, "Wisuda (DP)", "bg-amber-500"]],
  [[0, 1, "Andi", "bg-emerald-500"], [2, 2, "Komunitas", "bg-blue-600"], [6, 2, "Maya", "bg-emerald-500"]],
];

export function BookingMockup({
  className,
  units = ["Unit A", "Unit B", "Unit C"],
}: {
  className?: string;
  units?: [string, string, string];
}) {
  return (
    <Frame title="Jadwal hari ini" className={className}>
      <div className="p-3">
        <div className="grid grid-cols-[56px_1fr] text-[9px] text-slate-400">
          <span />
          <div className="grid grid-cols-8">
            {HOURS.map((h) => (
              <span key={h}>{h}.00</span>
            ))}
          </div>
        </div>
        {units.map((u, row) => (
          <div key={u} className="mt-2 grid grid-cols-[56px_1fr] items-center">
            <span className="text-[10px] font-semibold text-slate-700 dark:text-slate-200">{u}</span>
            <div className="relative h-9 rounded-md bg-slate-100 dark:bg-slate-800">
              {SLOTS[row].map(([start, len, label, color]) => (
                <div
                  key={label}
                  className={cn(
                    "absolute inset-y-1 flex items-center truncate rounded px-1.5 text-[9px] font-semibold text-white",
                    color,
                  )}
                  style={{ left: `${(start / 8) * 100}%`, width: `calc(${(len / 8) * 100}% - 3px)` }}
                >
                  {label}
                </div>
              ))}
            </div>
          </div>
        ))}
        <div className="mt-3 flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-900 dark:bg-emerald-950">
          <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
            Booking baru · DP Rp100.000 diterima
          </span>
          <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-bold text-white">
            Lunas DP
          </span>
        </div>
      </div>
    </Frame>
  );
}

export function HeroMockup({
  mode,
  units,
}: {
  mode: UseCaseMode;
  units?: [string, string, string];
}) {
  if (mode === "pos_only") return <PosMockup />;
  if (mode === "booking_only") return <BookingMockup units={units} />;
  return (
    <div>
      <BookingMockup className="mr-10" units={units} />
      <PosMockup className="relative -mt-6 ml-10 hidden sm:block" />
    </div>
  );
}
