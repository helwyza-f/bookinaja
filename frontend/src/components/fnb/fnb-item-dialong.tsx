"use client";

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
  ImagePlus,
  PackageCheck,
  Plus,
  Boxes,
  ScrollText,
  CheckCircle2,
  Trash2,
} from "lucide-react";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { RecipeEditorDialog } from "@/components/inventory/recipe-editor-dialog";
import api from "@/lib/api";
import { deleteRecipe } from "@/lib/inventory";
import { toast } from "sonner";
import { cn } from "@/lib/utils";

interface FnbItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingItem: FnbItem | null;
  onSuccess: () => void;
  // Hapus item (mode edit) — konfirmasi ditangani di dialog, mirror mobile.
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
};

// Kategori F&B kanonik (label Indonesia) — SAMA dgn mobile (fnb_category.dart)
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
}: FnbItemDialogProps) {
  // Kategori default: F&B → "Makanan"; non-F&B kosong (kategori bebas).
  const defaultCategory = isFnb ? "Makanan" : "";
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [price, setPrice] = useState(""); // digit saja
  const [category, setCategory] = useState(defaultCategory);
  const [imageUrl, setImageUrl] = useState("");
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

  // Sync data saat mode EDIT / reset saat buka baru.
  useEffect(() => {
    if (editingItem) {
      setName(editingItem.name || "");
      setDescription(editingItem.description || "");
      setPrice(String(editingItem.price || "").replace(/\D/g, ""));
      setCategory(normalizeCategory(editingItem.category) || defaultCategory);
      setImageUrl(editingItem.image_url || "");
      {
        const hasRecipe = Boolean(editingItem.has_recipe);
        setHadRecipe(hasRecipe);
        setRecipeMode(hasRecipe);
        // Item berbasis resep tidak melacak stok satuan sendiri — tapi toggle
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
      setTrackStock(false);
      setUnit("pcs");
      setLowStock("");
      setRecipeMode(false);
      setHadRecipe(false);
    }
    setRecipeOpen(false);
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
      !window.confirm(
        `Hapus "${editingItem.name}" dari ${noun} secara permanen?`,
      )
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
      is_available: editingItem ? editingItem.is_available : true,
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
      if (editingItem) {
        await api.put(`/fnb/${editingItem.id}`, payload);
        toast.success(`${noun[0].toUpperCase()}${noun.slice(1)} berhasil diperbarui`);
      } else {
        await api.post("/fnb", payload);
        toast.success(`${noun[0].toUpperCase()}${noun.slice(1)} baru tersimpan`);
      }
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
      <DialogContent className="left-0 top-0 h-[100dvh] max-h-[100dvh] w-screen max-w-none translate-x-0 translate-y-0 overflow-hidden rounded-none border-0 bg-white p-0 shadow-2xl dark:bg-slate-950 sm:left-1/2 sm:top-1/2 sm:h-auto sm:max-h-[92dvh] sm:w-[calc(100vw-1rem)] sm:max-w-3xl sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-2xl sm:border sm:border-slate-200 dark:sm:border-white/10 md:overflow-hidden">
        <DialogHeader className="shrink-0 border-b border-slate-100 bg-white px-4 py-4 pr-14 text-left dark:border-white/10 dark:bg-slate-950 sm:px-5">
          <DialogTitle className="text-lg font-semibold text-slate-950 dark:text-white">
            {editingItem ? `Edit ${noun}` : addLabel}
          </DialogTitle>
          <p className="text-xs leading-5 text-slate-500">
            Atur foto, harga, kategori, dan catatan operasional.
          </p>
        </DialogHeader>

        <div className="flex h-[calc(100dvh-73px)] w-full flex-col overflow-y-auto sm:h-auto md:max-h-[calc(92dvh-73px)] md:flex-row md:overflow-hidden">
          <div className="flex w-full flex-col justify-start border-b border-slate-100 bg-slate-50 p-4 dark:border-white/5 dark:bg-slate-900/50 md:w-5/12 md:border-b-0 md:border-r md:p-6">
            <div className="mx-auto grid w-full max-w-[420px] grid-cols-[116px_minmax(0,1fr)] items-center gap-4 md:block md:max-w-[340px] md:space-y-4">
              <div className="text-center md:text-left">
                <div className="mb-2 inline-flex h-9 w-9 items-center justify-center rounded-xl bg-blue-600 text-white md:mb-3">
                  <ImagePlus className="h-4 w-4" />
                </div>
                <h2 className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white md:text-xl">
                  Foto {noun}
                </h2>
                <p className="mt-1 text-xs font-medium leading-5 text-slate-500">
                  Foto 1:1 bikin kartu katalog rapi.
                </p>
              </div>

              <SingleImageUpload
                value={imageUrl}
                onChange={setImageUrl}
                endpoint="/fnb/upload"
                label=""
                emptyTitle="Upload"
                emptyHint="PNG/JPG"
                className="order-first mx-auto w-full [&_label]:px-2 [&_label]:py-3 [&_p]:text-[11px] md:order-none md:w-full md:[&_label]:px-6 md:[&_label]:py-8 md:[&_p]:text-sm"
              />
            </div>
          </div>

          <div className="w-full bg-white p-4 dark:bg-slate-950 md:w-7/12 md:overflow-y-auto md:p-6">
            <form onSubmit={handleSubmit} className="space-y-4 pb-4 md:space-y-5 md:pb-0">
              <div className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.04]">
                <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white text-blue-600 shadow-sm dark:bg-slate-950">
                  <PackageCheck className="h-4 w-4" />
                </div>
                <div>
                  <div className="text-sm font-semibold text-slate-950 dark:text-white">
                    {editingItem ? "Edit item katalog" : "Tambah item katalog"}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-slate-500">
                    Dipakai untuk Kasir, POS, dan lampiran booking.
                  </p>
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Nama {noun}
                  </Label>
                  <Input
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder={isFnb ? "Contoh: Ayam goreng" : "Contoh: Kaos polos"}
                    className="h-12 rounded-xl border-slate-200 bg-slate-50 px-4 font-semibold uppercase focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-slate-900"
                    required
                  />
                </div>

                <div className="space-y-2">
                  <Label className="ml-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                    Harga jual
                  </Label>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                      Rp
                    </span>
                    <Input
                      inputMode="numeric"
                      value={fmtThousands(price)}
                      onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
                      placeholder="0"
                      className="h-12 rounded-xl border-slate-200 bg-slate-50 pl-10 pr-4 font-semibold tabular-nums text-blue-600 focus-visible:ring-4 focus-visible:ring-blue-600/10 dark:border-white/10 dark:bg-slate-900 dark:text-blue-400"
                      required
                    />
                  </div>
                </div>

                {/* Kategori — chips (kanonik + existing + "+ Baru"), mirror mobile. */}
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

                {/* Lacak stok — hanya bila modul Inventory aktif (mirror mobile). */}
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
                        {/* Pemilih tipe stok — satuan vs berbasis resep (mirror mobile). */}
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
                                  : "Menu olahan — stok dihitung dari bahan baku."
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

              <div className="sticky bottom-0 -mx-4 flex gap-2 border-t border-slate-100 bg-white/95 px-4 py-3 backdrop-blur dark:border-white/10 dark:bg-slate-950/95 md:static md:mx-0 md:border-0 md:bg-transparent md:p-0 md:backdrop-blur-none">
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
          </div>
        </div>
      </DialogContent>
    </Dialog>

    {/* Editor resep/BOM — hanya untuk item tersimpan dalam mode "Berbasis resep". */}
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

// Kartu pilihan tipe stok (satuan vs resep) — mirror _typeCard mobile.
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
