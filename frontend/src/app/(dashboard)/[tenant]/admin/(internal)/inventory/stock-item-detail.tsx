"use client";

// Detail item stok (produk dilacak / bahan baku) — PARITAS _StockItemScreen
// inventory_screen.dart mobile: hero status+stok, aksi cepat (Terima / Rusak /
// Koreksi), riwayat stok (timeline per hari + saldo berjalan), pengaturan.
// Aksi memakai dialog yang sama dgn halaman Stok (dirender oleh induk).
import { useEffect, useState } from "react";
import {
  ArrowDownLeft,
  ArrowLeft,
  ChevronRight,
  ClipboardCheck,
  History,
  Info,
  MinusCircle,
  NotebookPen,
  PackagePlus,
  Pencil,
  PowerOff,
  ShoppingBag,
  SlidersHorizontal,
  Undo2,
  UtensilsCrossed,
  Trash2,
  type LucideIcon,
} from "lucide-react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import { isFreshTracked, listMovements, type InventoryItem, type StockMovement } from "@/lib/inventory";

export type AdjustMode = "restock" | "waste" | "manual";

const fmt = (v: number) => (Number.isInteger(v) ? String(v) : v.toFixed(2));

const REASON: Record<string, { icon: LucideIcon; tone: string; label: string }> = {
  restock: { icon: ArrowDownLeft, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300", label: "Terima stok" },
  sale: { icon: ShoppingBag, tone: "bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300", label: "Terjual" },
  void_return: { icon: Undo2, tone: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300", label: "Dikembalikan" },
  opname_adjust: { icon: ClipboardCheck, tone: "bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300", label: "Penyesuaian opname" },
  waste: { icon: Trash2, tone: "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300", label: "Rusak/Buang" },
};
const REASON_DEFAULT = { icon: NotebookPen, tone: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300", label: "Koreksi" };

function dayLabel(d: Date) {
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diff = Math.round((day(now) - day(d)) / 86_400_000);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Kemarin";
  const s = d.toLocaleDateString("id-ID", { weekday: "short", day: "numeric", month: "short" });
  return d.getFullYear() !== now.getFullYear() ? `${s} ${d.getFullYear()}` : s;
}

function statusOf(it: InventoryItem): { label: string; cls: string } {
  if (isFreshTracked(it)) return { label: "Belum diisi", cls: "text-slate-500" };
  if (it.status === "out") return { label: "Habis", cls: "text-rose-600" };
  if (it.status === "low") return { label: "Menipis", cls: "text-amber-600" };
  if (it.status === "ok") return { label: "Aman", cls: "text-emerald-600" };
  return { label: "Tak dilacak", cls: "text-slate-500" };
}

export function StockItemDetail({
  item: it,
  canAdjust,
  onBack,
  onAdjust,
  onSettings,
  onConvert,
  onUntrack,
}: {
  item: InventoryItem;
  canAdjust: boolean;
  onBack: () => void;
  onAdjust: (mode: AdjustMode) => void;
  onSettings: () => void;
  onConvert: () => void;
  onUntrack: () => void;
}) {
  const isIngredient = it.kind === "ingredient";
  const fresh = isFreshTracked(it);
  const st = statusOf(it);
  const price = it.price ?? 0;
  const hasMargin = !isIngredient && !!it.is_sellable && price > 0 && it.cost_price > 0;
  const margin = price - it.cost_price;
  const value = Math.max(0, it.stock_qty) * (it.cost_price || 0);

  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [filter, setFilter] = useState<"all" | "in" | "out">("all");
  // Waktu riwayat dimuat — patokan jendela 7 hari (Date.now() tak boleh di render).
  const [loadedAt, setLoadedAt] = useState(0);
  // Muat ulang riwayat tiap item berubah (objek baru sesudah aksi tersimpan).
  useEffect(() => {
    let alive = true;
    listMovements(it.id)
      .then((r) => {
        if (!alive) return;
        setRows(r);
        setLoadedAt(Date.now());
      })
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [it]);

  const stats: [string, string][] = [
    ["Harga beli", it.cost_price > 0 ? formatIDR(Math.round(it.cost_price)) : "—"],
    ...(hasMargin
      ? ([
          ["Harga jual", formatIDR(price)],
          ["Untung", `${formatIDR(Math.round(margin))} (${Math.round((margin / price) * 100)}%)`],
        ] as [string, string][])
      : ([
          ["Nilai stok", value > 0 ? formatIDR(Math.round(value)) : "—"],
          ["Batas menipis", it.low_stock_threshold != null ? `${fmt(it.low_stock_threshold)} ${it.unit}` : "—"],
        ] as [string, string][])),
  ];

  // Saldo berjalan dari SEMUA baris (sebelum filter): terbaru = stok saat ini.
  const bal = new Map<string, number>();
  if (rows) {
    let run = it.stock_qty;
    for (const m of rows) {
      bal.set(m.id, run);
      run -= m.delta;
    }
  }
  const shown = (rows ?? []).filter((m) => filter === "all" || (filter === "in" ? m.delta > 0 : m.delta < 0));

  // Ringkasan 7 hari — rumus sama dgn _insight mobile.
  const since = loadedAt - 7 * 86_400_000;
  let sold = 0;
  let inn = 0;
  for (const m of rows ?? []) {
    const t = m.created_at ? new Date(m.created_at).getTime() : 0;
    if (!t || t < since) continue;
    if (m.reason === "sale" || m.reason === "waste") sold += -m.delta;
    if (m.delta > 0 && m.reason !== "void_return") inn += m.delta;
  }
  const perDay = sold / 7;
  const daysLeft = perDay > 0 && it.stock_qty > 0 ? Math.floor(it.stock_qty / perDay) : null;
  const missing = [it.cost_price > 0 ? "" : "harga beli", it.low_stock_threshold == null ? "batas menipis" : ""].filter(Boolean);

  const quick: [LucideIcon, string, AdjustMode, boolean][] = [
    [PackagePlus, fresh ? "Isi stok" : "Terima stok", "restock", true],
    [MinusCircle, "Rusak/Buang", "waste", false],
    [NotebookPen, "Koreksi", "manual", false],
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <div className="space-y-1">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Stok
        </button>
        <h1 className="truncate text-xl font-extrabold tracking-tight">{it.name}</h1>
      </div>

      {/* Hero */}
      <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 text-white shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-center">
          <span className="text-[11px] font-bold uppercase tracking-[0.14em] text-white/70">
            {isIngredient ? "Stok bahan" : "Stok"}
          </span>
          <span className={cn("ml-auto rounded-full bg-white px-2.5 py-0.5 text-[11px] font-extrabold", st.cls)}>{st.label}</span>
        </div>
        <div className="mt-1 flex items-baseline gap-1.5">
          <span className="text-[38px] font-black leading-tight tabular-nums">{fmt(it.stock_qty)}</span>
          <span className="text-sm font-semibold text-white/70">{it.unit}</span>
        </div>
        <div className="mt-4 grid grid-cols-3 divide-x divide-white/15 rounded-xl border border-white/15 bg-white/10">
          {stats.map(([label, v]) => (
            <div key={label} className="px-2 py-2.5 text-center">
              <div className="truncate text-sm font-extrabold tabular-nums">{v}</div>
              <div className="text-[11px] text-white/70">{label}</div>
            </div>
          ))}
        </div>
      </div>

      {/* Belum pernah diisi → satu CTA jelas (paritas _firstFill mobile). */}
      {canAdjust && fresh ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="text-sm font-semibold">Stok belum pernah diisi</div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
            Isi jumlah stok yang ada sekarang (sekalian harga belinya) supaya kasir & laporan menghitung dengan benar.
          </p>
          <button
            type="button"
            onClick={() => onAdjust("restock")}
            className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 py-3 text-sm font-bold text-white hover:bg-blue-700"
          >
            <PackagePlus className="h-4 w-4" /> Isi stok awal
          </button>
        </div>
      ) : null}

      {/* Lengkapi data (paritas _completeHint mobile). */}
      {canAdjust && missing.length > 0 ? (
        <button
          type="button"
          onClick={onSettings}
          className="flex w-full items-center gap-2.5 rounded-xl bg-amber-50 px-3 py-2.5 text-left text-xs text-slate-800 hover:bg-amber-100 dark:bg-amber-500/10 dark:text-amber-100"
        >
          <Info className="h-4 w-4 shrink-0 text-amber-600" />
          <span className="flex-1">
            Lengkapi {missing.join(" & ")} —{" "}
            {it.cost_price > 0 ? "supaya diingatkan sebelum habis" : "untung & nilai stok belum bisa dihitung"}.
          </span>
          <ChevronRight className="h-4 w-4 shrink-0 text-amber-600" />
        </button>
      ) : null}

      {/* Aksi cepat */}
      {canAdjust && !fresh ? (
        <div className="grid grid-cols-3 gap-2.5">
          {quick.map(([Icon, label, mode, primary]) => (
            <button
              key={mode}
              type="button"
              onClick={() => onAdjust(mode)}
              className={cn(
                "flex flex-col items-center gap-1.5 rounded-2xl py-3.5 text-xs font-bold transition",
                primary
                  ? "bg-blue-600 text-white hover:bg-blue-700"
                  : "border border-slate-200 bg-white text-slate-900 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.03] dark:text-white",
              )}
            >
              <Icon
                className={cn(
                  "h-5 w-5",
                  primary ? "text-white" : mode === "waste" ? "text-rose-600" : "text-slate-500",
                )}
              />
              {label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Ringkasan 7 hari */}
      {!fresh && rows && rows.length > 0 ? (
        <section className="space-y-2">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">7 hari terakhir</div>
          <div className="rounded-xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="grid grid-cols-3 text-center">
              {([
                [`${fmt(sold)} ${it.unit}`, "Keluar"],
                [`${fmt(inn)} ${it.unit}`, "Masuk"],
                [perDay > 0 ? fmt(Math.round(perDay * 10) / 10) : "0", "Rata-rata/hari"],
              ] as [string, string][]).map(([v, l]) => (
                <div key={l}>
                  <div className="text-sm font-extrabold tabular-nums">{v}</div>
                  <div className="text-[11px] text-slate-500">{l}</div>
                </div>
              ))}
            </div>
            {daysLeft != null ? (
              <div
                className={cn(
                  "mt-3 rounded-lg px-3 py-2 text-center text-xs font-bold",
                  daysLeft <= 3
                    ? "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300"
                    : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-300",
                )}
              >
                {daysLeft === 0 ? "Diperkirakan habis hari ini" : `Diperkirakan habis ±${daysLeft} hari lagi`}
              </div>
            ) : null}
          </div>
        </section>
      ) : null}

      {/* Riwayat */}
      {!fresh ? (
      <section className="space-y-2">
        <div className="flex items-center gap-2 px-1">
          <span className="flex-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Riwayat stok</span>
          {(["all", "in", "out"] as const).map((k) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={cn(
                "rounded-full border px-2.5 py-0.5 text-[11px] font-bold transition",
                filter === k
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
              )}
            >
              {k === "all" ? "Semua" : k === "in" ? "Masuk" : "Keluar"}
            </button>
          ))}
        </div>
        {rows == null ? (
          <Skeleton className="h-40 w-full rounded-xl" />
        ) : rows.length === 0 ? (
          <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-8 text-center dark:border-white/10 dark:bg-white/[0.03]">
            <History className="h-7 w-7 text-slate-400" />
            <div className="text-sm font-semibold">Belum ada riwayat</div>
            <div className="text-xs text-slate-500">Stok masuk, terjual & koreksi akan tercatat di sini.</div>
          </div>
        ) : shown.length === 0 ? (
          <p className="py-5 text-center text-xs text-slate-500">
            {filter === "in" ? "Belum ada stok masuk." : "Belum ada stok keluar."}
          </p>
        ) : (
          <div className="space-y-2">
            {shown.map((m, i) => {
              const d = m.created_at ? new Date(m.created_at) : null;
              const day = d ? dayLabel(d) : "—";
              const prev = i > 0 && shown[i - 1].created_at ? dayLabel(new Date(shown[i - 1].created_at!)) : null;
              const r = REASON[m.reason] ?? REASON_DEFAULT;
              const Icon = r.icon;
              const pos = m.delta >= 0;
              const meta = [
                d ? d.toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "",
                m.actor_name || "",
                m.note || "",
              ]
                .filter(Boolean)
                .join(" · ");
              return (
                <div key={m.id}>
                  {day !== prev ? (
                    <div className={cn("px-1 pb-1.5 text-xs font-bold text-slate-600 dark:text-slate-300", i > 0 && "pt-2")}>{day}</div>
                  ) : null}
                  <div className="flex items-center gap-3 rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", r.tone)}>
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-semibold">{r.label}</div>
                      {meta ? <div className="truncate text-xs text-slate-500">{meta}</div> : null}
                    </div>
                    <div className="shrink-0 text-right">
                      <div className={cn("text-sm font-extrabold tabular-nums", pos ? "text-emerald-600" : "text-rose-600")}>
                        {pos ? "+" : "−"}
                        {fmt(Math.abs(m.delta))} {it.unit}
                      </div>
                      <div className="text-[11px] text-slate-400">sisa {fmt(bal.get(m.id) ?? 0)}</div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
      ) : null}

      {/* Pengaturan */}
      {canAdjust ? (
        <section className="space-y-2">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Pengaturan</div>
          <div className="divide-y overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
            <MenuRow
              icon={isIngredient ? Pencil : SlidersHorizontal}
              title={isIngredient ? "Edit bahan" : "Pengaturan lacak"}
              subtitle={isIngredient ? "Nama, satuan, harga beli & batas menipis" : "Satuan, harga beli & batas menipis"}
              onClick={onSettings}
            />
            {!isIngredient ? (
              <>
                <MenuRow icon={UtensilsCrossed} title="Ubah jadi menu resep" subtitle="Stok dihitung dari bahan baku" onClick={onConvert} />
                <MenuRow icon={PowerOff} title="Berhenti lacak stok" subtitle="Tetap dijual, stok tak dihitung lagi" danger onClick={onUntrack} />
              </>
            ) : null}
          </div>
        </section>
      ) : null}
    </div>
  );
}

function MenuRow({
  icon: Icon,
  title,
  subtitle,
  danger,
  onClick,
}: {
  icon: LucideIcon;
  title: string;
  subtitle: string;
  danger?: boolean;
  onClick: () => void;
}) {
  return (
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3 px-3 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/5">
      <span
        className={cn(
          "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl",
          danger ? "bg-rose-50 text-rose-600 dark:bg-rose-500/15" : "bg-blue-50 text-blue-600 dark:bg-blue-500/15",
        )}
      >
        <Icon className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-semibold", danger && "text-rose-600")}>{title}</span>
        <span className="block text-xs text-slate-500">{subtitle}</span>
      </span>
      <ChevronRight className={cn("h-4 w-4", danger ? "text-rose-400" : "text-slate-400")} />
    </button>
  );
}
