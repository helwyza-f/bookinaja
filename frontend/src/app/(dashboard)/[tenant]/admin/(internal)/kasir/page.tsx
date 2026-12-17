"use client";

import { DynamicQrisView, type DynamicQris } from "@/components/customer/dynamic-qris-view";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  ShoppingBag,
  Plus,
  Minus,
  Trash2,
  Loader2,
  Search,
  X,
  ArrowRight,
  UserPlus,
  User,
  Tag,
  Gift,
  Sparkles,
  ChevronRight,
  Banknote,
  QrCode,
  Landmark,
  ReceiptText,
  Printer,
  Pencil,
  Armchair,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { PromoPicker } from "@/components/pos/promo-picker";
import { cn } from "@/lib/utils";
import { formatTableLabel } from "@/lib/table-label";
import { useScrollHideHeader } from "@/lib/use-scroll-hide";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { OperationsLockedWall, useOperationsLocked } from "@/components/dashboard/operations-locked-wall";
import { catalogLabels } from "@/lib/category-taxonomy";
import { CashSessionButton, CashStaleBanner, useCashSession } from "@/components/pos/cash-session-button";
import { QtyInputDialog } from "@/components/pos/qty-input-dialog";
import { OptionPickerDialog, type OptionPickerTarget } from "@/components/pos/option-picker-dialog";
import {
  cartKey,
  describeChoices,
  splitOptionLabels,
  withOverrides,
  parseCartKey,
  parseOptionGroups,
  parseVariants,
  priceRangeLabel,
  sellableVariants,
  type MenuOptionGroup,
  type MenuVariant,
} from "@/lib/menu-options";
import { printReceiptBluetooth, type ReceiptBooking, type ReceiptSettings } from "@/lib/receipt";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { uploadImage } from "@/lib/upload";
import { getKasirMethodLabel } from "@/components/pos/pos-format";
import { CatalogCard, catalogGridClass } from "@/components/pos/catalog-card";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type CatalogItem = {
  id: string;
  name: string;
  price: number;
  category?: string;
  imageUrl?: string;
  // Stok (paritas MenuItem mobile): item dilacak atau ber-resep.
  trackStock?: boolean;
  stockQty?: number;
  unit?: string;
  lowStockThreshold?: number | null;
  hasRecipe?: boolean;
  recipePortions?: number;
  // Grup opsi yg berlaku (Wadah: Gelas/Cup …) - paritas MenuItem.optionGroups mobile.
  optionGroups?: MenuOptionGroup[];
  // Varian (Fase 3): ≥2 termasuk menu ini (default). parentId diisi pada entri
  // varian non-induk (katalog internal, bukan kartu).
  variants?: MenuVariant[];
  parentId?: string;
};

type CartLine = {
  key: string;
  item: CatalogItem;
  qty: number;
  choiceIds: string[];
  options: string[];
  receiptOptions: string[]; // nota: "Cup (+2.750)"
  unitPrice: number;
  lineTotal: number;
};

// Status stok turunan - SAMA dgn MenuItem.stockStatus mobile.
function stockStatus(m: CatalogItem): "untracked" | "ok" | "low" | "out" {
  const low = m.lowStockThreshold;
  if (m.hasRecipe) {
    const p = m.recipePortions ?? -1;
    if (p < 0) return "untracked";
    if (p <= 0) return "out";
    if (low != null && p <= low) return "low";
    return "ok";
  }
  if (!m.trackStock) return "untracked";
  const q = m.stockQty ?? 0;
  if (q <= 0) return "out";
  if (low != null && q <= low) return "low";
  return "ok";
}

// Sisa yang bisa dijual (null = tak dibatasi) - dipakai mencegah tambah > stok.
function stockLimit(m: CatalogItem): number | null {
  if (stockStatus(m) === "untracked") return null;
  return Math.max(0, Math.floor(m.hasRecipe ? (m.recipePortions ?? 0) : (m.stockQty ?? 0)));
}

function qtyLabel(m: CatalogItem): string {
  if (m.hasRecipe) return `${Math.max(0, Math.round(m.recipePortions ?? 0))} porsi`;
  const q = m.stockQty ?? 0;
  return `${Number.isInteger(q) ? q : q.toFixed(2)} ${m.unit || "pcs"}`;
}

// Pelanggan terlampir pada order kasir (mirror PosController.setCustomer mobile).
// id kosong = pelanggan ad-hoc (nama+HP) yang di-find-or-create server saat order dibuat.
type CartCustomer = { id?: string; name: string; phone: string };
type CustomerRow = { id: string; name: string; phone: string };

// Metode bayar kasir (mirror PosPaymentMethod mobile): tunai + manual offline.
type PaymentMethod = {
  code: string;
  label: string;
  verification_type: string;
  channel: string;
  provider: string;
  category: string;
  instructions: string;
};
const CASH_METHOD: PaymentMethod = {
  code: "cash",
  label: "Tunai",
  verification_type: "cash",
  channel: "offline",
  provider: "",
  category: "cash",
  instructions: "",
};

// Ikon metode berdasar kategori/kode (mirror _iconFor mobile).
function methodIcon(m: Pick<PaymentMethod, "code" | "category" | "verification_type">) {
  if (isCashMethod(m)) return Banknote;
  const key = `${m.category}${m.code}`.toLowerCase();
  if (key.includes("qris") || key.includes("qr")) return QrCode;
  if (key.includes("transfer") || key.includes("bank") || key.includes("va")) return Landmark;
  return ReceiptText;
}
// QRIS otomatis Bookinaja Pay - QR dinamis tampil di layar kasir, lunas via webhook.
const AUTO_QRIS_CODE = "bookinaja_qris";
function isAutoQris(m: Pick<PaymentMethod, "code">) {
  return m.code.toLowerCase() === AUTO_QRIS_CODE;
}
function isCashMethod(m: Pick<PaymentMethod, "code" | "verification_type">) {
  return m.code.toLowerCase() === "cash" || m.verification_type.toLowerCase() === "cash";
}

// Inisial 1-2 huruf dari nama item - dipakai di placeholder saat tak ada foto,
// mirror `_placeholderInitials` mobile (kasir.dart).
function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "M";
  if (words.length === 1) return words[0].slice(0, 2).toUpperCase();
  return (words[0][0] + words[1][0]).toUpperCase();
}

export default function KasirPage() {
  const { kasirEnabled, tenantCategory, user: sessionUser } = useAdminSession();
  const opsLocked = useOperationsLocked();
  const labels = catalogLabels(tenantCategory);
  const cash = useCashSession();
  // Bar aksi atas hanya perlu saat ada kontrol kas (sesi kas aktif / stale).
  const showActionBar = cash.sessionEnabled || Boolean(cash.session?.stale);
  const [menuItems, setMenuItems] = useState<CatalogItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cart, setCart] = useState<Record<string, number>>({});
  // Baris yang sedang diedit jumlahnya via dialog input qty (ketik/preset).
  const [qtyEdit, setQtyEdit] = useState<{ id: string; name: string; qty: number } | null>(null);
  // Nota transaksi terakhir yang lunas → layar sukses + opsi kirim via WA.
  const [lastSale, setLastSale] = useState<ReceiptBooking | null>(null);
  // Rincian tunai untuk layar sukses (kembalian). null = non-tunai / tak dilacak.
  const [successCash, setSuccessCash] = useState<number | null>(null);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [category, setCategory] = useState("Semua");
  const [search, setSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [methods, setMethods] = useState<PaymentMethod[]>([CASH_METHOD]);
  // Sheet pembayaran (mirror PosPaymentSheet mobile) - selalu muncul saat tekan
  // Bayar, walau cuma tunai: pilih metode, nominal cepat/custom, kembalian.
  const [paySheetOpen, setPaySheetOpen] = useState(false);

  // Pelanggan + promo + reward di tingkat keranjang (mirror PosController mobile).
  // Promo/reward/poin dicek lewat pricing-preview TANPA membuat order, lalu
  // dipasang saat order dibuat (Buka bon / Bayar). Order pending hanya ada
  // selama checkout (dipakai ulang bila bayar gagal lalu dicoba lagi).
  const [customer, setCustomer] = useState<CartCustomer | null>(null);
  const [customerOpen, setCustomerOpen] = useState(false);
  const pendingOrderId = useRef<string | null>(null);
  const pendingOrderNumber = useRef("");
  // Setelan nota (di-cache sekali) untuk auto-print saat lunas tanpa fetch ulang.
  const receiptSettingsRef = useRef<ReceiptSettings | null>(null);
  const [promoCode, setPromoCode] = useState<string | null>(null);
  const [promoDiscount, setPromoDiscount] = useState(0);
  const [rewardApplied, setRewardApplied] = useState(false);
  const [rewardDiscount, setRewardDiscount] = useState(0);
  // Info loyalti pelanggan (type-aware): poin (available/balance) ATAU stempel
  // (reward_available bila kartu penuh). Backend menentukan sesuai program tenant.
  const [loyalty, setLoyalty] = useState<{
    available: boolean; balance: number; rp_per_point: number;
    reward_available?: boolean; reward_value?: number; reward_label?: string;
  } | null>(null);
  const [pointsApplied, setPointsApplied] = useState(false);
  const [pointsUsed, setPointsUsed] = useState(0);
  const [pointsDiscount, setPointsDiscount] = useState(0);
  // Total server-authoritative setelah promo/reward (grand_total). Null = pakai
  // pricing-preview lokal. Promo & aturan harga sudah terakumulasi di sini.
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [promoBusy, setPromoBusy] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false);
  // Kode promo mentah utk preview/create (promoCode = label tampilan).
  const [promoRaw, setPromoRaw] = useState<string | null>(null);
  // Poin yg diminta kasir (dikirim ke preview & saat order dibuat).
  const [pointsRequested, setPointsRequested] = useState(0);
  // true = diskon sudah menempel di order pending (bukan lagi via preview).
  const discountOnOrder = useRef(false);
  // Meja (opsional) - paritas PosController.tableId mobile.
  const [tables, setTables] = useState<{ id: string; label: string }[]>([]);
  const [table, setTable] = useState<{ id: string; label: string } | null>(null);
  const [tableOpen, setTableOpen] = useState(false);

  // Tinggi header sticky berubah-ubah (banner stale kas muncul/hilang) - cart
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
  // Jarak halaman dari atas viewport (padding layout). Tanpa ini panel
  // keranjang setinggi 100vh meluber & tombol Bayar terpotong di bawah.
  const [pageOffset, setPageOffset] = useState(0);
  useEffect(() => {
    const el = headerRef.current;
    if (el) setPageOffset(Math.max(0, el.getBoundingClientRect().top + window.scrollY));
  }, []);

  // silent = segarkan di latar (mis. sesudah transaksi) tanpa spinner.
  const load = useCallback((silent = false) => {
    if (!silent) setLoading(true);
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
              trackStock: m.track_stock === true,
              stockQty: Number(m.stock_qty || 0),
              unit: m.unit ? String(m.unit) : "pcs",
              lowStockThreshold: m.low_stock_threshold == null ? null : Number(m.low_stock_threshold),
              hasRecipe: m.has_recipe === true,
              recipePortions: m.recipe_portions == null ? -1 : Number(m.recipe_portions),
              optionGroups: parseOptionGroups(m.option_groups),
              variants: parseVariants(m.variants),
            })),
        );
      })
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  // Metode bayar tenant yang boleh di kasir (tunai + semua manual aktif).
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
            // display_name = nama metode kustom yang diset tenant (mirror mobile);
            // fallback label/name/code agar tak pernah tampil kosong.
            label: String(m.display_name || m.label || m.name || m.code || ""),
            verification_type: String(m.verification_type || ""),
            channel: String(m.channel || ""),
            provider: String(m.provider || ""),
            category: String(m.category || ""),
            instructions: String(m.instructions || ""),
          }))
          .filter((m) => {
            if (!m.code) return false;
            if (isAutoQris(m)) return true;
            // Channel hanya menyaring halaman bayar PELANGGAN. Di kasir semua
            // metode manual aktif boleh dicatat (mis. pelanggan transfer di tempat).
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

  // Meja aktif tenant (opsional). Gagal/tak ada meja → baris meja tak tampil.
  useEffect(() => {
    api
      .get("/tables")
      .then((res) => {
        const rows: Record<string, unknown>[] = Array.isArray(res.data) ? res.data : [];
        setTables(
          rows
            .filter((r) => r.is_active === undefined || r.is_active === null || r.is_active === true)
            .map((r) => ({ id: String(r.id ?? ""), label: String(r.label ?? "") }))
            .filter((t) => t.id),
        );
      })
      .catch(() => setTables([]));
  }, []);

  // Cache setelan nota di latar (untuk auto-print saat lunas). Best-effort.
  useEffect(() => {
    api
      .get("/admin/receipt-settings")
      .then((res) => {
        receiptSettingsRef.current = (res.data || {}) as ReceiptSettings;
      })
      .catch(() => {});
  }, []);

  const catalogById = useMemo(() => {
    const map: Record<string, CatalogItem> = {};
    menuItems.forEach((it) => {
      map[it.id] = it;
      // Varian non-induk = entri sendiri (harga & stok sendiri, opsi ikut induk).
      (it.variants || []).forEach((v) => {
        if (v.id === it.id) return;
        map[v.id] = {
          id: v.id,
          name: v.item_name,
          price: v.price,
          category: it.category,
          imageUrl: it.imageUrl,
          trackStock: v.track_stock,
          stockQty: v.stock_qty,
          unit: v.unit,
          lowStockThreshold: v.low_stock_threshold ?? null,
          hasRecipe: v.has_recipe,
          recipePortions: v.recipe_portions,
          optionGroups: withOverrides(it.optionGroups, v.option_overrides),
          parentId: it.id,
        };
      });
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
        .map((key): CartLine | null => {
          const { id, choiceIds } = parseCartKey(key);
          const item = catalogById[id];
          if (!item) return null;
          // Harga tampilan = harga menu + tambahan opsi (server menghitung ulang).
          const { labels, receiptLabels, delta } = describeChoices(item.optionGroups, choiceIds);
          const unitPrice = item.price + delta;
          return { key, item, qty: cart[key], choiceIds, options: labels, receiptOptions: receiptLabels, unitPrice, lineTotal: unitPrice * cart[key] };
        })
        .filter((x): x is CartLine => Boolean(x)),
    [cart, catalogById],
  );
  const total = cartLines.reduce((s, l) => s + l.lineTotal, 0);
  // Tambahan opsi (Cup dst.) - dikecualikan dari aturan harga (server sama).
  const optionExtra = cartLines.reduce((s, l) => s + (l.unitPrice - l.item.price) * l.qty, 0);
  const count = cartLines.reduce((s, l) => s + l.qty, 0);

  // Pricing preview (happy hour/peak) - harga efektif dihitung server; di sini
  // hanya untuk TAMPILAN agar total tak meleset dari yang dicatat server saat
  // ada aturan harga. Mirror pricingPreview() mobile.
  const [preview, setPreview] = useState<CartPreview | null>(null);
  const hasCartDiscount = Boolean(promoRaw) || rewardApplied || pointsApplied;
  // Body pricing-preview; diskon keranjang ikut bila belum menempel di order.
  const previewBody = useCallback(
    (over: { promo_code?: string; use_reward?: boolean; points?: number } | null) => {
      const disc =
        over ??
        (discountOnOrder.current
          ? {}
          : rewardApplied
            ? { use_reward: true }
            : pointsApplied && pointsRequested > 0
              ? { points: pointsRequested }
              : promoRaw
                ? { promo_code: promoRaw }
                : {});
      return {
        subtotal: total,
        option_extra: optionExtra,
        ...disc,
        ...(customer?.id ? { customer_id: customer.id } : {}),
      };
    },
    [total, optionExtra, customer?.id, promoRaw, rewardApplied, pointsApplied, pointsRequested],
  );
  useEffect(() => {
    if (total <= 0) {
      setPreview(null);
      return;
    }
    let alive = true;
    const viaPreview = !discountOnOrder.current;
    const timer = setTimeout(() => {
      api
        .post("/sales-orders/pricing-preview", previewBody(null))
        .then((res) => {
          if (!alive) return;
          const pv = parseCartPreview(res.data, total);
          setPreview(pv);
          if (!viaPreview) return;
          // Selaraskan diskon dgn hasil preview; yg tak berlaku lagi dilepas
          // dgn pesan server (mis. minimal belanja tak terpenuhi). Paritas
          // _syncDiscountFromPreview mobile.
          if (rewardApplied) {
            if (pv.rewardError) {
              toast.error(pv.rewardError);
              setRewardApplied(false);
              setRewardDiscount(0);
            } else setRewardDiscount(pv.rewardDiscount);
          } else if (pointsApplied) {
            if (pv.pointsError) {
              toast.error(pv.pointsError);
              setPointsApplied(false);
              setPointsUsed(0);
              setPointsDiscount(0);
              setPointsRequested(0);
            } else {
              setPointsUsed(pv.pointsUsed);
              setPointsDiscount(pv.pointsDiscount);
            }
          } else if (promoRaw) {
            if (pv.promoError) {
              toast.error(pv.promoError);
              setPromoRaw(null);
              setPromoCode(null);
              setPromoDiscount(0);
            } else setPromoDiscount(pv.promoDiscount);
          }
        })
        .catch(() => {
          if (alive) setPreview(null);
        });
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [total, previewBody, rewardApplied, pointsApplied, promoRaw]);
  const hasRuleEffect = Boolean(preview && preview.ruleDiscount !== 0 && preview.rules.length);
  // Diskon menempel di order → total server-authoritative. Selain itu total
  // preview (aturan harga + promo/reward/poin), lalu subtotal mentah.
  const effectiveTotal =
    discountOnOrder.current && serverTotal != null
      ? serverTotal
      : preview && (hasRuleEffect || hasCartDiscount)
        ? preview.grandTotal
        : total;
  // Total yg sedang tampil (dibandingkan dgn total server saat order dibuat).
  const shownTotal = useRef(effectiveTotal);
  useEffect(() => {
    shownTotal.current = effectiveTotal;
  }, [effectiveTotal]);

  // Reset state promo/reward/total-server (dipakai saat keranjang/pelanggan
  // berubah atau checkout selesai). Mirror PosController._resetPromo mobile.
  const resetOrderState = useCallback(() => {
    pendingOrderId.current = null;
    pendingOrderNumber.current = "";
    setPromoCode(null);
    setPromoDiscount(0);
    setRewardApplied(false);
    setRewardDiscount(0);
    setPointsApplied(false);
    setPointsUsed(0);
    setPointsDiscount(0);
    setPointsRequested(0);
    setPromoRaw(null);
    setServerTotal(null);
    discountOnOrder.current = false;
  }, []);

  // Buang pending order (best-effort cancel) + reset promo/reward. Dipanggil saat
  // isi keranjang / pelanggan berubah supaya diskon tak nyangkut ke order lama.
  // Pembuatan order yang sedang berjalan (single-flight) + generasi keranjang.
  // Generasi naik tiap keranjang/pelanggan berubah → respons create yang datang
  // setelahnya (isi keranjang lama) dibatalkan, bukan dipakai untuk pelunasan.
  const orderInflight = useRef<Promise<string> | null>(null);
  const cartGen = useRef(0);

  // Diskon keranjang TIDAK dilepas - dicek ulang lewat preview (paritas mobile).
  const discardPending = useCallback(() => {
    const id = pendingOrderId.current;
    cartGen.current += 1;
    orderInflight.current = null;
    pendingOrderId.current = null;
    pendingOrderNumber.current = "";
    discountOnOrder.current = false;
    setServerTotal(null);
    if (id) api.post(`/sales-orders/${id}/cancel`, undefined, { skipManagerPin: true }).catch(() => {});
  }, []);

  // Pastikan ada order pending untuk cart sekarang (promo/reward/pelunasan butuh
  // id). Dipakai ulang bila sudah ada / sedang dibuat. Mirror PosController._ensureOrder mobile.
  const ensureOrder = useCallback(async (): Promise<string> => {
    if (pendingOrderId.current) return pendingOrderId.current;
    if (orderInflight.current) return orderInflight.current;
    const gen = cartGen.current;
    const items = Object.keys(cart)
      .filter((key) => cart[key] > 0)
      .map((key) => {
        const { id, choiceIds } = parseCartKey(key);
        return { fnb_item_id: id, quantity: cart[key], ...(choiceIds.length ? { choice_ids: choiceIds } : {}) };
      });
    const p = (async () => {
      // Diskon yg sudah dicek di keranjang (preview) dipasang begitu order dibuat.
      const disc = discountOnOrder.current
        ? {}
        : rewardApplied
          ? { use_reward: true }
          : pointsApplied && pointsRequested > 0
            ? { points: pointsRequested }
            : promoRaw
              ? { promo_code: promoRaw }
              : {};
      const res = await api.post("/sales-orders/menu", {
        items,
        ...(customer?.id ? { customer_id: customer.id } : {}),
        ...(customer?.name ? { customer_name: customer.name } : {}),
        ...(customer?.phone ? { customer_phone: customer.phone } : {}),
        ...(table?.id ? { table_id: table.id } : {}),
        ...disc,
      });
      const id = String(res.data?.id || "");
      if (!id) throw new Error("Order gagal dibuat");
      if (gen !== cartGen.current) {
        // Keranjang berubah selama order dibuat → order ini basi, buang.
        api.post(`/sales-orders/${id}/cancel`, undefined, { skipManagerPin: true }).catch(() => {});
        throw new Error("Keranjang berubah, coba lagi");
      }
      pendingOrderId.current = id;
      pendingOrderNumber.current = String(res.data?.order_number || "");
      // Total server ≠ yg tampil (harga/diskon berubah) → tampilkan total baru
      // & minta kasir konfirmasi ulang. Paritas _confirmOrderPrice mobile.
      const serverGrand = Number(res.data?.grand_total);
      if (Number.isFinite(serverGrand) && serverGrand > 0) {
        // Order kini ada → diskon (bila ada) menempel; total dari server.
        setServerTotal(serverGrand);
        discountOnOrder.current = true;
        if (Math.round(serverGrand) !== Math.round(shownTotal.current)) {
          throw new PriceChangedError(serverGrand);
        }
      }
      return id;
    })();
    orderInflight.current = p;
    try {
      return await p;
    } finally {
      if (orderInflight.current === p) orderInflight.current = null;
    }
  }, [cart, customer, table, promoRaw, rewardApplied, pointsApplied, pointsRequested]);

  // Cegah tambah melebihi stok (paritas PosController.add mobile) - dulu baru
  // ketahuan saat bayar: 'stok "X" tidak mencukupi'.
  // Jumlah satu menu di keranjang (semua kombinasi opsi).
  const qtyOfItem = (id: string, c: Record<string, number> = cart) =>
    Object.keys(c).reduce((sum, key) => sum + (parseCartKey(key).id === id ? c[key] : 0), 0);
  // Jumlah satu kartu menu = induk + semua variannya.
  const qtyOfCard = (id: string) =>
    Object.keys(cart).reduce((sum, key) => {
      const vid = parseCartKey(key).id;
      return sum + (vid === id || catalogById[vid]?.parentId === id ? cart[key] : 0);
    }, 0);
  const canAddMore = (key: string, by = 1) => {
    const id = parseCartKey(key).id;
    const item = catalogById[id];
    const limit = item ? stockLimit(item) : null;
    if (limit == null || qtyOfItem(id) + by <= limit) return true;
    toast.error(limit === 0 ? `Stok "${item!.name}" habis` : `Stok "${item!.name}" tinggal ${qtyLabel(item!)}`);
    return false;
  };
  // Target pemilih opsi/varian; varian habis ditandai (stok/bahan resep 0).
  const pickerTarget = (item: CatalogItem, edit?: OptionPickerTarget["edit"]): OptionPickerTarget => ({
    id: item.id,
    name: item.name,
    price: item.price,
    groups: item.optionGroups || [],
    variants: sellableVariants(item.variants).map((v) => {
      const entry = catalogById[v.id];
      return {
        id: v.id,
        name: v.name,
        price: v.price,
        soldOut: entry ? stockLimit(entry) === 0 : false,
        optionOverrides: v.option_overrides,
      };
    }),
    edit,
  });
  // Ubah varian/opsi/qty baris keranjang (ketuk nama baris).
  const editLine = (l: CartLine) => {
    const parent = catalogById[l.item.parentId || l.item.id];
    if (!parent) return;
    setOptionTarget(pickerTarget(parent, { key: l.key, choiceIds: l.choiceIds, qty: l.qty, variantId: l.item.id }));
  };
  const replaceLine = (oldKey: string, id: string, choiceIds: string[], qty: number) => {
    const key = cartKey(id, choiceIds);
    const item = catalogById[id];
    const limit = item ? stockLimit(item) : null;
    // Total menu ini setelah diganti (lintas kombinasi opsi), tanpa baris lama.
    const after = qtyOfItem(id) - (parseCartKey(oldKey).id === id ? cart[oldKey] || 0 : 0) + qty;
    if (limit != null && after > limit) {
      toast.error(limit === 0 ? `Stok "${item!.name}" habis` : `Stok "${item!.name}" tinggal ${qtyLabel(item!)}`);
      return;
    }
    discardPending();
    setCart((c) => {
      const next = { ...c };
      delete next[oldKey];
      next[key] = (key === oldKey ? 0 : next[key] || 0) + qty;
      return next;
    });
    setOptionTarget(null);
  };
  // Menu ber-opsi → buka pemilih dulu; selainnya langsung masuk keranjang.
  const [optionTarget, setOptionTarget] = useState<OptionPickerTarget | null>(null);
  const add = (id: string) => {
    const item = catalogById[id];
    const variants = sellableVariants(item?.variants);
    if (item && (item.optionGroups?.length || variants.length)) {
      if (!variants.length && !canAddMore(id)) return;
      setOptionTarget(pickerTarget(item));
      return;
    }
    if (!canAddMore(id)) return;
    discardPending();
    setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  };
  const addWithOptions = (id: string, choiceIds: string[], qty: number) => {
    const key = cartKey(id, choiceIds); // id = varian terpilih (bila ada)
    if (!canAddMore(key, qty)) return;
    discardPending();
    setCart((c) => ({ ...c, [key]: (c[key] || 0) + qty }));
    setOptionTarget(null);
  };
  const decKey = (id: string) => {
    discardPending();
    setCart((c) => {
      const next = { ...c };
      if ((next[id] || 0) <= 1) delete next[id];
      else next[id] -= 1;
      return next;
    });
  };
  const addKey = (id: string) => {
    if (!canAddMore(id)) return;
    discardPending();
    setCart((c) => ({ ...c, [id]: (c[id] || 0) + 1 }));
  };
  // Set kuantitas absolut (dari dialog input qty) - 0 menghapus baris.
  const setKey = (id: string, qty: number) => {
    const item = catalogById[parseCartKey(id).id];
    const limit = item ? stockLimit(item) : null;
    // Batas stok dihitung lintas kombinasi opsi menu yg sama.
    const others = item ? qtyOfItem(item.id) - (cart[id] || 0) : 0;
    if (limit != null && qty + others > limit) {
      toast.error(`Stok "${item!.name}" tinggal ${qtyLabel(item!)}`);
      qty = Math.max(0, limit - others);
    }
    discardPending();
    setCart((c) => {
      const next = { ...c };
      if (qty <= 0) delete next[id];
      else next[id] = Math.min(qty, 9999);
      return next;
    });
  };
  const clearCart = () => {
    discardPending();
    resetOrderState();
    setCart({});
  };

  // Lampirkan / ganti / lepas pelanggan - ikut buang pending order karena order
  // dibuat dgn pelanggan saat _ensureOrder (ganti pelanggan = order baru).
  const attachCustomer = (c: CartCustomer) => {
    discardPending();
    setCustomer(c);
    setCustomerOpen(false);
  };
  const clearCustomer = () => {
    discardPending();
    setCustomer(null);
    // Reward & poin butuh pelanggan - lepas bila pelanggan dicabut.
    setRewardApplied(false);
    setRewardDiscount(0);
    setPointsApplied(false);
    setPointsUsed(0);
    setPointsDiscount(0);
    setPointsRequested(0);
  };

  // Pilih / lepas meja - order belum dibuat, cukup simpan pilihan.
  const pickTable = (t: { id: string; label: string } | null) => {
    discardPending();
    setTable(t);
    setTableOpen(false);
  };

  // Buka picker promo. Tak ada lagi pra-buat order (dulu meninggalkan pesanan
  // batal "hantu" di Riwayat) - promo dicek lewat pricing-preview.
  const openPromo = () => setPromoOpen(true);

  // Terapkan kode promo pada keranjang. Tanpa order: dicek lewat pricing-preview
  // lalu dipasang saat order dibuat. Order pending sudah ada (retry bayar) →
  // pasang langsung di order itu. Mirror PosController.applyCartPromo mobile.
  const applyPromo = async (code: string) => {
    code = code.trim();
    if (!code || cartLines.length === 0) return;
    setPromoBusy(true);
    try {
      const id = discountOnOrder.current ? pendingOrderId.current : null;
      if (id) {
        const res = await api.post(`/sales-orders/${id}/apply-promo`, { code });
        const o = res.data || {};
        setPromoRaw(String(o.promo_code || code));
        setPromoCode(String(o.promo_name || o.promo_code || code));
        setPromoDiscount(Number(o.discount_amount || 0));
        setServerTotal(Number(o.grand_total || 0) || null);
      } else {
        const res = await api.post("/sales-orders/pricing-preview", previewBody({ promo_code: code }));
        const pv = parseCartPreview(res.data, total);
        if (pv.promoError) throw new Error(pv.promoError);
        setPromoRaw(pv.promoCode || code);
        setPromoCode(pv.promoName || pv.promoCode || code);
        setPromoDiscount(pv.promoDiscount);
        setPreview(pv);
      }
      // Promo XOR reward/poin.
      setRewardApplied(false);
      setRewardDiscount(0);
      setPointsApplied(false);
      setPointsUsed(0);
      setPointsDiscount(0);
      setPointsRequested(0);
      setPromoOpen(false);
      toast.success("Promo diterapkan");
    } catch (error) {
      toast.error((error as { response?: { data?: { error?: string } } })?.response?.data?.error || (error as Error)?.message || "Kode promo tidak valid");
    } finally {
      setPromoBusy(false);
    }
  };

  const removePromo = async () => {
    const id = discountOnOrder.current ? pendingOrderId.current : null;
    setPromoRaw(null);
    setPromoCode(null);
    setPromoDiscount(0);
    if (!id) return; // via preview: total dihitung ulang otomatis
    setPromoBusy(true);
    try {
      const res = await api.delete(`/sales-orders/${id}/promo`);
      setServerTotal(Number(res.data?.grand_total || 0) || null);
    } catch {
      setServerTotal(null);
    } finally {
      setPromoBusy(false);
    }
  };

  // Ambil info loyalti pelanggan terpilih (type-aware). No-op bila tak ada
  // pelanggan / program loyalti tak aktif (semua false).
  useEffect(() => {
    if (!customer?.id) {
      setLoyalty(null);
      return;
    }
    let active = true;
    api
      .get(`/admin/loyalty/points`, { params: { customer_id: customer.id } })
      .then((res) => {
        if (active) setLoyalty(res.data || null);
      })
      .catch(() => {
        if (active) setLoyalty(null);
      });
    return () => {
      active = false;
    };
  }, [customer?.id]);

  // Tukar poin → diskon (program poin). Satu ketuk pakai saldo; server membatasi
  // ke subtotal & minimal. Poin XOR promo/reward. Dicek lewat preview, ditukar
  // saat order dibuat. Mirror PosController.applyCartPoints mobile.
  const applyPoints = async () => {
    if (cartLines.length === 0) return;
    if (!customer) {
      toast.info("Pilih pelanggan dulu untuk menukar poin");
      return;
    }
    const points = Math.floor(loyalty?.balance || 0);
    if (points <= 0) return;
    setPromoBusy(true);
    try {
      const id = discountOnOrder.current ? pendingOrderId.current : null;
      if (id) {
        const res = await api.post(`/sales-orders/${id}/apply-points`, { points });
        const o = res.data || {};
        setPointsUsed(Number(o.loyalty_points_used || 0));
        setPointsDiscount(Number(o.discount_amount || 0));
        setServerTotal(Number(o.grand_total || 0) || null);
      } else {
        const res = await api.post("/sales-orders/pricing-preview", previewBody({ points }));
        const pv = parseCartPreview(res.data, total);
        if (pv.pointsError) throw new Error(pv.pointsError);
        setPointsUsed(pv.pointsUsed);
        setPointsDiscount(pv.pointsDiscount);
        setPreview(pv);
      }
      setPointsApplied(true);
      setPointsRequested(points);
      setPromoRaw(null);
      setPromoCode(null);
      setPromoDiscount(0);
      setRewardApplied(false);
      setRewardDiscount(0);
      toast.success("Poin ditukar");
    } catch (error) {
      toast.error((error as { response?: { data?: { error?: string } } })?.response?.data?.error || (error as Error)?.message || "Gagal menukar poin");
    } finally {
      setPromoBusy(false);
    }
  };

  const removePoints = async () => {
    const id = discountOnOrder.current ? pendingOrderId.current : null;
    setPointsApplied(false);
    setPointsUsed(0);
    setPointsDiscount(0);
    setPointsRequested(0);
    if (!id) return;
    setPromoBusy(true);
    try {
      const res = await api.delete(`/sales-orders/${id}/points`);
      setServerTotal(Number(res.data?.grand_total || 0) || null);
    } catch {
      setServerTotal(null);
    } finally {
      setPromoBusy(false);
    }
  };

  // Tebus hadiah stempel (butuh pelanggan). Dicek lewat preview, dipasang saat
  // order dibuat. Mirror applyCartReward mobile.
  const applyReward = async () => {
    if (cartLines.length === 0) return;
    if (!customer) {
      toast.info("Pilih pelanggan dulu untuk memakai reward");
      return;
    }
    setPromoBusy(true);
    try {
      const id = discountOnOrder.current ? pendingOrderId.current : null;
      if (id) {
        const res = await api.post(`/sales-orders/${id}/apply-reward`, {});
        const o = res.data || {};
        setRewardDiscount(Number(o.discount_amount || 0));
        setServerTotal(Number(o.grand_total || 0) || null);
      } else {
        const res = await api.post("/sales-orders/pricing-preview", previewBody({ use_reward: true }));
        const pv = parseCartPreview(res.data, total);
        if (pv.rewardError) throw new Error(pv.rewardError);
        setRewardDiscount(pv.rewardDiscount);
        setPreview(pv);
      }
      // Reward mengalahkan promo & poin.
      setRewardApplied(true);
      setPromoRaw(null);
      setPromoCode(null);
      setPromoDiscount(0);
      setPointsApplied(false);
      setPointsUsed(0);
      setPointsDiscount(0);
      setPointsRequested(0);
      toast.success("Hadiah ditebus");
    } catch (error) {
      toast.error((error as { response?: { data?: { error?: string } } })?.response?.data?.error || (error as Error)?.message || "Reward tidak tersedia untuk pelanggan ini");
    } finally {
      setPromoBusy(false);
    }
  };

  const removeReward = async () => {
    const id = discountOnOrder.current ? pendingOrderId.current : null;
    setRewardApplied(false);
    setRewardDiscount(0);
    if (!id) return;
    setPromoBusy(true);
    try {
      const res = await api.delete(`/sales-orders/${id}/reward`);
      setServerTotal(Number(res.data?.grand_total || 0) || null);
    } catch {
      setServerTotal(null);
    } finally {
      setPromoBusy(false);
    }
  };

  // Reset keranjang + pelanggan + sheet setelah checkout tuntas.
  const afterCheckout = () => {
    setCustomer(null);
    setTable(null);
    resetOrderState();
    setCart({});
    setSheetOpen(false);
    setPaySheetOpen(false);
  };

  // Eksekusi pembayaran dari sheet. cashReceived hanya untuk tampilan kembalian
  // (tak dikirim - settle-cash tak butuh). Mirror PosController.pay* mobile.
  const [autoQris, setAutoQris] = useState<{ orderId: string; amount: number; qris: DynamicQris; keepOpen?: boolean } | null>(null);

  const pay = async (opts: { methodCode: string; isCash: boolean; note: string; proofUrl: string; keepOpen: boolean; cashReceived: number }) => {
    if (cartLines.length === 0) return;
    setSaving(true);
    try {
      // Pakai ulang pending order (promo/reward sudah menempel di sana) atau buat baru.
      const orderId = await ensureOrder();
      if (opts.methodCode === AUTO_QRIS_CODE) {
        const res = await api.post(`/sales-orders/${orderId}/payment-checkout`, {
          method: AUTO_QRIS_CODE,
          close_on_paid: !opts.keepOpen,
        });
        const d = res.data || {};
        if (!d.qr_string) throw new Error("QR tidak tersedia");
        setPaySheetOpen(false);
        setAutoQris({
          keepOpen: opts.keepOpen,
          orderId,
          amount: Number(d.amount) || effectiveTotal,
          qris: { qr_string: d.qr_string, qr_url: d.qr_url, expiry_time: d.expiry_time, order_id: d.order_id, pay_amount: d.pay_amount, unique_code: d.unique_code },
        });
        return;
      }
      if (opts.isCash) {
        await api.post(`/sales-orders/${orderId}/settle-cash`, {
          payment_method: opts.methodCode,
          ...(opts.keepOpen ? { keep_open: true } : {}),
        });
        toast.success(opts.keepOpen ? "Pembayaran dicatat, bon tetap buka" : `Lunas: ${formatIDR(effectiveTotal)}`);
        void cash.reload();
      } else {
        await api.post(`/sales-orders/${orderId}/manual-payment`, {
          method: opts.methodCode,
          ...(opts.note.trim() ? { note: opts.note.trim() } : {}),
          ...(opts.proofUrl ? { proof_url: opts.proofUrl } : {}),
          ...(opts.keepOpen ? { keep_open: true } : {}),
        });
        toast.success("Pembayaran dicatat", { description: "Menunggu verifikasi bila diperlukan." });
      }
      if (!opts.keepOpen) finishSale(orderId, opts.methodCode, opts.isCash, opts.cashReceived, opts.isCash ? "Lunas" : "Menunggu verifikasi");
      afterCheckout();
    } catch (error) {
      const msg =
        (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        (error as Error)?.message;
      toast.error(msg || "Gagal memproses order");
    } finally {
      setSaving(false);
    }
  };

  // Snapshot nota (sebelum keranjang dikosongkan) → layar sukses + opsi kirim
  // via WA + auto-print. Dipakai tunai/manual & QRIS otomatis.
  const finishSale = (orderId: string, methodCode: string, isCash: boolean, cashReceived: number, paymentStatus: string) => {
    const opts = { methodCode, isCash, cashReceived };
    // Stok item terlacak terpotong → katalog (item habis otomatis tersembunyi) disegarkan.
    load(true);
    {
        // Label ringkas utk struk (cash → "Tunai"), sama dgn mobile.
        const methodLabel =
          opts.methodCode === AUTO_QRIS_CODE
            ? "QRIS"
            : getKasirMethodLabel(opts.methodCode, methods.find((m) => m.code === opts.methodCode)?.label ?? "");
        const saleBooking: ReceiptBooking = {
          id: orderId,
          receipt_kind: "pos",
          order_number: pendingOrderNumber.current || undefined,
          cashier_name: sessionUser?.name || "",
          created_at: new Date().toISOString(),
          cash_received: opts.isCash && opts.cashReceived > 0 ? opts.cashReceived : null,
          grand_total: effectiveTotal,
          paid_amount: effectiveTotal,
          balance_due: 0,
          payment_status: paymentStatus,
          payment_method: methodLabel,
          items_subtotal: total,
          discount_amount: promoDiscount,
          discount_label: promoCode ? `Promo ${promoCode}` : "Diskon",
          rule_adjust: effectiveTotal - total + promoDiscount,
          rule_label: preview?.rules[0]?.name || "Aturan harga",
          orders: cartLines.map((l) => ({
            item_name: l.item.name,
            options: l.receiptOptions,
            quantity: l.qty,
            subtotal: l.lineTotal,
            price_at_purchase: l.unitPrice,
          })),
        };
        setSuccessCash(opts.isCash && opts.cashReceived > 0 ? opts.cashReceived : null);
        setLastSale(saleBooking);
        // Auto-print saat lunas bila diaktifkan di setelan nota (best-effort,
        // senyap - kegagalan printer tak mengganggu alur checkout).
        if (receiptSettingsRef.current?.printer_auto_print) {
          void printReceiptBluetooth(receiptSettingsRef.current, saleBooking).catch(() => {});
        }
    }
  };

  // QRIS otomatis lunas (webhook) → tutup bon, nota, kosongkan keranjang.
  const onAutoQrisPaid = async () => {
    const cur = autoQris;
    if (!cur) return;
    // Bon tetap buka (paritas mobile finishAutoQris keepOpen): lunas tapi
    // dibiarkan terbuka sampai ditandai "Sudah diantar".
    if (!cur.keepOpen) await api.post(`/sales-orders/${cur.orderId}/close`).catch(() => {});
    finishSale(cur.orderId, AUTO_QRIS_CODE, false, 0, "Lunas");
    setAutoQris(null);
    afterCheckout();
  };

  // Cetak struk transaksi terakhir ke printer Bluetooth (layar sukses). Web
  // Bluetooth: Chrome/Edge desktop & Android Chrome; iOS tak didukung.
  const printLastSale = async () => {
    if (!lastSale) return;
    setPrintingReceipt(true);
    try {
      const { data } = await api.get("/admin/receipt-settings");
      await printReceiptBluetooth(data || {}, lastSale);
      toast.success("Struk terkirim ke printer");
    } catch (e) {
      toast.error((e as Error).message || "Gagal mencetak struk");
    } finally {
      setPrintingReceipt(false);
    }
  };

  /** Simpan cart sebagai bon terbuka (belum dibayar) - mirror `_openBon` mobile. */
  const openBon = async () => {
    if (cartLines.length === 0) return;
    setSaving(true);
    try {
      const openedId = await ensureOrder();
      // Auto-cetak nota open bill ("Belum dibayar") bila diaktifkan - paritas mobile.
      if (receiptSettingsRef.current?.printer_auto_print) {
        const bill: ReceiptBooking = {
          id: openedId,
          receipt_kind: "pos",
          order_number: pendingOrderNumber.current || undefined,
          cashier_name: sessionUser?.name || "",
          created_at: new Date().toISOString(),
          grand_total: effectiveTotal,
          paid_amount: 0,
          balance_due: effectiveTotal,
          payment_status: "Belum dibayar",
          items_subtotal: total,
          discount_amount: promoDiscount,
          discount_label: promoCode ? `Promo ${promoCode}` : "Diskon",
          rule_adjust: effectiveTotal - total + promoDiscount,
          rule_label: preview?.rules[0]?.name || "Aturan harga",
          orders: cartLines.map((l) => ({
            item_name: l.item.name,
            options: l.receiptOptions,
            quantity: l.qty,
            subtotal: l.lineTotal,
            price_at_purchase: l.unitPrice,
          })),
        };
        void printReceiptBluetooth(receiptSettingsRef.current, bill).catch(() => {});
      }
      toast.success("Pesanan dibuka", { description: "Tersimpan di Pesanan terbuka." });
      // Order dibiarkan terbuka di server - jangan cancel, cukup lepas referensi lokal.
      afterCheckout();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membuka pesanan");
    } finally {
      setSaving(false);
    }
  };

  // Guard: Kasir A (walk-in/customer) harus aktif - mirror auth_controller
  // mobile `kasirEnabled` (pos_only selalu aktif; booking_pos ikut toggle
  // "Walk-in / customer" di Mode Aplikasi).
  if (opsLocked) return <OperationsLockedWall />;
  if (!kasirEnabled) {
    return (
      <main className="mx-auto flex min-h-[70vh] max-w-md flex-col items-center justify-center px-4 text-center">
        <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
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
      {/* Bar aksi slim - hanya muncul bila ada kontrol kas (sesi kas aktif /
          banner stale). Tombol "Pesanan" dihapus: sudah ada di nav samping. */}
      <div
        ref={headerRef}
        className={cn(
          "sticky top-0 z-20",
          showActionBar &&
            "border-b border-slate-200 bg-white/95 backdrop-blur dark:border-white/10 dark:bg-[#0b0b12]/95",
        )}
      >
        {showActionBar ? (
          <>
            <CashStaleBanner cash={cash} />
            {cash.sessionEnabled ? (
              <div className="flex items-center gap-2 px-3 py-2 md:px-5">
                <CashSessionButton cash={cash} />
              </div>
            ) : null}
          </>
        ) : null}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-[1fr_360px]">
        {/* Catalog */}
        <div className="min-w-0 px-3 pb-28 pt-3 md:px-5 md:pb-6 lg:pt-3.5">
          {/* Sub-header katalog (search + chip) - auto-hide saat scroll di
              mobile/tablet (paritas app), selalu tampil di desktop. */}
          <div
            className={cn(
              "sticky z-10 -mx-3 bg-white/95 px-3 pt-3 backdrop-blur transition-transform duration-200 dark:bg-[#0b0b12]/95 md:mx-0 md:px-0 lg:static lg:!translate-y-0 lg:bg-transparent lg:pt-0 lg:backdrop-blur-none lg:dark:bg-transparent",
              headerHidden && "max-lg:-translate-y-full",
            )}
            style={{ top: headerHeight }}
          >
            <div className="relative mb-3">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder={labels.searchHint}
                className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
              />
            </div>
            {categories.length > 2 ? (
            <div className="-mx-3 mb-3 flex gap-1.5 overflow-x-auto px-3 pb-1 [scrollbar-width:none] md:mx-0 md:flex-wrap md:px-0">
              {categories.map((c) => (
                <button
                  key={c}
                  type="button"
                  onClick={() => setCategory(c)}
                  className={cn(
                    "shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                    category === c
                      ? "border-blue-500 bg-blue-500 text-white"
                      : "border-slate-200 text-slate-500 dark:border-white/10 dark:text-slate-300",
                  )}
                >
                  {c}
                </button>
              ))}
            </div>
            ) : null}
          </div>

          {loading ? (
            <div className="py-16 text-center text-sm text-slate-400">Memuat katalog…</div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 p-10 text-center text-sm text-slate-400 dark:border-white/10">
              {menuItems.length === 0 ? (
                <div className="flex flex-col items-center py-6">
                  <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-300">
                    <ShoppingBag className="h-7 w-7" />
                  </span>
                  <div className="mt-4 text-base font-bold text-slate-900 dark:text-white">{labels.emptyTitle}</div>
                  <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                    Tambahkan {labels.noun} dulu supaya bisa mulai transaksi di kasir.
                  </p>
                  <Link
                    href="/admin/fnb"
                    className="mt-5 inline-flex items-center gap-1.5 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-blue-500"
                  >
                    <Plus className="h-4 w-4" /> Tambah {labels.noun}
                  </Link>
                </div>
              ) : (
                "Tidak ditemukan."
              )}
            </div>
          ) : (
            <div className={catalogGridClass}>
              {filtered.map((m) => {
                const qty = qtyOfCard(m.id);
                const hasOptions = Boolean(m.optionGroups?.length || sellableVariants(m.variants).length);
                const st = stockStatus(m);
                return (
                  <CatalogCard
                    key={m.id}
                    name={m.name}
                    priceLabel={m.variants?.length ? priceRangeLabel(m.price, m.variants) : formatIDR(m.price)}
                    imageUrl={m.imageUrl}
                    stock={st}
                    stockLabel={st === "untracked" ? "" : qtyLabel(m)}
                    qty={qty}
                    hasOptions={hasOptions}
                    onAdd={() => add(m.id)}
                    onDec={() => decKey(m.id)}
                    onEditQty={() => setQtyEdit({ id: m.id, name: m.name, qty })}
                  />
                );
              })}
            </div>
          )}
        </div>

        {/* Desktop cart */}
        <aside className="hidden border-l border-slate-200 dark:border-white/10 md:block">
          <div
            className="sticky flex flex-col overflow-hidden"
            style={{ top: headerHeight, height: `calc(100dvh - ${headerHeight + pageOffset}px)` }}
          >
            <CartBody
              cartLines={cartLines}
              onEditLine={editLine}
              total={effectiveTotal}
              baseTotal={total}
              ruleActive={hasRuleEffect}
              ruleLabel={preview?.rules[0]?.name || "Aturan harga"}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onEditQty={(id, name, qty) => setQtyEdit({ id, name, qty })}
              onClear={clearCart}
              onPay={() => setPaySheetOpen(true)}
              onOpenBon={openBon}
              customer={customer}
              onOpenCustomer={() => setCustomerOpen(true)}
              onClearCustomer={clearCustomer}
              tableLabel={tables.length ? (table ? formatTableLabel(table.label) || "Meja" : "") : null}
              onOpenTable={() => setTableOpen(true)}
              onClearTable={() => pickTable(null)}
              promoCode={promoCode}
              promoDiscount={promoDiscount}
              rewardApplied={rewardApplied}
              rewardDiscount={rewardDiscount}
              promoBusy={promoBusy}
              onOpenPromo={openPromo}
              onRemovePromo={removePromo}
              onApplyReward={applyReward}
              onRemoveReward={removeReward}
              loyalty={loyalty}
              pointsApplied={pointsApplied}
              pointsUsed={pointsUsed}
              pointsDiscount={pointsDiscount}
              onApplyPoints={applyPoints}
              onRemovePoints={removePoints}
              book={labels.book}
            />
          </div>
        </aside>
      </div>

      {/* Mobile cart bar */}
      {count > 0 ? (
        <button
          type="button"
          onClick={() => setSheetOpen(true)}
          className="fixed inset-x-3 bottom-3 z-30 flex items-center justify-between gap-3 rounded-2xl bg-blue-500 px-4 py-3.5 text-white shadow-lg shadow-blue-500/25 md:hidden"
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
                <ShoppingBag className="h-4 w-4 text-blue-500" />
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
              onEditLine={editLine}
              total={effectiveTotal}
              baseTotal={total}
              ruleActive={hasRuleEffect}
              ruleLabel={preview?.rules[0]?.name || "Aturan harga"}
              count={count}
              saving={saving}
              onAdd={addKey}
              onDec={decKey}
              onEditQty={(id, name, qty) => setQtyEdit({ id, name, qty })}
              onClear={clearCart}
              onPay={() => setPaySheetOpen(true)}
              onOpenBon={openBon}
              customer={customer}
              onOpenCustomer={() => setCustomerOpen(true)}
              onClearCustomer={clearCustomer}
              tableLabel={tables.length ? (table ? formatTableLabel(table.label) || "Meja" : "") : null}
              onOpenTable={() => setTableOpen(true)}
              onClearTable={() => pickTable(null)}
              promoCode={promoCode}
              promoDiscount={promoDiscount}
              rewardApplied={rewardApplied}
              rewardDiscount={rewardDiscount}
              promoBusy={promoBusy}
              onOpenPromo={openPromo}
              onRemovePromo={removePromo}
              onApplyReward={applyReward}
              onRemoveReward={removeReward}
              loyalty={loyalty}
              pointsApplied={pointsApplied}
              pointsUsed={pointsUsed}
              pointsDiscount={pointsDiscount}
              onApplyPoints={applyPoints}
              onRemovePoints={removePoints}
              book={labels.book}
              hideHeader
            />
          </div>
        </div>
      ) : null}

      {customerOpen ? (
        <CustomerPickerDialog onClose={() => setCustomerOpen(false)} onPick={attachCustomer} />
      ) : null}
      {promoOpen ? (
        <PromoDialog
          busy={promoBusy}
          subtotal={total}
          customerId={customer?.id ?? null}
          blockedReason={
            rewardApplied
              ? "Reward membership sedang dipakai, lepas reward dulu untuk memakai promo."
              : pointsApplied
                ? "Tukar poin sedang dipakai, lepas poin dulu untuk memakai promo."
                : null
          }
          onClose={() => setPromoOpen(false)}
          onApply={applyPromo}
        />
      ) : null}
      {autoQris ? (
        <div className="fixed inset-0 z-[60] flex items-end justify-center md:items-center" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" />
          <div className="relative max-h-[94vh] w-full overflow-y-auto rounded-t-3xl bg-white p-5 dark:bg-[#0f0f17] md:max-w-md md:rounded-3xl">
            <div className="mb-3 text-base font-bold text-slate-900 dark:text-white">QRIS otomatis</div>
            <DynamicQrisView
              kasirMode
              qris={autoQris.qris}
              amount={autoQris.amount}
              detailEndpoint={`/sales-orders/${autoQris.orderId}`}
              fullPayment
              claimOrderId={autoQris.orderId}
              onPaid={() => void onAutoQrisPaid()}
              onRegenerate={async () => {
                const res = await api.post(`/sales-orders/${autoQris.orderId}/payment-checkout`, {
                  method: AUTO_QRIS_CODE,
                  close_on_paid: !autoQris.keepOpen,
                });
                const d = res.data || {};
                setAutoQris((cur) =>
                  cur ? { ...cur, qris: { qr_string: d.qr_string, qr_url: d.qr_url, expiry_time: d.expiry_time, order_id: d.order_id, pay_amount: d.pay_amount, unique_code: d.unique_code } } : cur,
                );
              }}
              onCancel={() => {
                // Bon tetap tersimpan (pending order) - kasir bisa pilih metode lain.
                setAutoQris(null);
                setPaySheetOpen(true);
              }}
            />
          </div>
        </div>
      ) : null}
      {tableOpen ? (
        <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true">
          <div className="absolute inset-0 bg-slate-900/40" onClick={() => setTableOpen(false)} />
          <div className="relative w-full max-w-md rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] sm:rounded-3xl dark:bg-[#0f0f17]">
            <div className="text-base font-bold text-slate-900 dark:text-white">Pilih meja</div>
            <div className="mt-0.5 text-xs text-slate-500">Lampirkan ke pesanan, opsional</div>
            <div className="mt-4 grid max-h-[50vh] grid-cols-[repeat(auto-fill,minmax(96px,1fr))] gap-2.5 overflow-y-auto p-0.5">
              {tables.map((t) => {
                const selected = table?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => pickTable(t)}
                    className={cn(
                      "flex h-14 items-center justify-center rounded-xl border px-2 text-sm font-bold",
                      selected
                        ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                        : "border-slate-200 text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5",
                    )}
                  >
                    <span className="truncate">{t.label ? formatTableLabel(t.label) : "-"}</span>
                  </button>
                );
              })}
            </div>
            {table ? (
              <button
                type="button"
                onClick={() => pickTable(null)}
                className="mt-4 flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-bold text-red-600 dark:border-white/10"
              >
                <X className="h-4 w-4" /> Lepas meja
              </button>
            ) : null}
          </div>
        </div>
      ) : null}
      {paySheetOpen ? (
        <PaymentSheet
          defaultKeepOpen={Boolean(table)}
          total={effectiveTotal}
          methods={methods}
          saving={saving}
          onClose={() => setPaySheetOpen(false)}
          onConfirm={pay}
        />
      ) : null}
      <OptionPickerDialog
        target={optionTarget}
        onClose={() => setOptionTarget(null)}
        onConfirm={(choiceIds, qty, variantId) => {
          if (!optionTarget) return;
          const id = variantId || optionTarget.id;
          if (optionTarget.edit) replaceLine(optionTarget.edit.key, id, choiceIds, qty);
          else addWithOptions(id, choiceIds, qty);
        }}
      />
      <QtyInputDialog
        open={qtyEdit !== null}
        name={qtyEdit?.name ?? ""}
        current={qtyEdit?.qty ?? 0}
        onClose={() => setQtyEdit(null)}
        onSubmit={(n) => {
          if (qtyEdit) setKey(qtyEdit.id, n);
          setQtyEdit(null);
        }}
      />
      {lastSale ? (
        <Dialog open onOpenChange={(o) => !o && setLastSale(null)}>
          {/* Paritas BkSuccess mobile: ring biru + centang tergambar, judul,
              no. order, angka hero (total / kembalian), rincian, Selesai
              utama + Cetak struk sekunder. */}
          <DialogContent className="sm:max-w-sm">
            <div className="relative mx-auto flex h-28 w-28 items-center justify-center">
              <span className="absolute inset-0 rounded-full bg-blue-600/10 animate-in zoom-in-50 duration-300 dark:bg-blue-400/10" />
              <span className="absolute inset-[14px] rounded-full bg-blue-600/15 animate-in zoom-in-50 duration-300 dark:bg-blue-400/15" />
              <span className="relative flex h-16 w-16 items-center justify-center rounded-full bg-blue-600 shadow-lg shadow-blue-600/30 animate-in zoom-in-0 duration-500 dark:bg-blue-500">
                <svg viewBox="0 0 24 24" className="h-9 w-9 text-white" fill="none" stroke="currentColor" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M5 12.5l4.5 4.5L19 7.5" pathLength={1} className="bk-check-draw" />
                </svg>
              </span>
            </div>
            <style>{`.bk-check-draw{stroke-dasharray:1;stroke-dashoffset:1;animation:bk-check .45s .15s ease-out forwards}@keyframes bk-check{to{stroke-dashoffset:0}}`}</style>
            <div className="text-center animate-in fade-in slide-in-from-bottom-2 duration-500 fill-mode-both [animation-delay:250ms]">
              <DialogTitle className="text-lg font-black tracking-tight text-slate-950 dark:text-white">
                {lastSale.payment_status === "Lunas" ? "Pembayaran diterima" : "Pembayaran dicatat"}
              </DialogTitle>
              {lastSale.order_number ? (
                <p className="mt-0.5 text-sm text-slate-500">Order {lastSale.order_number}</p>
              ) : null}
              <p className="mt-4 text-xs font-semibold uppercase tracking-wider text-slate-500">
                {successCash != null ? "Kembalian" : "Total dibayar"}
              </p>
              <p className="text-3xl font-black tabular-nums text-blue-600 dark:text-blue-400">
                {formatIDR(
                  successCash != null
                    ? Math.max(successCash - (lastSale.grand_total ?? 0), 0)
                    : (lastSale.grand_total ?? 0),
                )}
              </p>
            </div>

            {/* Rincian: total + (tunai → uang diterima & kembalian) - mirror mobile. */}
            <div className="rounded-xl border border-slate-200 dark:border-white/10">
              <div className="flex items-center justify-between px-4 py-2.5 text-sm">
                <span className="text-slate-500">Total belanja</span>
                <span className="font-semibold text-slate-900 dark:text-white">{formatIDR(lastSale.grand_total ?? 0)}</span>
              </div>
              {successCash != null ? (
                <>
                  <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-sm dark:border-white/10">
                    <span className="text-slate-500">Tunai diterima</span>
                    <span className="font-semibold text-slate-900 dark:text-white">{formatIDR(successCash)}</span>
                  </div>
                  <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 dark:border-white/10">
                    <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">Kembalian</span>
                    <span className="text-base font-black text-slate-900 dark:text-white">
                      {formatIDR(Math.max(successCash - (lastSale.grand_total ?? 0), 0))}
                    </span>
                  </div>
                </>
              ) : null}
            </div>

            {/* Urutan = mobile: Selesai (utama) lalu Cetak struk (opsional). */}
            <Button type="button" className="w-full" onClick={() => setLastSale(null)}>
              Selesai
            </Button>
            <Button type="button" variant="outline" className="w-full" onClick={printLastSale} disabled={printingReceipt}>
              {printingReceipt ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
              Cetak struk
            </Button>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

/** Dialog pilih/tambah pelanggan - mirror `_PosCustomerSheet` mobile. Daftar
 *  tersimpan (cari nama/HP) + form pelanggan baru (nama + HP wajib). */
function CustomerPickerDialog({
  onClose,
  onPick,
}: {
  onClose: () => void;
  onPick: (c: CartCustomer) => void;
}) {
  const [all, setAll] = useState<CustomerRow[] | null>(null);
  const [q, setQ] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");

  // Cari di server (30 teratas) - tak memuat semua pelanggan.
  useEffect(() => {
    const term = q.trim();
    const t = window.setTimeout(() => {
      api
        .get("/customers", { params: { limit: 30, q: term, sort: "frequent" } })
        .then((res) => {
          const rows: Record<string, unknown>[] = Array.isArray(res.data?.items) ? res.data.items : [];
          setAll(
            rows.map((r) => ({
              id: String(r.id || ""),
              name: String(r.name || ""),
              phone: String(r.phone || ""),
            })),
          );
        })
        .catch(() => setAll([]));
    }, term ? 250 : 0);
    return () => window.clearTimeout(t);
  }, [q]);

  const items = all || [];

  const useNew = () => {
    if (!phone.trim()) {
      toast.info("Nomor HP wajib", { description: "Isi nomor HP pelanggan baru." });
      return;
    }
    onPick({ name: name.trim(), phone: phone.trim() });
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full flex-col rounded-t-3xl bg-white dark:bg-[#0f0f17] md:max-w-md md:rounded-3xl">
        <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <div>
            <div className="text-sm font-bold text-slate-900 dark:text-white">Pelanggan</div>
            <div className="text-xs text-slate-400">Lampirkan ke pesanan, opsional</div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="border-b border-slate-100 px-4 py-3 dark:border-white/10">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Cari nama atau No. HP"
              className="h-10 w-full rounded-xl border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">
          {all === null ? (
            <div className="py-10 text-center text-sm text-slate-400">Memuat…</div>
          ) : items.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-slate-400">
              {q.trim() ? "Tak ada pelanggan cocok." : "Belum ada pelanggan tersimpan."}
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-white/5">
              {items.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onPick({ id: c.id, name: c.name, phone: c.phone })}
                  className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5"
                >
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-xs font-bold text-blue-600 dark:text-blue-300">
                    {initialsOf(c.name || c.phone)}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {c.name || c.phone}
                    </span>
                    {c.name && c.phone ? (
                      <span className="block text-xs text-slate-400">{c.phone}</span>
                    ) : null}
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="border-t border-slate-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
          {newOpen ? (
            <div className="space-y-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Nama (opsional)"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
              />
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value.replace(/[^0-9+]/g, ""))}
                inputMode="tel"
                placeholder="No. HP (wajib)"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
              />
              <button
                type="button"
                onClick={useNew}
                className="h-11 w-full rounded-xl bg-blue-500 text-sm font-bold text-white hover:bg-blue-600"
              >
                Pakai pelanggan ini
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => setNewOpen(true)}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
            >
              <UserPlus className="h-4 w-4" /> Pelanggan baru
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

/** Dialog pilih promo - mirror `_PosPromoSheet` mobile. Validasi di server
 *  saat "Terapkan". */
// Pilih promo tanpa ketik kode (daftar + input manual jadi opsi terakhir) -
// isi daftar memakai PromoPicker bersama. Validasi final di server saat dipasang.
function PromoDialog({
  busy,
  subtotal,
  customerId,
  blockedReason,
  onClose,
  onApply,
}: {
  busy: boolean;
  subtotal: number;
  customerId: string | null;
  blockedReason: string | null;
  onClose: () => void;
  onApply: (code: string) => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center md:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative flex max-h-[85vh] w-full flex-col rounded-t-3xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] dark:bg-[#0f0f17] md:max-w-sm md:rounded-3xl">
        <div className="mb-1 text-sm font-bold text-slate-900 dark:text-white">Pilih promo</div>
        <p className="mb-3 text-xs text-slate-400">Ketuk promo untuk memotong total order.</p>
        <div className="min-h-0 flex-1 overflow-y-auto">
          <PromoPicker
            subtotal={subtotal}
            customerId={customerId}
            busy={busy}
            blockedReason={blockedReason}
            onApply={onApply}
          />
        </div>
        <button
          type="button"
          onClick={onClose}
          className="mt-3 h-11 rounded-xl border border-slate-200 text-sm font-bold text-slate-700 dark:border-white/10 dark:text-slate-200"
        >
          Batal
        </button>
      </div>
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
  onEditQty,
  onEditLine,
  onClear,
  onPay,
  onOpenBon,
  customer,
  onOpenCustomer,
  onClearCustomer,
  tableLabel,
  onOpenTable,
  onClearTable,
  promoCode,
  promoDiscount,
  rewardApplied,
  rewardDiscount,
  promoBusy,
  onOpenPromo,
  onRemovePromo,
  onApplyReward,
  onRemoveReward,
  loyalty,
  pointsApplied,
  pointsUsed,
  pointsDiscount,
  onApplyPoints,
  onRemovePoints,
  hideHeader,
}: {
  cartLines: CartLine[];
  total: number;
  baseTotal: number;
  ruleActive: boolean;
  ruleLabel: string;
  count: number;
  saving: boolean;
  onAdd: (k: string) => void;
  onDec: (k: string) => void;
  onEditQty: (key: string, name: string, qty: number) => void;
  onEditLine: (l: CartLine) => void;
  onClear: () => void;
  onPay: () => void;
  onOpenBon: () => void;
  customer: CartCustomer | null;
  onOpenCustomer: () => void;
  onClearCustomer: () => void;
  /** null = tenant tak punya meja aktif (baris disembunyikan); "" = belum dipilih. */
  tableLabel: string | null;
  onOpenTable: () => void;
  onClearTable: () => void;
  promoCode: string | null;
  promoDiscount: number;
  rewardApplied: boolean;
  rewardDiscount: number;
  promoBusy: boolean;
  onOpenPromo: () => void;
  onRemovePromo: () => void;
  onApplyReward: () => void;
  onRemoveReward: () => void;
  loyalty: {
    available: boolean; balance: number; rp_per_point: number;
    reward_available?: boolean; reward_value?: number; reward_label?: string;
  } | null;
  pointsApplied: boolean;
  pointsUsed: number;
  pointsDiscount: number;
  onApplyPoints: () => void;
  onRemovePoints: () => void;
  book: string;
  hideHeader?: boolean;
}) {
  const empty = cartLines.length === 0;
  return (
    <>
      {!hideHeader ? (
        <div className="flex shrink-0 items-center gap-2 border-b border-slate-100 px-4 py-3.5 dark:border-white/10">
          <span className="text-sm font-bold">Keranjang{count > 0 ? ` · ${count}` : ""}</span>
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
            {cartLines.map((l) => {
              const sp = splitOptionLabels(l.receiptOptions);
              const editable = l.options.length > 0 || !!l.item.parentId;
              return (
                <div key={l.key} className="px-4 py-3">
                  {/* Tingkat 1: nama lebar penuh + total baris. */}
                  <div className="flex items-start gap-2">
                    <div className="min-w-0 flex-1 text-[13px] font-semibold text-slate-900 dark:text-white">
                      {l.item.name}
                    </div>
                    <span className="text-[13px] font-bold tabular-nums text-slate-700 dark:text-slate-200">
                      {formatIDR(l.lineTotal)}
                    </span>
                  </div>
                  {/* Tingkat 2: pilihan gratis (abu) & berbayar (+nominal). */}
                  {sp.free.length ? (
                    <div className="mt-0.5 text-[11px] text-slate-400">{sp.free.join(" · ")}</div>
                  ) : null}
                  {sp.paid.map((p) => (
                    <div key={p.name} className="mt-0.5 flex text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
                      <span className="flex-1">+ {p.name}</span>
                      <span>+{Math.round(p.delta * l.qty).toLocaleString("id-ID")}</span>
                    </div>
                  ))}
                  {/* Tingkat 3: Ubah (kiri) + stepper (kanan). */}
                  <div className="mt-1.5 flex items-center gap-1">
                    {editable ? (
                      <button
                        type="button"
                        onClick={() => onEditLine(l)}
                        className="inline-flex items-center gap-1 rounded-md px-1.5 py-1 text-[11px] font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        <Pencil className="h-3 w-3" />
                        Ubah
                      </button>
                    ) : null}
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDec(l.key)}
                        className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 text-slate-500 dark:border-white/10"
                        aria-label={l.qty > 1 ? "Kurangi" : "Hapus"}
                      >
                        {l.qty > 1 ? <Minus className="h-3.5 w-3.5" /> : <Trash2 className="h-3.5 w-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => onEditQty(l.key, l.item.name, l.qty)}
                        aria-label="Atur jumlah"
                        className="h-7 min-w-6 rounded-md px-1 text-center text-sm font-bold tabular-nums hover:bg-slate-100 dark:hover:bg-white/5"
                      >
                        {l.qty}
                      </button>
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
                </div>
              );
            })}
          </div>
        )}
      </div>
      <div className="shrink-0 border-t border-slate-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
        {!empty ? (
          <div className="mb-3 space-y-1.5">
            {/* Pelanggan (opsional) - ketuk untuk pilih/tambah. */}
            <button
              type="button"
              onClick={onOpenCustomer}
              className="flex w-full items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-sm dark:border-white/10"
            >
              {customer ? (
                <User className="h-4 w-4 shrink-0 text-blue-500" />
              ) : (
                <UserPlus className="h-4 w-4 shrink-0 text-slate-400" />
              )}
              <span className="min-w-0 flex-1 truncate font-semibold text-slate-700 dark:text-slate-200">
                {customer ? customer.name || customer.phone || "Pelanggan" : "Tambah pelanggan (opsional)"}
              </span>
              {customer ? (
                <span
                  role="button"
                  tabIndex={0}
                  onClick={(e) => {
                    e.stopPropagation();
                    onClearCustomer();
                  }}
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                  aria-label="Hapus pelanggan"
                >
                  <X className="h-3.5 w-3.5" />
                </span>
              ) : (
                <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
              )}
            </button>

            {/* Meja (opsional) - paritas baris meja kasir mobile. */}
            {tableLabel !== null ? (
              <button
                type="button"
                onClick={onOpenTable}
                className="flex w-full items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-sm dark:border-white/10"
              >
                <Armchair className={cn("h-4 w-4 shrink-0", tableLabel ? "text-blue-500" : "text-slate-400")} />
                <span className="min-w-0 flex-1 truncate font-semibold text-slate-700 dark:text-slate-200">
                  {tableLabel || "Tambah meja (opsional)"}
                </span>
                {tableLabel ? (
                  <span
                    role="button"
                    tabIndex={0}
                    onClick={(e) => {
                      e.stopPropagation();
                      onClearTable();
                    }}
                    className="flex h-6 w-6 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                    aria-label="Lepas meja"
                  >
                    <X className="h-3.5 w-3.5" />
                  </span>
                ) : (
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                )}
              </button>
            ) : null}

            {/* Promo (opsional). Reward XOR promo - sembunyikan saat reward aktif. */}
            {!rewardApplied ? (
              promoCode ? (
                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm dark:border-blue-500/30 dark:bg-blue-500/10">
                  <Tag className="h-4 w-4 shrink-0 text-blue-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-blue-700 dark:text-blue-300">
                    Promo {promoCode}
                  </span>
                  <button
                    type="button"
                    onClick={onRemovePromo}
                    disabled={promoBusy}
                    className="text-xs font-semibold text-rose-500 hover:text-rose-600 disabled:opacity-50"
                  >
                    Hapus
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={onOpenPromo}
                  disabled={promoBusy}
                  className="flex w-full items-center gap-2 rounded-xl border border-slate-200 px-3 py-2 text-left text-sm disabled:opacity-50 dark:border-white/10"
                >
                  <Tag className="h-4 w-4 shrink-0 text-slate-400" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-slate-700 dark:text-slate-200">
                    Pakai promo
                  </span>
                  <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
                </button>
              )
            ) : null}

            {/* Loyalti - TYPE-AWARE sesuai program tenant: poin → Tukar poin;
                stempel (kartu penuh) → Tebus hadiah; selain itu → tak ada. */}
            {customer && !promoCode ? (
              pointsApplied ? (
                <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm dark:border-emerald-500/30 dark:bg-emerald-500/10">
                  <Sparkles className="h-4 w-4 shrink-0 text-emerald-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-emerald-700 dark:text-emerald-300">
                    Tukar {pointsUsed} poin
                  </span>
                  <button type="button" onClick={onRemovePoints} disabled={promoBusy} className="text-xs font-semibold text-rose-500 hover:text-rose-600 disabled:opacity-50">
                    Lepas
                  </button>
                </div>
              ) : rewardApplied ? (
                <div className="flex items-center gap-2 rounded-xl border border-blue-200 bg-blue-50 px-3 py-2 text-sm dark:border-blue-500/30 dark:bg-blue-500/10">
                  <Gift className="h-4 w-4 shrink-0 text-blue-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold text-blue-700 dark:text-blue-300">
                    Hadiah stempel{loyalty?.reward_label ? ` · ${loyalty.reward_label}` : ""}
                  </span>
                  <button type="button" onClick={onRemoveReward} disabled={promoBusy} className="text-xs font-semibold text-rose-500 hover:text-rose-600 disabled:opacity-50">
                    Lepas
                  </button>
                </div>
              ) : loyalty?.available ? (
                <button type="button" onClick={onApplyPoints} disabled={promoBusy} className="flex w-full items-center gap-2 rounded-xl border border-emerald-200 px-3 py-2 text-left text-sm text-emerald-700 disabled:opacity-50 dark:border-emerald-500/30 dark:text-emerald-300">
                  <Sparkles className="h-4 w-4 shrink-0 text-emerald-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold">Tukar poin · saldo {Math.floor(loyalty.balance).toLocaleString("id-ID")}</span>
                  {promoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4 shrink-0 text-emerald-300" />}
                </button>
              ) : loyalty?.reward_available ? (
                <button type="button" onClick={onApplyReward} disabled={promoBusy} className="flex w-full items-center gap-2 rounded-xl border border-blue-200 px-3 py-2 text-left text-sm text-blue-700 disabled:opacity-50 dark:border-blue-500/30 dark:text-blue-300">
                  <Gift className="h-4 w-4 shrink-0 text-blue-500" />
                  <span className="min-w-0 flex-1 truncate font-semibold">Tebus hadiah{loyalty.reward_label ? ` · ${loyalty.reward_label}` : ""} · −Rp{formatIDR(loyalty.reward_value ?? 0)}</span>
                  {promoBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ChevronRight className="h-4 w-4 shrink-0 text-blue-300" />}
                </button>
              ) : null
            ) : null}
          </div>
        ) : null}
        {promoDiscount > 0 ? (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <span className="truncate">Promo {promoCode || ""}</span>
            <span className="tabular-nums">−{formatIDR(promoDiscount)}</span>
          </div>
        ) : null}
        {rewardDiscount > 0 ? (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-blue-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
            <span className="truncate">Hadiah stempel</span>
            <span className="tabular-nums">−{formatIDR(rewardDiscount)}</span>
          </div>
        ) : null}
        {pointsDiscount > 0 ? (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-emerald-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300">
            <span className="truncate">Tukar {pointsUsed} poin</span>
            <span className="tabular-nums">−{formatIDR(pointsDiscount)}</span>
          </div>
        ) : null}
        {ruleActive ? (
          <div className="mb-2 flex items-center justify-between rounded-lg bg-blue-500/10 px-2.5 py-1.5 text-[11px] font-semibold text-blue-700 dark:text-blue-300">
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
            className="flex h-12 flex-1 items-center justify-center gap-2 rounded-xl bg-blue-500 text-[15px] font-bold text-white transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {saving ? "Memproses…" : `Bayar ${total > 0 ? formatIDR(total) : ""}`}
          </button>
        </div>
      </div>
    </>
  );
}

// Nominal cepat uang diterima - total + pembulatan ke atas 5k/10k/20k/50k/100k,
// ambil 4. Mirror `_quickCash` mobile.
function quickCash(total: number): number[] {
  if (total <= 0) return [];
  const out = new Set<number>([total]);
  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) out.add(rounded);
  }
  return Array.from(out)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

// Hasil pricing-preview keranjang (aturan harga + promo/reward/poin tanpa
// membuat order). Paritas CartPricingPreview mobile.
type CartPreview = {
  grandTotal: number;
  ruleDiscount: number;
  rules: { name: string; delta: number }[];
  promoCode: string;
  promoName: string;
  promoDiscount: number;
  promoError: string;
  rewardDiscount: number;
  rewardError: string;
  pointsUsed: number;
  pointsDiscount: number;
  pointsError: string;
};

function parseCartPreview(raw: unknown, fallbackTotal: number): CartPreview {
  const d = (raw || {}) as Record<string, unknown>;
  const n = (v: unknown) => Number(v || 0) || 0;
  const t = (v: unknown) => (v == null ? "" : String(v));
  return {
    grandTotal: d.grand_total == null ? fallbackTotal : n(d.grand_total),
    ruleDiscount: n(d.pricing_rule_discount),
    rules: Array.isArray(d.applied_pricing_rules)
      ? (d.applied_pricing_rules as Record<string, unknown>[]).map((r) => ({ name: t(r.name), delta: n(r.delta) }))
      : [],
    promoCode: t(d.promo_code),
    promoName: t(d.promo_name),
    promoDiscount: n(d.promo_discount),
    promoError: t(d.promo_error),
    rewardDiscount: n(d.reward_discount),
    rewardError: t(d.reward_error),
    pointsUsed: n(d.points_used),
    pointsDiscount: n(d.points_discount),
    pointsError: t(d.points_error),
  };
}

// Total di server beda dgn yg tampil saat order dibuat → kasir konfirmasi ulang.
class PriceChangedError extends Error {
  constructor(total: number) {
    super(`Harga berubah menjadi ${formatIDR(total)}. Periksa total lalu konfirmasi lagi.`);
  }
}

/** Sheet pembayaran kasir - mirror `PosPaymentSheet` mobile. Selalu muncul saat
 *  tekan Bayar (walau cuma tunai): pilih metode, nominal cepat/custom + kembalian
 *  (tunai), catatan + bukti (manual), dan switch bon-tetap-buka (prabayar). */
function PaymentSheet({
  defaultKeepOpen = false,
  total,
  methods,
  saving,
  onClose,
  onConfirm,
}: {
  /** Pesanan pakai meja → bon tetap buka sampai "Sudah diantar" (paritas mobile). */
  defaultKeepOpen?: boolean;
  total: number;
  methods: PaymentMethod[];
  saving: boolean;
  onClose: () => void;
  onConfirm: (opts: {
    methodCode: string;
    isCash: boolean;
    note: string;
    proofUrl: string;
    keepOpen: boolean;
    cashReceived: number;
  }) => void;
}) {
  const [methodCode, setMethodCode] = useState(methods[0]?.code || "cash");
  const [cashDigits, setCashDigits] = useState("");
  const [note, setNote] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [keepOpen, setKeepOpen] = useState(defaultKeepOpen);

  const method = methods.find((m) => m.code === methodCode) || methods[0] || CASH_METHOD;
  const isCash = isCashMethod(method);
  const autoQris = isAutoQris(method);
  const cashReceived = Number(cashDigits || 0);
  const change = cashReceived - total;
  // Tunai bayar-tutup: uang diketik tapi kurang → blokir. Kosong = tak dilacak, boleh.
  const canConfirm = !(isCash && !keepOpen && cashReceived > 0 && change < 0);
  const quick = quickCash(total);
  const cashDisplay = cashDigits ? Number(cashDigits).toLocaleString("id-ID") : "";

  const confirmLabel = saving
    ? "Memproses…"
    : autoQris
      ? "Tampilkan QR"
      : keepOpen
      ? "Bayar, bon tetap buka"
      : isCash
        ? "Terima pembayaran"
        : `Catat ${method.label.toLowerCase()}`;

  return (
    <div className="fixed inset-0 z-[60] flex items-end justify-center md:items-center" role="dialog" aria-modal="true">
      <div className="absolute inset-0 bg-slate-900/40" onClick={onClose} />
      <div className="relative flex max-h-[92vh] w-full flex-col rounded-t-3xl bg-white dark:bg-[#0f0f17] md:max-w-md md:rounded-3xl">
        <div className="flex items-center justify-between px-5 pb-2 pt-4">
          <span className="text-base font-bold text-slate-900 dark:text-white">Pembayaran</span>
          <button
            type="button"
            onClick={onClose}
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-white/5"
            aria-label="Tutup"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-2">
          {/* Hero total tagihan */}
          <div className="rounded-2xl bg-blue-500/10 px-4 py-3.5">
            <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">Total tagihan</div>
            <div className="mt-0.5 text-2xl font-black tabular-nums text-slate-900 dark:text-white">
              {formatIDR(total)}
            </div>
          </div>

          {/* Metode pembayaran - tile, selalu tampil walau cuma tunai. */}
          <div className="mb-2 mt-4 text-[11px] font-bold uppercase tracking-wide text-slate-400">
            Metode pembayaran
          </div>
          <div className="space-y-2">
            {methods.map((m) => {
              const on = m.code === methodCode;
              const cash = isCashMethod(m);
              const Icon = methodIcon(m);
              return (
                <button
                  key={m.code}
                  type="button"
                  onClick={() => setMethodCode(m.code)}
                  className={cn(
                    "flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition",
                    on
                      ? "border-blue-500 bg-blue-500/10"
                      : "border-slate-200 dark:border-white/10",
                  )}
                >
                  <Icon className={cn("h-5 w-5 shrink-0", on ? "text-blue-600 dark:text-blue-400" : "text-slate-400")} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-bold text-slate-900 dark:text-white">
                      {m.label}
                    </span>
                    {isAutoQris(m) ? (
                      <span className="block text-[11px] text-slate-400">QR tampil di layar · lunas otomatis</span>
                    ) : !cash ? (
                      <span className="block text-[11px] text-slate-400">Bukti opsional · langsung lunas</span>
                    ) : null}
                  </span>
                  <span
                    className={cn(
                      "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
                      on ? "border-blue-500 bg-blue-500 text-white" : "border-slate-300 dark:border-white/20",
                    )}
                  >
                    {on ? <span className="h-2 w-2 rounded-full bg-white" /> : null}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Instruksi metode (transfer/QRIS) saat dipilih - mirror mobile. */}
          {!isCash && method.instructions.trim() ? (
            <div className="mt-2 whitespace-pre-line rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs leading-5 text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
              {method.instructions.trim()}
            </div>
          ) : null}

          {/* Tunai bayar-tutup: nominal cepat + custom + kembalian. */}
          {isCash && !keepOpen ? (
            <div className="mt-4">
              <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Uang diterima (opsional)
              </div>
              <div className="relative">
                <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-base font-bold text-slate-400">
                  Rp
                </span>
                <input
                  inputMode="numeric"
                  value={cashDisplay}
                  onChange={(e) => setCashDigits(e.target.value.replace(/[^0-9]/g, ""))}
                  placeholder="Ketik jumlah uang"
                  className="h-12 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-3 text-lg font-bold tabular-nums outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
                />
              </div>
              {quick.length > 0 ? (
                <div className="mt-2 flex gap-2 overflow-x-auto pb-1 [scrollbar-width:none]">
                  {quick.map((v) => {
                    const on = cashReceived === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setCashDigits(on ? "" : String(v))}
                        className={cn(
                          "shrink-0 rounded-xl border px-3.5 py-2 text-sm font-semibold tabular-nums transition",
                          on
                            ? "border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300"
                            : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                        )}
                      >
                        {formatIDR(v)}
                      </button>
                    );
                  })}
                </div>
              ) : null}
              {cashReceived > 0 ? (
                <div
                  className={cn(
                    "mt-2 flex items-center justify-between rounded-xl border px-3.5 py-2.5 text-sm font-bold tabular-nums",
                    change >= 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-300"
                      : "border-rose-200 bg-rose-50 text-rose-600 dark:border-rose-500/30 dark:bg-rose-500/10 dark:text-rose-300",
                  )}
                >
                  <span>{change >= 0 ? "Kembalian" : "Uang kurang"}</span>
                  <span>{formatIDR(Math.abs(change))}</span>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Manual: catatan + bukti. */}
          {!isCash && !autoQris ? (
            <div className="mt-4 space-y-2">
              <input
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Catatan pembayaran (opsional)"
                className="h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
              />
              <label className="flex h-11 cursor-pointer items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 text-xs font-semibold text-slate-500 dark:border-white/15 dark:text-slate-300">
                {uploadingProof ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Mengunggah…
                  </>
                ) : proofUrl ? (
                  "Bukti terunggah · ganti"
                ) : (
                  "Lampirkan bukti bayar (opsional)"
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  disabled={uploadingProof}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setUploadingProof(true);
                    try {
                      setProofUrl(await uploadImage(file));
                      toast.success("Bukti terunggah");
                    } catch {
                      toast.error("Gagal mengunggah bukti");
                    } finally {
                      setUploadingProof(false);
                    }
                  }}
                />
              </label>
            </div>
          ) : null}

          {/* Bon tetap buka (prabayar) - juga utk QRIS otomatis (paritas mobile). */}
          <label className="mt-4 flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-slate-200 px-3.5 py-3 dark:border-white/10">
            <span className="min-w-0">
              <span className="block text-sm font-bold text-slate-900 dark:text-white">
                {keepOpen && defaultKeepOpen ? "Antar dulu, tutup nanti" : "Bon tetap terbuka setelah bayar"}
              </span>
              <span className="mt-0.5 block text-[11px] text-slate-400">
                {keepOpen && defaultKeepOpen
                  ? 'Pesanan tetap terbuka sampai ditandai "Sudah diantar". Item masih bisa ditambah.'
                  : keepOpen
                  ? "Prabayar: item masih bisa ditambah, tutup menyusul di Pesanan terbuka."
                  : "Bayar & tutup transaksi sekarang."}
              </span>
            </span>
            <input
              type="checkbox"
              checked={keepOpen}
              onChange={(e) => setKeepOpen(e.target.checked)}
              className="mt-0.5 h-4 w-4 shrink-0 accent-blue-500"
            />
          </label>
        </div>

        <div className="border-t border-slate-100 p-4 pb-[max(1rem,env(safe-area-inset-bottom))] dark:border-white/10">
          <button
            type="button"
            onClick={() => onConfirm({ methodCode: method.code, isCash, note, proofUrl, keepOpen, cashReceived: isCash ? cashReceived : 0 })}
            disabled={!canConfirm || saving}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-xl bg-blue-500 text-[15px] font-bold text-white transition hover:bg-blue-600 disabled:cursor-not-allowed disabled:bg-slate-200 disabled:text-slate-400 dark:disabled:bg-white/10"
          >
            {saving ? <Loader2 className="h-5 w-5 animate-spin" /> : null}
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
