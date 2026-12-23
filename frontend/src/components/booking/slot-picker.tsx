"use client";

import { useMemo, useState } from "react";
import { cn } from "@/lib/utils";

/** Slot mulai untuk picker. `startMin` = menit mentah dari 00:00 hari pemesanan;
 *  slot lewat tengah malam (overnight) memakai nilai ≥ 1440 agar bisa dibedakan
 *  dari jam yang sama di hari itu (dipakai untuk pengelompokan "Dini hari"). */
export type PickerSlot = {
  time: string; // label "HH:mm" (sudah di-wrap 0-24j)
  startMin: number;
  available: boolean;
  past: boolean;
};

// Klasifikasi periode jam-mulai - 3 bucket saja (selaras _periodOf mobile) biar
// tab tak sampai 5 & lebih simpel dipindai: Pagi 00:00–12:59 · Siang 13:00–17:59
// (gabung siang+sore) · Malam 18:00–23:59. Slot overnight (≥24j) = LANJUTAN sesi
// malam → ikut "Malam" agar urut tepat setelah 23:xx (grup diurut by menit-mulai).
function periodOf(startMin: number): string {
  if (startMin >= 1440) return "Malam";
  if (startMin < 780) return "Pagi";
  if (startMin < 1080) return "Siang";
  return "Malam";
}

type Group = { name: string; slots: PickerSlot[] };

export function SlotPicker({
  slots,
  selected,
  spanMinutes = 0,
  onSelect,
  accentColor = "var(--bookinaja-600)",
  loading = false,
  onNextDay,
}: {
  slots: PickerSlot[];
  selected: string | null;
  /** Total menit yang ditempati booking (durasi × unit) → highlight rentang. */
  spanMinutes?: number;
  onSelect: (time: string) => void;
  /** Warna aksen (CSS color). Admin: var token; customer: warna tema tenant. */
  accentColor?: string;
  /** Jadwal tanggal ini belum termuat: tampilkan kerangka, jangan pilih tab dulu. */
  loading?: boolean;
  /** Tampilkan tombol ke hari berikutnya saat tak ada slot tersisa. */
  onNextDay?: () => void;
}) {
  const groups: Group[] = useMemo(() => {
    const by = new Map<string, PickerSlot[]>();
    for (const s of slots) {
      const k = periodOf(s.startMin);
      const arr = by.get(k);
      if (arr) arr.push(s);
      else by.set(k, [s]);
    }
    const out = [...by.entries()].map(([name, list]) => ({ name, slots: list }));
    out.sort(
      (a, b) =>
        Math.min(...a.slots.map((s) => s.startMin)) -
        Math.min(...b.slots.map((s) => s.startMin)),
    );
    return out;
  }, [slots]);

  // Tab awal = periode slot terpilih, atau periode pertama yang masih ada slotnya.
  // Begitu user menekan tab / memilih slot, tab tak lagi berpindah sendiri. Beri
  // `key` per tanggal & paket supaya pilihan otomatis diulang saat itu berganti.
  const groupOfSelected = selected
    ? groups.findIndex((g) => g.slots.some((s) => s.time === selected))
    : -1;

  const [pickedName, setPickedName] = useState<string | null>(null);

  // Ikut pindah ke periode slot terpilih saat `selected` berubah dari luar - mis.
  // prefill ?time= dari tap slot di PDP (di-set setelah slot termuat), atau
  // reschedule. Pola "sesuaikan state saat render" (bukan effect): hanya jalan
  // ketika `selected` benar-benar berubah. Klik slot user tak terpengaruh (slot
  // yang bisa diklik hanya di tab aktif → grup = tab aktif, no-op); pindah tab
  // manual tanpa memilih juga aman (`selected` tak berubah).
  const [syncedSelected, setSyncedSelected] = useState(selected);
  if (selected !== syncedSelected) {
    setSyncedSelected(selected);
    if (groupOfSelected >= 0) setPickedName(groups[groupOfSelected].name);
  }

  if (loading) {
    return (
      <div className="animate-pulse space-y-2.5" role="status" aria-label="Memuat jadwal">
        <div className="h-[46px] rounded-xl bg-slate-100 dark:bg-white/5" />
        <div className="grid grid-cols-4 gap-2">
          {Array.from({ length: 8 }, (_, i) => (
            <div key={i} className="h-10 rounded-lg bg-slate-100 dark:bg-white/5" />
          ))}
        </div>
      </div>
    );
  }
  if (groups.length === 0) return null;

  const pickedIndex = groups.findIndex((g) => g.name === pickedName);
  const firstAvailable = groups.findIndex((g) => g.slots.some((s) => s.available));
  const act =
    [pickedIndex, groupOfSelected, firstAvailable].find((i) => i >= 0) ?? 0;

  const selStartMin =
    slots.find((s) => s.time === selected)?.startMin ?? null;
  const spanEnd =
    selStartMin != null && spanMinutes > 0 ? selStartMin + spanMinutes : null;

  const single = groups.length <= 1;
  const activeGroup = groups[act];
  const activeAvail = activeGroup.slots.filter((s) => s.available).length;

  // Periode berikutnya (melingkar) yang masih ada slot tersedia - untuk banner.
  const nextAvailable = (() => {
    const n = groups.length;
    for (let k = 1; k <= n; k++) {
      const i = (act + k) % n;
      if (groups[i].slots.some((s) => s.available)) return i;
    }
    return -1;
  })();

  const pastCount = activeGroup.slots.filter((s) => s.past).length;
  const future = activeGroup.slots.filter((s) => !s.past);
  // Semua jam mulai hari ini sudah lewat (mis. paket 08–17 dibuka jam 18:00) -
  // bukan "penuh"; arahkan pilih tanggal lain.
  const allPast = slots.length > 0 && slots.every((s) => s.past);
  const noneLeft = firstAvailable < 0;

  return (
    <div className="space-y-2.5">
      {/* Segmented tab periode dengan pill yang menggeser */}
      {!single && (
        <div className="rounded-xl border border-slate-200 bg-slate-100 p-1 dark:border-white/5 dark:bg-white/5">
          <div className="relative">
            <div
              className="pointer-events-none absolute inset-y-0 rounded-lg bg-white shadow-sm transition-[left] duration-200 ease-out dark:bg-white/10"
              style={{
                left: `${(act * 100) / groups.length}%`,
                width: `${100 / groups.length}%`,
              }}
            />
            <div
              className="relative grid"
              style={{ gridTemplateColumns: `repeat(${groups.length}, minmax(0, 1fr))` }}
            >
              {groups.map((g, i) => {
                const on = i === act;
                const avail = g.slots.filter((s) => s.available).length;
                return (
                  <button
                    key={g.name}
                    type="button"
                    onClick={() => setPickedName(g.name)}
                    className="flex flex-col items-center justify-center rounded-lg py-2 leading-none"
                  >
                    <span
                      className={cn(
                        "text-[11px] font-bold",
                        on ? "" : "text-slate-500 dark:text-slate-400",
                      )}
                      style={on ? { color: accentColor } : undefined}
                    >
                      {g.name}
                    </span>
                    <span className="mt-1 text-[9px] font-bold text-slate-400 dark:text-slate-500">
                      {avail} slot
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* Label ketersediaan + badge */}
      <div className="flex items-center justify-between px-1">
        <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400 dark:text-slate-500">
          {single ? "Slot mulai" : `Slot mulai · ${activeGroup.name}`}
        </span>
        <span
          className={cn(
            "rounded-full px-2.5 py-0.5 text-[11px] font-semibold",
            activeAvail > 0
              ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
              : future.length === 0
                ? "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-400"
                : "bg-red-50 text-red-500 dark:bg-red-500/10 dark:text-red-300",
          )}
        >
          {activeAvail > 0 ? `${activeAvail} tersedia` : future.length === 0 ? "sudah lewat" : "penuh"}
        </span>
      </div>

      {/* Pil ringkas slot lewat (ganti puluhan chip coret) */}
      {allPast ? (
        <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-center text-xs font-semibold text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-300">
          Jam paket ini untuk hari ini sudah lewat, pilih tanggal lain.
        </div>
      ) : pastCount > 0 && (
        <div className="rounded-lg border border-slate-200 bg-slate-100 px-3 py-2 text-center text-[11px] font-semibold text-slate-400 dark:border-white/5 dark:bg-white/5 dark:text-slate-500">
          {pastCount} slot sebelumnya sudah lewat
        </div>
      )}

      {/* Grid slot tab aktif (4 kolom, hanya slot non-lewat) */}
      <div className="grid grid-cols-4 gap-2">
        {future.map((s) => {
          const isSel = s.time === selected;
          const inRange =
            !isSel &&
            s.available &&
            selStartMin != null &&
            spanEnd != null &&
            s.startMin > selStartMin &&
            s.startMin < spanEnd;
          return (
            <button
              key={s.time}
              type="button"
              disabled={!s.available}
              onClick={() => onSelect(s.time)}
              className={cn(
                "relative flex h-10 items-center justify-center rounded-lg border text-xs font-semibold transition-colors",
                isSel
                  ? "text-white shadow-sm"
                  : !s.available
                    ? "cursor-not-allowed border-red-500/20 bg-red-50/50 text-red-400 dark:bg-red-500/10 dark:text-red-300/70"
                    : inRange
                      ? "text-slate-900 dark:text-white"
                      : "border-slate-200 bg-white text-slate-600 shadow-sm hover:border-[color:var(--slot-accent)] dark:border-white/5 dark:bg-white/5 dark:text-slate-300",
              )}
              style={
                isSel
                  ? { backgroundColor: accentColor, borderColor: accentColor }
                  : inRange
                    ? {
                        borderColor: `color-mix(in srgb, ${accentColor} 45%, transparent)`,
                        backgroundColor: `color-mix(in srgb, ${accentColor} 14%, transparent)`,
                      }
                    : ({ "--slot-accent": accentColor } as React.CSSProperties)
              }
            >
              {s.time}
            </button>
          );
        })}
      </div>

      {noneLeft && onNextDay && (
        <button
          type="button"
          onClick={onNextDay}
          className="flex h-11 w-full items-center justify-center gap-2 rounded-xl text-xs font-semibold transition-colors"
          style={{
            backgroundColor: `color-mix(in srgb, ${accentColor} 10%, transparent)`,
            color: accentColor,
          }}
        >
          {allPast ? "Lihat besok" : "Slot tanggal ini habis, lihat hari berikutnya"}
          <span aria-hidden>→</span>
        </button>
      )}

      {/* Banner lompat ke periode tersedia saat tab aktif kosong */}
      {!single && !allPast && activeAvail === 0 && nextAvailable >= 0 && (
        <button
          type="button"
          onClick={() => setPickedName(groups[nextAvailable].name)}
          className="flex w-full items-center gap-2 rounded-xl px-3.5 py-2.5 text-left text-xs font-semibold transition-colors"
          style={{
            backgroundColor: `color-mix(in srgb, ${accentColor} 10%, transparent)`,
            color: accentColor,
          }}
        >
          <span className="flex-1">
            Tak ada slot di {activeGroup.name.toLowerCase()}, lompat ke{" "}
            {groups[nextAvailable].name} (
            {groups[nextAvailable].slots.filter((s) => s.available).length}{" "}
            tersedia)
          </span>
          <span aria-hidden>→</span>
        </button>
      )}
    </div>
  );
}
