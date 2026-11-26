"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { IngredientCreateForm } from "@/components/inventory/ingredient-form";
import { formatIDR } from "@/lib/pricing";
import {
  deleteRecipe,
  getRecipe,
  setTracking,
  listIngredients,
  toBaseUnit,
  unitsInFamily,
  unitOptionLabel,
  conversionHint,
  suggestedDose,
  PACKAGING_RE,
  upsertRecipe,
  type InventoryItem,
} from "@/lib/inventory";

type LineDraft = {
  ingredientId: string;
  name: string;
  ingredientUnit: string;
  stockQty: number;
  costPrice: number;
  qty: string;
  unit: string;
};


const fmtQty = (n: number) => (n === Math.round(n) ? String(n) : n.toFixed(2));

/**
 * Editor resep/BOM satu menu — TANPA modal bertumpuk: cari / buat bahan
 * dilakukan inline di panel ini. Dipakai halaman penuh (/admin/inventory/resep)
 * dan dialog tunggal (form menu).
 */
export function RecipeEditorPanel({
  itemId,
  itemName,
  itemPrice = 0,
  layout = "page",
  onSaved,
  onCancel,
}: {
  itemId: string;
  itemName: string;
  itemPrice?: number;
  layout?: "page" | "dialog";
  onSaved: () => void;
  onCancel: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState(true);
  const [price, setPrice] = useState(itemPrice);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [hadRecipe, setHadRecipe] = useState(false);
  const [justAdded, setJustAdded] = useState<string | null>(null);
  const [packaging, setPackaging] = useState<string[]>([]);

  // Bahan kemasan milik tenant (cup, sedotan…) — utk pengingat bila lupa.
  useEffect(() => {
    let alive = true;
    listIngredients()
      .then((list) => alive && setPackaging(list.filter((i) => PACKAGING_RE.test(i.name)).map((i) => i.name)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rec = await getRecipe(itemId);
        if (!alive) return;
        if (rec) {
          setHadRecipe(true);
          setActive(rec.is_active);
          if (rec.item_price > 0) setPrice(rec.item_price);
          setLines(
            rec.lines.map((ln) => ({
              ingredientId: ln.ingredient_id,
              name: ln.ingredient_name,
              ingredientUnit: ln.ingredient_unit || "g",
              stockQty: ln.stock_qty,
              costPrice: ln.cost_price,
              qty: fmtQty(ln.qty),
              unit: ln.unit || ln.ingredient_unit || "g",
            })),
          );
        }
      } catch {
        toast.error("Gagal memuat resep");
      } finally {
        if (alive) setLoading(false);
      }
    })();
    return () => {
      alive = false;
    };
  }, [itemId]);

  const { portions, hpp, bottleneckId } = useMemo(() => {
    if (lines.length === 0) return { portions: -1, hpp: 0, bottleneckId: null as string | null };
    let minP = -1;
    let sum = 0;
    let bId: string | null = null;
    for (const l of lines) {
      const q = Number(l.qty.trim().replace(",", ".")) || 0;
      if (q <= 0) continue;
      const needBase = toBaseUnit(q, l.unit);
      const stockBase = toBaseUnit(l.stockQty, l.ingredientUnit);
      if (needBase > 0) {
        const p = Math.floor(stockBase / needBase);
        if (minP < 0 || p < minP) {
          minP = p;
          bId = l.ingredientId;
        }
      }
      sum += needBase * l.costPrice;
    }
    return { portions: minP, hpp: Math.round(sum), bottleneckId: bId };
  }, [lines]);

  const margin = price - hpp;

  function addIngredient(picked: InventoryItem) {
    setLines((prev) => [
      ...prev,
      {
        ingredientId: picked.id,
        name: picked.name,
        ingredientUnit: picked.unit || "g",
        stockQty: picked.stock_qty,
        costPrice: picked.cost_price,
        qty: "",
        unit: picked.unit || "g",
      },
    ]);
    setJustAdded(picked.id);
  }

  async function save() {
    if (lines.length === 0) {
      if (!hadRecipe) {
        toast.warning("Tambahkan minimal satu bahan");
        return;
      }
      setSaving(true);
      try {
        await deleteRecipe(itemId);
        // Menu tak lagi memotong bahan — tawarkan lacak sbg barang jadi (stok mulai 0).
        toast.success("Resep dihapus", {
          description: `Dijual sebagai barang jadi? Lacak stok ${itemName}.`,
          duration: 10000,
          action: {
            label: "Lacak stok",
            onClick: () => {
              setTracking(itemId, { track_stock: true })
                .then(() => toast.success(`${itemName} kini dilacak sebagai barang jadi`))
                .catch(() => toast.error("Gagal melacak stok"));
            },
          },
        });
        onSaved();
      } catch {
        toast.error("Gagal menghapus resep");
      } finally {
        setSaving(false);
      }
      return;
    }
    const payload: { ingredient_id: string; qty: number; unit: string }[] = [];
    for (const l of lines) {
      const q = Number(l.qty.trim().replace(",", ".")) || 0;
      if (q <= 0) {
        toast.warning(`Isi takaran ${l.name}`);
        return;
      }
      payload.push({ ingredient_id: l.ingredientId, qty: q, unit: l.unit });
    }
    setSaving(true);
    try {
      await upsertRecipe(itemId, { is_active: active, lines: payload });
      toast.success("Resep disimpan");
      onSaved();
    } catch {
      toast.error("Gagal menyimpan resep");
    } finally {
      setSaving(false);
    }
  }

  const summary = (
    <div className="space-y-3">
      <div className="grid grid-cols-3 gap-2 rounded-xl border bg-muted/40 p-3 text-center">
        <Stat label="Cukup untuk" value={portions < 0 ? "—" : `${portions} porsi`} />
        <Stat label="Modal / porsi" value={lines.length ? formatIDR(hpp) : "—"} />
        <Stat
          label="Margin"
          value={price > 0 && lines.length ? formatIDR(margin) : "—"}
          tone={price > 0 && lines.length ? (margin < 0 ? "bad" : "good") : undefined}
        />
      </div>
      {price > 0 && lines.length > 0 && (
        <p className="px-1 text-[11px] text-muted-foreground">
          Harga jual {formatIDR(price)} · modal {price > 0 ? Math.round((hpp / price) * 100) : 0}% dari harga
        </p>
      )}
      <div className="flex items-center justify-between gap-3 rounded-xl border p-3">
        <div>
          <div className="text-sm font-medium">Resep aktif</div>
          <div className="text-xs text-muted-foreground">
            {active ? "Tiap terjual memotong bahan baku." : "Nonaktif — menu tak memotong bahan."}
          </div>
        </div>
        <Switch checked={active} onCheckedChange={setActive} />
      </div>
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel} disabled={saving}>
          Batal
        </Button>
        <Button
          className="flex-1"
          onClick={save}
          disabled={saving || loading || (lines.length === 0 && !hadRecipe)}
          variant={lines.length === 0 && hadRecipe ? "destructive" : "default"}
        >
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {lines.length === 0 && hadRecipe ? "Hapus resep" : "Simpan resep"}
        </Button>
      </div>
    </div>
  );

  const editor = loading ? (
    <div className="space-y-2">
      <Skeleton className="h-16 w-full rounded-xl" />
      <Skeleton className="h-16 w-full rounded-xl" />
    </div>
  ) : (
    <div className="space-y-3">
      {lines.length === 0 ? (
        <div className="rounded-xl border border-dashed px-4 py-6 text-center text-sm text-muted-foreground">
          Belum ada bahan. Cari atau buat bahan di bawah, mis. <b>Espresso</b>, <b>Susu</b>, <b>Gula aren</b>.
        </div>
      ) : (
        <div className="divide-y rounded-xl border">
          {lines.map((l, idx) => {
            const isBottleneck = lines.length > 1 && bottleneckId === l.ingredientId;
            const units = unitsInFamily(l.ingredientUnit);
            return (
              <div key={l.ingredientId} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2.5 sm:flex-nowrap">
                <div className="min-w-0 flex-1 basis-full sm:basis-auto">
                  <div className="flex items-center gap-2">
                    <span className="truncate text-sm font-semibold">{l.name}</span>
                    {isBottleneck && (
                      <span className="shrink-0 rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        Pembatas
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    Stok {fmtQty(l.stockQty)} {l.ingredientUnit}
                  </div>
                </div>
                <div className="flex flex-1 flex-col items-end gap-0.5 sm:flex-none">
                <div className="flex w-full items-center gap-1.5">
                  <Input
                    autoFocus={justAdded === l.ingredientId}
                    inputMode="decimal"
                    placeholder={(() => {
                      const d = suggestedDose(l.name, l.ingredientUnit);
                      return d != null ? `mis. ${d}` : "takaran";
                    })()}
                    className="h-9 w-full sm:w-24"
                    value={l.qty}
                    onChange={(e) =>
                      setLines((prev) => prev.map((p, i) => (i === idx ? { ...p, qty: e.target.value } : p)))
                    }
                  />
                  <select
                    value={l.unit}
                    onChange={(e) =>
                      setLines((prev) => prev.map((p, i) => (i === idx ? { ...p, unit: e.target.value } : p)))
                    }
                    className="h-9 rounded-md border bg-background px-2 text-sm"
                  >
                    {units.map((u) => (
                      <option key={u} value={u}>
                        {unitOptionLabel(u, l.ingredientUnit)}
                      </option>
                    ))}
                  </select>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-muted-foreground hover:text-rose-600"
                    title="Hapus bahan"
                    onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
                {(() => {
                  const h = conversionHint(Number(String(l.qty).replace(",", ".")), l.unit, l.ingredientUnit);
                  if (h) return <span className="pr-11 text-[11px] font-medium text-primary">{h}</span>;
                  const d = !l.qty.trim() ? suggestedDose(l.name, l.ingredientUnit) : null;
                  return d != null ? (
                    <button
                      type="button"
                      className="pr-11 text-[11px] font-medium text-primary hover:underline"
                      onClick={() =>
                        setLines((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, qty: String(d), unit: l.ingredientUnit } : p)),
                        )
                      }
                    >
                      Biasanya {d} {l.ingredientUnit} — pakai
                    </button>
                  ) : null;
                })()}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {lines.length > 0 && packaging.length > 0 && !lines.some((l) => PACKAGING_RE.test(l.name)) && (
        <p className="rounded-lg bg-amber-500/10 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-300">
          Belum ada kemasan ({packaging.slice(0, 3).join(", ")}). Kalau menu ini disajikan pakai kemasan, tambahkan agar
          stoknya ikut berkurang.
        </p>
      )}

      <IngredientSearch excludeIds={new Set([itemId, ...lines.map((l) => l.ingredientId)])} onPick={addIngredient} />
    </div>
  );

  if (layout === "dialog") {
    return (
      <div className="space-y-4">
        {editor}
        {summary}
      </div>
    );
  }

  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
      <section className="space-y-3">
        <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
          Bahan per 1 porsi {itemName}
        </div>
        {editor}
      </section>
      <aside className="space-y-3 lg:sticky lg:top-4">
        <div className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">Ringkasan</div>
        {summary}
      </aside>
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div className="min-w-0">
      <div
        className={cn(
          "truncate text-sm font-bold tabular-nums",
          tone === "bad" && "text-rose-600",
          tone === "good" && "text-emerald-600",
        )}
      >
        {value}
      </div>
      <div className="text-[11px] text-muted-foreground">{label}</div>
    </div>
  );
}

/** Cari bahan + buat bahan baru INLINE (tanpa modal). */
function IngredientSearch({
  excludeIds,
  onPick,
}: {
  excludeIds: Set<string>;
  onPick: (it: InventoryItem) => void;
}) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    const t = setTimeout(() => {
      listIngredients(q, true)
        .then((r) => alive && setItems(r))
        .catch(() => alive && setItems([]));
    }, 180);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [q, open]);

  useEffect(() => {
    const onDoc = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) {
        setOpen(false);
        setCreating(false);
      }
    };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  const name = q.trim();
  const list = (items ?? []).filter((it) => !excludeIds.has(it.id));
  const exact = list.some((it) => it.name.toLowerCase() === name.toLowerCase());

  function reset() {
    setQ("");
    setCreating(false);
    setOpen(false);
  }

  return (
    <div ref={boxRef} className="relative">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          value={q}
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setCreating(false);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") reset();
            if (e.key === "Enter" && name) {
              e.preventDefault();
              const hit = list.find((it) => it.name.toLowerCase() === name.toLowerCase());
              if (hit) {
                onPick(hit);
                reset();
              } else setCreating(true);
            }
          }}
          placeholder="Tambah bahan — ketik untuk cari atau buat baru"
          className="h-11 pl-9"
        />
        {q && (
          <button
            type="button"
            onClick={reset}
            className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {open && (
        <div className="absolute inset-x-0 top-full z-20 mt-1 overflow-hidden rounded-xl border bg-popover shadow-lg">
          {creating ? (
            <div className="p-3">
              <IngredientCreateForm
                compact
                key={name}
                initialName={name}
                nameEditable={false}
                submitLabel="Buat & tambahkan"
                onCancel={() => setCreating(false)}
                onCreated={(created) => {
                  onPick(created);
                  reset();
                }}
              />
            </div>
          ) : (
            <div className="max-h-72 overflow-y-auto py-1">
              {items == null ? (
                <div className="p-3">
                  <Skeleton className="h-8 w-full" />
                </div>
              ) : (
                <>
                  {list.map((it) => (
                    <button
                      key={it.id}
                      type="button"
                      onClick={() => {
                        onPick(it);
                        reset();
                      }}
                      className="flex w-full items-center justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-accent"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <span className="truncate font-medium">{it.name}</span>
                        {it.is_sellable ? (
                          <span className="shrink-0 rounded-full bg-blue-50 px-1.5 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-blue-500/15 dark:text-blue-300">
                            Produk
                          </span>
                        ) : null}
                      </span>
                      <span className="shrink-0 text-xs text-muted-foreground">
                        stok {fmtQty(it.stock_qty)} {it.unit}
                      </span>
                    </button>
                  ))}
                  {name && !exact && (
                    <button
                      type="button"
                      onClick={() => setCreating(true)}
                      className="flex w-full items-center gap-2 border-t px-3 py-2.5 text-left text-sm font-semibold text-primary hover:bg-accent"
                    >
                      <Plus className="h-4 w-4" /> Buat bahan “{name}”
                    </button>
                  )}
                  {list.length === 0 && !name && (
                    <p className="px-3 py-4 text-center text-xs text-muted-foreground">
                      Belum ada bahan. Ketik nama bahan untuk membuatnya.
                    </p>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

