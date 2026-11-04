"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Check, ChevronRight, Loader2, PartyPopper, Plus, ScrollText, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { parseNum } from "@/components/inventory/ingredient-form";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  createIngredient,
  ingredientSuggestions,
  purchaseUnits,
  type PurchaseUnit,
  listInventoryItems,
  listRecipeMenus,
  type InventoryItem,
  type RecipeMenu,
} from "@/lib/inventory";

type Row = { key: string; name: string; unit: "g" | "ml" | "pcs"; buy: PurchaseUnit; stock: string; cost: string };
const UNITS: Row["unit"][] = ["g", "ml", "pcs"];
let seq = 0;
const newRow = (name = "", unit: Row["unit"] = "g"): Row => ({
  key: `r${++seq}`,
  name,
  unit,
  buy: purchaseUnits(unit)[0],
  stock: "",
  cost: "",
});

// Wizard setup stok "menu olahan" (paritas SetupStockScreen mobile):
// 1. Bahan yang kamu beli (saran per kategori usaha, isi banyak sekaligus)
// 2. Pasang resep ke menu (hasil porsi/HPP langsung terlihat)
// 3. Selesai
export default function StockSetupWizard() {
  const router = useRouter();
  const sp = useSearchParams();
  const { tenantCategory } = useAdminSession();
  const [step, setStep] = useState(() => Math.min(Math.max(Number(sp.get("step") || 1), 1), 3));
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [menus, setMenus] = useState<RecipeMenu[]>([]);
  const [rows, setRows] = useState<Row[]>([]);
  const [saving, setSaving] = useState(false);

  const fetchAll = useCallback(
    () => Promise.all([listInventoryItems(), listRecipeMenus().catch(() => [] as RecipeMenu[])]),
    [],
  );
  const load = useCallback(async () => {
    const [list, rm] = await fetchAll();
    setItems(list);
    setMenus(rm);
  }, [fetchAll]);

  useEffect(() => {
    let alive = true;
    fetchAll()
      .then(([list, rm]) => {
        if (!alive) return;
        setItems(list);
        setMenus(rm);
      })
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [fetchAll]);

  const ingredients = useMemo(() => (items ?? []).filter((i) => i.kind === "ingredient"), [items]);
  const existing = useMemo(() => new Set(ingredients.map((i) => i.name.toLowerCase())), [ingredients]);
  const suggestions = useMemo(() => ingredientSuggestions(tenantCategory), [tenantCategory]);
  const picked = useMemo(() => new Set(rows.map((r) => r.name.trim().toLowerCase())), [rows]);
  const recipeIds = useMemo(() => new Set(menus.map((m) => m.item_id)), [menus]);
  const sellable = useMemo(
    () => (items ?? []).filter((i) => i.kind !== "ingredient" && !(i.track_stock && !recipeIds.has(i.id))),
    [items, recipeIds],
  );

  const goto = (n: number) => {
    setStep(n);
    router.replace(`/admin/inventory/mulai?step=${n}`);
  };

  function toggleSuggestion(name: string, unit: Row["unit"]) {
    const k = name.toLowerCase();
    setRows((prev) => (picked.has(k) ? prev.filter((r) => r.name.trim().toLowerCase() !== k) : [...prev, newRow(name, unit)]));
  }

  async function saveIngredients() {
    const valid = rows.filter((r) => r.name.trim() && !existing.has(r.name.trim().toLowerCase()));
    if (valid.length === 0) {
      if (ingredients.length > 0) return goto(2);
      toast.warning("Pilih atau tulis minimal satu bahan");
      return;
    }
    setSaving(true);
    let ok = 0;
    for (const r of valid) {
      try {
        const st = parseNum(r.stock) || 0;
        const co = parseNum(r.cost) || 0;
        await createIngredient({
          name: r.name.trim(),
          unit: r.unit,
          initial_qty: st * r.buy.factor,
          cost_price: Math.round((co / r.buy.factor) * 100) / 100,
        });
        ok++;
      } catch {
        toast.error(`Gagal membuat ${r.name}`);
      }
    }
    setSaving(false);
    if (ok > 0) {
      toast.success(`${ok} bahan dibuat`);
      setRows([]);
      await load();
      goto(2);
    }
  }

  const noStockCount = rows.filter((r) => r.name.trim() && !(Number(r.stock.replace(",", ".")) > 0)).length;

  return (
    <div className="mx-auto max-w-3xl space-y-5 p-4 pb-24">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="mt-0.5 shrink-0" onClick={() => router.push("/admin/inventory")}>
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-tight">Atur stok menu olahan</h1>
          <p className="text-xs text-muted-foreground">3 langkah singkat — setelah itu stok bahan berkurang otomatis tiap menu terjual.</p>
        </div>
      </div>

      {/* Progres */}
      <div className="grid grid-cols-3 gap-2">
        {["Bahan", "Resep", "Selesai"].map((label, i) => {
          const n = i + 1;
          return (
            <div key={label} className="space-y-1.5">
              <div className={cn("h-1.5 rounded-full", n <= step ? "bg-primary" : "bg-muted")} />
              <div className={cn("text-xs font-semibold", n === step ? "text-foreground" : "text-muted-foreground")}>
                {n}. {label}
              </div>
            </div>
          );
        })}
      </div>

      {items == null ? (
        <Skeleton className="h-64 w-full rounded-2xl" />
      ) : step === 1 ? (
        <section className="space-y-4">
          <div>
            <h2 className="text-base font-semibold">Bahan apa saja yang kamu beli?</h2>
            <p className="text-sm text-muted-foreground">Ketuk saran di bawah. Wajib: nama & satuan pakai. Stok & harga boleh menyusul — isi sesuai satuan saat kamu membeli (mis. per kg), sistem yang mengonversi.</p>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {suggestions.map((sg) => {
              const has = existing.has(sg.name.toLowerCase());
              const on = picked.has(sg.name.toLowerCase());
              return (
                <button
                  key={sg.name}
                  type="button"
                  disabled={has}
                  onClick={() => toggleSuggestion(sg.name, sg.unit)}
                  className={cn(
                    "inline-flex items-center gap-1 rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                    has && "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
                    !has && on && "border-primary bg-primary text-primary-foreground",
                    !has && !on && "hover:bg-accent",
                  )}
                >
                  {has || on ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                  {sg.name}
                </button>
              );
            })}
          </div>

          {rows.length > 0 && (
            <Card className="divide-y overflow-hidden p-0">
              <div className="hidden grid-cols-[1fr_120px_90px_100px_120px_36px] gap-2 px-3 py-2 text-[11px] font-bold text-muted-foreground sm:grid">
                <span>
                  Bahan <span className="text-rose-600">*</span>
                </span>
                <span>
                  Dipakai dlm <span className="text-rose-600">*</span>
                </span>
                <span>Beli per</span>
                <span>Stok (opsional)</span>
                <span>Harga (opsional)</span>
                <span />
              </div>
              {rows.map((r) => (
                <div key={r.key} className="grid grid-cols-2 gap-2 px-3 py-2.5 sm:grid-cols-[1fr_120px_90px_100px_120px_36px] sm:items-center">
                  <Input
                    value={r.name}
                    onChange={(e) => setRows((p) => p.map((x) => (x.key === r.key ? { ...x, name: e.target.value } : x)))}
                    placeholder="Nama bahan"
                    className="col-span-2 h-9 sm:col-span-1"
                  />
                  <div className="flex gap-1">
                    {UNITS.map((u) => (
                      <button
                        key={u}
                        type="button"
                        onClick={() =>
                          setRows((p) => p.map((x) => (x.key === r.key ? { ...x, unit: u, buy: purchaseUnits(u)[0] } : x)))
                        }
                        className={cn(
                          "flex-1 rounded-md border px-1.5 py-1.5 text-xs font-semibold",
                          r.unit === u ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                        )}
                      >
                        {u}
                      </button>
                    ))}
                  </div>
                  <select
                    value={r.buy.key}
                    onChange={(e) => {
                      const b = purchaseUnits(r.unit).find((x) => x.key === e.target.value) ?? r.buy;
                      setRows((p) => p.map((x) => (x.key === r.key ? { ...x, buy: b } : x)));
                    }}
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                    title="Satuan saat membeli"
                  >
                    {purchaseUnits(r.unit).map((b) => (
                      <option key={b.key} value={b.key}>
                        per {b.label}
                      </option>
                    ))}
                  </select>
                  <div className="relative">
                    <Input
                      inputMode="decimal"
                      value={r.stock}
                      onChange={(e) => setRows((p) => p.map((x) => (x.key === r.key ? { ...x, stock: e.target.value } : x)))}
                      placeholder="0"
                      className="h-9 pr-9"
                    />
                    <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">{r.buy.label}</span>
                  </div>
                  <div className="relative">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-[11px] text-muted-foreground">Rp</span>
                    <Input
                      inputMode="decimal"
                      value={r.cost}
                      onChange={(e) => setRows((p) => p.map((x) => (x.key === r.key ? { ...x, cost: e.target.value } : x)))}
                      placeholder="0"
                      className="h-9 pl-8"
                    />
                  </div>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 justify-self-end text-muted-foreground hover:text-rose-600"
                    onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              ))}
            </Card>
          )}

          <Button variant="outline" size="sm" onClick={() => setRows((p) => [...p, newRow()])}>
            <Plus className="mr-1.5 h-4 w-4" /> Bahan lain
          </Button>

          {noStockCount > 0 && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {noStockCount} bahan stoknya 0 — menu yang memakainya tampil “Bahan habis” sampai di-restock. Bisa diisi nanti.
            </p>
          )}

          <StickyBar>
            <span className="text-xs text-muted-foreground">
              {ingredients.length > 0 ? `${ingredients.length} bahan tersimpan` : "Belum ada bahan"}
              {rows.length > 0 ? ` · ${rows.length} baru` : ""}
            </span>
            <Button onClick={saveIngredients} disabled={saving}>
              {saving && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}
              {rows.length > 0 ? "Simpan & lanjut" : "Lanjut"}
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </StickyBar>
        </section>
      ) : step === 2 ? (
        <section className="space-y-4">
          <div>
            <h2 className="text-base font-semibold">Pasang resep ke menu</h2>
            <p className="text-sm text-muted-foreground">
              Mulai dari 1–2 menu terlaris. Tiap menu: takaran bahan per porsi — porsi tersedia & HPP langsung terhitung.
            </p>
          </div>
          <Card className="divide-y overflow-hidden p-0">
            {sellable.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">Belum ada menu. Tambahkan menu di halaman Menu dulu.</p>
            ) : (
              sellable.map((it) => {
                const m = menus.find((x) => x.item_id === it.id);
                return (
                  <Link
                    key={it.id}
                    href={`/admin/inventory/resep/${it.id}?name=${encodeURIComponent(it.name)}&back=${encodeURIComponent("/admin/inventory/mulai?step=2")}`}
                    className="flex items-center gap-3 px-4 py-3 transition hover:bg-accent/40"
                  >
                    {m ? <Check className="h-5 w-5 shrink-0 text-emerald-600" /> : <ScrollText className="h-5 w-5 shrink-0 text-muted-foreground" />}
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{it.name}</div>
                      <div className="text-xs text-muted-foreground">
                        {m
                          ? `${m.portions < 0 ? "—" : `Cukup ${m.portions} porsi`}${m.hpp_per_portion > 0 ? ` · HPP Rp${m.hpp_per_portion.toLocaleString("id-ID")}` : ""}`
                          : it.category || "Belum ada resep"}
                      </div>
                    </div>
                    <span className="text-xs font-semibold text-primary">{m ? "Ubah" : "Atur resep"}</span>
                    <ChevronRight className="h-4 w-4 text-muted-foreground" />
                  </Link>
                );
              })
            )}
          </Card>
          <StickyBar>
            <Button variant="ghost" onClick={() => goto(1)}>
              Kembali
            </Button>
            <Button onClick={() => goto(3)} disabled={menus.length === 0}>
              {menus.length === 0 ? "Atur minimal 1 resep" : `Lanjut (${menus.length} menu)`}
              <ChevronRight className="ml-1 h-4 w-4" />
            </Button>
          </StickyBar>
        </section>
      ) : (
        <section className="space-y-4">
          <Card className="flex flex-col items-center gap-3 px-6 py-10 text-center">
            <PartyPopper className="h-10 w-10 text-primary" />
            <h2 className="text-lg font-semibold">Stok siap dipakai</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              <b className="text-foreground">{ingredients.length} bahan</b> dan <b className="text-foreground">{menus.length} menu</b> terhubung.
              Tiap menu terjual di kasir, stok bahan berkurang otomatis. Bahan yang menipis muncul di bagian “Perlu dibeli”.
            </p>
            <div className="flex flex-wrap justify-center gap-2 pt-2">
              <Button variant="outline" onClick={() => goto(2)}>
                Atur menu lain
              </Button>
              <Button onClick={() => router.push("/admin/inventory")}>Ke halaman Stok</Button>
            </div>
          </Card>
        </section>
      )}
    </div>
  );
}

function StickyBar({ children }: { children: React.ReactNode }) {
  return (
    <div className="sticky bottom-0 -mx-4 flex items-center justify-between gap-3 border-t bg-background/95 px-4 py-3 backdrop-blur">
      {children}
    </div>
  );
}
