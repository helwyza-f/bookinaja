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
import { useScrollHideHeader } from "@/lib/use-scroll-hide";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { CashSessionButton, CashStaleBanner, useCashSession } from "@/components/pos/cash-session-button";
import { uploadImage } from "@/lib/upload";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type CatalogItem = {
  id: string;
  name: string;
  price: number;
  category?: string;
  imageUrl?: string;
};

// Metode bayar kasir (mirror PosPaymentMethod mobile): tunai + manual offline.
type PaymentMethod = {
  code: string;
  label: string;
  verification_type: string;
  channel: string;
  provider: string;
};
const CASH_METHOD: PaymentMethod = {
  code: "cash",
  label: "Tunai",
  verification_type: "cash",
  channel: "offline",
  provider: "",
};
function isCashMethod(m: Pick<PaymentMethod, "code" | "verification_type">) {
  return m.code.toLowerCase() === "cash" || m.verification_type.toLowerCase() === "cash";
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
  const [menuItems, setMenuItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>({});
  const [category, setCategory] = useState("Semua");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [methods, setMethods] = useState<PaymentMethod[]>([CASH_METHOD]);
  const [methodCode, setMethodCode] = useState("cash");
  const [payNote, setPayNote] = useState("");
  const [cashReceived, setCashReceived] = useState("");
  const [keepOpen, setKeepOpen] = useState(false);
  const [proofUrl, setProofUrl] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);

  // Tinggi header sticky berubah-ubah (banner stale kas muncul/hilang) — cart
  // panel desktop mengukur ini via ResizeObserver supaya top-offset & max-height
  // selalu pas, bukan angka tetap yang bikin footer (CTA bayar) kepotong & perlu
  // scroll saat header lebih tinggi dari asumsi.
  const headerRef = useRef<HTMLDivElement>(null);
  const [headerHeight, setHeaderHeight] = useState(0);
  const headerHidden = useScrollHideHeader();
  useEffect(() => {
    const el = headerRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => setHeaderHeight(entries[0].contentRect.height));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const load = useCallback(() => {
    setLoading(true);
    api
      .get("/fnb")
      .then((res) => {
        const fnb: Record<string, unknown>[] = Array.isArray(res.data) ? res.data : [];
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
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Metode bayar tenant yang boleh di kasir (tunai + manual offline).
  useEffect(() => {
    api
      .get("/sales-orders/payment-methods")
      .then((res) => {
        const raw: Record<string, unknown>[] = Array.isArray(res.data?.items)
          ? res.data.items
          : Array.isArray(res.data)
            ? res.data
            : [];
        const list = raw
          .map((m) => ({
            code: String(m.code || ""),
            label: String(m.label || m.name || m.code || ""),
            verification_type: String(m.verification_type || ""),
            channel: String(m.channel || ""),
            provider: String(m.provider || ""),
          }))
          .filter((m) => {
            if (!m.code) return false;
            if (m.channel.toLowerCase() === "online") return false;
            if (m.provider.toLowerCase().startsWith("bookinaja")) return false;
            const cash = isCashMethod(m);
            return cash || m.verification_type.toLowerCase() === "manual";
          });
        if (!list.some((m) => isCashMethod(m))) list.unshift(CASH_METHOD);
        list.sort((a, b) => (isCashMethod(a) ? 0 : 1) - (isCashMethod(b) ? 0 : 1));
        setMethods(list);
      })
      .catch(() => setMethods([CASH_METHOD]));
  }, []);

  const selectedMethod = methods.find((m) => m.code === methodCode) || CASH_METHOD;
  const selectedIsCash = isCashMethod(selectedMethod);

  const catalogById = useMemo(() => {
    const map: Record<string, CatalogItem> = {};
    menuItems.forEach((it) => {
      map[it.id] = it;
    });
    return map;
  }, [menuItems]);

  const categories = useMemo(() => {
    const set = new Set<string>();
    menuItems.forEach((m) => set.add(m.category?.trim() || "Lainnya"));
    return ["Semua", ...Array.from(set)];
  }, [menuItems]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menuItems.filter((m) => {
      const catOk = category === "Semua" || (m.category?.trim() || "Lainnya") === category;
      const qOk = !q || m.name.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [menuItems, category, search]);

  const cartLines = useMemo(
    () =>
      Object.keys(cart)
        .map((id) => {
          const item = catalogById[id];
          if (!item) return null;
          return { key: id, item, qty: cart[id], lineTotal: item.price * cart[id] };
        })
        .filter((x): x is { key: string; item: CatalogItem; qty: number; lineTotal: number } => Boolean(x)),
    [cart, catalogById],
  );
  const total = cartLines.reduce((s, l) => s + l.lineTotal, 0);
  const count = cartLines.reduce((s, l) => s + l.qty, 0);

  // Pricing preview (happy hour/peak) — harga efektif dihitung server; di sini
  // hanya untuk TAMPILAN agar total tak meleset dari yang dicatat server saat
  // ada aturan harga. Mirror pricingPreview() mobile.
  const [preview, setPreview] = useState<{
    grandTotal: number;
    ruleDiscount: number;
    rules: { name: string; delta: number }[];
  } | null>(null);
  useEffect(() => {
    if (total <= 0) {
      setPreview(null);
      return;
    }
    let alive = true;
    const timer = setTimeout(() => {
      api
        .post("/sales-orders/pricing-preview", { subtotal: total })
        .then((res) => {
          if (!alive) return;
          const d = res.data || {};
          setPreview({
            grandTotal: Number(d.grand_total || total),
            ruleDiscount: Number(d.pricing_rule_discount || 0),
            rules: Array.isArray(d.applied_pricing_rules)
              ? d.applied_pricing_rules.map((r: Record<string, unknown>) => ({
                  name: String(r.name || ""),
                  delta: Number(r.delta || 0),
                }))
              : [],
          });
        })
        .catch(() => {
          if (alive) setPreview(null);
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [total]);
  const hasRuleEffect = Boolean(preview && preview.ruleDiscount !== 0 && preview.rules.length);
  const effectiveTotal = hasRuleEffect && preview ? preview.grandTotal : total;

  const add = (id: string) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  const decKey = (id: string) =>
    setCart((c) => {
      const next = { ...c };
      if ((next[id] || 0) <= 1) delete next[id];
      else next[id] -= 1;
      return next;
    });
  const addKey = (id: string) => setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  const clearCart = () => setCart({});

  const pay = async () => {
    if (cartLines.length === 0) return;
    setSaving(true);
    try {
      const items = cartLines.map((l) => ({ fnb_item_id: l.item.id, quantity: l.qty }));
      const res = await api.post("/sales-orders/menu", { items });
      const orderId = res.data?.id;
      if (selectedIsCash) {
        await api.post(`/sales-orders/${orderId}/settle-cash`, {
          payment_method: methodCode,
          ...(keepOpen ? { keep_open: true } : {}),
        });
        toast.success(keepOpen ? "Pembayaran dicatat — bon tetap buka" : `Lunas — ${formatIDR(effectiveTotal)}`);
        void cash.reload();
      } else {
        await api.post(`/sales-orders/${orderId}/manual-payment`, {
          method: methodCode,
          ...(payNote.trim() ? { note: payNote.trim() } : {}),
          ...(proofUrl ? { proof_url: proofUrl } : {}),
          ...(keepOpen ? { keep_open: true } : {}),
        });
        toast.success("Pembayaran dicatat", { description: "Menunggu verifikasi bila diperlukan." });
      }
      setPayNote("");
      setProofUrl("");
      setCashReceived("");
      setKeepOpen(false);
      clearCart();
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
      const items = cartLines.map((l) => ({ fnb_item_id: l.item.id, quantity: l.qty }));
      await api.post("/sales-orders/menu", { items });
      toast.success("Pesanan dibuka", { description: "Tersimpan di Pesanan terbuka." });
      clearCart();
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
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500 text-white">
              <UtensilsCrossed className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-base font-bold tracking-tight text-slate-900 dark:text-white">
                Kasir
              </h1>
              <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
                Jual cepat · masuk buku Menu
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

          <div className="flex items-center gap-2 md:ml-auto">
            <Link
              href="/admin/kasir/pesanan"
              className="flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-500 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
            >
              <ReceiptText className="h-3.5 w-3.5" /> Pesanan
            </Link>
            <CashSessionButton cash={cash} />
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
          {/* Sub-header katalog (search + chip) — auto-hide saat scroll di
              mobile/tablet (paritas app), selalu tampil di desktop. */}
          <div
            className={cn(
              "sticky z-10 -mx-3 bg-white/95 px-3 pt-3 backdrop-blur transition-transform duration-200 dark:bg-[#0b0b12]/95 md:mx-0 md:px-0 lg:static lg:!translate-y-0",
              headerHidden && "max-lg:-translate-y-full",
            )}
            style={{ top: headerHeight }}
          >
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Cari menu…"
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5"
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
                      ? "border-amber-500 bg-amber-500 text-white"
                      : "border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-300",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm text-slate-400">Memuat katalog…</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
              {menuItems.length === 0 ? (
                <>
                  Belum ada menu.{" "}
                  <Link href="/admin/fnb" className="font-semibold text-blue-600">
                    Tambah di halaman Menu
                  </Link>
                  .
                </>
              ) : (
                "Tidak ditemukan."
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-4">
              {filtered.map((m) => {
                const qty = cart[m.id] || 0;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => add(m.id)}
                    className={cn(
                      "flex flex-col overflow-hidden rounded-2xl border bg-white text-left transition active:scale-[0.98] dark:bg-white/[0.03]",
                      qty > 0
                        ? "border-amber-500 ring-1 ring-amber-500/30"
                        : "border-slate-200 dark:border-white/10",
                    )}
                  >
                    {/* Foto — placeholder gradient + inisial saat tak ada gambar, mirror mobile. */}
                    <div className="relative aspect-square w-full bg-slate-100 dark:bg-white/5">
                      {m.imageUrl ? (
                        <Image src={m.imageUrl} alt={m.name} fill sizes="200px" className="object-cover" />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center bg-gradient-to-br from-amber-50 to-amber-200/60 text-lg font-black tracking-wide text-amber-600">
                          {initialsOf(m.name)}
                        </div>
                      )}
                      {/* Kontrol qty mengambang di sudut gambar — "+" bulat saat 0, stepper saat dipilih. */}
                      <div className="absolute bottom-1.5 right-1.5" onClick={(e) => e.stopPropagation()}>
                        {qty === 0 ? (
                          <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-amber-500 text-white shadow-md">
                            <Plus className="h-5 w-5" />
                          </span>
                        ) : (
                          <div className="flex h-9 items-center gap-0.5 rounded-xl bg-white px-0.5 shadow-md">
                            <button
                              type="button"
                              onClick={() => decKey(m.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-white"
                              aria-label="Kurangi"
                            >
                              {qty > 1 ? <Minus className="h-4 w-4" /> : <Trash2 className="h-3.5 w-3.5" />}
                            </button>
                            <span className="w-6 text-center text-sm font-bold tabular-nums">{qty}</span>
                            <button
                              type="button"
                              onClick={() => addKey(m.id)}
                              className="flex h-8 w-8 items-center justify-center rounded-lg bg-amber-500 text-white"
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
                      <span className="text-[13px] font-bold tabular-nums text-amber-600 dark:text-amber-300">
                        {formatIDR(m.price)}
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
              cartLines={cartLines}
              total={effectiveTotal}
              baseTotal={total}
              ruleActive={hasRuleEffect}
              ruleLabel={preview?.rules[0]?.name || "Aturan harga"}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onClear={clearCart}
              onPay={pay}
              onOpenBon={openBon}
              methods={methods}
              methodCode={methodCode}
              onSelectMethod={setMethodCode}
              isCash={selectedIsCash}
              note={payNote}
              onNote={setPayNote}
              cashReceived={cashReceived}
              onCashReceived={setCashReceived}
              keepOpen={keepOpen}
              onKeepOpen={setKeepOpen}
              proofUrl={proofUrl}
              onProof={setProofUrl}
              uploadingProof={uploadingProof}
              onUploadingProof={setUploadingProof}
            />
          </div>
        </aside>
      </div>

      {/* Mobile cart bar */}
      {count > 0 ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-2xl bg-amber-500 px-4 py-3.5 text-white shadow-lg shadow-amber-500/25 md:hidden"
        >
          <span className="flex items-center gap-2 text-sm font-semibold">
            <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-white/25 px-1.5 text-xs font-bold">
              {count}
            </span>
            Lihat pesanan
          </span>
          <span className="text-base font-bold tabular-nums">{formatIDR(effectiveTotal)}</span>
        </button>
      ) : null}

      {/* Mobile bottom sheet */}
      {sheetOpen ? (
        <div className="fixed inset-0 z-40 md:hidden" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setSheetOpen(false)} />
          <div className="absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-3xl bg-white dark:bg-[#0f0f17]">
            <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
              <div className="flex items-center gap-2 text-sm font-bold">
                <ShoppingBag className="h-4 w-4 text-amber-500" />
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
              cartLines={cartLines}
              total={effectiveTotal}
              baseTotal={total}
              ruleActive={hasRuleEffect}
              ruleLabel={preview?.rules[0]?.name || "Aturan harga"}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onClear={clearCart}
              onPay={pay}
              onOpenBon={openBon}
              methods={methods}
              methodCode={methodCode}
              onSelectMethod={setMethodCode}
              isCash={selectedIsCash}
              note={payNote}
              onNote={setPayNote}
              cashReceived={cashReceived}
              onCashReceived={setCashReceived}
              keepOpen={keepOpen}
              onKeepOpen={setKeepOpen}
              proofUrl={proofUrl}
              onProof={setProofUrl}
              uploadingProof={uploadingProof}
              onUploadingProof={setUploadingProof}
              hideHeader
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}

function CartBody({
  cartLines,
  total,
  baseTotal,
  ruleActive,
  ruleLabel,
  count,
  saving,
  onAdd,
  onDec,
  onClear,
  onPay,
  onOpenBon,
  methods,
  methodCode,
  onSelectMethod,
  isCash,
  note,
  onNote,
  cashReceived,
  onCashReceived,
  keepOpen,
  onKeepOpen,
  proofUrl,
  onProof,
  uploadingProof,
  onUploadingProof,
  hideHeader,
}: {
  cartLines: { key: string; item: CatalogItem; qty: number; lineTotal: number }[];
  total: number;
  baseTotal: number;
  ruleActive: boolean;
  ruleLabel: string;
  count: number;
  saving: boolean;
  onAdd: (k: string) => void;
  onDec: (k: string) => void;
  onClear: () => void;
  onPay: () => void;
  onOpenBon: () => void;
  methods: PaymentMethod[];
  methodCode: string;
  onSelectMethod: (code: string) => void;
  isCash: boolean;
  note: string;
  onNote: (v: string) => void;
  cashReceived: string;
  onCashReceived: (v: string) => void;
  keepOpen: boolean;
  onKeepOpen: (v: boolean) => void;
  proofUrl: string;
  onProof: (v: string) => void;
  uploadingProof: boolean;
  onUploadingProof: (v: boolean) => void;
  hideHeader?: boolean;
}) {
  const empty = cartLines.length === 0;
  return (
    <>
      {!hideHeader ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-white/10">
          <span className="text-sm font-bold">Keranjang{count > 0 ? ` · ${count}` : ""}</span>
          <span className="rounded-full bg-amber-500/10 px-2 py-0.5 text-[10.5px] font-bold text-amber-600 dark:text-amber-300">
            buku Menu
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
        {ruleActive ? (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-amber-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
            <span className="truncate">{ruleLabel}</span>
            <span className="tabular-nums">
              {total < baseTotal ? "−" : "+"}
              {formatIDR(Math.abs(baseTotal - total))}
            </span>
          </div>
        ) : null}
        <div className="mb-3 flex items-center justify-between text-base font-bold tabular-nums">
          <span>Total</span>
          <span className="flex items-baseline gap-2">
            {ruleActive ? (
              <span className="text-xs font-medium text-slate-400 line-through">{formatIDR(baseTotal)}</span>
            ) : null}
            {formatIDR(total)}
          </span>
        </div>
        {methods.length > 1 ? (
          <div className="mb-2 flex flex-wrap gap-1.5">
            {methods.map((m) => (
              <button
                key={m.code}
                type="button"
                onClick={() => onSelectMethod(m.code)}
                className={cn(
                  "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                  methodCode === m.code
                    ? "border-amber-500 bg-amber-500 text-white"
                    : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                )}
              >
                {m.label}
              </button>
            ))}
          </div>
        ) : null}
        {!isCash ? (
          <div className="mb-2 space-y-2">
            <input
              value={note}
              onChange={(e) => onNote(e.target.value)}
              placeholder="Catatan pembayaran (opsional)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5"
            />
            <label className="flex h-10 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-500 dark:border-white/15 dark:text-slate-300">
              {uploadingProof ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" /> Mengunggah…
                </>
              ) : proofUrl ? (
                "Bukti terunggah · ganti"
              ) : (
                "Upload bukti bayar (opsional)"
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                disabled={uploadingProof}
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  onUploadingProof(true);
                  try {
                    onProof(await uploadImage(file));
                    toast.success("Bukti terunggah");
                  } catch {
                    toast.error("Gagal mengunggah bukti");
                  } finally {
                    onUploadingProof(false);
                  }
                }}
              />
            </label>
          </div>
        ) : null}
        {isCash && !keepOpen ? (
          <div className="mb-2 space-y-1.5">
            <input
              inputMode="numeric"
              value={cashReceived}
              onChange={(e) => onCashReceived(e.target.value.replace(/[^0-9]/g, ""))}
              placeholder="Uang diterima (opsional)"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-amber-400 dark:border-white/10 dark:bg-white/5"
            />
            {Number(cashReceived) > 0 ? (
              <div className="flex items-center justify-between px-1 text-xs font-semibold tabular-nums">
                <span className="text-slate-500">Kembalian</span>
                <span
                  className={cn(
                    Number(cashReceived) - total < 0
                      ? "text-rose-500"
                      : "text-emerald-600 dark:text-emerald-400",
                  )}
                >
                  {formatIDR(Math.max(0, Number(cashReceived) - total))}
                  {Number(cashReceived) - total < 0 ? " (kurang)" : ""}
                </span>
              </div>
            ) : null}
          </div>
        ) : null}
        {!empty ? (
          <label className="mb-2 flex cursor-pointer items-center justify-between gap-2 rounded-xl border border-slate-200 px-3 py-2 text-xs font-semibold text-slate-600 dark:border-white/10 dark:text-slate-300">
            <span>Bon tetap buka (prabayar)</span>
            <input
              type="checkbox"
              checked={keepOpen}
              onChange={(e) => onKeepOpen(e.target.checked)}
              className="h-4 w-4 accent-amber-500"
            />
          </label>
        ) : null}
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
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-amber-500 text-[15px] font-bold text-white transition hover:bg-amber-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {saving
              ? "Memproses…"
              : isCash
                ? `Bayar ${total > 0 ? formatIDR(total) : ""}`
                : `Catat ${(methods.find((m) => m.code === methodCode)?.label || "pembayaran").toLowerCase()}`}
          </button>
        </div>
        <p className="mt-2 text-center text-[11px] text-slate-400">Masuk buku Menu — terpisah dari booking.</p>
      </div>
    </>
  );
}
