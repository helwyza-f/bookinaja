"use client";

// Detail item stok (produk dilacak / bahan baku) - PARITAS _StockItemScreen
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
import { isFreshTracked, listMovementsPage, type InventoryItem, type StockMovement } from "@/lib/inventory";

export type AdjustMode = "restock" | "waste" | "manual";

// Angka gaya Indonesia tanpa nol berlebih: 26 · 0,1 · 1,25 (= _num mobile).
const fmt = (v: number) =>
  Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, "").replace(".", ",");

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
  usedIn = [],
  onOpenRecipe,
}: {
  item: InventoryItem;
  canAdjust: boolean;
  onBack: () => void;
  onAdjust: (mode: AdjustMode) => void;
  onSettings: () => void;
  onConvert: () => void;
  onUntrack: () => void;
  usedIn?: { item_id: string; name: string; line_count: number }[];
  onOpenRecipe?: (itemId: string, name: string) => void;
}) {
  const isIngredient = it.kind === "ingredient";
  const fresh = isFreshTracked(it);
  const st = statusOf(it);
  const price = it.price ?? 0;
  const hasMargin = !isIngredient && !!it.is_sellable && price > 0 && it.cost_price > 0;
  const margin = price - it.cost_price;
  const value = Math.max(0, it.stock_qty) * (it.cost_price || 0);

  const [rows, setRows] = useState<StockMovement[] | null>(null);
  const [total, setTotal] = useState(0);
  // Riwayat lengkap = tampilan sendiri (paritas _StockHistoryScreen mobile).
  const [showAll, setShowAll] = useState(false);
  // Waktu riwayat dimuat - patokan jendela 7 hari (Date.now() tak boleh di render).
  const [loadedAt, setLoadedAt] = useState(0);
  // Muat ulang riwayat tiap item berubah (objek baru sesudah aksi tersimpan).
  useEffect(() => {
    let alive = true;
    listMovementsPage(it.id, { limit: 200 })
      .then((r) => {
        if (!alive) return;
        setRows(r.rows);
        setTotal(r.total);
        setLoadedAt(Date.now());
      })
      .catch(() => alive && setRows([]));
    return () => {
      alive = false;
    };
  }, [it]);

  const stats: [string, string][] = [
    ["Harga beli", it.cost_price > 0 ? formatIDR(Math.round(it.cost_price)) : "-"],
    ...(hasMargin
      ? ([
          ["Harga jual", formatIDR(price)],
          ["Untung", `${formatIDR(Math.round(margin))} (${Math.round((margin / price) * 100)}%)`],
        ] as [string, string][])
      : ([
          ["Nilai stok", value > 0 ? formatIDR(Math.round(value)) : "-"],
          ["Batas menipis", it.low_stock_threshold != null ? `${fmt(it.low_stock_threshold)} ${it.unit}` : "-"],
        ] as [string, string][])),
  ];

  const preview = (rows ?? []).slice(0, 5);

  // Ringkasan 7 hari - rumus sama dgn _insight mobile.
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

  if (showAll) return <HistoryView item={it} onBack={() => setShowAll(false)} />;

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
            Lengkapi {missing.join(" & ")} -{" "}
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

      {/* Resep yang memakai bahan ini. */}
      {usedIn.length > 0 ? (
        <section className="space-y-2">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Dipakai di {usedIn.length} resep
          </div>
          <div className="divide-y overflow-hidden rounded-xl border border-slate-200 bg-white dark:divide-white/10 dark:border-white/10 dark:bg-white/[0.03]">
            {usedIn.map((m) => (
              <MenuRow
                key={m.item_id}
                icon={UtensilsCrossed}
                title={m.name}
                subtitle={`${m.line_count} bahan`}
                onClick={() => onOpenRecipe?.(m.item_id, m.name)}
              />
            ))}
          </div>
        </section>
      ) : null}

      {/* Riwayat terbaru (5) - selengkapnya di tampilan Riwayat stok. */}
      {!fresh ? (
        <section className="space-y-2">
          <div className="px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">Riwayat terbaru</div>
          {rows == null ? (
            <Skeleton className="h-40 w-full rounded-xl" />
          ) : rows.length === 0 ? (
            <div className="flex flex-col items-center gap-1 rounded-xl border border-slate-200 bg-white px-4 py-8 text-center dark:border-white/10 dark:bg-white/[0.03]">
              <History className="h-7 w-7 text-slate-400" />
              <div className="text-sm font-semibold">Belum ada riwayat</div>
              <div className="text-xs text-slate-500">Stok masuk, terjual & koreksi akan tercatat di sini.</div>
            </div>
          ) : (
            <>
              <MovementList rows={preview} unit={it.unit} />
              {total > preview.length ? (
                <button
                  type="button"
                  onClick={() => setShowAll(true)}
                  className="w-full rounded-lg py-2 text-sm font-semibold text-blue-600 hover:bg-blue-50 dark:hover:bg-blue-500/10"
                >
                  Lihat semua riwayat ({total})
                </button>
              ) : null}
            </>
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
    <button type="button" onClick={onClick} className="flex w-full items-center gap-3.5 px-3.5 py-3 text-left transition hover:bg-slate-50 dark:hover:bg-white/5">
      {/* Minimalis: ikon polos, merah hanya utk aksi bahaya (= _MenuAction mobile). */}
      <Icon className={cn("h-5 w-5 shrink-0", danger ? "text-rose-600" : "text-slate-500")} />
      <span className="min-w-0 flex-1">
        <span className={cn("block text-sm font-semibold", danger && "text-rose-600")}>{title}</span>
        <span className="block text-xs text-slate-500">{subtitle}</span>
      </span>
      <ChevronRight className="h-4 w-4 text-slate-400" />
    </button>
  );
}

/** Daftar mutasi per hari - dipakai pratinjau detail & Riwayat stok (= _movementList mobile). */
function MovementList({ rows, unit }: { rows: StockMovement[]; unit: string }) {
  return (
    <div className="space-y-2">
      {rows.map((m, i) => {
        const d = m.created_at ? new Date(m.created_at) : null;
        const day = d ? dayLabel(d) : "-";
        const prev = i > 0 && rows[i - 1].created_at ? dayLabel(new Date(rows[i - 1].created_at!)) : null;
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
                {meta ? <div className="text-xs text-slate-500">{meta}</div> : null}
              </div>
              <div className="shrink-0 text-right">
                <div className={cn("text-sm font-extrabold tabular-nums", pos ? "text-emerald-600" : "text-rose-600")}>
                  {pos ? "+" : "−"}
                  {fmt(Math.abs(m.delta))} {unit}
                </div>
                {m.balance_after != null ? (
                  <div className="text-[11px] text-slate-400">sisa {fmt(m.balance_after)}</div>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}

/** Riwayat stok lengkap: filter, 30 per muat, "Muat lagi". */
function HistoryView({ item, onBack }: { item: InventoryItem; onBack: () => void }) {
  const PAGE = 30;
  const [dir, setDir] = useState<"" | "in" | "out">("");
  const [rows, setRows] = useState<StockMovement[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let alive = true;
    listMovementsPage(item.id, { limit: PAGE, offset: 0, dir })
      .then((r) => {
        if (!alive) return;
        setRows(r.rows);
        setTotal(r.total);
      })
      .catch(() => alive && setRows([]))
      .finally(() => alive && setLoading(false));
    return () => {
      alive = false;
    };
  }, [item.id, dir]);

  const more = async () => {
    setLoading(true);
    try {
      const r = await listMovementsPage(item.id, { limit: PAGE, offset: rows.length, dir });
      setRows((p) => [...p, ...r.rows]);
      setTotal(r.total);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="space-y-1">
        <button
          type="button"
          onClick={onBack}
          className="-ml-1 inline-flex items-center gap-1.5 rounded-lg px-1 py-1 text-sm font-medium text-slate-500 hover:text-slate-800 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> {item.name}
        </button>
        <h1 className="text-xl font-extrabold tracking-tight">Riwayat stok</h1>
      </div>
      <div className="flex items-center gap-1.5">
        {([
          ["", "Semua"],
          ["in", "Masuk"],
          ["out", "Keluar"],
        ] as const).map(([k, l]) => (
          <button
            key={k}
            type="button"
            onClick={() => {
              if (k === dir) return;
              setLoading(true);
              setRows([]);
              setDir(k);
            }}
            className={cn(
              "rounded-full border px-3 py-1 text-xs font-bold transition",
              dir === k
                ? "border-blue-600 bg-blue-600 text-white"
                : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
            )}
          >
            {l}
          </button>
        ))}
        {total > 0 ? <span className="ml-auto text-xs text-slate-500">{total} catatan</span> : null}
      </div>
      {rows.length === 0 && loading ? (
        <Skeleton className="h-64 w-full rounded-xl" />
      ) : rows.length === 0 ? (
        <p className="py-10 text-center text-xs text-slate-500">
          {dir === "in" ? "Belum ada stok masuk." : dir === "out" ? "Belum ada stok keluar." : "Belum ada riwayat."}
        </p>
      ) : (
        <>
          <MovementList rows={rows} unit={item.unit} />
          {rows.length < total ? (
            <button
              type="button"
              onClick={() => void more()}
              disabled={loading}
              className="w-full rounded-lg py-2 text-sm font-semibold text-blue-600 hover:bg-blue-50 disabled:opacity-60 dark:hover:bg-blue-500/10"
            >
              {loading ? "Memuat…" : "Muat lagi"}
            </button>
          ) : (
            <p className="py-2 text-center text-[11px] text-slate-400">Sudah semua</p>
          )}
        </>
      )}
    </div>
  );
}
