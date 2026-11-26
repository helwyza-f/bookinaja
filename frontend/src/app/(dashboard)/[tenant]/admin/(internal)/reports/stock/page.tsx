"use client";

// Laporan Stok (posisi saat ini) — PARITAS _StokSection reports_screen.dart
// mobile: hero nilai stok, daftar item dilacak, HPP & untung per menu, riwayat
// opname (dgn rincian selisih). Dulu web menaruhnya sbg tab di halaman Stok.
import { useEffect, useState } from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  listInventoryItems,
  listRecipeMenus,
  opnameHistory,
  type InventoryItem,
  type OpnameView,
  type RecipeMenu,
} from "@/lib/inventory";
import { ReportAsOf, ReportCard, ReportHeader, ReportHero, ReportPage, ReportSection } from "../report-shell";

const fmt = (v: number) =>
  Number.isInteger(v) ? String(v) : v.toFixed(2).replace(/0+$/, "").replace(".", ",");

const STATUS: Record<string, { label: string; cls: string }> = {
  out: { label: "Habis", cls: "bg-rose-50 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
  low: { label: "Menipis", cls: "bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300" },
  ok: { label: "Aman", cls: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
};

export default function StockReportPage() {
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [menus, setMenus] = useState<RecipeMenu[]>([]);
  const [history, setHistory] = useState<OpnameView[]>([]);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let alive = true;
    listInventoryItems({ trackedOnly: true })
      .then((r) => alive && setItems(r))
      .catch(() => {
        if (!alive) return;
        setFailed(true);
        setItems([]);
      });
    // Best-effort (paritas mobile): kegagalan tak menggagalkan laporan.
    listRecipeMenus().then((r) => alive && setMenus(r)).catch(() => {});
    opnameHistory().then((r) => alive && setHistory(r)).catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  const list = items ?? [];
  const low = list.filter((e) => e.status === "low").length;
  const out = list.filter((e) => e.status === "out").length;
  const value = Math.round(list.reduce((s, e) => s + Math.max(0, e.stock_qty) * (e.cost_price || 0), 0));

  // HPP & untung: menu ber-resep + item jual dilacak ber-harga beli (sama mobile).
  const marginRows = (() => {
    const fromStock = list
      .filter((it) => it.is_sellable && (it.price ?? 0) > 0 && it.cost_price > 0)
      .map((it) => ({ item_id: it.id, name: it.name, item_price: it.price ?? 0, hpp_per_portion: Math.round(it.cost_price) }));
    return [...menus, ...fromStock].sort((a, b) => a.name.localeCompare(b.name));
  })();

  return (
    <ReportPage>
      <ReportHeader title="Stok" />
      <ReportAsOf />
      <ReportHero
        caption="Nilai stok"
        value={formatIDR(value)}
        sub={`${list.length} item dilacak · ${low} menipis · ${out} habis`}
        loading={items == null}
      />

      <ReportSection label="Daftar" count={items == null ? undefined : list.length}>
        {items == null ? (
          <Skeleton className="h-40 w-full rounded-2xl" />
        ) : failed ? (
          <ReportCard className="text-center text-sm text-slate-500">Modul stok belum aktif atau tak tersedia.</ReportCard>
        ) : list.length === 0 ? (
          <ReportCard className="text-center text-sm text-slate-500">
            Belum ada item dilacak. Nyalakan &quot;Lacak stok&quot; di Menu.
          </ReportCard>
        ) : (
          <ReportCard className="divide-y divide-slate-100 p-0 px-4 dark:divide-white/10">
            {list.map((it) => {
              const st = STATUS[it.status] ?? STATUS.ok;
              return (
                <div key={it.id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{it.name}</div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-slate-500">
                      <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-bold", st.cls)}>{st.label}</span>
                      {it.category ? <span>{it.category}</span> : null}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <div className="text-sm font-extrabold tabular-nums">
                      {fmt(it.stock_qty)} {it.unit}
                    </div>
                    {it.cost_price > 0 ? (
                      <div className="text-xs text-slate-500">{formatIDR(Math.round(Math.max(0, it.stock_qty) * it.cost_price))}</div>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </ReportCard>
        )}
      </ReportSection>

      {marginRows.length > 0 ? (
        <ReportSection label="HPP & untung menu" count={marginRows.length}>
          <ReportCard className="divide-y divide-slate-100 p-0 px-4 dark:divide-white/10">
            {marginRows.map((m) => {
              const margin = m.item_price - m.hpp_per_portion;
              const pct = m.item_price > 0 ? Math.round((margin / m.item_price) * 100) : 0;
              const pos = margin >= 0;
              return (
                <div key={m.item_id} className="flex items-center gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold">{m.name}</div>
                    <div className="text-xs text-slate-500">
                      Jual {formatIDR(m.item_price)} · HPP {formatIDR(m.hpp_per_portion)}
                    </div>
                  </div>
                  <div className={cn("shrink-0 text-right", pos ? "text-emerald-600" : "text-rose-600")}>
                    <div className="text-sm font-extrabold">{formatIDR(margin)}</div>
                    {m.item_price > 0 ? <div className="text-xs">{pct}%</div> : null}
                  </div>
                </div>
              );
            })}
          </ReportCard>
        </ReportSection>
      ) : null}

      {history.length > 0 ? (
        <ReportSection label="Riwayat opname" count={history.length}>
          <div className="space-y-2.5">
            {history.map((v) => {
              const s = v.session;
              if (!s) return null;
              const adjusted = v.lines.filter((l) => (l.variance ?? 0) !== 0);
              const when = s.closed_at || s.started_at;
              return (
                <ReportCard key={s.id}>
                  <div className="flex items-center gap-2">
                    <span className="flex-1 text-sm font-semibold">
                      {when
                        ? new Date(when).toLocaleString("id-ID", {
                            day: "numeric",
                            month: "short",
                            year: "numeric",
                            hour: "2-digit",
                            minute: "2-digit",
                          })
                        : "—"}
                    </span>
                    <span
                      className={cn(
                        "rounded-full px-2 py-0.5 text-[11px] font-bold",
                        adjusted.length === 0 ? STATUS.ok.cls : STATUS.low.cls,
                      )}
                    >
                      {adjusted.length === 0 ? "Cocok semua" : `${adjusted.length} selisih`}
                    </span>
                  </div>
                  {s.closed_by_name ? <div className="text-xs text-slate-500">oleh {s.closed_by_name}</div> : null}
                  {adjusted.length > 0 ? (
                    <div className="mt-2.5 space-y-1">
                      {adjusted.map((l) => {
                        const vv = l.variance ?? 0;
                        return (
                          <div key={l.id} className="flex items-center gap-2 text-sm">
                            <span className="min-w-0 flex-1">{l.item_name}</span>
                            <span className="text-xs text-slate-500">
                              {fmt(l.system_qty)} → {fmt(l.counted_qty ?? 0)} {l.unit}
                            </span>
                            <span className={cn("w-12 text-right font-bold", vv > 0 ? "text-emerald-600" : "text-rose-600")}>
                              {vv > 0 ? "+" : "−"}
                              {fmt(Math.abs(vv))}
                            </span>
                          </div>
                        );
                      })}
                    </div>
                  ) : null}
                </ReportCard>
              );
            })}
          </div>
        </ReportSection>
      ) : null}
    </ReportPage>
  );
}
