"use client";
/* eslint-disable @next/next/no-img-element */
// Halaman Menu/Katalog admin web — KELOLA KATALOG SAJA (mirror mobile
// fnb_menu_screen.dart). Jualan pindah ke Kasir (/admin/kasir) & POS booking
// (/admin/pos); daftar transaksi ke Pesanan (/admin/pos) & Laporan.
// Istilah adaptif jenis bisnis via catalogLabels (Menu vs Produk/Katalog).
import { useEffect, useMemo, useState } from "react";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Plus,
  PackageSearch,
  Utensils,
  Coffee,
  Search,
  BadgeCheck,
} from "lucide-react";
import api from "@/lib/api";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { FnbItemDialog, type FnbItem } from "@/components/fnb/fnb-item-dialong";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { catalogLabels } from "@/lib/category-taxonomy";
import { hasTenantFeature } from "@/lib/plan-access";

type MenuItem = FnbItem;

// --- KOMPONEN SKELETON COMPACT ---
function FnbSkeleton() {
  return (
    <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-4 2xl:grid-cols-4 gap-4">
      {[...Array(12)].map((_, i) => (
        <Card
          key={i}
          className="h-56 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-white/15 dark:bg-[#0f0f17]"
        >
          <Skeleton className="aspect-square w-full dark:bg-white/[0.06]" />
          <div className="p-3 space-y-2">
            <Skeleton className="h-4 w-3/4 dark:bg-white/[0.06]" />
            <Skeleton className="h-3 w-1/2 dark:bg-white/[0.06]" />
          </div>
        </Card>
      ))}
    </div>
  );
}

export default function FnbManagementPage() {
  const { tenantCategory, user } = useAdminSession();
  const labels = catalogLabels(tenantCategory);
  const inventoryEnabled = user
    ? hasTenantFeature(user as Parameters<typeof hasTenantFeature>[0], "inventory")
    : false;
  const [items, setItems] = useState<MenuItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<MenuItem | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState("all");

  const fetchMenu = async () => {
    setLoading(true);
    try {
      const res = await api.get("/fnb");
      setItems(res.data || []);
    } catch {
      toast.error("Gagal sinkronisasi katalog");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMenu();
  }, []);

  const handleToggleAvailable = async (item: MenuItem) => {
    const originalStatus = item.is_available;
    setItems((prev) =>
      prev.map((i) =>
        i.id === item.id ? { ...i, is_available: !originalStatus } : i,
      ),
    );

    try {
      await api.put(`/fnb/${item.id}`, {
        ...item,
        is_available: !originalStatus,
      });
      toast.success(`${item.name} status updated`);
    } catch {
      setItems((prev) =>
        prev.map((i) =>
          i.id === item.id ? { ...i, is_available: originalStatus } : i,
        ),
      );
      toast.error("Gagal update stok");
    }
  };

  // Konfirmasi hapus ada di dialog (mirror mobile); di sini cukup eksekusi.
  const handleDelete = async (id: string) => {
    try {
      await api.delete(`/fnb/${id}`);
      toast.success("Item removed");
      fetchMenu();
    } catch {
      toast.error("Gagal menghapus");
    }
  };

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);

  const categories = useMemo(
    () => ["all", ...Array.from(new Set(items.map((item) => item.category).filter(Boolean)))],
    [items],
  );

  const stats = useMemo(
    () => ({
      total: items.length,
      ready: items.filter((item) => item.is_available).length,
      empty: items.filter((item) => !item.is_available).length,
      categories: new Set(items.map((item) => item.category).filter(Boolean)).size,
    }),
    [items],
  );

  const filteredItems = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    return items.filter((item) => {
      const matchCategory =
        categoryFilter === "all" || item.category === categoryFilter;
      const matchSearch =
        !query ||
        [item.name, item.description, item.category]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(query));
      return matchCategory && matchSearch;
    });
  }, [items, searchQuery, categoryFilter]);

  // Kelompokkan per kategori (urut sesuai kemunculan) — mirror grouped mobile.
  const grouped = useMemo(() => {
    const map = new Map<string, MenuItem[]>();
    for (const item of filteredItems) {
      const key = (item.category || "").trim() || "Lainnya";
      const bucket = map.get(key);
      if (bucket) bucket.push(item);
      else map.set(key, [item]);
    }
    return Array.from(map.entries());
  }, [filteredItems]);

  return (
    <div className="mx-auto max-w-[1600px] space-y-4 px-3 pb-32 pt-3 font-plus-jakarta animate-in fade-in duration-500 md:px-4">
      <section className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-white/15 dark:bg-[#0f0f17]">
        <div className="space-y-4 p-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[var(--bookinaja-600)] text-white">
                  <Coffee size={16} />
                </div>
                <div className="min-w-0">
                  <div className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
                    Katalog {labels.Noun}
                  </div>
                  <h1 className="text-[1.35rem] font-semibold leading-none tracking-tight text-slate-950 dark:text-white md:text-[1.45rem]">
                    {labels.Noun} operasional
                  </h1>
                  <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                    Kelola katalog & stok siap jual. Penjualan lewat Kasir.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Item katalog</div>
                    <div className="mt-1 text-base font-semibold text-slate-950 dark:text-white">{stats.total}</div>
                  </div>
                </div>
                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 dark:border-emerald-400/20 dark:bg-emerald-400/10">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-emerald-700 dark:text-emerald-200">Siap jual</div>
                    <div className="mt-1 flex items-center gap-1.5 text-base font-semibold text-emerald-700 dark:text-emerald-200">
                      {stats.ready} <BadgeCheck className="h-3.5 w-3.5" />
                    </div>
                  </div>
                </div>
                <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 dark:border-amber-400/20 dark:bg-amber-400/10">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-amber-700 dark:text-amber-200">Perlu restock</div>
                    <div className="mt-1 text-base font-semibold text-amber-700 dark:text-amber-200">{stats.empty}</div>
                  </div>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.04]">
                  <div>
                    <div className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">Kategori</div>
                    <div className="mt-1 text-base font-semibold text-slate-950 dark:text-white">{stats.categories}</div>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap gap-2 self-start xl:self-center">
              <Button
                onClick={() => {
                  setEditingItem(null);
                  setOpen(true);
                }}
                className="h-9 rounded-lg bg-[var(--bookinaja-600)] px-3.5 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
              >
                <Plus className="mr-2 h-4 w-4" /> {labels.addLabel}
              </Button>
            </div>
          </div>

          <div className="grid gap-2 lg:grid-cols-[minmax(0,1fr)_auto] lg:items-center">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={searchQuery}
                onChange={(event) => setSearchQuery(event.target.value)}
                placeholder={`Cari ${labels.noun} / kategori`}
                className="h-9 rounded-lg bg-slate-50 pl-10 dark:border-white/15 dark:bg-white/[0.04]"
              />
            </div>
            <div className="flex gap-2 overflow-x-auto pb-1">
              {categories.map((cat) => (
                <button
                  key={cat}
                  onClick={() => setCategoryFilter(cat)}
                  className={cn(
                    "h-8 shrink-0 rounded-lg border px-3 text-xs font-medium transition",
                    categoryFilter === cat
                      ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                      : "border-slate-200 bg-white text-slate-600 hover:border-[var(--bookinaja-200)] hover:text-[var(--bookinaja-700)] dark:border-white/15 dark:bg-white/[0.03] dark:text-slate-300 dark:hover:border-[var(--bookinaja-200)] dark:hover:text-[var(--bookinaja-100)]",
                  )}
                >
                  {cat === "all" ? "Semua" : cat}
                </button>
              ))}
            </div>
          </div>
        </div>
      </section>

      {loading ? (
        <FnbSkeleton />
      ) : filteredItems.length > 0 ? (
        <div className="mx-auto max-w-[760px] space-y-4 animate-in slide-in-from-bottom-2 duration-500">
          {grouped.map(([cat, group]) => (
            <div key={cat}>
              {/* Header grup kategori — mirror section mobile. */}
              <div className="mb-2 flex items-center gap-2 px-1">
                <span className="text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-400 dark:text-slate-500">
                  {cat}
                </span>
                <span className="text-[11px] font-medium text-slate-400 dark:text-slate-500">
                  {group.length}
                </span>
              </div>
              <Card className="overflow-hidden rounded-xl border border-slate-200 bg-white px-3 dark:border-white/15 dark:bg-[#0f0f17]">
                {group.map((item, i) => (
                  <div
                    key={item.id}
                    onClick={() => {
                      setEditingItem(item);
                      setOpen(true);
                    }}
                    className={cn(
                      "flex cursor-pointer items-center gap-3 py-2.5",
                      i > 0 && "border-t border-slate-100 dark:border-white/10",
                    )}
                  >
                    {/* Thumbnail */}
                    <div className="h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-slate-100 dark:bg-white/[0.05]">
                      {item.image_url ? (
                        <img
                          src={item.image_url}
                          alt={item.name}
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-slate-300 dark:text-slate-600">
                          <Utensils size={18} />
                        </div>
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div
                        className={cn(
                          "truncate text-sm font-bold",
                          item.is_available
                            ? "text-slate-900 dark:text-white"
                            : "text-slate-400 line-through dark:text-slate-500",
                        )}
                      >
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-xs font-medium text-slate-500 dark:text-slate-400">
                        Rp{formatIDR(item.price)}
                      </div>
                    </div>

                    {/* Toggle Ready/Habis */}
                    <div className="flex shrink-0 flex-col items-center gap-0.5">
                      <button
                        type="button"
                        role="switch"
                        aria-checked={item.is_available}
                        onClick={(e) => {
                          e.stopPropagation();
                          void handleToggleAvailable(item);
                        }}
                        className={cn(
                          "relative h-6 w-11 rounded-full transition-colors",
                          item.is_available
                            ? "bg-emerald-500"
                            : "bg-slate-300 dark:bg-white/15",
                        )}
                      >
                        <span
                          className={cn(
                            "absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform",
                            item.is_available
                              ? "translate-x-[22px]"
                              : "translate-x-0.5",
                          )}
                        />
                      </button>
                      <span
                        className={cn(
                          "text-[10px] font-bold",
                          item.is_available
                            ? "text-emerald-600 dark:text-emerald-300"
                            : "text-amber-600 dark:text-amber-300",
                        )}
                      >
                        {item.is_available ? "Ready" : "Habis"}
                      </span>
                    </div>
                  </div>
                ))}
              </Card>
            </div>
          ))}
        </div>
      ) : (
        <div className="flex h-[40vh] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-white p-8 text-center dark:border-white/15 dark:bg-[#0f0f17]">
          <div className="mb-4 flex h-16 w-16 items-center justify-center rounded-xl bg-slate-50 dark:bg-white/[0.05]">
            <PackageSearch size={32} className="text-slate-200" />
          </div>
          <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
            {items.length === 0 ? "Katalog masih kosong" : "Tidak ada hasil"}
          </h3>
          <p className="mb-6 mt-2 max-w-md text-sm text-slate-500">
            {items.length === 0
              ? `Tambahkan ${labels.noun} pertama supaya kasir dan customer bisa mulai memilih.`
              : "Coba kata kunci atau kategori lain."}
          </p>
          {items.length === 0 ? (
            <Button
              onClick={() => {
                setEditingItem(null);
                setOpen(true);
              }}
              className="h-10 rounded-lg bg-[var(--bookinaja-600)] px-5 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
            >
              {labels.addLabel}
            </Button>
          ) : null}
        </div>
      )}
      <FnbItemDialog
        open={open}
        onOpenChange={setOpen}
        editingItem={editingItem}
        onSuccess={fetchMenu}
        onDelete={handleDelete}
        isFnb={labels.isFnb}
        noun={labels.noun}
        addLabel={labels.addLabel}
        existingCategories={categories.filter((c) => c !== "all")}
        inventoryEnabled={inventoryEnabled}
      />
    </div>
  );
}
