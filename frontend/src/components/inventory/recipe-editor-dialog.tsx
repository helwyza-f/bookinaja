"use client";

import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Plus, Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  createIngredient,
  deleteRecipe,
  getRecipe,
  listIngredients,
  toBaseUnit,
  unitsInFamily,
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

export function RecipeEditorDialog({
  itemId,
  itemName,
  itemPrice = 0,
  onClose,
  onSaved,
}: {
  itemId: string;
  itemName: string;
  itemPrice?: number;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [active, setActive] = useState(true);
  const [price, setPrice] = useState(itemPrice);
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const rec = await getRecipe(itemId);
        if (!alive) return;
        if (rec) {
          setActive(rec.is_active);
          if (rec.item_price > 0) setPrice(rec.item_price);
          setLines(
            rec.lines.map((ln) => ({
              ingredientId: ln.ingredient_id,
              name: ln.ingredient_name,
              ingredientUnit: ln.ingredient_unit || "g",
              stockQty: ln.stock_qty,
              costPrice: ln.cost_price,
              qty:
                ln.qty === Math.round(ln.qty) ? String(ln.qty) : ln.qty.toFixed(2),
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

  // Estimasi porsi minimum + HPP per porsi + bahan pembatas.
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
  }

  async function save() {
    if (active && lines.length === 0) {
      toast.warning("Tambahkan minimal satu bahan");
      return;
    }
    if (lines.length === 0) {
      setSaving(true);
      try {
        await deleteRecipe(itemId);
        toast.success("Resep dihapus");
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
        toast.warning(`Takaran ${l.name} harus > 0`);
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

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="truncate">Resep — {itemName}</DialogTitle>
          <DialogDescription>
            Menu ber-resep memotong stok bahan baku (bukan stok menu) tiap terjual.
            Ketersediaan dihitung otomatis dari bahan.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-20 w-full" />
            <Skeleton className="h-20 w-full" />
          </div>
        ) : (
          <div className="space-y-3">
            {lines.map((l, idx) => {
              const isBottleneck = lines.length > 1 && bottleneckId === l.ingredientId;
              const units = unitsInFamily(l.ingredientUnit);
              return (
                <div key={l.ingredientId} className="rounded-lg border p-3">
                  <div className="flex items-center gap-2">
                    <span className="flex-1 truncate text-sm font-semibold">{l.name}</span>
                    {isBottleneck && (
                      <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                        Pembatas porsi
                      </span>
                    )}
                    <Button
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                    >
                      <X className="h-4 w-4" />
                    </Button>
                  </div>
                  <div className="mt-2 flex items-center gap-2">
                    <Input
                      inputMode="decimal"
                      placeholder="takaran"
                      className="flex-1"
                      value={l.qty}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, qty: e.target.value } : p)),
                        )
                      }
                    />
                    <Select
                      value={l.unit}
                      onValueChange={(v) =>
                        setLines((prev) =>
                          prev.map((p, i) => (i === idx ? { ...p, unit: v } : p)),
                        )
                      }
                    >
                      <SelectTrigger className="w-24">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {units.map((u) => (
                          <SelectItem key={u} value={u}>
                            {u}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="mt-1 text-[11px] text-muted-foreground">
                    Stok bahan: {l.stockQty} {l.ingredientUnit}
                  </div>
                </div>
              );
            })}

            <Button variant="outline" className="w-full" onClick={() => setPickerOpen(true)}>
              <Plus className="mr-2 h-4 w-4" /> Tambah bahan
            </Button>

            {lines.length > 0 && (
              <>
                <div className="grid grid-cols-3 gap-2 rounded-lg border bg-muted/40 p-3 text-center">
                  <Stat label="Porsi" value={portions < 0 ? "—" : String(portions)} />
                  <Stat label="HPP/porsi" value={formatIDR(hpp)} />
                  <Stat
                    label="Margin"
                    value={price > 0 ? formatIDR(margin) : "—"}
                    tone={price > 0 && margin < 0 ? "bad" : "good"}
                  />
                </div>
                <div className="flex items-center justify-between rounded-lg border p-3">
                  <div className="pr-3">
                    <div className="text-sm font-medium">Resep aktif</div>
                    <div className="text-xs text-muted-foreground">
                      {active
                        ? "Penjualan memotong bahan baku."
                        : "Nonaktif — menu kembali pakai stok sendiri."}
                    </div>
                  </div>
                  <Switch checked={active} onCheckedChange={setActive} />
                </div>
              </>
            )}
          </div>
        )}

        <DialogFooter>
          <Button variant="outline" onClick={onClose} disabled={saving}>
            Batal
          </Button>
          <Button onClick={save} disabled={saving || loading} variant={lines.length === 0 ? "destructive" : "default"}>
            {lines.length === 0 ? "Hapus resep" : "Simpan resep"}
          </Button>
        </DialogFooter>
      </DialogContent>

      {pickerOpen && (
        <IngredientPicker
          excludeIds={new Set(lines.map((l) => l.ingredientId))}
          onClose={() => setPickerOpen(false)}
          onPick={(it) => {
            addIngredient(it);
            setPickerOpen(false);
          }}
        />
      )}
    </Dialog>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "good" | "bad" }) {
  return (
    <div>
      <div
        className={cn(
          "text-sm font-semibold tabular-nums",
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

function IngredientPicker({
  excludeIds,
  onClose,
  onPick,
}: {
  excludeIds: Set<string>;
  onClose: () => void;
  onPick: (it: InventoryItem) => void;
}) {
  const [search, setSearch] = useState("");
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [newName, setNewName] = useState("");
  const [newUnit, setNewUnit] = useState("g");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const t = setTimeout(() => {
      listIngredients(search)
        .then((r) => alive && setItems(r))
        .catch(() => alive && setItems([]));
    }, 200);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [search]);

  async function submitNew() {
    if (!newName.trim()) {
      toast.error("Nama bahan wajib diisi");
      return;
    }
    setBusy(true);
    try {
      const created = await createIngredient({ name: newName.trim(), unit: newUnit });
      toast.success("Bahan dibuat");
      onPick(created);
    } catch {
      toast.error("Gagal membuat bahan");
    } finally {
      setBusy(false);
    }
  }

  const filtered = (items ?? []).filter((it) => !excludeIds.has(it.id));

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pilih bahan baku</DialogTitle>
        </DialogHeader>

        {creating ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <Label>Nama bahan</Label>
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="mis. Susu" />
            </div>
            <div className="space-y-1">
              <Label>Satuan dasar</Label>
              <Select value={newUnit} onValueChange={setNewUnit}>
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {["g", "ml", "pcs"].map((u) => (
                    <SelectItem key={u} value={u}>
                      {u}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <DialogFooter>
              <Button variant="outline" onClick={() => setCreating(false)} disabled={busy}>
                Kembali
              </Button>
              <Button onClick={submitNew} disabled={busy}>
                Buat & pilih
              </Button>
            </DialogFooter>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                className="pl-9"
                placeholder="Cari bahan…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Button variant="outline" className="w-full" onClick={() => setCreating(true)}>
              <Plus className="mr-2 h-4 w-4" /> Buat bahan baru
            </Button>
            <div className="max-h-[45vh] space-y-1.5 overflow-y-auto">
              {items == null ? (
                <Skeleton className="h-32 w-full" />
              ) : filtered.length === 0 ? (
                <p className="py-6 text-center text-sm text-muted-foreground">
                  Tidak ada bahan. Buat bahan baru di atas.
                </p>
              ) : (
                filtered.map((it) => (
                  <button
                    key={it.id}
                    onClick={() => onPick(it)}
                    className="flex w-full items-center justify-between rounded-lg border px-3 py-2 text-left hover:bg-accent"
                  >
                    <span className="truncate text-sm font-medium">{it.name}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">
                      {it.stock_qty} {it.unit}
                    </span>
                  </button>
                ))
              )}
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
