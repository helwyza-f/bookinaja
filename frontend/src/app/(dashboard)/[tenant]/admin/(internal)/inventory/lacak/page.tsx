"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { toast } from "sonner";
import { ArrowLeft, Check, Loader2, Package, ScrollText, Search, Undo2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";
import { listInventoryItems, listRecipeMenus, setTracking, type InventoryItem } from "@/lib/inventory";

type Mode = "track" | "recipe";

// Halaman "Lacak item" (pengganti picker + dialog tipe bertumpuk). Tiap baris
// langsung punya dua pilihan: Stok satuan (lacak per unit) atau Pakai resep
// (buka editor resep halaman penuh). ?mode=recipe = kelola resep semua menu.
export default function TrackItemsPage() {
  const router = useRouter();
  const sp = useSearchParams();
  const [mode, setMode] = useState<Mode>(sp.get("mode") === "recipe" ? "recipe" : "track");
  const [items, setItems] = useState<InventoryItem[] | null>(null);
  const [recipeIds, setRecipeIds] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<Set<string>>(new Set());

  useEffect(() => {
    let alive = true;
    Promise.all([listInventoryItems(), listRecipeMenus().catch(() => [])])
      .then(([list, menus]) => {
        if (!alive) return;
        setItems(list);
        setRecipeIds(new Set(menus.map((m) => m.item_id)));
      })
      .catch(() => {
        toast.error("Gagal memuat item");
        if (alive) setItems([]);
      });
    return () => {
      alive = false;
    };
  }, []);

  const menus = useMemo(() => (items ?? []).filter((it) => it.kind !== "ingredient"), [items]);
  const candidates = useMemo(
    () =>
      mode === "recipe"
        ? menus.filter((it) => !it.track_stock || recipeIds.has(it.id))
        : menus.filter((it) => (!it.track_stock && !recipeIds.has(it.id)) || done.has(it.id)),
    [menus, mode, recipeIds, done],
  );
  const shown = useMemo(() => {
    const t = q.trim().toLowerCase();
    return t ? candidates.filter((it) => it.name.toLowerCase().includes(t) || it.category.toLowerCase().includes(t)) : candidates;
  }, [candidates, q]);

  // Kelompokkan per kategori (daftar menu bisa panjang).
  const groups = useMemo(() => {
    const m = new Map<string, InventoryItem[]>();
    for (const it of shown) {
      const k = it.category || "Lainnya";
      m.set(k, [...(m.get(k) || []), it]);
    }
    return [...m.entries()];
  }, [shown]);

  async function trackUnit(it: InventoryItem) {
    setBusy(it.id);
    try {
      await setTracking(it.id, { track_stock: true, unit: it.unit || "pcs" });
      setDone((prev) => new Set(prev).add(it.id));
      toast.success(`${it.name} dilacak`, { description: "Isi stok awal lewat tombol + Stok di tab Stok." });
    } catch {
      toast.error("Gagal melacak item");
    } finally {
      setBusy(null);
    }
  }

  // Undo "Per unit": berhenti melacak lagi (salah klik).
  async function untrack(it: InventoryItem) {
    setBusy(it.id);
    try {
      await setTracking(it.id, { track_stock: false, unit: it.unit || "pcs" });
      setDone((prev) => {
        const next = new Set(prev);
        next.delete(it.id);
        return next;
      });
      toast.success(`${it.name} batal dilacak`);
    } catch {
      toast.error("Gagal membatalkan");
    } finally {
      setBusy(null);
    }
  }

  const recipeHref = (it: InventoryItem) =>
    `/admin/inventory/resep/${it.id}?name=${encodeURIComponent(it.name)}&back=${encodeURIComponent(
      `/admin/inventory/lacak${mode === "recipe" ? "?mode=recipe" : ""}`,
    )}`;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-20">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="mt-0.5 shrink-0" onClick={() => router.push("/admin/inventory")} title="Kembali">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-tight">{mode === "recipe" ? "Kelola resep menu" : "Lacak item"}</h1>
          <p className="text-xs text-muted-foreground">
            {mode === "recipe"
              ? "Pilih menu olahan untuk membuat / mengubah resepnya."
              : "Pilih cara menghitung stok tiap menu: per unit, atau dari bahan baku (resep)."}
          </p>
        </div>
      </div>

      {/* Segmen dgn indikator yang menggeser (bukan fade) - paritas mobile. */}
      <div className="relative grid grid-cols-2 rounded-xl bg-muted p-1 text-sm font-semibold">
        <span
          aria-hidden
          className={cn(
            "absolute inset-y-1 left-1 w-[calc(50%-4px)] rounded-lg bg-background shadow-sm transition-transform duration-300 ease-out",
            mode === "recipe" && "translate-x-full",
          )}
        />
        {(
          [
            ["track", "Belum dilacak"],
            ["recipe", "Resep menu"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            onClick={() => setMode(k)}
            className={cn(
              "relative z-10 rounded-lg py-2 transition-colors",
              mode === k ? "text-foreground" : "text-muted-foreground hover:text-foreground",
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {mode === "track" && (
        <div className="grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
          <div className="flex items-start gap-2 rounded-xl border p-3">
            <Package className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <b className="text-foreground">Per unit</b> - beli jadi, jual jadi (botol, snack, kue titipan).
            </span>
          </div>
          <div className="flex items-start gap-2 rounded-xl border p-3">
            <ScrollText className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
            <span>
              <b className="text-foreground">Pakai resep</b> - menu olahan (kopi, dll); tiap terjual memotong bahan baku.
            </span>
          </div>
        </div>
      )}

      <div className="relative">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input className="h-11 pl-9" placeholder="Cari menu atau kategori…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>

      {items == null ? (
        <div className="space-y-2">
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
          <Skeleton className="h-14 w-full rounded-xl" />
        </div>
      ) : groups.length === 0 ? (
        <Card className="py-12 text-center text-sm text-muted-foreground">
          {q ? "Tidak ada yang cocok." : mode === "track" ? "Semua menu sudah dilacak 🎉" : "Belum ada menu."}
        </Card>
      ) : (
        groups.map(([cat, list]) => (
          <section key={cat} className="space-y-2">
            <div className="flex items-center justify-between px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-muted-foreground">
              <span>{cat}</span>
              <span>{list.length}</span>
            </div>
            <Card className="divide-y overflow-hidden p-0">
              {list.map((it) => {
                const tracked = done.has(it.id);
                const hasRecipe = recipeIds.has(it.id);
                return (
                  <div key={it.id} className="flex flex-wrap items-center gap-2 px-4 py-2.5 sm:flex-nowrap">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{it.name}</div>
                      {hasRecipe && <div className="text-[11px] text-primary">Sudah punya resep</div>}
                    </div>
                    {tracked ? (
                      <div className="flex shrink-0 items-center gap-1">
                        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/10 px-2.5 py-1 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
                          <Check className="h-3.5 w-3.5" /> Dilacak per unit
                        </span>
                        <Button
                          size="sm"
                          variant="ghost"
                          className="text-muted-foreground"
                          disabled={busy !== null}
                          onClick={() => untrack(it)}
                        >
                          {busy === it.id ? (
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Undo2 className="mr-1.5 h-3.5 w-3.5" />
                          )}
                          Batalkan
                        </Button>
                      </div>
                    ) : (
                      <div className="flex shrink-0 gap-1.5">
                        {mode === "track" && (
                          <Button size="sm" variant="outline" disabled={busy === it.id} onClick={() => trackUnit(it)}>
                            {busy === it.id ? (
                              <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Package className="mr-1.5 h-3.5 w-3.5" />
                            )}
                            Per unit
                          </Button>
                        )}
                        <Button size="sm" variant={mode === "recipe" ? "outline" : "secondary"} asChild>
                          <Link href={recipeHref(it)}>
                            <ScrollText className="mr-1.5 h-3.5 w-3.5" />
                            {hasRecipe ? "Ubah resep" : "Pakai resep"}
                          </Link>
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          </section>
        ))
      )}

      {/* Tombol Selesai jelas & menempel di bawah (paritas mobile). */}
      {done.size > 0 && (
        <div className="sticky bottom-4 z-10">
          <Button size="lg" className="w-full shadow-lg" onClick={() => router.push("/admin/inventory")}>
            <Check className="mr-1.5 h-4 w-4" /> Selesai · {done.size} item dilacak
          </Button>
        </div>
      )}
    </div>
  );
}
