"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { AlertTriangle, ArrowLeft, Check, ChevronRight, Loader2, PartyPopper, Plus, ScrollText, Search, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { BuyUnitPicker, SuffixInput, parseNum } from "@/components/inventory/ingredient-form";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  adjustStock,
  createIngredient,
  fmtNum,
  ingredientSuggestions,
  matchedIngredients,
  purchaseUnits,
  savedBuyUnit,
  type PurchaseUnit,
  listInventoryItems,
  listRecipeMenus,
  type InventoryItem,
  type RecipeMenu,
} from "@/lib/inventory";

type Row = { key: string; name: string; unit: "g" | "ml" | "pcs"; buy: PurchaseUnit; stock: string; cost: string };
const UNITS: { value: Row["unit"]; label: string }[] = [
  { value: "g", label: "gram · berat" },
  { value: "ml", label: "ml · cairan" },
  { value: "pcs", label: "pcs · hitungan" },
];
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
  const [q, setQ] = useState("");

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
  const sellable = useMemo(() => {
    const t = q.trim().toLowerCase();
    const names = ingredients.map((i) => i.name);
    return (items ?? [])
      .filter((i) => i.kind !== "ingredient" && !(i.track_stock && !recipeIds.has(i.id)))
      .filter((i) => !t || i.name.toLowerCase().includes(t) || i.category.toLowerCase().includes(t))
      .map((it) => ({ it, match: matchedIngredients(it.name, names) }))
      .sort((a, b) => b.match.length - a.match.length);
  }, [items, recipeIds, ingredients, q]);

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
    const badPack = valid.find((r) => r.buy.key === "pack" && r.buy.factor <= 1);
    if (badPack) {
      toast.warning(`Isi kemasan ${badPack.name.trim()} (dalam ${badPack.unit}) wajib diisi`);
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
          purchase_unit: r.buy.factor !== 1 ? r.buy.label : "",
          purchase_factor: r.buy.factor,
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
          <p className="text-xs text-muted-foreground">3 langkah singkat - setelah itu stok bahan berkurang otomatis tiap menu terjual.</p>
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
            <p className="text-sm text-muted-foreground">Ketuk saran di bawah. Wajib: nama & satuan pakai. Stok & harga boleh menyusul - isi sesuai satuan saat kamu membeli (mis. per kg), sistem yang mengonversi.</p>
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

          {rows.map((r) => {
            const set = (patch: Partial<Row>) => setRows((p) => p.map((x) => (x.key === r.key ? { ...x, ...patch } : x)));
            return (
              <Card key={r.key} className="space-y-4 p-4">
                <div className="flex items-center gap-2">
                  <Input
                    value={r.name}
                    onChange={(e) => set({ name: e.target.value })}
                    placeholder="Nama bahan *"
                    className="h-10 font-semibold"
                  />
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-muted-foreground hover:text-rose-600"
                    onClick={() => setRows((p) => p.filter((x) => x.key !== r.key))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                <div className="space-y-1.5">
                  <Label required>Dipakai di resep dalam</Label>
                  <div className="grid grid-cols-3 gap-1.5">
                    {UNITS.map((u) => (
                      <button
                        key={u.value}
                        type="button"
                        onClick={() => set({ unit: u.value, buy: purchaseUnits(u.value)[0] })}
                        className={cn(
                          "truncate rounded-md border px-2 py-1.5 text-xs font-semibold",
                          r.unit === u.value ? "border-primary bg-primary text-primary-foreground" : "hover:bg-accent",
                        )}
                      >
                        {u.label}
                      </button>
                    ))}
                  </div>
                  <p className="text-[11px] text-muted-foreground">Satuan terkecil yang dipotong tiap porsi terjual.</p>
                </div>
                <div className="space-y-1.5">
                  <Label>Biasanya beli per</Label>
                  <BuyUnitPicker key={r.unit} base={r.unit} value={r.buy} onChange={(b) => set({ buy: b })} />
                </div>
                <StockCostFields
                  base={r.unit}
                  buy={r.buy}
                  stock={r.stock}
                  cost={r.cost}
                  onStock={(v) => set({ stock: v })}
                  onCost={(v) => set({ cost: v })}
                />
              </Card>
            );
          })}

          <Button variant="outline" size="sm" onClick={() => setRows((p) => [...p, newRow()])}>
            <Plus className="mr-1.5 h-4 w-4" /> Bahan lain
          </Button>

          {noStockCount > 0 && (
            <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
              {noStockCount} bahan stoknya 0 - kasir tetap bisa jual, tapi stok jadi minus & “Perlu dibeli” tak akurat. Bisa diisi nanti.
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
              Menu yang cocok dengan bahanmu tampil paling atas. Cukup 1–2 dulu - porsi tersedia & HPP langsung terhitung.
            </p>
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input className="h-10 pl-9" placeholder="Cari menu atau kategori…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <Card className="divide-y overflow-hidden p-0">
            {sellable.length === 0 ? (
              <p className="py-10 text-center text-sm text-muted-foreground">
                {q ? "Tidak ada menu yang cocok." : "Belum ada menu. Tambahkan menu di halaman Menu dulu."}
              </p>
            ) : (
              sellable.map(({ it, match }) => {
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
                          ? `${m.portions < 0 ? "-" : `Cukup ${m.portions} porsi`}${m.hpp_per_portion > 0 ? ` · Modal Rp${m.hpp_per_portion.toLocaleString("id-ID")}` : ""}`
                          : [it.category, match.length ? `Cocok: ${match.join(", ")}` : ""].filter(Boolean).join(" · ") ||
                            "Belum ada resep"}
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
          <ZeroStockPanel items={ingredients.filter((i) => i.stock_qty <= 0)} onSaved={load} />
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

function Label({ children, required }: { children: React.ReactNode; required?: boolean }) {
  return (
    <div className="text-xs font-semibold">
      {children}{" "}
      {required ? <span className="text-rose-600">*</span> : <span className="font-normal text-muted-foreground">(opsional)</span>}
    </div>
  );
}

/** Stok + harga dlm SATUAN BELI, dgn keterangan konversi ke satuan pakai. */
function StockCostFields({
  base,
  buy,
  stock,
  cost,
  onStock,
  onCost,
}: {
  base: string;
  buy: PurchaseUnit;
  stock: string;
  cost: string;
  onStock: (v: string) => void;
  onCost: (v: string) => void;
}) {
  const sN = parseNum(stock) || 0;
  const cN = parseNum(cost) || 0;
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      <div className="space-y-1.5">
        <Label>Stok sekarang</Label>
        <SuffixInput value={stock} onChange={onStock} placeholder="0" suffix={buy.label} />
        {buy.factor !== 1 && sN > 0 && (
          <p className="text-[11px] font-medium text-primary">
            = {fmtNum(sN * buy.factor)} {base}
          </p>
        )}
      </div>
      <div className="space-y-1.5">
        <Label>Harga beli</Label>
        <SuffixInput value={cost} onChange={onCost} placeholder="0" prefix="Rp" suffix={`/${buy.label}`} />
        {cN > 0 && (
          <p className="text-[11px] font-medium text-primary">
            = Rp{fmtNum(cN / buy.factor)} / {base}
          </p>
        )}
      </div>
    </div>
  );
}

/** Isi cepat bahan stok 0 (restock + unit_cost → harga beli/HPP ikut terisi). */
function ZeroStockPanel({ items, onSaved }: { items: InventoryItem[]; onSaved: () => Promise<void> }) {
  if (items.length === 0) return null;
  return (
    <Card className="space-y-3 border-amber-500/40 bg-amber-50 p-4 dark:bg-amber-500/10">
      <div>
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <AlertTriangle className="h-4 w-4 text-amber-600" /> {items.length} bahan masih stok 0
        </div>
        <p className="text-xs text-muted-foreground">
          Kasir tetap bisa jual, tapi stoknya jadi minus & modal per porsi belum terhitung. Isi sekarang, atau nanti lewat + Stok.
        </p>
      </div>
      {items.map((it) => (
        <ZeroStockRow key={it.id} item={it} onSaved={onSaved} />
      ))}
    </Card>
  );
}

function ZeroStockRow({ item, onSaved }: { item: InventoryItem; onSaved: () => Promise<void> }) {
  const [buy, setBuy] = useState<PurchaseUnit>(() =>
    item.purchase_unit ? savedBuyUnit(item) : purchaseUnits(item.unit)[0],
  );
  const [stock, setStock] = useState("");
  const [cost, setCost] = useState("");
  const [busy, setBusy] = useState(false);
  async function save() {
    const qty = parseNum(stock) || 0;
    const c = parseNum(cost) || 0;
    if (qty <= 0) return toast.warning(`Isi stok ${item.name} dulu`);
    if (buy.key === "pack" && buy.factor <= 1) return toast.warning(`Isi kemasan (dalam ${item.unit}) wajib diisi`);
    setBusy(true);
    try {
      await adjustStock({
        item_id: item.id,
        delta: qty * buy.factor,
        reason: "restock",
        unit_cost: c > 0 ? Math.round((c / buy.factor) * 100) / 100 : 0,
        note: "Stok awal (setup)",
        purchase_unit: buy.label,
        purchase_factor: buy.factor,
      });
      toast.success(`Stok ${item.name} tersimpan`);
      await onSaved();
    } catch {
      toast.error("Gagal menyimpan stok");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-3 rounded-xl border bg-card p-3">
      <div className="text-sm font-semibold">{item.name}</div>
      <BuyUnitPicker base={item.unit} value={buy} onChange={setBuy} />
      <StockCostFields base={item.unit} buy={buy} stock={stock} cost={cost} onStock={setStock} onCost={setCost} />
      <div className="flex justify-end">
        <Button size="sm" onClick={save} disabled={busy}>
          {busy && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
          Simpan stok
        </Button>
      </div>
    </div>
  );
}
