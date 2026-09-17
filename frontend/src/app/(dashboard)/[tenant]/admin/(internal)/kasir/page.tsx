"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import Image from "next/image";
import {
  UtensilsCrossed,
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Loader2,
  Search,
  X,
  RefreshCw,
  ArrowRight,
  ReceiptText,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { CashSessionButton, CashStaleBanner, useCashSession } from "@/components/pos/cash-session-button";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type Source = "menu" | "prod";

type CatalogItem = {
  id: string;
  name: string;
  price: number;
  category?: string;
  imageUrl?: string;
  resourceId?: string; // hanya untuk produk (grouping order per resource)
  priceUnit?: string; // hour | session | day | week | month | year | pcs — hanya produk direct-sale
};

// Label satuan harga produk direct-sale (mis. sewa ruang per jam) — mirror
// `priceUnitLabel` mobile. Tanpa ini, qty di cart ambigu: "2×" bisa dibaca
// "2 unit barang" padahal maksudnya "2 jam" untuk item bertarif per-jam.
function priceUnitLabel(unit?: string): string {
  switch ((unit || "").toLowerCase()) {
    case "pcs":
      return "";
    case "hour":
      return "/jam";
    case "session":
      return "/sesi";
    case "day":
      return "/hari";
    case "week":
      return "/minggu";
    case "month":
      return "/bulan";
    case "year":
      return "/tahun";
    default:
      return "";
  }
}

// Inisial 1-2 huruf dari nama item — dipakai di placeholder saat tak ada foto,
// mirror `_placeholderInitials` mobile (kasir.dart).
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "M";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export default function KasirPage() {
  const { kasirEnabled } = useAdminSession();
  const cash = useCashSession();
  const [source, setSource] = useState<Source>("menu");
  const [menuItems, setMenuItems] = useState<CatalogItem[]>([]);
  const [prodItems, setProdItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>({}); // key: `${source}:${id}`
  const [category, setCategory] = useState("Semua");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);

  // Tinggi header sticky berubah-ubah (banner stale kas muncul/hilang) — cart
  // panel desktop mengukur ini via ResizeObserver supaya top-offset & max-height
  // selalu pas, bukan angka tetap yang bikin footer (CTA bayar) kepotong & perlu
  // scroll saat header lebih tinggi dari asumsi.
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setHeaderHeight(entries[0].contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    Promise.allSettled([api.get("/fnb"), api.get("/admin/resources/pos-catalog")])
      .then(([fnbRes, catRes]) => {
        const fnb: Record<string, unknown>[] =
          fnbRes.status === "fulfilled" && Array.isArray(fnbRes.value.data)
            ? fnbRes.value.data
            : [];
        setMenuItems(
          fnb
            .filter((m) => m.is_available !== false)
            .map((m) => ({
              id: String(m.id),
              name: String(m.name || "-"),
              price: Number(m.price || 0),
              category: m.category ? String(m.category) : undefined,
              imageUrl: m.image_url ? String(m.image_url) : undefined,
            })),
        );

        const resources =
          catRes.status === "fulfilled" ? catRes.value.data?.items || catRes.value.data || [] : [];
        const prod: CatalogItem[] = [];
        (Array.isArray(resources) ? resources : []).forEach((r: Record<string, unknown>) => {
          const mode = String(r.operating_mode || "").toLowerCase();
          if (mode !== "direct_sale" && mode !== "hybrid") return;
          const items = (r.available_items as Record<string, unknown>[]) || [];
          const resourceImage = r.resource_image_url ? String(r.resource_image_url) : undefined;
          items.forEach((it) => {
            prod.push({
              id: String(it.id),
              name: String(it.name || "-"),
              price: Number(it.price || 0),
              category: String(r.resource_name || "Produk"),
              imageUrl: resourceImage,
              resourceId: String(r.resource_id),
              priceUnit: it.price_unit ? String(it.price_unit) : undefined,
            });
          });
        });
        setProdItems(prod);
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const activeItems = source === "menu" ? menuItems : prodItems;
  const catalogById = useMemo(() => {
    const map: Record<string, CatalogItem> = {};
    [...menuItems, ...prodItems].forEach((it) => {
      map[`${it.resourceId ? "prod" : "menu"}:${it.id}`] = it;
    });
    return map;
  }, [menuItems, prodItems]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    activeItems.forEach((m) => set.add(m.category?.trim() || "Lainnya"));
    return ["Semua", ...Array.from(set)];
  }, [activeItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeItems.filter((m) => {
      const catOk = category === "Semua" || (m.category?.trim() || "Lainnya") === category;
      const qOk = !q || m.name.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [activeItems, category, search]);

  const cartLines = useMemo(
    () =>
      Object.keys(cart)
        .filter((k) => k.startsWith(`${source}:`))
        .map((k) => {
          const item = catalogById[k];
          if (!item) return null;
          return { key: k, item, qty: cart[k], lineTotal: item.price * cart[k] };
        })
        .filter((x): x is { key: string; item: CatalogItem; qty: number; lineTotal: number } =>
          Boolean(x),
        ),
    [cart, catalogById, source],
  );
  const total = cartLines.reduce((s, l) => s + l.lineTotal, 0);
  const count = cartLines.reduce((s, l) => s + l.qty, 0);

  const key = (id: string) => `${source}:${id}`;
  const add = (id: string) => setCart((c) => ({ ...c, [key(id)]: (c[key(id)] || 0) + 1 }));
  const decKey = (k: string) =>
    setCart((c) => {
      const next = { ...c };
      if ((next[k] || 0) <= 1) delete next[k];
      else next[k] -= 1;
      return next;
    });
  const addKey = (k: string) => setCart((c) => ({ ...c, [k]: (c[k] || 0) + 1 }));
  const clearSource = () =>
    setCart((c) => {
      const next = { ...c };
      Object.keys(next)
        .filter((k) => k.startsWith(`${source}:`))
        .forEach((k) => delete next[k]);
      return next;
    });

  const switchSource = (next: Source) => {
    setSource(next);
    setCategory("Semua");
    setSearch("");
  };

  /** Buat order dari cartLines saat ini; tak menyentuh pembayaran. */
  const createOrders = async (): Promise<string[]> => {
    const ids: string[] = [];
    if (source === "menu") {
      const items = cartLines.map((l) => ({ fnb_item_id: l.item.id, quantity: l.qty }));
      const res = await api.post("/sales-orders/menu", { items });
      if (res.data?.id) ids.push(res.data.id);
    } else {
      // Group per resource (satu order per resource direct-sale).
      const groups: Record<string, { resource_item_id: string; quantity: number }[]> = {};
      cartLines.forEach((l) => {
        const rid = l.item.resourceId || "";
        if (!groups[rid]) groups[rid] = [];
        groups[rid].push({ resource_item_id: l.item.id, quantity: l.qty });
      });
      for (const rid of Object.keys(groups)) {
        const res = await api.post("/sales-orders/direct", { resource_id: rid, items: groups[rid] });
        if (res.data?.id) ids.push(res.data.id);
      }
    }
    return ids;
  };

  const pay = async () => {
    if (cartLines.length === 0) return;
    setSaving(true);
    try {
      const ids = await createOrders();
      for (const id of ids) {
        await api.post(`/sales-orders/${id}/settle-cash`, { payment_method: "cash" });
      }
      toast.success(`Lunas — ${formatIDR(total)}`);
      clearSource();
      void cash.reload();
      setSheetOpen(false);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal memproses order");
    } finally {
      setSaving(false);
    }
  };

  /** Simpan cart sebagai bon terbuka (belum dibayar) — mirror `_openBon` mobile. */
  const openBon = async () => {
    if (cartLines.length === 0) return;
    setSaving(true);
    try {
      await createOrders();
      toast.success("Pesanan dibuka", { description: "Tersimpan di Pesanan terbuka." });
      clearSource();
      setSheetOpen(false);
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membuka pesanan");
    } finally {
      setSaving(false);
    }
  };

  // Guard: Kasir A (walk-in/customer) harus aktif — mirror auth_controller
  // mobile `kasirEnabled` (pos_only selalu aktif; booking_pos ikut toggle
  // "Walk-in / customer" di Mode Aplikasi).
  if (!kasirEnabled) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-amber-500/10 text-amber-600 dark:text-amber-300">
          <ShoppingBag className="h-7 w-7" />
        </span>
        <h1 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">Kasir belum aktif</h1>
        <p className="mt-1.5 text-sm text-slate-500 dark:text-slate-400">
          Nyalakan <span className="font-semibold">Walk-in / customer</span> di Mode Aplikasi untuk
          pakai Kasir.
        </p>
        <Link
          href="/admin/settings/menu"
          className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
        >
          Buka Mode Aplikasi
          <ArrowRight className="h-4 w-4" />
        </Link>
      </main>
    );
  }

  const accent = source === "menu" ? "amber" : "blue";
  const bookLabel = source === "menu" ? "buku Menu" : "buku Produk / direct sale";

  return (
    <div className="font-plus-jakarta">
      {/* Sticky header */}
      <div
        ref={headerRef}
        className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur dark:border-white/10 dark:bg-[#0b0b12]/95"
      >
        <CashStaleBanner cash={cash} />
        <div className="flex flex-col gap-3 px-3 py-3 md:flex-row md:items-center md:px-5">
          <div className="flex items-center gap-2.5">
            <span
              className={cn(
                "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white",
                accent === "amber" ? "bg-amber-500" : "bg-blue-600",
              )}
            >
              {source === "menu" ? (
                <UtensilsCrossed className="h-5 w-5" />
              ) : (
                <ShoppingBag className="h-5 w-5" />
              )}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Kasir
              </h1>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Jual cepat · masuk {bookLabel}
              </p>
            </div>
            <button
              type="button"
              onClick={load}
              className="ml-auto flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 md:hidden"
              aria-label="Refresh"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
          </div>

          {/* Segment */}
          <div className="flex items-center gap-2 md:ml-auto">
            <Link
              href="/admin/kasir/pesanan"
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-500 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
            >
              <ReceiptText className="h-3.5 w-3.5" /> Pesanan
            </Link>
            <CashSessionButton cash={cash} />
            <div className="inline-flex rounded-xl border border-slate-200 bg-slate-50 p-1 dark:border-white/10 dark:bg-white/[0.03]">
              {(
                [
                  { v: "menu", label: "Menu", dot: "bg-amber-500" },
                  { v: "prod", label: "Produk / Rental", dot: "bg-blue-500" },
                ] as const
              ).map((s) => (
                <button
                  key={s.v}
                  type="button"
                  onClick={() => switchSource(s.v)}
                  className={cn(
                    "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition",
                    source === s.v
                      ? s.v === "menu"
                        ? "bg-amber-500 text-white"
                        : "bg-blue-600 text-white"
                      : "text-slate-500 hover:text-slate-800 dark:hover:text-white",
                  )}
                >
                  <span className={cn("h-2 w-2 rounded-full", source === s.v ? "bg-white/70" : s.dot)} />
                  {s.label}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={load}
              className="hidden h-9 w-9 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5 md:flex"
              aria-label="Refresh"
            >
              <RefreshCw className={cn("h-4 w-4", loading && "animate-spin")} />
            </button>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_360px]">
        {/* Catalog */}
        <div className="min-w-0 px-3 pb-28 pt-3 md:px-5 md:pb-6">
          <div className="relative mb-3">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={source === "menu" ? "Cari menu…" : "Cari produk / rental…"}
              className={cn(
                "h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none dark:border-white/10 dark:bg-white/5",
                accent === "amber" ? "focus:border-amber-400" : "focus:border-blue-400",
              )}
            />
          </div>
          <div className="-mx-3 mb-3 flex gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
            {categories.map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setCategory(c)}
                className={cn(
                  "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                  category === c
                    ? accent === "amber"
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-300",
                )}
              >
                {c}
              </button>
            ))}
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm text-slate-400">Memuat katalog…</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
              {activeItems.length === 0 ? (
                source === "menu" ? (
                  <>
                    Belum ada menu.{" "}
                    <Link href="/admin/fnb" className="font-semibold text-blue-600">
                      Tambah di halaman Menu
                    </Link>
                    .
                  </>
                ) : (
                  <>
                    Belum ada produk direct-sale.{" "}
                    <Link href="/admin/resources" className="font-semibold text-blue-600">
                      Atur di Resources
                    </Link>
                    .
                  </>
                )
              ) : (
                "Tidak ditemukan."
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((m) => {
                const qty = cart[key(m.id)] || 0;
                const k = key(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => add(m.id)}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition active:scale-[0.98] dark:bg-white/[0.03]",
                      qty > 0
                        ? accent === "amber"
                          ? "border-amber-500 ring-1 ring-amber-500/30"
                          : "border-blue-600 ring-1 ring-blue-600/30"
                        : "border-slate-200 dark:border-white/10",
                    )}
                  >
                    {/* Foto — placeholder gradient + inisial saat tak ada gambar, mirror mobile. */}
                    <div className="relative aspect-square w-full bg-slate-100 dark:bg-white/5">
                      {m.imageUrl ? (
                        <Image
                          src={m.imageUrl}
                          alt={m.name}
                          fill
                          sizes="200px"
                          className="object-cover"
                        />
                      ) : (
                        <div
                          className={cn(
                            "flex h-full w-full items-center justify-center bg-gradient-to-br text-lg font-black tracking-wide",
                            accent === "amber"
                              ? "from-amber-50 to-amber-200/60 text-amber-600"
                              : "from-blue-50 to-blue-200/60 text-blue-700",
                          )}
                        >
                          {initialsOf(m.name)}
                        </div>
                      )}
                      {/* Kontrol qty mengambang di sudut gambar — "+" bulat saat 0, stepper saat dipilih. */}
                      <div
                        className="absolute bottom-1.5 right-1.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {qty === 0 ? (
                          <span
                            className={cn(
                              "flex h-9 w-9 items-center justify-center rounded-xl text-white shadow-md",
                              accent === "amber" ? "bg-amber-500" : "bg-blue-600",
                            )}
                          >
                            <Plus className="h-5 w-5" />
                          </span>
                        ) : (
                          <div className="flex h-9 items-center gap-0.5 rounded-xl bg-white px-0.5 shadow-md">
                            <button
                              type="button"
                              onClick={() => decKey(k)}
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-lg text-white",
                                accent === "amber" ? "bg-amber-500" : "bg-blue-600",
                              )}
                              aria-label="Kurangi"
                            >
                              {qty > 1 ? <Minus className="h-4 w-4" /> : <Trash2 className="h-3.5 w-3.5" />}
                            </button>
                            <span className="w-6 text-center text-sm font-bold tabular-nums">{qty}</span>
                            <button
                              type="button"
                              onClick={() => addKey(k)}
                              className={cn(
                                "flex h-8 w-8 items-center justify-center rounded-lg text-white",
                                accent === "amber" ? "bg-amber-500" : "bg-blue-600",
                              )}
                              aria-label="Tambah"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-col gap-0.5 p-2.5">
                      <span className="line-clamp-1 text-[13px] font-semibold text-slate-900 dark:text-white">
                        {m.name}
                      </span>
                      <span
                        className={cn(
                          "text-[13px] font-bold tabular-nums",
                          accent === "amber"
                            ? "text-amber-600 dark:text-amber-300"
                            : "text-blue-700 dark:text-blue-300",
                        )}
                      >
                        {formatIDR(m.price)}
                        {priceUnitLabel(m.priceUnit) ? (
                          <span className="font-semibold text-slate-400">{priceUnitLabel(m.priceUnit)}</span>
                        ) : null}
                      </span>
                      {m.category ? (
                        <span className="truncate text-[11px] text-slate-400">{m.category}</span>
                      ) : null}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop cart */}
        <aside className="hidden border-l border-slate-200 dark:border-white/10 md:block">
          <div
            className="sticky flex flex-col overflow-hidden"
            style={{ top: headerHeight, maxHeight: `calc(100vh - ${headerHeight}px)` }}
          >
            <CartBody
              accent={accent}
              bookLabel={bookLabel}
              cartLines={cartLines}
              total={total}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onClear={clearSource}
              onPay={pay}
              onOpenBon={openBon}
            />
          </div>
        </aside>
      </div>

      {/* Mobile cart bar */}
      {count > 0 ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className={cn(
            "fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-2xl px-4 py-3.5 text-white shadow-lg md:hidden",
            accent === "amber" ? "bg-amber-500 shadow-amber-500/25" : "bg-blue-600 shadow-blue-600/25",
          )}
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white/25 px-1.5 text-xs font-bold">
              {count}
            </span>
            Lihat pesanan
          </span>
          <span className="text-base font-bold tabular-nums">{formatIDR(total)}</span>
        </button>
      ) : null}

      {/* Mobile bottom sheet */}
      {sheetOpen ? (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSheetOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-3xl bg-white dark:bg-[#0f0f17]">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
              <div className="flex items-center gap-2 text-sm font-bold">
                <ShoppingBag className={cn("h-4 w-4", accent === "amber" ? "text-amber-500" : "text-blue-600")} />
                Pesanan · {count} item
              </div>
              <button
                type="button"
                onClick={() => setSheetOpen(false)}
                className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
                aria-label="Tutup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <CartBody
              accent={accent}
              bookLabel={bookLabel}
              cartLines={cartLines}
              total={total}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onClear={clearSource}
              onPay={pay}
              onOpenBon={openBon}
              hideHeader
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CartBody({
  accent,
  bookLabel,
  cartLines,
  total,
  count,
  saving,
  onAdd,
  onDec,
  onClear,
  onPay,
  onOpenBon,
  hideHeader,
}: {
  accent: "amber" | "blue";
  bookLabel: string;
  cartLines: { key: string; item: CatalogItem; qty: number; lineTotal: number }[];
  total: number;
  count: number;
  saving: boolean;
  onAdd: (k: string) => void;
  onDec: (k: string) => void;
  onClear: () => void;
  onPay: () => void;
  onOpenBon: () => void;
  hideHeader?: boolean;
}) {
  const empty = cartLines.length === 0;
  return (
    <>
      {!hideHeader ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-white/10">
          <span className="text-sm font-bold">Keranjang{count > 0 ? ` · ${count}` : ""}</span>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-[10.5px] font-bold",
              accent === "amber"
                ? "bg-amber-500/10 text-amber-600 dark:text-amber-300"
                : "bg-blue-600/10 text-blue-700 dark:text-blue-300",
            )}
          >
            {bookLabel}
          </span>
          <span className="flex-1" />
          {!empty ? (
            <button
              type="button"
              onClick={onClear}
              className="text-xs font-semibold text-rose-500 hover:text-rose-600"
            >
              Kosongkan
            </button>
          ) : null}
        </div>
      ) : null}
      <div className="min-h-0 flex-1 overflow-y-auto">
        {empty ? (
          <div className="flex flex-col items-center gap-2 p-8 text-center">
            <ShoppingBag className="h-8 w-8 text-slate-300 dark:text-slate-600" />
            <span className="text-sm font-semibold text-slate-400">Keranjang kosong</span>
            <span className="text-xs text-slate-400">Ketuk item di katalog untuk mulai.</span>
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {cartLines.map((l) => (
              <div key={l.key} className="flex items-center gap-2 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-semibold text-slate-900 dark:text-white">
                    {l.item.name}
                  </div>
                  <div className="text-[11px] tabular-nums text-slate-400">
                    {l.qty} × {formatIDR(l.item.price)}
                    {priceUnitLabel(l.item.priceUnit)}
                  </div>
                </div>
                <span className="text-[13px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
                  {formatIDR(l.lineTotal)}
                </span>
                <div className="ml-1 flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => onDec(l.key)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 dark:border-white/10"
                    aria-label={l.qty > 1 ? "Kurangi" : "Hapus"}
                  >
                    {l.qty > 1 ? <Minus className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                  </button>
                  <span className="w-6 text-center text-sm font-bold tabular-nums">{l.qty}</span>
                  <button
                    type="button"
                    onClick={() => onAdd(l.key)}
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 dark:border-white/10"
                    aria-label="Tambah"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
        <div className="mb-3 flex items-center justify-between text-base font-bold tabular-nums">
          <span>Total</span>
          <span>{formatIDR(total)}</span>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={onOpenBon}
            disabled={empty || saving}
            className="flex h-12 shrink-0 basis-[38%] items-center justify-center rounded-xl border border-slate-200 text-sm font-bold text-slate-700 transition disabled:cursor-not-allowed disabled:opacity-50 dark:border-white/10 dark:text-slate-200"
          >
            Buka bon
          </button>
          <button
            type="button"
            onClick={onPay}
            disabled={empty || saving}
            className={cn(
              "flex h-12 flex-1 items-center justify-center gap-2 rounded-xl text-[15px] font-bold text-white transition disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10",
              accent === "amber" ? "bg-amber-500 hover:bg-amber-600" : "bg-blue-600 hover:bg-blue-500",
            )}
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {saving ? "Memproses…" : `Bayar cash ${total > 0 ? formatIDR(total) : ""}`}
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">Masuk {bookLabel} — terpisah dari booking.</p>
      </div>
    </>
  );
}
