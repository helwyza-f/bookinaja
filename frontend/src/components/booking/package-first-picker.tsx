"use client";
// Langkah pertama Buat Booking untuk tenant bergaya "Paket dulu": pilih jenis,
// lalu paketnya. Ruang yang dibooking ikut paket yang dipilih.
import { useMemo, useState } from "react";
import { ChevronRight, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { PackageGroupTabs } from "@/components/booking/package-group-tabs";
import { packageGroupsOf, type PackageResource } from "@/lib/package-offers";
import { unitWord } from "@/lib/price-units";

export function PackageFirstPicker({
  resources,
  onPick,
}: {
  resources: PackageResource[];
  onPick: (pick: { resourceId: string; itemId: string }) => void;
}) {
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState("");
  const { groups } = useMemo(() => packageGroupsOf(resources), [resources]);
  const words = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  // Mencari menelusuri semua jenis; tanpa pencarian hanya jenis yang dipilih.
  const shown = words.length
    ? groups
        .map((g) => ({
          ...g,
          rooms: g.rooms
            .map((r) => ({
              ...r,
              packages: r.packages.filter((p) => {
                const text = `${g.name} ${r.name} ${p.name} ${p.detail}`.toLowerCase();
                return words.every((w) => text.includes(w));
              }),
            }))
            .filter((r) => r.packages.length),
        }))
        .filter((g) => g.rooms.length)
    : [groups.find((g) => g.key === picked) ?? groups[0]].filter(Boolean);

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <Input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Cari paket…"
          aria-label="Cari paket"
          className="h-11 rounded-xl border-slate-200 bg-white pl-10 text-sm dark:border-white/10 dark:bg-[#0c0c0c]"
        />
      </div>
      {!words.length && groups.length > 1 ? (
        <PackageGroupTabs
          groups={groups.map((g) => g.key)}
          active={shown[0]?.key ?? ""}
          onChange={setPicked}
          primaryColor="var(--bookinaja-600)"
          textClass="text-slate-800 dark:text-slate-100"
        />
      ) : null}
      {!shown.length ? (
        <p className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-white/10 dark:bg-[#0c0c0c]">
          {words.length ? "Tidak ada paket yang cocok." : "Belum ada paket yang bisa dibooking."}
        </p>
      ) : null}
      {shown.map((g) =>
        g.rooms.map((r) => (
          <section key={`${g.key}-${r.id}`}>
            <h2 className="px-1 text-sm font-semibold text-slate-600 dark:text-slate-300">
              {words.length && g.name !== r.name ? `${g.name} · ${r.name}` : r.name}
            </h2>
            <div className="mt-2 divide-y divide-slate-100 overflow-hidden rounded-2xl border border-slate-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-[#0c0c0c]">
              {r.packages.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => onPick({ resourceId: r.id, itemId: p.id })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-slate-900 dark:text-white">{p.name}</span>
                    {p.detail ? <span className="block text-xs text-slate-500 dark:text-slate-400">{p.detail}</span> : null}
                  </span>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
                    Rp{p.price.toLocaleString("id-ID")}
                    {p.priceUnit && unitWord(p.priceUnit) !== "sesi" ? `/${unitWord(p.priceUnit)}` : ""}
                  </span>
                  <ChevronRight size={16} aria-hidden className="shrink-0 text-slate-300 dark:text-slate-600" />
                </button>
              ))}
            </div>
          </section>
        )),
      )}
    </div>
  );
}
