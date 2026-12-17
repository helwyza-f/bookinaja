"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import { getCookie } from "cookies-next";
import { toast } from "sonner";
import { Minus, Plus, ShoppingBag, Loader2 } from "lucide-react";
import api from "@/lib/api";
import { guestOrderPath, guestOrderToken as storedGuestToken, listGuestOrders, saveGuestOrderToken } from "@/lib/guest-order";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { getCentralCustomerAuthUrl, getRootPortalUrl, getTenantSlugFromBrowser } from "@/lib/tenant";
import { type BuilderMenuItem } from "@/lib/page-builder";
import { cn } from "@/lib/utils";
import { OptionPickerDialog, type OptionPickerTarget } from "@/components/pos/option-picker-dialog";
import { PaymentPanel, type PaymentMethod } from "@/components/customer/customer-payment-panel";
import { cartKey, describeChoices, sellableVariants } from "@/lib/menu-options";

// Konfigurasi order web (Fase 2). enabled hanya di landing publik nyata (bukan
// pratinjau editor). tableToken dari ?table=<qr_token> URL → order terikat meja.
export type MenuOrderingConfig = {
  enabled: boolean;
  tenantId: string;
  tenantSlug?: string;
  tableToken?: string;
  /** Label meja hasil resolve QR (mis. "Meja 1") - konteks dine-in yang tampil. */
  tableLabel?: string;
  paymentTiming?: string;
  /** false = pelanggan tak bisa bayar dari HP (mis. QRIS otomatis dimatikan &
   *  tak ada metode online lain) → bayar di kasir. Default true. */
  onlinePayReady?: boolean;
};

type MenuCart = {
  active: boolean;
  qtyOf: (id: string) => number;
  inc: (item: BuilderMenuItem) => void;
  dec: (id: string) => void;
  /** Buka detail menu (foto besar, deskripsi, opsi, jumlah). */
  openDetail: (item: BuilderMenuItem) => void;
  primaryColor: string;
};

const MenuCartContext = createContext<MenuCart | null>(null);

/** Cart context untuk kartu menu. Null bila ordering non-aktif (Fase 1 display). */
export function useMenuCart() {
  return useContext(MenuCartContext);
}

// Kunci baris = menu + kombinasi pilihan opsi (cartKey). unitPrice = harga +
// tambahan opsi (tampilan; server menghitung ulang).
type CartLine = { item: BuilderMenuItem; qty: number; choiceIds?: string[]; options?: string[]; unitPrice?: number };
const lineUnit = (l: CartLine) => l.unitPrice ?? Number(l.item.price || 0);

// Harga efektif keranjang (aturan harga fleksibel - happy hour/peak). Server
// authoritative: klien tak menghitung rule sendiri, hanya menampilkan hasil.
type PricePreview = {
  base_subtotal: number;
  grand_total: number;
  pricing_rule_discount: number; // negatif = turun
  applied_pricing_rules: { name: string; delta: number }[];
};

// Stepper qty pada kartu menu, muncul hanya saat ordering aktif & item Ready.
// [block] → lebar penuh (kartu grid sempit di mobile) agar tombol/stepper rapi
// & seragam; default compact (varian list).
export function MenuQtyStepper({ item, block = false }: { item: BuilderMenuItem; block?: boolean }) {
  const cart = useMenuCart();
  if (!cart?.active || !item.is_available) return null;
  const qty = cart.qtyOf(item.id);
  if (qty > 0 && (item.option_groups?.length || sellableVariants(item.variants).length)) {
    // Ber-opsi: tiap kombinasi diatur di ringkasan; di kartu cukup jumlah + tambah.
    return (
      <button
        type="button"
        onClick={() => cart.inc(item)}
        className={cn(
          "items-center justify-center gap-1.5 rounded-full px-3 text-xs font-bold text-white",
          block ? "flex w-full py-2.5" : "inline-flex py-1.5",
        )}
        style={{ backgroundColor: cart.primaryColor }}
      >
        {qty} <Plus className="h-3.5 w-3.5" />
      </button>
    );
  }
  if (qty <= 0) {
    return (
      <button
        type="button"
        onClick={() => cart.inc(item)}
        className={cn(
          "items-center justify-center gap-1 rounded-full px-3 text-xs font-bold text-white transition-transform hover:scale-[1.02]",
          block ? "flex w-full py-2.5" : "inline-flex py-1.5",
        )}
        style={{ backgroundColor: cart.primaryColor }}
      >
        <Plus className="h-3.5 w-3.5" /> Tambah
      </button>
    );
  }
  return (
    <div
      className={cn(
        "items-center rounded-full border border-slate-200 dark:border-white/15",
        block ? "flex w-full justify-between px-1.5 py-1" : "inline-flex gap-2 px-1 py-0.5",
      )}
    >
      <button
        type="button"
        aria-label="Kurangi"
        onClick={() => cart.dec(item.id)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
        style={{ backgroundColor: cart.primaryColor }}
      >
        <Minus className="h-3.5 w-3.5" />
      </button>
      <span className="min-w-5 text-center text-sm font-bold tabular-nums">{qty}</span>
      <button
        type="button"
        aria-label="Tambah"
        onClick={() => cart.inc(item)}
        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-white"
        style={{ backgroundColor: cart.primaryColor }}
      >
        <Plus className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

// Provider ordering: menyimpan cart, merender children (daftar menu) + sticky bar
// + sheet checkout. Order dibuat via POST /customer/orders (wajib login;
// unpaid → bayar di kasir, sejalur dine-in app). Lihat landing-menu-section-spec §7.
export function MenuOrderProvider({
  config,
  primaryColor,
  children,
}: {
  config: MenuOrderingConfig;
  primaryColor: string;
  children: React.ReactNode;
}) {
  const [lines, setLines] = useState<Record<string, CartLine>>({});
  const [optionTarget, setOptionTarget] = useState<(OptionPickerTarget & { item: BuilderMenuItem }) | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [notes, setNotes] = useState("");
  const [submitting, setSubmitting] = useState(false);
  // Bayar di depan: setelah pesanan dibuat, pembayaran langsung di sheet yang
  // sama (tanpa pindah halaman dulu). url = halaman status pesanan.
  const [paying, setPaying] = useState<{
    url: string;
    endpoint: string;
    amount: number;
    methods: PaymentMethod[];
    tenantId: string;
  } | null>(null);
  // Identitas tamu (tanpa login/OTP): scan QR → pesan → bayar di kasir.
  const [loggedIn, setLoggedIn] = useState(false);
  const [guestName, setGuestName] = useState("");
  const [guestPhone, setGuestPhone] = useState("");
  const [nameError, setNameError] = useState("");
  const [phoneError, setPhoneError] = useState("");
  // Preview harga efektif (aturan fleksibel). pricingRuleSeen: pernah kena rule,
  // agar teks "memeriksa harga" hanya muncul bila memang relevan.
  const [pricePreview, setPricePreview] = useState<PricePreview | null>(null);
  const [priceChecking, setPriceChecking] = useState(false);
  const [priceCheckFailed, setPriceCheckFailed] = useState(false);
  const [pricingRuleSeen, setPricingRuleSeen] = useState(false);
  // Pesanan tamu terakhir dari perangkat ini di tenant ini → pintasan "lihat
  // pesanan" (sesi perangkat, tanpa login/OTP).
  const [recentOrderUrl, setRecentOrderUrl] = useState("");
  useEffect(() => {
    setLoggedIn(Boolean(getCookie("customer_auth")));
    const recent = listGuestOrders(config.tenantId).find((o) => Date.now() - o.createdAt < 24 * 60 * 60 * 1000);
    const token = recent ? storedGuestToken(recent.id) : "";
    if (!recent || !token) return;
    const url = new URL(getRootPortalUrl(guestOrderPath(recent.id)), window.location.origin);
    url.hash = new URLSearchParams({ access: token }).toString();
    // Tampilkan hanya bila pesanan masih berjalan - pesanan selesai/batal tak
    // perlu dipintas lagi (dulu tetap muncul 24 jam walau sudah lunas & ditutup).
    let alive = true;
    api
      .get(`/public/guest-orders/${recent.id}`)
      .then((res) => {
        const st = String((res.data as { status?: string })?.status || "").toLowerCase();
        if (alive && !["completed", "cancelled", "canceled"].includes(st)) setRecentOrderUrl(url.toString());
      })
      .catch(() => {
        /* token kedaluwarsa / pesanan tak ditemukan → jangan tampilkan */
      });
    return () => {
      alive = false;
    };
  }, [config.tenantId]);

  // Keranjang bertahan lintas redirect login. Order butuh login customer; saat
  // belum login kami arahkan ke halaman login lalu balik ke landing - tanpa
  // persist, keranjang (state React) hilang & customer "balik ke awal". Simpan
  // ke localStorage per-tenant; saat kembali dengan ?resume_order=1, pulihkan
  // isi keranjang + buka lagi ringkasan pesanan ("lanjut dari tadi").
  const storageKey = `bk_cart_${config.tenantId}`;
  const restored = useRef(false);
  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt?: number; lines?: Record<string, CartLine> };
        const fresh = !parsed.savedAt || Date.now() - parsed.savedAt < 6 * 60 * 60 * 1000;
        if (parsed?.lines && fresh && Object.keys(parsed.lines).length) {
          setLines(parsed.lines);
          const params = new URLSearchParams(window.location.search);
          if (params.get("resume_order") === "1") setSheetOpen(true);
        }
      }
    } catch {
      /* localStorage tak tersedia → mulai dari keranjang kosong */
    }
    restored.current = true;
  }, [storageKey]);
  useEffect(() => {
    if (!restored.current) return;
    try {
      if (Object.keys(lines).length === 0) window.localStorage.removeItem(storageKey);
      else window.localStorage.setItem(storageKey, JSON.stringify({ savedAt: Date.now(), lines }));
    } catch {
      /* abaikan bila localStorage penuh/diblok */
    }
  }, [lines, storageKey]);

  const cart = useMemo<MenuCart>(
    () => ({
      active: true,
      primaryColor,
      qtyOf: (id) =>
        Object.values(lines).reduce((n, l) => n + (l.item.id === id || l.item.parent_id === id ? l.qty : 0), 0),
      inc: (item) => {
        const variants = sellableVariants(item.variants);
        if (item.option_groups?.length || variants.length) {
          setOptionTarget({
            id: item.id,
            name: item.name,
            price: Number(item.price || 0),
            groups: item.option_groups || [],
            variants: variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
            item,
          });
          return;
        }
        setLines((cur) => {
          const prev = cur[item.id]?.qty ?? 0;
          return { ...cur, [item.id]: { item, qty: prev + 1 } };
        });
      },
      openDetail: (item) => {
        const variants = sellableVariants(item.variants);
        setOptionTarget({
          id: item.id,
          name: item.name,
          price: Number(item.price || 0),
          groups: item.option_groups || [],
          variants: variants.map((v) => ({ id: v.id, name: v.name, price: v.price })),
          imageUrl: item.image_url,
          description: item.description,
          soldOut: !item.is_available,
          item,
        });
      },
      dec: (id) =>
        setLines((cur) => {
          const prev = cur[id]?.qty ?? 0;
          if (prev <= 1) {
            const next = { ...cur };
            delete next[id];
            return next;
          }
          return { ...cur, [id]: { item: cur[id].item, qty: prev - 1 } };
        }),
    }),
    [lines, primaryColor],
  );

  const cartLines = Object.values(lines);
  const count = cartLines.reduce((sum, l) => sum + l.qty, 0);
  const total = cartLines.reduce((sum, l) => sum + l.qty * lineUnit(l), 0);
  // Tambahan opsi dikecualikan dari aturan harga (sama dgn server).
  const optionExtra = cartLines.reduce((sum, l) => sum + l.qty * (lineUnit(l) - Number(l.item.price || 0)), 0);
  const addWithOptions = (parent: BuilderMenuItem, choiceIds: string[], qty: number, variantId?: string) => {
    // Varian terpilih = baris item sendiri (harga varian; opsi ikut induk).
    const v = parent.variants?.find((x) => x.id === variantId && x.id !== parent.id);
    const item: BuilderMenuItem = v
      ? { ...parent, id: v.id, name: v.item_name, price: v.price, parent_id: parent.id, variants: undefined }
      : parent;
    const key = cartKey(item.id, choiceIds);
    const { labels, delta } = describeChoices(item.option_groups, choiceIds);
    setLines((cur) => ({
      ...cur,
      [key]: { item, qty: (cur[key]?.qty ?? 0) + qty, choiceIds, options: labels, unitPrice: Number(item.price || 0) + delta },
    }));
    setOptionTarget(null);
  };
  const removeLine = (key: string) =>
    setLines((cur) => {
      const next = { ...cur };
      delete next[key];
      return next;
    });

  // Preview harga efektif ke server (debounce) tiap subtotal berubah. Display-only:
  // total final tetap dihitung server saat order dibuat.
  useEffect(() => {
    if (total <= 0 || !config.tenantId) {
      setPricePreview(null);
      setPriceChecking(false);
      setPriceCheckFailed(false);
      return;
    }
    let alive = true;
    setPriceChecking(true);
    setPriceCheckFailed(false);
    const t = setTimeout(async () => {
      try {
        const res = await api.post("/public/pricing/preview", {
          tenant_id: config.tenantId,
          subtotal: total,
          option_extra: optionExtra,
        });
        if (!alive) return;
        const data = (res.data || {}) as Partial<PricePreview>;
        const preview: PricePreview = {
          base_subtotal: Number(data.base_subtotal || 0),
          grand_total: Number(data.grand_total || 0),
          pricing_rule_discount: Number(data.pricing_rule_discount || 0),
          applied_pricing_rules: Array.isArray(data.applied_pricing_rules)
            ? data.applied_pricing_rules
            : [],
        };
        setPricePreview(preview);
        if (preview.pricing_rule_discount !== 0 && preview.applied_pricing_rules.length > 0) {
          setPricingRuleSeen(true);
        }
      } catch {
        if (alive) setPriceCheckFailed(true);
      } finally {
        if (alive) setPriceChecking(false);
      }
    }, 300);
    return () => {
      alive = false;
      clearTimeout(t);
    };
  }, [total, optionExtra, config.tenantId]);

  const ruleDiscount = pricePreview?.pricing_rule_discount ?? 0;
  const appliedRules = pricePreview?.applied_pricing_rules ?? [];
  const hasRuleEffect = ruleDiscount !== 0 && appliedRules.length > 0;
  const effectiveTotal = hasRuleEffect ? pricePreview!.grand_total : total;

  const payFirst = config.paymentTiming !== "pay_later";
  // Tak ada cara bayar dari HP → jangan arahkan ke layar bayar online.
  const onlinePay = config.onlinePayReady !== false;
  const payInApp = payFirst && onlinePay;

  const currentPath = () =>
    typeof window !== "undefined" ? window.location.pathname + window.location.search : "/";

  const submit = async () => {
    if (count <= 0 || submitting) return;
    const token = String(getCookie("customer_auth") || "").trim();
    // Tamu (belum login): butuh nama + nomor WA - TANPA OTP. Pesan langsung,
    // bayar di kasir. Ini menghapus friksi login di alur scan QR meja.
    if (!token) {
      const cleanedPhone = guestPhone.replace(/\D/g, "");
      let bad = false;
      if (cleanedPhone.length < 9) {
        setPhoneError("Masukkan nomor WhatsApp yang valid");
        bad = true;
      } else {
        setPhoneError("");
      }
      if (!guestName.trim()) {
        setNameError("Isi nama kamu dulu");
        bad = true;
      } else {
        setNameError("");
      }
      if (bad) return;
    }
    setSubmitting(true);
    try {
      const items = cartLines.map((l) => ({
        fnb_item_id: l.item.id,
        quantity: l.qty,
        ...(l.choiceIds?.length ? { choice_ids: l.choiceIds } : {}),
      }));
      let orderId: string | undefined;
      let guestOrderToken = "";
      if (token) {
        const orderRes = await api.post("/customer/orders", {
          tenant_id: config.tenantId,
          table_token: config.tableToken,
          notes: notes.trim(),
          items,
        });
        orderId = orderRes.data?.id;
      } else {
        // Jalur tamu (provisioned, tanpa OTP) → kembalikan order + token sesi.
        const orderRes = await api.post("/public/customer/self-order", {
          tenant_id: config.tenantId,
          table_token: config.tableToken,
          name: guestName.trim(),
          phone: guestPhone.replace(/\D/g, ""),
          notes: notes.trim(),
          items,
        });
        orderId = orderRes.data?.order?.id;
        guestOrderToken = String(orderRes.data?.guest_order_token || "").trim();
      }
      setLines({});
      setNotes("");
      // Detail order ada di portal customer (apex). Dari subdomain tenant,
      // proxy me-redirect /user/* ke apex - jadi WAJIB hard-nav (seperti
      // goLogin): soft router.push memicu RSC fetch lintas-origin yg bisa
      // gagal (CORS) & user nyangkut di landing walau order sukses.
      let orderUrl = "";
      let endpoint = "";
      if (orderId && guestOrderToken) {
        const destination = new URL(getRootPortalUrl(guestOrderPath(orderId)), window.location.origin);
        destination.hash = new URLSearchParams({ access: guestOrderToken }).toString();
        orderUrl = destination.toString();
        endpoint = `/public/guest-orders/${orderId}`;
        // Sesi perangkat: akses pesanan disimpan di perangkat ini (dipakai
        // interceptor api) → bisa bayar di sheet & dibuka lagi nanti.
        saveGuestOrderToken(orderId, guestOrderToken, config.tenantId);
        if (!storedGuestToken(orderId)) endpoint = "";
      } else if (orderId && token) {
        orderUrl = `/user/me/orders/${orderId}`;
        endpoint = `/user/me/orders/${orderId}`;
      }
      if (payInApp && endpoint) {
        try {
          const detail = (await api.get(endpoint)).data as {
            balance_due?: number;
            payment_methods?: PaymentMethod[];
            tenant_id?: string;
          };
          const amount = Number(detail?.balance_due || 0);
          if (amount > 0 && (detail.payment_methods || []).length) {
            setPaying({
              url: orderUrl,
              endpoint,
              amount,
              methods: detail.payment_methods || [],
              tenantId: String(detail.tenant_id || config.tenantId),
            });
            return;
          }
        } catch {
          /* gagal memuat metode → lanjut ke halaman pesanan */
        }
      }
      toast.success("Pesanan terkirim ke kasir");
      setSheetOpen(false);
      if (orderUrl) window.location.assign(orderUrl);
    } catch (err) {
      const message =
        (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
        "Gagal mengirim pesanan. Coba lagi.";
      toast.error(message);
    } finally {
      setSubmitting(false);
    }
  };

  // Opsi: masuk dengan akun (bila sudah punya) - bukan syarat memesan.
  const goLogin = () => {
    const path = currentPath();
    const next = `${path}${path.includes("?") ? "&" : "?"}resume_order=1`;
    window.location.href = getCentralCustomerAuthUrl("login", {
      tenantSlug: config.tenantSlug || getTenantSlugFromBrowser(),
      next,
    });
  };

  // Konteks dine-in: bila datang dari QR meja (?table=), tampilkan meja yang
  // dituju agar customer yakin pesanannya diantar ke meja yang benar.
  const dineIn = Boolean(config.tableToken);
  const tableName = config.tableLabel?.trim() || (dineIn ? "meja kamu" : "");
  const paymentHint = !onlinePay
    ? "Bayar langsung di kasir ya."
    : !payFirst
      ? "Bayar di kasir atau online."
      : "Bayar dulu agar pesanan diproses.";
  // Bawa pulang + bayar di depan + tak bisa bayar dari HP → pesanan akan
  // tertahan tanpa bisa dibayar. Tutup pemesanan bawa pulang dari landing.
  const takeawayClosed = !dineIn && payFirst && !onlinePay;

  return (
    <MenuCartContext.Provider value={cart}>
      <OptionPickerDialog
        target={optionTarget}
        onClose={() => setOptionTarget(null)}
        onConfirm={(choiceIds, qty, variantId) => optionTarget && addWithOptions(optionTarget.item, choiceIds, qty, variantId)}
      />
      <div
        className="mb-6 flex items-center gap-3 rounded-2xl border border-slate-200 bg-white/70 px-4 py-3 dark:border-white/10 dark:bg-white/5"
        role="status"
      >
        <span
          className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-base text-white"
          style={{ backgroundColor: primaryColor }}
          aria-hidden
        >
          🍽️
        </span>
        <div className="min-w-0">
          <p className="text-sm font-bold text-slate-900 dark:text-white">
            {dineIn ? `Pesan untuk ${tableName}` : "Pesan untuk dibawa pulang"}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {dineIn
              ? `Pesanan diantar ke meja. ${paymentHint}`
              : takeawayClosed
                ? "Pesan dari rumah belum tersedia. Datang langsung ke kasir, atau pindai QR di meja."
                : "Makan di tempat? Pindai QR di meja untuk memesan."}
          </p>
        </div>
      </div>

      {recentOrderUrl ? (
        <a
          href={recentOrderUrl}
          className="mb-6 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white"
        >
          <span>Lihat pesanan kamu</span>
          <span style={{ color: primaryColor }}>Buka →</span>
        </a>
      ) : null}

      {children}

      {count > 0 ? (
        <div className="pointer-events-none fixed inset-x-0 bottom-0 z-[110] flex justify-center px-4 pb-4">
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            className="pointer-events-auto flex w-full max-w-[420px] items-center justify-between gap-3 rounded-[1.3rem] px-5 py-3.5 text-white shadow-[0_16px_40px_rgba(15,23,42,0.24)] transition-transform hover:-translate-y-0.5"
            style={{ backgroundColor: primaryColor }}
          >
            <span className="flex items-center gap-2 text-sm font-bold">
              <ShoppingBag className="h-4 w-4" />
              {count} item{dineIn ? ` · ${tableName}` : ""}
            </span>
            <span className="text-sm font-black tabular-nums">
              Rp{effectiveTotal.toLocaleString("id-ID")}
            </span>
          </button>
        </div>
      ) : null}

      {sheetOpen ? (
        <div className="fixed inset-0 z-[140] flex items-end justify-center sm:items-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => (paying ? window.location.assign(paying.url) : !submitting ? setSheetOpen(false) : null)}
          />
          <div className="relative z-10 max-h-[92dvh] w-full max-w-[440px] overflow-y-auto rounded-t-[1.6rem] bg-white p-5 shadow-xl dark:bg-[#0f0f17] sm:rounded-[1.6rem]">
            {paying ? (
              <div>
                <div className="mb-1 flex items-start justify-between gap-3">
                  <h3 className="text-lg font-black text-slate-900 dark:text-white">Bayar pesanan</h3>
                  <a
                    href={paying.url}
                    className="shrink-0 text-sm font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    Nanti
                  </a>
                </div>
                <p className="mb-4 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Pesanan sudah tercatat{dineIn ? ` untuk ${tableName}` : ""}. Selesaikan pembayaran agar segera
                  disiapkan.
                </p>
                <PaymentPanel
                  amount={paying.amount}
                  methods={paying.methods}
                  tenantId={paying.tenantId}
                  accent={primaryColor}
                  endpoints={{
                    uploadProof: `${paying.endpoint}/upload-proof`,
                    qrisReport: `${paying.endpoint}/qris-report`,
                    manualPay: `${paying.endpoint}/manual-payment`,
                    checkout: `${paying.endpoint}/payment-checkout`,
                    detail: paying.endpoint,
                  }}
                  fullPayment
                  onPaid={() => window.location.assign(paying.url)}
                />
              </div>
            ) : (
            <>
            <div className="mb-3 flex items-start justify-between">
              <div className="min-w-0">
                <h3 className="text-lg font-black text-slate-900 dark:text-white">Konfirmasi pesanan</h3>
                {dineIn ? (
                  <span
                    className="mt-1 inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-bold text-white"
                    style={{ backgroundColor: primaryColor }}
                  >
                    🍽️ {tableName}
                  </span>
                ) : null}
              </div>
              <button
                type="button"
                onClick={() => (!submitting ? setSheetOpen(false) : null)}
                className="shrink-0 text-sm font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                Tutup
              </button>
            </div>
            <div className="max-h-[40vh] space-y-2 overflow-y-auto">
              {Object.entries(lines).map(([key, l]) => (
                <div key={key} className="flex items-center justify-between gap-3 text-sm">
                  <span className="min-w-0 flex-1 text-slate-700 dark:text-slate-200">
                    <span className="font-bold">{l.qty}×</span> {l.item.name}
                    {l.options?.length ? (
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{l.options.join(", ")}</span>
                    ) : null}
                  </span>
                  <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">
                    Rp{(l.qty * lineUnit(l)).toLocaleString("id-ID")}
                  </span>
                  {l.choiceIds?.length ? (
                    <button
                      type="button"
                      aria-label="Hapus"
                      onClick={() => removeLine(key)}
                      className="shrink-0 text-xs font-semibold text-slate-400 hover:text-rose-600"
                    >
                      Hapus
                    </button>
                  ) : null}
                </div>
              ))}
            </div>
            <div className="my-3 space-y-2 border-t border-slate-200 pt-3 dark:border-white/10">
              <div className="flex items-center justify-between text-sm">
                <span
                  className={cn(
                    hasRuleEffect
                      ? "font-semibold text-slate-500 dark:text-slate-400"
                      : "font-black text-slate-900 dark:text-white",
                  )}
                >
                  {hasRuleEffect ? "Subtotal" : "Total"}
                </span>
                <span
                  className={cn(
                    "tabular-nums",
                    hasRuleEffect
                      ? "font-semibold text-slate-500 line-through dark:text-slate-400"
                      : "font-black",
                  )}
                  style={hasRuleEffect ? undefined : { color: primaryColor }}
                >
                  Rp{total.toLocaleString("id-ID")}
                </span>
              </div>
              {hasRuleEffect ? (
                <>
                  <div className="flex items-center justify-between gap-3 text-sm">
                    <span className="min-w-0 flex-1 truncate font-semibold text-slate-600 dark:text-slate-300">
                      {appliedRules.map((r) => r.name).join(" • ")}
                    </span>
                    <span
                      className={cn(
                        "shrink-0 font-bold tabular-nums",
                        ruleDiscount < 0
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-slate-600 dark:text-slate-300",
                      )}
                    >
                      {ruleDiscount < 0 ? "−" : "+"}Rp
                      {Math.abs(ruleDiscount).toLocaleString("id-ID")}
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-sm font-black">
                    <span>Total</span>
                    <span className="tabular-nums" style={{ color: primaryColor }}>
                      Rp{effectiveTotal.toLocaleString("id-ID")}
                    </span>
                  </div>
                </>
              ) : null}
              {pricingRuleSeen && (priceChecking || priceCheckFailed) ? (
                <p className="text-[11px] leading-4 text-slate-400">
                  {priceChecking
                    ? "Memeriksa harga akhir…"
                    : "Harga akhir dikonfirmasi saat pesanan dibuat."}
                </p>
              ) : null}
            </div>
            {!loggedIn ? (
              <div className="mb-3 space-y-3">
                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Nomor WhatsApp <span className="text-rose-500">*</span>
                  </label>
                  <div className="relative">
                    <input
                      value={guestPhone}
                      onChange={(e) => {
                        setGuestPhone(e.target.value.replace(/[^\d]/g, ""));
                        setPhoneError("");
                      }}
                      inputMode="numeric"
                      placeholder="0812xxxxxxxx"
                      className={cn(
                        "w-full rounded-xl border bg-white px-3.5 py-3 text-[15px] outline-none focus:ring-2 dark:bg-white/5 dark:text-white",
                        phoneError
                          ? "border-rose-400 focus:ring-rose-200 dark:border-rose-500/50"
                          : "border-slate-300 focus:border-slate-400 focus:ring-slate-200 dark:border-white/15",
                      )}
                    />
                  </div>
                  {phoneError ? (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{phoneError}</p>
                  ) : null}
                </div>

                <div className="space-y-1">
                  <label className="block text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Nama kamu <span className="text-rose-500">*</span>
                  </label>
                  <input
                    value={guestName}
                    onChange={(e) => {
                      setGuestName(e.target.value);
                      setNameError("");
                    }}
                    placeholder="Nama untuk pesanan"
                    className={cn(
                      "w-full rounded-xl border bg-white px-3.5 py-3 text-[15px] outline-none focus:ring-2 dark:bg-white/5 dark:text-white",
                      nameError
                        ? "border-rose-400 focus:ring-rose-200 dark:border-rose-500/50"
                        : "border-slate-300 focus:border-slate-400 focus:ring-slate-200 dark:border-white/15",
                    )}
                  />
                  {nameError ? (
                    <p className="text-xs font-medium text-rose-600 dark:text-rose-400">{nameError}</p>
                  ) : null}
                </div>

                <p className="text-[11px] leading-4 text-slate-400">
                  Untuk status pesanan & kalau ada yang perlu dikabari. Tanpa perlu daftar.
                </p>
              </div>
            ) : null}
            <Textarea
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Catatan untuk dapur (opsional)"
              className="mb-3 min-h-16"
            />
            <p className="mb-3 text-xs leading-5 text-slate-400">
              {dineIn
                ? `Pesanan akan diantar ke ${tableName}. ${paymentHint}`
                : `Pesanan bawa pulang akan disiapkan kasir. ${paymentHint}`}
            </p>
            <Button
              className="h-12 w-full rounded-xl text-sm font-black text-white"
              style={{ backgroundColor: primaryColor }}
              disabled={submitting || takeawayClosed}
              onClick={() => void submit()}
            >
              {submitting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : takeawayClosed ? (
                "Pesan dari rumah belum tersedia"
              ) : (
                `${payInApp ? "Pesan & bayar" : payFirst ? "Pesan" : "Kirim pesanan"} • Rp${effectiveTotal.toLocaleString("id-ID")}`
              )}
            </Button>
            {!loggedIn ? (
              <button
                type="button"
                onClick={goLogin}
                disabled={submitting}
                className="mt-2.5 w-full text-center text-xs font-semibold text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
              >
                Sudah punya akun? Masuk
              </button>
            ) : null}
            </>
            )}
          </div>
        </div>
      ) : null}
    </MenuCartContext.Provider>
  );
}
