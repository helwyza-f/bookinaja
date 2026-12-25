"use client";

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useMemo, useState, useEffect } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  ChevronRight,
  Plus,
  Boxes,
  ScrollText,
  CheckCircle2,
  Trash2,
} from "lucide-react";
import { Switch } from "@/components/ui/switch";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { RecipeEditorDialog } from "@/components/inventory/recipe-editor-dialog";
import api from "@/lib/api";
import { deleteRecipe } from "@/lib/inventory";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import Link from "next/link";
import {
  formatDelta,
  groupIdsForItem,
  parseOptionCatalog,
  parseVariants,
  type MenuVariant,
  type OptionCatalog,
} from "@/lib/menu-options";

interface FnbItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingItem: FnbItem | null;
  onSuccess: () => void;
  // Hapus item (mode edit) - konfirmasi ditangani di dialog, mirror mobile.
  onDelete?: (id: string) => void | Promise<void>;
  // Istilah adaptif ke jenis bisnis (lihat catalogLabels). F&B → kategori
  // Makanan/Minuman/Snack; non-F&B → kategori bebas + kata "produk".
  isFnb?: boolean;
  noun?: string;
  addLabel?: string;
  // Kategori tenant yang sudah ada (dari item lain) → jadi chip pintasan,
  // mirror selector kategori mobile (fnb_menu_screen).
  existingCategories?: string[];
  // Modul Stok aktif (plan `inventory`) → tampilkan seksi "Lacak stok".
  inventoryEnabled?: boolean;
  // Menu lain yg bisa digabung jadi varian (mis. "BW CLASSIC 1L").
  mergeCandidates?: FnbItem[];
}

export type FnbItem = {
  id: string;
  name: string;
  description?: string;
  price: number;
  category: string;
  image_url?: string | null;
  is_available: boolean;
  // Dimensi stok (inventory). stock_qty read-only (diisi via "Terima stok").
  track_stock?: boolean;
  unit?: string;
  low_stock_threshold?: number | null;
  stock_qty?: number;
  // Overlay resep/BOM (Fase 2). has_recipe=true → menu olahan; stok dihitung
  // dari bahan baku (recipe_portions = "cukup N porsi"), item tak melacak
  // stok sendiri.
  has_recipe?: boolean;
  recipe_portions?: number;
  // Grup opsi yg berlaku (overlay server) - utk ringkasan di daftar.
  option_groups?: { id: string; name: string; choices?: { id: string; price_delta: number }[] }[];
  // Varian (Fase 3): ≥2 termasuk menu ini (default).
  variants?: MenuVariant[];
};

type DraftVariant = { id?: string; name: string; price: string; available: boolean; track: boolean; hasRecipe?: boolean };

// Kategori F&B kanonik (label Indonesia) - SAMA dgn mobile (fnb_category.dart)
// agar item web & app masuk grup yang sama di kasir.
const FNB_CANONICAL = ["Makanan", "Minuman", "Snack"];
const CATEGORY_ALIASES: Record<string, string> = {
  FOOD: "Makanan",
  MAKANAN: "Makanan",
  DRINK: "Minuman",
  MINUMAN: "Minuman",
  BEVERAGE: "Minuman",
  SNACK: "Snack",
  CEMILAN: "Snack",
  CAMILAN: "Snack",
};

// Normalisasi kategori → label kanonik (Title Case), mirror normalizeFnbCategory
// mobile. Memetakan nilai lama web ("Food"/"Drink") ke label Indonesia.
function normalizeCategory(raw?: string): string {
  const v = (raw || "").trim();
  if (!v) return "";
  const mapped = CATEGORY_ALIASES[v.toUpperCase()];
  if (mapped) return mapped;
  return v
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0].toUpperCase() + w.slice(1).toLowerCase())
    .join(" ");
}

const fmtThousands = (digits: string) =>
  digits ? Number(digits).toLocaleString("id-ID") : "";

export function FnbItemDialog({
  open,
  onOpenChange,
  editingItem,
  onSuccess,
  onDelete,
  isFnb = true,
  noun = "menu",
  addLabel = "Tambah menu",
  existingCategories = [],
  inventoryEnabled = false,
  mergeCandidates = [],
}: FnbItemDialogProps) {
  // Kategori default: F&B → "Makanan"; non-F&B kosong (kategori bebas).
  const defaultCategory = isFnb ? "Makanan" : "";
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(""); // digit saja
  const [category, setCategory] = useState(defaultCategory);
  const [imageUrl, setImageUrl] = useState("");
  const [available, setAvailable] = useState(true);
  const [adhocCategories, setAdhocCategories] = useState<string[]>([]);
  const [newCatOpen, setNewCatOpen] = useState(false);
  const [newCat, setNewCat] = useState("");
  // Stok (inventory)
  const [trackStock, setTrackStock] = useState(false);
  const [unit, setUnit] = useState("pcs");
  const [lowStock, setLowStock] = useState("");
  // Tipe stok: satuan (false) vs berbasis resep/BOM (true). hadRecipe = status
  // resep saat form dibuka (untuk cleanup saat item keluar dari mode resep).
  const [recipeMode, setRecipeMode] = useState(false);
  const [hadRecipe, setHadRecipe] = useState(false);
  const [recipeOpen, setRecipeOpen] = useState(false);
  // Opsi bersama (Wadah/Cup …): null = belum diubah → ikut tautan yg ada.
  const [optCatalog, setOptCatalog] = useState<OptionCatalog | null>(null);
  const [optSel, setOptSel] = useState<string[] | null>(null);
  // Harga khusus opsi utk menu ini: choiceId → "2750" ("" = ikut default). null = tak diubah.
  const [optOverrides, setOptOverrides] = useState<Record<string, string> | null>(null);
  // Varian: null = tak diubah. defaultName = label varian menu ini (mis. "Reguler").
  const [variantDraft, setVariantDraft] = useState<{ defaultName: string; rows: DraftVariant[] } | null>(null);
  const [variantRecipe, setVariantRecipe] = useState<{ id: string; name: string; price: number } | null>(null);

  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .get("/fnb/option-groups")
      .then((res) => alive && setOptCatalog(parseOptionCatalog(res.data)))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [open]);

  // Sync data saat mode EDIT / reset saat buka baru.
  useEffect(() => {
    if (editingItem) {
      setName(editingItem.name || "");
      setDescription(editingItem.description || "");
      setPrice(String(editingItem.price || "").replace(/\D/g, ""));
      setCategory(normalizeCategory(editingItem.category) || defaultCategory);
      setImageUrl(editingItem.image_url || "");
      setAvailable(editingItem.is_available ?? true);
      {
        const hasRecipe = Boolean(editingItem.has_recipe);
        setHadRecipe(hasRecipe);
        setRecipeMode(hasRecipe);
        // Item berbasis resep tidak melacak stok satuan sendiri - tapi toggle
        // "Lacak stok" tetap menyala agar pemilih tipe terlihat (mirror mobile).
        setTrackStock(Boolean(editingItem.track_stock) || hasRecipe);
      }
      setUnit(editingItem.unit || "pcs");
      setLowStock(
        editingItem.low_stock_threshold != null
          ? String(editingItem.low_stock_threshold)
          : "",
      );
    } else {
      setName("");
      setDescription("");
      setPrice("");
      setCategory(defaultCategory);
      setImageUrl("");
      setAvailable(true);
      setTrackStock(false);
      setUnit("pcs");
      setLowStock("");
      setRecipeMode(false);
      setHadRecipe(false);
    }
    setRecipeOpen(false);
    setOptSel(null);
    setOptOverrides(null);
    setVariantDraft(null);
    setAdhocCategories([]);
    setNewCatOpen(false);
    setNewCat("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editingItem, open]);

  // Opsi chip = kanonik (F&B) + kategori tenant + ad-hoc sesi ini + kategori
  // item saat ini bila di luar daftar; ternormalisasi & dedup.
  const categoryOptions = useMemo(() => {
    const seen = new Set<string>();
    const out: string[] = [];
    const push = (raw: string) => {
      const n = normalizeCategory(raw);
      if (n && !seen.has(n)) {
        seen.add(n);
        out.push(n);
      }
    };
    if (isFnb) FNB_CANONICAL.forEach(push);
    existingCategories.forEach(push);
    adhocCategories.forEach(push);
    if (category) push(category);
    return out;
  }, [isFnb, existingCategories, adhocCategories, category]);

  const addNewCategory = () => {
    const n = normalizeCategory(newCat);
    if (!n) return;
    setAdhocCategories((prev) => (prev.includes(n) ? prev : [...prev, n]));
    setCategory(n);
    setNewCat("");
    setNewCatOpen(false);
  };

  const handleDeleteClick = async () => {
    if (!editingItem || !onDelete) return;
    if (
      !(await confirmAction({ title: `Hapus "${editingItem.name}"?`, description: `Dihapus permanen dari ${noun}.`, confirmLabel: "Hapus", destructive: true }))
    )
      return;
    await onDelete(editingItem.id);
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !price) return toast.error(`Nama ${noun} dan harga wajib diisi`);

    setIsSubmitting(true);
    // Tipe berbasis resep → item tak melacak stok satuan sendiri (dikontrol
    // resep). Mirror mobile fnb_menu_screen.
    const simpleTrack = inventoryEnabled && trackStock && !recipeMode;
    const payload: Record<string, unknown> = {
      name: name.toUpperCase(),
      description,
      price: parseInt(price, 10),
      category,
      image_url: imageUrl || null,
      is_available: available,
    };
    // Stok hanya dikirim bila modul Inventory aktif (hindari menol-kan kolom
    // untuk tenant tanpa fitur). stock_qty/cost diisi lewat "Terima stok".
    if (inventoryEnabled) {
      payload.track_stock = simpleTrack;
      payload.unit = unit.trim() || "pcs";
      payload.low_stock_threshold =
        simpleTrack && lowStock ? Number(lowStock.replace(",", ".")) : null;
    }

    try {
      // Item keluar dari mode resep (dimatikan / pindah ke stok satuan) →
      // buang resepnya (best-effort). Mirror cleanup mobile.
      if (editingItem && hadRecipe && !(inventoryEnabled && trackStock && recipeMode)) {
        try {
          await deleteRecipe(editingItem.id);
        } catch {
          /* abaikan bila resep sudah tak ada */
        }
      }
      let savedId = editingItem?.id || "";
      if (editingItem) {
        await api.put(`/fnb/${editingItem.id}`, payload);
      } else {
        const res = await api.post("/fnb", payload);
        savedId = String(res.data?.id || "");
      }
      // Opsi diubah di form → simpan himpunan grup (+ harga khusus) utk menu ini.
      if ((optSel != null || optOverrides != null) && savedId && optCatalog) {
        const groupIds = optSel ?? groupIdsForItem(optCatalog, editingItem?.id ?? null, category);
        await api.put(`/fnb/${savedId}/options`, {
          group_ids: groupIds,
          ...(optOverrides != null
            ? {
                overrides: Object.entries(optOverrides)
                  .filter(([, v]) => v !== "")
                  .map(([key, v]) => {
                    // key = "choiceId" (menu & semua varian) atau "choiceId@variantId".
                    const [choice_id, item_id] = key.split("@");
                    return { choice_id, price_delta: parseInt(v, 10) || 0, ...(item_id ? { item_id } : {}) };
                  }),
              }
            : {}),
        });
      }
      // Varian diubah → simpan (harga/stok/resep tiap varian = item sendiri).
      if (variantDraft != null && savedId) {
        const rows = variantDraft.rows.filter((r) => r.name.trim());
        await api.put(`/fnb/${savedId}/variants`, {
          default_name: variantDraft.defaultName.trim() || "Reguler",
          variants: rows.map((r) => ({
            ...(r.id ? { id: r.id } : {}),
            name: r.name.trim(),
            price: parseInt(r.price || "0", 10),
            is_available: r.available,
            track_stock: r.track,
          })),
        });
      }
      toast.success(
        editingItem
          ? `${noun[0].toUpperCase()}${noun.slice(1)} berhasil diperbarui`
          : `${noun[0].toUpperCase()}${noun.slice(1)} baru tersimpan`,
      );
      onSuccess();
      onOpenChange(false);
    } catch {
      toast.error(`Gagal menyimpan ${noun}`);
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="left-0 top-0 flex h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none border-0 bg-white p-0 shadow-2xl dark:bg-slate-950 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[92dvh] sm:w-[calc(100vw-2rem)] sm:max-w-md sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-slate-200 dark:sm:border-white/10">
        <DialogHeader className="shrink-0 border-b border-slate-100 bg-white px-4 py-4 pr-14 text-left dark:border-white/10 dark:bg-slate-950 sm:px-5">
          <DialogTitle className="text-lg font-semibold text-slate-950 dark:text-white">
            {editingItem ? `Edit ${noun}` : addLabel}
          </DialogTitle>
          <p className="text-xs leading-5 text-slate-500">
            Atur foto, harga, kategori, dan catatan operasional.
          </p>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="flex min-h-0 flex-1 flex-col">
          <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-5 py-4">
            {/* Foto + ajakan - kotak kecil di atas (mirror mobile). */}
            <div className="flex items-center gap-4">
              <div className="w-24 shrink-0">
                <SingleImageUpload
                  value={imageUrl}
                  onChange={setImageUrl}
                  endpoint="/fnb/upload"
                  label=""
                  emptyTitle="Foto"
                  emptyHint=""
                  className="[&_label]:aspect-square [&_label]:flex-col [&_label]:px-2 [&_label]:py-2 [&_p]:text-[10px]"
                />
              </div>
              <div className="min-w-0 flex-1">
                <div className="text-sm font-semibold text-slate-900 dark:text-white">
                  {imageUrl ? "Ketuk foto untuk ganti" : `Tambah foto ${noun}`}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500">
                  Foto bikin kartu katalog &amp; kasir lebih menonjol.
                </p>
              </div>
            </div>

            <div className="space-y-4">
                {/* Nama & Harga sebaris (mirror mobile). */}
                <div className="grid grid-cols-5 gap-3">
                  <div className="col-span-3 space-y-2">
                    <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      Nama {noun}
                    </Label>
                    <Input
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder={isFnb ? "mis. Ayam goreng" : "mis. Kaos polos"}
                      className="h-12 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold uppercase focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-slate-900"
                      required
                    />
                  </div>
                  <div className="col-span-2 space-y-2">
                    <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {variantDraft?.rows.length || (editingItem?.variants?.length ?? 0) >= 2 ? `Harga ${variantDraft?.defaultName || "Reguler"} (Rp)` : "Harga (Rp)"}
                    </Label>
                    <div className="relative">
                      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                        Rp
                      </span>
                      <Input
                        inputMode="numeric"
                        value={fmtThousands(price)}
                        onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
                        placeholder="0"
                        className="h-12 rounded-xl border-slate-200 bg-slate-50 pl-9 pr-3 font-semibold tabular-nums text-blue-600 focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-slate-900 dark:text-blue-400"
                        required
                      />
                    </div>
                  </div>
                </div>

                {/* Kategori - chips (kanonik + existing + "+ Baru"), mirror mobile. */}
                <div className="space-y-2">
                  <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Kategori
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {categoryOptions.map((cat) => {
                      const on = category === cat;
                      return (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setCategory(cat)}
                          className={cn(
                            "rounded-lg border px-3.5 py-2 text-xs font-semibold uppercase transition",
                            on
                              ? "border-blue-600 bg-blue-600 text-white"
                              : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-300 dark:border-white/10 dark:bg-slate-900 dark:text-slate-300",
                          )}
                        >
                          {cat}
                        </button>
                      );
                    })}
                    {newCatOpen ? (
                      <span className="inline-flex items-center gap-1">
                        <Input
                          autoFocus
                          value={newCat}
                          onChange={(e) => setNewCat(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addNewCategory();
                            }
                          }}
                          placeholder="Kategori baru"
                          className="h-9 w-36 rounded-lg border-slate-200 bg-slate-50 px-3 text-xs dark:border-white/10 dark:bg-slate-900"
                        />
                        <Button
                          type="button"
                          onClick={addNewCategory}
                          className="h-9 rounded-lg bg-blue-600 px-3 text-xs font-semibold text-white hover:bg-blue-700"
                        >
                          OK
                        </Button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setNewCatOpen(true)}
                        className="inline-flex items-center gap-1 rounded-lg border border-dashed border-blue-300 px-3.5 py-2 text-xs font-semibold text-blue-600 transition hover:bg-blue-50 dark:border-blue-500/40 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        <Plus className="h-3.5 w-3.5" /> Baru
                      </button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Catatan {noun}
                  </Label>
                  <Textarea
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    className="min-h-20 rounded-xl border-slate-200 bg-slate-50 p-4 text-sm font-medium focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-slate-900 md:min-h-24"
                    placeholder="Opsional: ukuran, varian, bahan, atau catatan kasir."
                  />
                </div>

                {/* Varian (ukuran/jenis) - harga, stok & resep per varian; paritas mobile. */}
                <VariantsSection
                  draft={
                    variantDraft ?? {
                      defaultName: (editingItem?.variants || []).find((v) => v.is_default)?.name || "Reguler",
                      rows: parseVariants(editingItem?.variants)
                        .filter((v) => !v.is_default)
                        .map((v) => ({
                          id: v.id,
                          name: v.name,
                          price: String(Math.round(v.price)),
                          available: v.is_available,
                          track: Boolean(v.track_stock),
                          hasRecipe: v.has_recipe,
                        })),
                    }
                  }
                  onChange={setVariantDraft}
                  candidates={mergeCandidates.filter(
                    (c) => c.id !== editingItem?.id && !(c.variants && c.variants.length) && !variantDraft?.rows.some((r) => r.id === c.id),
                  )}
                  parentName={name}
                  onRecipe={
                    inventoryEnabled
                      ? (r) => r.id && setVariantRecipe({ id: r.id, name: `${name} ${r.name}`.toUpperCase(), price: parseInt(r.price || "0", 10) })
                      : undefined
                  }
                />

                {/* Opsi (Wadah, gula, extra…) - grup bersama; paritas mobile. */}
                {optCatalog ? (
                  <ItemOptionsSection
                    catalog={optCatalog}
                    selected={optSel ?? groupIdsForItem(optCatalog, editingItem?.id ?? null, category)}
                    onChange={setOptSel}
                    overrides={optOverrides ?? initialOverrides(optCatalog, editingItem)}
                    onOverridesChange={setOptOverrides}
                    variants={parseVariants(editingItem?.variants).filter((v) => !v.is_default)}
                  />
                ) : null}

                {/* Status Ready/Habis (mirror mobile). */}
                <div className="flex items-center gap-3 rounded-xl border border-slate-200 px-3.5 py-3 dark:border-white/10">
                  <div className="min-w-0 flex-1 text-sm font-medium text-slate-700 dark:text-slate-200">
                    {available
                      ? "Ready: tersedia dijual"
                      : "Habis: disembunyikan dari kasir"}
                  </div>
                  <Switch
                    checked={available}
                    onCheckedChange={setAvailable}
                    className="data-checked:!bg-emerald-500"
                  />
                </div>

                {/* Lacak stok - hanya bila modul Inventory aktif (mirror mobile). */}
                {inventoryEnabled ? (
                  <div className="rounded-xl border border-slate-200 p-3.5 dark:border-white/10">
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-blue-600/10 text-blue-600 dark:text-blue-300">
                        <Boxes className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-sm font-semibold text-slate-900 dark:text-white">Lacak stok</div>
                        <div className="text-[11px] leading-4 text-slate-400">
                          Potong otomatis saat terjual &amp; peringatan menipis
                        </div>
                      </div>
                      <button
                        type="button"
                        role="switch"
                        aria-checked={trackStock}
                        onClick={() => setTrackStock((v) => !v)}
                        className={cn(
                          "relative h-6 w-11 shrink-0 rounded-full transition-colors",
                          trackStock ? "bg-blue-600" : "bg-slate-300 dark:bg-white/15",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                            trackStock ? "translate-x-[22px]" : "translate-x-0.5",
                          )}
                        />
                      </button>
                    </div>
                    {trackStock ? (
                      <div className="mt-3 space-y-3">
                        {/* Pemilih tipe stok - satuan vs berbasis resep (mirror mobile). */}
                        <div>
                          <Label className="ml-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                            Tipe stok
                          </Label>
                          <div className="mt-2 grid grid-cols-2 gap-2.5">
                            <StockTypeCard
                              selected={!recipeMode}
                              icon={<Boxes className="h-4 w-4" />}
                              title="Stok satuan"
                              subtitle="Barang jadi (botol, snack)"
                              onClick={() => setRecipeMode(false)}
                            />
                            <StockTypeCard
                              selected={recipeMode}
                              icon={<ScrollText className="h-4 w-4" />}
                              title="Berbasis resep"
                              subtitle="Menu olahan (kopi, dll)"
                              onClick={() => setRecipeMode(true)}
                            />
                          </div>
                        </div>

                        {!recipeMode ? (
                          <div className="space-y-2">
                            <div className="grid grid-cols-2 gap-3">
                              <div className="space-y-1.5">
                                <Label className="ml-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  Satuan
                                </Label>
                                <Input
                                  value={unit}
                                  onChange={(e) => setUnit(e.target.value)}
                                  placeholder="pcs / porsi / botol"
                                  className="h-10 rounded-lg border-slate-200 bg-slate-50 px-3 text-sm dark:border-white/10 dark:bg-slate-900"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="ml-1 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                                  Stok menipis di
                                </Label>
                                <Input
                                  inputMode="numeric"
                                  value={lowStock}
                                  onChange={(e) => setLowStock(e.target.value.replace(/[^0-9.,]/g, ""))}
                                  placeholder="mis. 5"
                                  className="h-10 rounded-lg border-slate-200 bg-slate-50 px-3 text-sm tabular-nums dark:border-white/10 dark:bg-slate-900"
                                />
                              </div>
                            </div>
                            <p className="text-[11px] leading-4 text-slate-400">
                              {editingItem?.track_stock
                                ? `Stok saat ini: ${editingItem.stock_qty ?? 0} ${unit.trim() || "pcs"} · isi/ubah stok & harga beli lewat "Terima stok" di modul Stok.`
                                : 'Stok awal & harga beli diisi lewat "Terima stok" di modul Stok setelah item disimpan.'}
                            </p>
                          </div>
                        ) : editingItem ? (
                          <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-slate-900/50">
                            <p className="text-[11px] leading-4 text-slate-400">
                              {hadRecipe
                                ? editingItem.recipe_portions != null &&
                                  editingItem.recipe_portions >= 0
                                  ? `Cukup untuk ${Math.floor(editingItem.recipe_portions)} porsi (dari stok bahan).`
                                  : "Menu olahan, stok dihitung dari bahan baku."
                                : "Belum ada resep. Tambahkan bahan baku & takarannya."}
                            </p>
                            <button
                              type="button"
                              onClick={() => setRecipeOpen(true)}
                              className="mt-2.5 flex w-full items-center justify-between text-left text-sm font-semibold text-blue-600 dark:text-blue-300"
                            >
                              <span>
                                {hadRecipe
                                  ? "Kelola resep bahan baku"
                                  : "Atur resep bahan baku"}
                              </span>
                              <ChevronRight className="h-4 w-4" />
                            </button>
                          </div>
                        ) : (
                          <p className="rounded-lg border border-dashed border-slate-200 bg-slate-50 p-3 text-[11px] leading-4 text-slate-400 dark:border-white/10 dark:bg-slate-900/50">
                            Simpan item dulu, lalu atur bahan bakunya di sini.
                          </p>
                        )}
                      </div>
                    ) : null}
                  </div>
                ) : null}
              </div>
          </div>

          <div className="flex shrink-0 gap-2 border-t border-slate-100 bg-white px-5 py-3 dark:border-white/10 dark:bg-slate-950">
                {editingItem && onDelete ? (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void handleDeleteClick()}
                    disabled={isSubmitting}
                    className="h-12 shrink-0 rounded-xl border-rose-200 px-4 text-rose-600 hover:border-rose-300 hover:bg-rose-50 hover:text-rose-700 dark:border-rose-500/30 dark:text-rose-300 dark:hover:bg-rose-500/10"
                    aria-label="Hapus item"
                  >
                    <Trash2 size={18} />
                  </Button>
                ) : null}
                <Button
                  type="submit"
                  disabled={isSubmitting}
                  className="h-12 w-full flex-1 gap-2 rounded-xl bg-blue-600 text-sm font-semibold text-white transition-all hover:bg-blue-700 active:scale-[0.98]"
                >
                  {isSubmitting ? (
                    <Loader2 className="animate-spin" />
                  ) : (
                    <>
                      {editingItem ? "Simpan perubahan" : "Simpan ke katalog"}
                      <ChevronRight size={18} strokeWidth={4} />
                    </>
                  )}
                </Button>
              </div>
          </form>
      </DialogContent>
    </Dialog>

    {variantRecipe ? (
      <RecipeEditorDialog
        itemId={variantRecipe.id}
        itemName={variantRecipe.name}
        itemPrice={variantRecipe.price}
        onClose={() => setVariantRecipe(null)}
        onSaved={() => {
          setVariantRecipe(null);
          onSuccess();
        }}
      />
    ) : null}

    {/* Editor resep/BOM - hanya untuk item tersimpan dalam mode "Berbasis resep". */}
    {recipeOpen && editingItem ? (
      <RecipeEditorDialog
        itemId={editingItem.id}
        itemName={editingItem.name}
        itemPrice={editingItem.price}
        onClose={() => setRecipeOpen(false)}
        onSaved={() => {
          setHadRecipe(true);
          setRecipeOpen(false);
          onSuccess();
        }}
      />
    ) : null}
    </>
  );
}

// Kartu pilihan tipe stok (satuan vs resep) - mirror _typeCard mobile.
function StockTypeCard({
  selected,
  icon,
  title,
  subtitle,
  onClick,
}: {
  selected: boolean;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex flex-col items-start rounded-xl border p-3 text-left transition",
        selected
          ? "border-blue-600 bg-blue-600/[0.06] dark:bg-blue-500/10"
          : "border-slate-200 bg-slate-50 hover:border-blue-300 dark:border-white/10 dark:bg-slate-900",
      )}
    >
      <div className="flex w-full items-center justify-between">
        <span className={cn(selected ? "text-blue-600 dark:text-blue-300" : "text-slate-400")}>
          {icon}
        </span>
        {selected ? (
          <CheckCircle2 className="h-4 w-4 text-blue-600 dark:text-blue-300" />
        ) : null}
      </div>
      <div className="mt-2 text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
      <div className="text-[11px] leading-4 text-slate-400">{subtitle}</div>
    </button>
  );
}

const Loader2 = ({ className }: { className?: string }) => (
  <svg
    className={cn("animate-spin h-5 w-5", className)}
    xmlns="http://www.w3.org/2000/svg"
    fill="none"
    viewBox="0 0 24 24"
  >
    <circle
      className="opacity-25"
      cx="12"
      cy="12"
      r="10"
      stroke="currentColor"
      strokeWidth="4"
    ></circle>
    <path
      className="opacity-75"
      fill="currentColor"
      d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
    ></path>
  </svg>
);

// Harga khusus yg sudah tersimpan = harga di overlay menu ≠ harga default grup.
function initialOverrides(cat: OptionCatalog, item: FnbItem | null): Record<string, string> {
  const out: Record<string, string> = {};
  for (const g of item?.option_groups || []) {
    const def = cat.groups.find((x) => x.id === g.id);
    for (const c of g.choices || []) {
      const d = def?.choices.find((x) => x.id === c.id);
      if (d && Math.round(d.price_delta) !== Math.round(c.price_delta)) out[c.id] = String(Math.round(c.price_delta));
    }
  }
  for (const v of parseVariants(item?.variants)) {
    if (v.is_default) continue;
    for (const [cid, d] of Object.entries(v.option_overrides || {})) out[`${cid}@${v.id}`] = String(Math.round(d));
  }
  return out;
}

function ItemOptionsSection({
  catalog,
  selected,
  onChange,
  overrides,
  onOverridesChange,
  variants = [],
}: {
  catalog: OptionCatalog;
  selected: string[];
  onChange: (ids: string[]) => void;
  overrides: Record<string, string>;
  onOverridesChange: (o: Record<string, string>) => void;
  /** Varian tersimpan selain default → harga khusus per varian. */
  variants?: MenuVariant[];
}) {
  const setOv = (key: string, raw: string) => {
    const v = raw.replace(/\D/g, "");
    const next = { ...overrides };
    if (v === "") delete next[key];
    else next[key] = v;
    onOverridesChange(next);
  };
  const groups = catalog.groups.filter((g) => g.is_active !== false);
  return (
    <div className="rounded-xl border border-slate-200 p-3.5 dark:border-white/10">
      <div className="flex items-center justify-between gap-2">
        <div className="text-sm font-medium text-slate-700 dark:text-slate-200">Opsi</div>
        <Link href="/admin/fnb/opsi" className="text-xs font-semibold text-blue-600 hover:underline dark:text-blue-300">
          Kelola opsi
        </Link>
      </div>
      {groups.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">
          Belum ada grup opsi. Buat di Kelola opsi, mis. Wadah: Gelas / Cup +Rp2.750.
        </p>
      ) : (
        <div className="mt-2 divide-y divide-slate-100 dark:divide-white/5">
          {groups.map((g) => {
            const on = selected.includes(g.id);
            const summary = g.choices
              .filter((c) => c.is_active !== false)
              .map((c) => `${c.name}${c.price_delta > 0 ? ` ${formatDelta(c.price_delta)}` : ""}`)
              .join(" · ");
            return (
              <div key={g.id}>
              <div className="flex items-center gap-3 py-2">
                <div className="min-w-0 flex-1">
                  <div className="text-sm text-slate-800 dark:text-slate-100">{g.name}</div>
                  <div className="text-xs text-slate-500">{summary}</div>
                </div>
                <Switch
                  checked={on}
                  onCheckedChange={(v) => onChange(v ? [...selected, g.id] : selected.filter((id) => id !== g.id))}
                />
              </div>
              {on && g.choices.some((c) => c.price_delta > 0 || Object.keys(overrides).some((k) => k.split("@")[0] === c.id)) ? (
                <OverrideBlock group={g} variants={variants} overrides={overrides} setOv={setOv} />
              ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

// Harga khusus per menu - tertutup default (link ringkas), paritas _overrideBlock mobile.
function OverrideBlock({
  group: g,
  variants,
  overrides,
  setOv,
}: {
  group: OptionCatalog["groups"][number];
  variants: MenuVariant[];
  overrides: Record<string, string>;
  setOv: (key: string, raw: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const ids = new Set(g.choices.map((c) => c.id));
  const set = Object.entries(overrides).filter(([k, v]) => ids.has(k.split("@")[0]) && v !== "");
  const nameOf = (key: string) => {
    const [cid, vid] = key.split("@");
    const c = g.choices.find((x) => x.id === cid)?.name ?? "";
    const v = vid ? variants.find((x) => x.id === vid)?.name : null;
    return v ? `${c} (${v})` : c;
  };
  const rp = (n: number) => new Intl.NumberFormat("id-ID").format(n);
  const box = "h-8 w-32 rounded-md border-0 bg-slate-100 px-2 text-right text-xs tabular-nums dark:bg-white/[0.06]";
  return (
    <div className="-mt-1 mb-2 pl-1">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className={cn(
          "flex items-center gap-1 py-1 text-left text-xs font-semibold",
          set.length ? "text-slate-600 dark:text-slate-300" : "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]",
        )}
      >
        {set.length
          ? `Harga khusus: ${set.map(([k, v]) => `${nameOf(k)} +${rp(parseInt(v, 10) || 0)}`).join(", ")}`
          : `Atur harga khusus ${g.name} di menu ini`}
        <span className="text-slate-400">{open ? "▴" : "›"}</span>
      </button>
      {open ? (
        <div className="mt-1 space-y-1.5">
          <div className="text-[11px] text-slate-400">
            Kosong = ikut harga default{variants.length ? "; baris varian menimpa harga menu" : ""}.
          </div>
          {g.choices
            .filter((c) => c.is_active !== false)
            .map((c) => (
              <div key={c.id} className="space-y-1.5">
                <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span className="min-w-0 flex-1">{c.name}</span>
                  <span className="text-slate-400">+Rp</span>
                  <Input
                    value={overrides[c.id] ?? ""}
                    placeholder={`ikut ${rp(Math.round(c.price_delta))}`}
                    inputMode="numeric"
                    onChange={(e) => setOv(c.id, e.target.value)}
                    className={box}
                  />
                </div>
                {variants.map((v) => (
                  <div key={v.id} className="flex items-center gap-2 pl-3 text-[11px] text-slate-500">
                    <span className="min-w-0 flex-1">↳ varian {v.name}</span>
                    <span className="text-slate-400">+Rp</span>
                    <Input
                      value={overrides[`${c.id}@${v.id}`] ?? ""}
                      placeholder={`ikut ${rp(parseInt(overrides[c.id] ?? "", 10) || Math.round(c.price_delta))}`}
                      inputMode="numeric"
                      onChange={(e) => setOv(`${c.id}@${v.id}`, e.target.value)}
                      className={box}
                    />
                  </div>
                ))}
              </div>
            ))}
        </div>
      ) : null}
    </div>
  );
}

// Varian per menu (ukuran/jenis): menu ini = varian default; tiap varian lain
// punya harga, stok & resep sendiri - paritas _variantsSection mobile.
function VariantsSection({
  draft,
  onChange,
  onRecipe,
  candidates = [],
  parentName = "",
}: {
  draft: { defaultName: string; rows: DraftVariant[] };
  onChange: (d: { defaultName: string; rows: DraftVariant[] }) => void;
  onRecipe?: (row: DraftVariant) => void;
  candidates?: FnbItem[];
  parentName?: string;
}) {
  // Gabungkan menu lama jadi varian: label = sisa nama setelah nama induk.
  const merge = (id: string) => {
    const c = candidates.find((x) => x.id === id);
    if (!c) return;
    const p = parentName.trim().toLowerCase();
    const label = c.name.toLowerCase().startsWith(p) && p ? c.name.slice(p.length).trim() : c.name;
    onChange({
      defaultName: draft.defaultName || "Reguler",
      rows: [
        ...draft.rows,
        {
          id: c.id,
          name: label || c.name,
          price: String(Math.round(c.price)),
          available: c.is_available,
          track: Boolean(c.track_stock),
          hasRecipe: c.has_recipe,
        },
      ],
    });
  };
  const setRow = (i: number, patch: Partial<DraftVariant>) =>
    onChange({ ...draft, rows: draft.rows.map((r, j) => (j === i ? { ...r, ...patch } : r)) });
  const has = draft.rows.length > 0;
  return (
    <div className="rounded-xl border border-slate-200 p-3.5 dark:border-white/10">
      <div className="text-sm font-medium text-slate-700 dark:text-slate-200">Varian</div>
      <p className="mt-0.5 text-xs text-slate-500">
        Ukuran/jenis dgn harga sendiri, mis. Reguler &amp; 1L. Stok &amp; resep diatur per varian.
      </p>
      {has ? (
        <div className="mt-3 space-y-2">
          <div className="flex items-center gap-2">
            <Input
              value={draft.defaultName}
              onChange={(e) => onChange({ ...draft, defaultName: e.target.value })}
              placeholder="Reguler"
              className="h-9 min-w-0 flex-1 rounded-lg"
            />
            <span className="w-40 shrink-0 text-right text-xs text-slate-400">harga = harga menu di atas</span>
          </div>
          {draft.rows.map((r, i) => (
            <div key={r.id || i} className="space-y-1.5 rounded-lg bg-slate-50 p-2 dark:bg-white/[0.03]">
              <div className="flex items-center gap-2">
                <Input
                  value={r.name}
                  onChange={(e) => setRow(i, { name: e.target.value })}
                  placeholder="mis. 1L"
                  className="h-9 min-w-0 flex-1 rounded-lg"
                />
                <div className="relative w-36 shrink-0">
                  <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400">Rp</span>
                  <Input
                    value={r.price ? Number(r.price).toLocaleString("id-ID") : ""}
                    onChange={(e) => setRow(i, { price: e.target.value.replace(/\D/g, "") })}
                    inputMode="numeric"
                    placeholder="0"
                    className="h-9 rounded-lg pl-8 text-right tabular-nums"
                  />
                </div>
                <button
                  type="button"
                  aria-label="Hapus varian"
                  onClick={() => onChange({ ...draft, rows: draft.rows.filter((_, j) => j !== i) })}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/5"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                <label className="flex items-center gap-1.5">
                  <Switch checked={r.available} onCheckedChange={(v) => setRow(i, { available: v })} />
                  {r.available ? "Ready" : "Habis"}
                </label>
                {onRecipe ? (
                  <label className="flex items-center gap-1.5">
                    <Switch checked={r.track} onCheckedChange={(v) => setRow(i, { track: v })} />
                    Lacak stok
                  </label>
                ) : null}
                {onRecipe && r.id ? (
                  <button type="button" onClick={() => onRecipe(r)} className="font-semibold text-blue-600 hover:underline">
                    {r.hasRecipe ? "Ubah resep" : "Atur resep"}
                  </button>
                ) : onRecipe ? (
                  <span className="text-slate-400">Simpan dulu utk atur resep</span>
                ) : null}
              </div>
            </div>
          ))}
        </div>
      ) : null}
      <button
        type="button"
        onClick={() =>
          onChange({
            defaultName: draft.defaultName || "Reguler",
            rows: [...draft.rows, { name: "", price: "", available: true, track: false }],
          })
        }
        className="mt-2 inline-flex items-center gap-1 text-sm font-semibold text-blue-600 dark:text-blue-300"
      >
        <Plus className="h-4 w-4" />
        Tambah varian
      </button>
      {candidates.length ? (
        <select
          value=""
          onChange={(e) => merge(e.target.value)}
          className="mt-2 block h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-xs text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
        >
          <option value="">Jadikan menu lain varian (mis. BW CLASSIC 1L → 1L)…</option>
          {candidates.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name} · Rp{Math.round(c.price).toLocaleString("id-ID")}
            </option>
          ))}
        </select>
      ) : null}
      <p className="mt-1 text-[11px] text-slate-400">
        Menu yang digabung pindah ke dalam menu ini beserta riwayat penjualan, stok &amp; resepnya.
      </p>
    </div>
  );
}
