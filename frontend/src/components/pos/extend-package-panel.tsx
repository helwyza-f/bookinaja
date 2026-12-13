"use client";

// Panel perpanjang sesi dgn pilihan paket (admin). Tiap paket dicek terhadap
// aturannya (jam & hari) untuk potongan tambahan [selesai kini → selesai baru];
// paket yang tak cocok dikunci beserta alasannya. Backend tetap memvalidasi
// ulang + bentrok dgn booking berikutnya.

import { useMemo, useState } from "react";
import { CalendarClock, Check, Lock, Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { bookingEndDate, isInterdayUnit, maxInterdayUnits, unitWord } from "@/lib/price-units";

export type ExtendPackageRule = {
  id: string;
  name: string;
  price: number;
  unit_duration: number;
  price_unit?: string;
  time_from?: string;
  time_to?: string;
  days?: number[];
};

const DAY_SHORT = ["", "Sen", "Sel", "Rab", "Kam", "Jum", "Sab", "Min"];
const MAX_UNITS = 8;

function clockMin(v?: string) {
  if (!v) return null;
  if (v === "24:00") return 1440;
  const [h, m] = v.split(":").map(Number);
  return Number.isFinite(h) && Number.isFinite(m) ? h * 60 + m : null;
}

function hm(min: number) {
  const m = ((min % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

/** "+2 bulan" utk paket inter-hari, "+1 jam 30 mnt" utk paket per jam/sesi. */
export function fmtPackageDuration(p: ExtendPackageRule, qty: number) {
  if (isInterdayUnit(p.price_unit)) return `${qty} ${unitWord(p.price_unit)}`;
  return fmtDuration(qty * Number(p.unit_duration || 60));
}

export function fmtDuration(m: number) {
  if (m % 60 === 0) return `${m / 60} jam`;
  if (m > 60) return `${Math.floor(m / 60)} jam ${m % 60} mnt`;
  return `${m} mnt`;
}

// Menit-dalam-hari & hari ISO dari waktu selesai, di zona waktu tenant.
function localEnd(iso?: string, tz?: string) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: tz || "Asia/Jakarta",
    hour: "2-digit",
    minute: "2-digit",
    weekday: "short",
    hourCycle: "h23",
  }).formatToParts(d);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || "";
  const wd = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(get("weekday")) + 1;
  return { min: Number(get("hour")) * 60 + Number(get("minute")), weekday: wd || 1 };
}

// Jumlah unit maksimum yang lolos aturan paket (0 = paket terkunci) + alasan.
function evaluate(p: ExtendPackageRule, end: { min: number; weekday: number } | null) {
  // Sewa harian s/d tahunan memang melintasi hari: tak ada batas tengah malam
  // / jam paket; bentrok dgn booking berikutnya dicek backend.
  if (isInterdayUnit(p.price_unit)) {
    return { max: Math.min(maxInterdayUnits(p.price_unit), MAX_UNITS), reason: "" };
  }
  const dur = Math.max(Number(p.unit_duration || 60), 1);
  if (!end) return { max: MAX_UNITS, reason: "" };
  if (p.days && p.days.length > 0 && !p.days.includes(end.weekday)) {
    return { max: 0, reason: `Hanya ${p.days.map((d) => DAY_SHORT[d]).join(", ")}` };
  }
  const from = clockMin(p.time_from);
  const to = clockMin(p.time_to);
  let limit = 1440;
  if (from != null && to != null) {
    if (end.min < from || end.min >= to) return { max: 0, reason: `Hanya ${p.time_from}–${p.time_to}` };
    limit = to;
  }
  const max = Math.min(Math.floor((limit - end.min) / dur), MAX_UNITS);
  if (max <= 0) {
    return { max: 0, reason: from != null ? `Tak muat sebelum ${p.time_to}` : "Lewat tengah malam" };
  }
  return { max, reason: "" };
}

export function ExtendPackagePanel({
  packages,
  currentId,
  endTime,
  timezone,
  submitting,
  onSubmit,
}: {
  packages: ExtendPackageRule[];
  currentId?: string | null;
  endTime?: string;
  timezone?: string;
  submitting?: boolean;
  onSubmit: (count: number, pkg: ExtendPackageRule) => void;
}) {
  const end = useMemo(() => localEnd(endTime, timezone), [endTime, timezone]);
  const rows = useMemo(() => {
    const list = packages.map((p) => ({ p, ...evaluate(p, end), current: p.id === currentId }));
    // Paket booking dulu, lalu yang tersedia, lalu yang terkunci.
    return list.sort((a, b) => Number(b.current) - Number(a.current) || Number(b.max > 0) - Number(a.max > 0));
  }, [packages, end, currentId]);

  const firstOk = rows.find((r) => r.max > 0);
  const [selectedId, setSelectedId] = useState<string | null>(firstOk?.p.id ?? null);
  const [count, setCount] = useState(1);
  const sel = rows.find((r) => r.p.id === selectedId && r.max > 0) ?? null;
  const qty = sel ? Math.min(count, sel.max) : 0;
  const addMin = sel ? qty * Number(sel.p.unit_duration || 60) : 0;
  const addLabel = sel ? fmtPackageDuration(sel.p, qty) : "";
  // Inter-hari: tampilkan tanggal selesai baru (bulan kalender, sama dgn backend).
  const newEndLabel =
    sel && isInterdayUnit(sel.p.price_unit) && endTime
      ? bookingEndDate(new Date(endTime), sel.p.price_unit, sel.p.unit_duration, qty).toLocaleDateString("id-ID", {
          day: "numeric",
          month: "short",
          year: "numeric",
          timeZone: timezone || "Asia/Jakarta",
        })
      : null;
  const total = sel ? qty * Number(sel.p.price || 0) : 0;
  const rp = (n: number) => `Rp ${new Intl.NumberFormat("id-ID").format(n)}`;

  return (
    <div className="space-y-4">
      {end ? (
        <div className="flex items-center gap-2 rounded-2xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-white/[0.04] dark:text-slate-300">
          <CalendarClock className="h-4 w-4 shrink-0" />
          Sesi selesai pukul <span className="font-semibold text-slate-900 dark:text-white">{hm(end.min)}</span>. Paket
          dicek sesuai jam & hari berlakunya.
        </div>
      ) : null}

      {/* Satu scroll saja (milik sheet) - daftar tak punya scroll sendiri. */}
      <div className="space-y-2">
        {rows.map(({ p, max, reason, current }) => {
          const on = sel?.p.id === p.id;
          const locked = max === 0;
          const rule =
            p.time_from && p.time_to ? `${p.time_from}–${p.time_to}` : p.days?.length ? "" : "Semua jam";
          return (
            <button
              key={p.id}
              type="button"
              disabled={locked}
              onClick={() => {
                setSelectedId(p.id);
                setCount(1);
              }}
              className={cn(
                "flex w-full items-center gap-3 rounded-2xl border px-3.5 py-3 text-left transition",
                on
                  ? "border-blue-500 bg-blue-50 ring-1 ring-blue-500 dark:border-blue-400 dark:bg-blue-500/10"
                  : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.03]",
                locked && "cursor-not-allowed opacity-55 hover:border-slate-200",
              )}
            >
              <div
                className={cn(
                  "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                  on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-300 dark:border-white/20",
                )}
              >
                {on ? <Check className="h-3 w-3" /> : locked ? <Lock className="h-3 w-3 text-slate-400" /> : null}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate text-sm font-semibold text-slate-950 dark:text-white">{p.name}</span>
                  {current ? (
                    <span className="rounded-full bg-slate-900 px-2 py-0.5 text-[10px] font-semibold text-white dark:bg-white dark:text-slate-900">
                      Paket booking
                    </span>
                  ) : null}
                </div>
                <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  {fmtPackageDuration(p, 1)}
                  {rule ? ` · ${rule}` : ""}
                  {p.days?.length ? ` · ${p.days.map((d) => DAY_SHORT[d]).join(", ")}` : ""}
                </div>
                {locked ? <div className="mt-1 text-xs font-medium text-rose-600">{reason}</div> : null}
              </div>
              <div className="shrink-0 text-right text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {rp(Number(p.price || 0))}
              </div>
            </button>
          );
        })}
      </div>

      {/* Ringkasan + tombol menempel di bawah sheet saat daftar di-scroll. */}
      <div className="sticky bottom-0 -mx-4 space-y-2 border-t border-slate-100 bg-white/95 px-4 pb-1 pt-3 backdrop-blur dark:border-white/10 dark:bg-[#0b1020]/95">
      {sel ? (
        <div className="rounded-2xl border border-slate-200 p-3.5 dark:border-white/10">
          <div className="flex items-center justify-between gap-3">
            <div className="text-sm font-semibold text-slate-900 dark:text-white">Jumlah</div>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-xl"
                disabled={qty <= 1}
                onClick={() => setCount(Math.max(1, qty - 1))}
              >
                <Minus className="h-4 w-4" />
              </Button>
              <span className="w-8 text-center text-base font-bold tabular-nums">{qty}</span>
              <Button
                type="button"
                size="icon"
                variant="outline"
                className="h-9 w-9 rounded-xl"
                disabled={qty >= sel.max}
                onClick={() => setCount(Math.min(sel.max, qty + 1))}
              >
                <Plus className="h-4 w-4" />
              </Button>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2 text-center">
            <Stat label="Tambah" value={`+${addLabel}`} />
            <Stat label="Selesai jadi" value={newEndLabel ?? (end ? hm(end.min + addMin) : "-")} />
            <Stat label="Biaya" value={`+${rp(total)}`} accent />
          </div>
        </div>
      ) : (
        <p className="text-center text-sm text-slate-500">Tidak ada paket yang bisa ditambahkan saat ini.</p>
      )}

      <Button
        className="h-12 w-full rounded-2xl bg-blue-600 text-white hover:bg-blue-500"
        disabled={!sel || submitting}
        onClick={() => sel && onSubmit(qty, sel.p)}
      >
        {sel ? `Tambah ${addLabel} · ${rp(total)}` : "Pilih paket"}
      </Button>
      <p className="text-center text-[11px] text-slate-400">Ditolak otomatis bila bentrok dengan booking berikutnya.</p>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="rounded-xl bg-slate-50 px-2 py-2 dark:bg-white/[0.04]">
      <div className="text-[10px] font-medium uppercase tracking-wide text-slate-500">{label}</div>
      <div className={cn("mt-0.5 text-sm font-bold tabular-nums", accent ? "text-blue-600" : "text-slate-900 dark:text-white")}>
        {value}
      </div>
    </div>
  );
}
