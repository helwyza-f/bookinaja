"use client";

// Detail satu bon kasir — mirror `kasir_order_detail.dart` mobile. Bon terbuka
// bisa dibayar tunai atau dibatalkan di sini. GET/POST /sales-orders/:id/*.
import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowLeft, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PromoPicker } from "@/components/pos/promo-picker";
import { ReceiptShareButton } from "@/components/pos/receipt-share";
import { printReceiptBluetooth, type ReceiptBooking } from "@/lib/receipt";
import { cn } from "@/lib/utils";
import { uploadImage } from "@/lib/upload";
import { getKasirMethodLabel } from "@/components/pos/pos-format";
import { optionLabelsFromMetadata } from "@/lib/menu-options";

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type OrderItem = {
  item_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
};

type OrderEvent = {
  event_type: string;
  description: string;
  amount: number;
  method_code: string;
  created_at?: string | null;
};

// Metode bayar kasir (mirror PosPaymentMethod mobile). Hanya tunai + manual
// offline (QRIS statis/transfer) yang boleh dibayar di kasir; metode ONLINE
// (gateway) & platform-managed dikecualikan.
type PaymentMethod = {
  code: string;
  label: string;
  verification_type: string;
  channel: string;
  provider: string;
};

function isCashMethod(m: Pick<PaymentMethod, "code" | "verification_type">) {
  const code = m.code.toLowerCase();
  const vt = m.verification_type.toLowerCase();
  return code === "cash" || vt === "cash";
}

type Order = {
  id: string;
  order_number: string;
  status: string;
  payment_status: string;
  grand_total: number;
  paid_amount: number;
  balance_due: number;
  discount_amount?: number;
  promo_code?: string;
  promo_name?: string;
  reward_redeemed_at?: string | null;
  loyalty_points_used?: number;
  channel: string;
  table_label?: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  notes?: string;
  payment_method?: string; // kode metode (cash, qris_…, custom_…)
  payment_method_label?: string;
  created_at?: string | null;
  completed_at?: string | null;
  items: OrderItem[];
  events: OrderEvent[];
};

const fmtDateTime = (iso?: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  const months = ["", "Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];
  return `${d.getDate()} ${months[d.getMonth() + 1]}, ${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

const EVENT_LABEL: Record<string, string> = {
  created: "Pesanan dibuat",
  item_added: "Item ditambah",
  payment: "Pembayaran",
  payment_submitted: "Bukti bayar diunggah",
  payment_rejected: "Pembayaran ditolak",
  closed: "Ditutup",
  cancelled: "Dibatalkan",
};

export default function KasirPesananDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"pay" | "cancel" | null>(null);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [methodCode, setMethodCode] = useState("cash");
  const [note, setNote] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [proofUrl, setProofUrl] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  // Loyalti pelanggan di order ini — type-aware: poin (tukar poin) / stempel penuh
  // (tebus hadiah). Backend tahu program tenant; UI ikut. Gantikan blok reward legacy.
  const [loyalty, setLoyalty] = useState<{
    available?: boolean; balance?: number; rp_per_point?: number; min_redeem_points?: number;
    reward_available?: boolean; reward_value?: number; reward_label?: string;
  } | null>(null);
  const [pointsInput, setPointsInput] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.get(`/sales-orders/${id}`);
      setOrder(res.data || null);
    } catch {
      setOrder(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  // Ambil state loyalti pelanggan (kind-aware) saat order punya pelanggan.
  const customerId = order?.customer_id;
  useEffect(() => {
    if (!customerId) {
      setLoyalty(null);
      return;
    }
    let alive = true;
    api
      .get(`/admin/loyalty/points`, { params: { customer_id: customerId } })
      .then((res) => {
        if (alive) setLoyalty(res.data || null);
      })
      .catch(() => {
        if (alive) setLoyalty(null);
      });
    return () => {
      alive = false;
    };
  }, [customerId, order?.discount_amount, order?.reward_redeemed_at, order?.loyalty_points_used]);

  // Metode bayar tenant yang boleh dipakai di kasir (tunai + manual offline).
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
            if (m.channel.toLowerCase() === "online") return false; // gateway online tak di kasir
            if (m.provider.toLowerCase().startsWith("bookinaja")) return false; // platform-managed
            const cash = isCashMethod(m);
            const manual = !cash && m.verification_type.toLowerCase() === "manual";
            return cash || manual;
          });
        // Pastikan tunai selalu ada & paling depan.
        if (!list.some((m) => isCashMethod(m))) {
          list.unshift({ code: "cash", label: "Tunai", verification_type: "cash", channel: "offline", provider: "" });
        }
        list.sort((a, b) => (isCashMethod(a) ? 0 : 1) - (isCashMethod(b) ? 0 : 1));
        setMethods(list);
      })
      .catch(() => {
        setMethods([{ code: "cash", label: "Tunai", verification_type: "cash", channel: "offline", provider: "" }]);
      });
  }, []);

  const canCancel = (o: Order) => {
    const hasMoneyIn = o.paid_amount > 0 || o.payment_status === "partial_paid" || o.payment_status === "settled";
    if (hasMoneyIn) return false;
    return o.status === "open" || o.status === "pending_payment";
  };

  const selectedMethod = methods.find((m) => m.code === methodCode);
  const selectedIsCash = selectedMethod ? isCashMethod(selectedMethod) : true;

  const pay = async () => {
    if (!order) return;
    setBusy("pay");
    try {
      if (selectedIsCash) {
        // Tunai (atau metode offline berbasis tunai) → langsung lunas + laci kas.
        await api.post(`/sales-orders/${order.id}/settle-cash`, { payment_method: methodCode });
        toast.success(`Lunas — ${formatIDR(order.balance_due || order.grand_total)}`);
      } else {
        // Manual (QRIS statis / transfer) → catat, menunggu verifikasi.
        await api.post(`/sales-orders/${order.id}/manual-payment`, {
          method: methodCode,
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(proofUrl ? { proof_url: proofUrl } : {}),
        });
        toast.success("Pembayaran dicatat", { description: "Menunggu verifikasi bila diperlukan." });
      }
      setNote("");
      setProofUrl("");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menyelesaikan pembayaran");
    } finally {
      setBusy(null);
    }
  };

  const applyPromo = async (code: string) => {
    if (!order || !code.trim()) return;
    setPromoBusy(true);
    try {
      await api.post(`/sales-orders/${order.id}/apply-promo`, { code: code.trim() });
      toast.success("Promo diterapkan");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Kode promo tidak valid");
    } finally {
      setPromoBusy(false);
    }
  };

  const removePromo = async () => {
    if (!order) return;
    setPromoBusy(true);
    try {
      await api.delete(`/sales-orders/${order.id}/promo`);
      toast.success("Promo dihapus");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menghapus promo");
    } finally {
      setPromoBusy(false);
    }
  };

  const applyReward = async () => {
    if (!order) return;
    setPromoBusy(true);
    try {
      await api.post(`/sales-orders/${order.id}/apply-reward`, {});
      toast.success("Reward diterapkan");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Reward tidak tersedia untuk pelanggan ini");
    } finally {
      setPromoBusy(false);
    }
  };

  const removeReward = async () => {
    if (!order) return;
    setPromoBusy(true);
    try {
      await api.delete(`/sales-orders/${order.id}/reward`);
      toast.success("Reward dilepas");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal melepas reward");
    } finally {
      setPromoBusy(false);
    }
  };

  const applyPoints = async () => {
    if (!order) return;
    const pts = Math.floor(Number(pointsInput) || 0);
    if (pts <= 0) return;
    const min = Number(loyalty?.min_redeem_points) || 0;
    if (min > 0 && pts < min) {
      toast.error(`Minimal ${min.toLocaleString("id-ID")} poin per penukaran`);
      return;
    }
    setPromoBusy(true);
    try {
      await api.post(`/sales-orders/${order.id}/apply-points`, { points: pts });
      toast.success("Poin ditukar");
      setPointsInput("");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menukar poin");
    } finally {
      setPromoBusy(false);
    }
  };

  const removePoints = async () => {
    if (!order) return;
    setPromoBusy(true);
    try {
      await api.delete(`/sales-orders/${order.id}/points`);
      toast.success("Tukar poin dilepas");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal melepas tukar poin");
    } finally {
      setPromoBusy(false);
    }
  };

  const cancelOrder = async () => {
    if (!order) return;
    if (!window.confirm(`Batalkan pesanan ${order.order_number}?`)) return;
    setBusy("cancel");
    try {
      await api.post(`/sales-orders/${order.id}/cancel`);
      toast.success("Pesanan dibatalkan");
      await load();
    } catch (error) {
      const msg = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal membatalkan pesanan");
    } finally {
      setBusy(null);
    }
  };

  // Nota untuk cetak/kirim (mirror snapshot kasir). Bon = item kasir → orders.
  const { user: sessionUser } = useAdminSession();
  const receiptBooking = useMemo<ReceiptBooking | null>(() => {
    if (!order) return null;
    const discount = Number(order.discount_amount || 0);
    return {
      id: order.id,
      receipt_kind: "pos",
      order_number: order.order_number,
      created_at: order.created_at || undefined,
      cashier_name: sessionUser?.name || "",
      customer_name: order.customer_name,
      grand_total: order.grand_total,
      paid_amount: order.paid_amount,
      balance_due: order.balance_due,
      payment_status:
        Number(order.balance_due || 0) <= 0 && Number(order.paid_amount || 0) > 0
          ? "Lunas"
          : Number(order.paid_amount || 0) > 0
            ? "Belum lunas"
            : order.payment_status === "unpaid" || order.status === "open"
              ? "Belum dibayar"
              : "Lunas",
      payment_method: getKasirMethodLabel(order.payment_method || "", order.payment_method_label || ""),
      items_subtotal: Number(order.grand_total || 0) + discount,
      discount_amount: discount,
      discount_label: order.promo_name || order.promo_code ? `Promo ${order.promo_name || order.promo_code}` : "Diskon",
      orders: order.items.map((it) => ({
        item_name: it.item_name,
        options: optionLabelsFromMetadata((it as { metadata?: unknown }).metadata),
        quantity: it.quantity,
        subtotal: it.subtotal,
        price_at_purchase: it.unit_price,
      })),
    };
  }, [order, sessionUser?.name]);

  const printReceipt = async () => {
    if (!receiptBooking) return;
    setPrintingReceipt(true);
    try {
      const { data } = await api.get("/admin/receipt-settings");
      await printReceiptBluetooth(data || {}, receiptBooking);
      toast.success("Struk terkirim ke printer");
    } catch (e) {
      toast.error((e as Error).message || "Gagal mencetak struk");
    } finally {
      setPrintingReceipt(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center py-24">
        <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!order) {
    return (
      <div className="mx-auto max-w-xl p-4 text-center text-sm text-rose-500 md:p-6">
        Pesanan tidak ditemukan.
      </div>
    );
  }

  const unpaid = order.status === "open" || order.payment_status === "unpaid";

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pb-28 md:p-6">
      <Link
        href="/admin/pos"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Pesanan
      </Link>

      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">{order.order_number}</div>
            <div className="mt-0.5 text-xs text-slate-400">{fmtDateTime(order.created_at)}</div>
          </div>
          <span
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-bold",
              unpaid
                ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
            )}
          >
            {unpaid ? "Belum dibayar" : "Lunas"}
          </span>
        </div>
        {order.customer_name || order.table_label ? (
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {order.customer_name || ""}
            {order.customer_name && order.table_label ? " · " : ""}
            {order.table_label ? `Meja ${order.table_label}` : ""}
          </div>
        ) : null}
      </div>

      {/* Nota: cetak struk (printer BLE) + kirim via WA. Tampil begitu ada
          pembayaran masuk. Web Bluetooth: Chrome/Edge desktop & Android. */}
      {order.paid_amount > 0 && receiptBooking ? (
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={printReceipt}
            disabled={printingReceipt}
            className="flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
          >
            {printingReceipt ? <Loader2 className="h-4 w-4 animate-spin" /> : <Printer className="h-4 w-4" />}
            Cetak struk
          </button>
          <ReceiptShareButton
            booking={receiptBooking}
            subject={`Nota ${order.order_number}`}
            filenameBase={`nota-${String(order.id).slice(0, 8)}`}
            variant="filled"
            label="Kirim nota via WA"
            className="w-full justify-center"
          />
        </div>
      ) : null}

      <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:border-white/5">
          Item
        </div>
        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {order.items.map((it, i) => (
            <div key={i} className="flex items-center gap-3 px-4 py-2.5">
              <span className="w-8 shrink-0 text-sm font-bold text-blue-600 dark:text-blue-300">
                {it.quantity}×
              </span>
              <span className="min-w-0 flex-1 text-sm text-slate-900 dark:text-white">
                {it.item_name}
                {optionLabelsFromMetadata((it as { metadata?: unknown }).metadata).length ? (
                  <span className="block text-xs text-blue-600 dark:text-blue-300">
                    {optionLabelsFromMetadata((it as { metadata?: unknown }).metadata).join(", ")}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 text-sm font-semibold tabular-nums text-slate-900 dark:text-white">
                {formatIDR(it.subtotal)}
              </span>
            </div>
          ))}
        </div>
        {(order.discount_amount || 0) > 0 ? (
          <div className="flex items-center justify-between border-t border-slate-100 px-4 pt-3 text-xs text-emerald-600 dark:border-white/5 dark:text-emerald-400">
            <span>Diskon promo{order.promo_name || order.promo_code ? ` · ${order.promo_name || order.promo_code}` : ""}</span>
            <span className="tabular-nums">−{formatIDR(order.discount_amount || 0)}</span>
          </div>
        ) : null}
        <div
          className={cn(
            "flex items-center justify-between px-4 py-3 text-sm font-bold",
            (order.discount_amount || 0) > 0 ? "" : "border-t border-slate-100 dark:border-white/5",
          )}
        >
          <span>Total</span>
          <span className="tabular-nums">{formatIDR(order.grand_total)}</span>
        </div>
        {order.paid_amount > 0 ? (
          <div className="flex items-center justify-between px-4 pb-3 text-xs text-slate-500 dark:text-slate-400">
            <span>Terbayar</span>
            <span className="tabular-nums">{formatIDR(order.paid_amount)}</span>
          </div>
        ) : null}
        {unpaid ? (
          <div className="space-y-2 border-t border-slate-100 px-4 py-3 dark:border-white/5">
            {/* Reward XOR promo (mirror kasir mobile). */}
            {order.reward_redeemed_at ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                  Reward member aktif
                </span>
                <button
                  type="button"
                  onClick={() => void removeReward()}
                  disabled={promoBusy}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-600 disabled:opacity-50"
                >
                  Lepas
                </button>
              </div>
            ) : order.promo_code ? (
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                  Promo {order.promo_name || order.promo_code} aktif
                </span>
                <button
                  type="button"
                  onClick={() => void removePromo()}
                  disabled={promoBusy}
                  className="text-xs font-semibold text-rose-500 hover:text-rose-600 disabled:opacity-50"
                >
                  Hapus
                </button>
              </div>
            ) : (
              <>
                <PromoPicker
                  subtotal={Number(order.grand_total || 0) + Number(order.discount_amount || 0)}
                  customerId={order.customer_id}
                  busy={promoBusy}
                  blockedReason={
                    (order.loyalty_points_used || 0) > 0
                      ? "Tukar poin sedang dipakai — lepas poin dulu untuk memakai promo."
                      : null
                  }
                  onApply={(code) => void applyPromo(code)}
                />
                {/* Loyalti type-aware: poin → tukar poin; stempel penuh → tebus hadiah */}
                {order.customer_id && (order.loyalty_points_used || 0) > 0 ? (
                  <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm dark:border-blue-500/20 dark:bg-blue-500/10">
                    <span className="font-semibold text-blue-800 dark:text-blue-200">
                      Tukar {Number(order.loyalty_points_used).toLocaleString("id-ID")} poin
                    </span>
                    <button type="button" onClick={() => void removePoints()} disabled={promoBusy} className="text-rose-600 hover:underline dark:text-rose-300">
                      Lepas
                    </button>
                  </div>
                ) : order.reward_redeemed_at ? (
                  <div className="flex items-center justify-between rounded-xl border border-blue-200 bg-blue-50 px-3 py-2.5 text-sm dark:border-blue-500/20 dark:bg-blue-500/10">
                    <span className="font-semibold text-blue-800 dark:text-blue-200">
                      Hadiah ditebus{loyalty?.reward_label ? `: ${loyalty.reward_label}` : ""}
                    </span>
                    <button type="button" onClick={() => void removeReward()} disabled={promoBusy} className="text-rose-600 hover:underline dark:text-rose-300">
                      Lepas
                    </button>
                  </div>
                ) : order.customer_id && loyalty?.available ? (
                  <div className="flex items-center gap-2">
                    <input
                      type="number"
                      min={1}
                      value={pointsInput}
                      onChange={(e) => setPointsInput(e.target.value)}
                      placeholder={`Tukar poin (saldo ${Number(loyalty.balance || 0).toLocaleString("id-ID")})`}
                      className="h-10 flex-1 rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
                    />
                    <button
                      type="button"
                      onClick={() => void applyPoints()}
                      disabled={promoBusy || !pointsInput.trim()}
                      className="h-10 shrink-0 rounded-xl border border-blue-300 px-3 text-sm font-bold text-blue-700 disabled:opacity-50 dark:border-blue-500/30 dark:text-blue-300"
                    >
                      Tukar poin
                    </button>
                  </div>
                ) : order.customer_id && loyalty?.reward_available ? (
                  <button
                    type="button"
                    onClick={() => void applyReward()}
                    disabled={promoBusy}
                    className="h-10 w-full rounded-xl border border-blue-300 text-sm font-bold text-blue-700 disabled:opacity-50 dark:border-blue-500/30 dark:text-blue-300"
                  >
                    Tebus hadiah{loyalty.reward_label ? `: ${loyalty.reward_label}` : ""}
                    {loyalty.reward_value ? ` · −Rp${Number(loyalty.reward_value).toLocaleString("id-ID")}` : ""} 🎉
                  </button>
                ) : null}
              </>
            )}
          </div>
        ) : null}
      </div>

      {order.events?.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="border-b border-slate-100 px-4 py-3 text-xs font-semibold uppercase tracking-wide text-slate-400 dark:border-white/5">
            Riwayat
          </div>
          <div className="divide-y divide-slate-100 dark:divide-white/5">
            {order.events.map((e, i) => (
              <div key={i} className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm">
                <div>
                  <div className="text-slate-900 dark:text-white">
                    {e.description || EVENT_LABEL[e.event_type] || e.event_type}
                  </div>
                  <div className="text-xs text-slate-400">{fmtDateTime(e.created_at)}</div>
                </div>
                {e.amount ? (
                  <span className="shrink-0 font-semibold tabular-nums text-slate-900 dark:text-white">
                    {formatIDR(e.amount)}
                  </span>
                ) : null}
              </div>
            ))}
          </div>
        </div>
      ) : null}

      {unpaid ? (
        <div className="fixed inset-x-0 bottom-0 border-t border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17] md:sticky md:rounded-2xl md:border">
          <div className="mx-auto max-w-xl space-y-3">
            {methods.length > 1 ? (
              <div className="flex flex-wrap gap-1.5">
                {methods.map((m) => (
                  <button
                    key={m.code}
                    type="button"
                    onClick={() => setMethodCode(m.code)}
                    className={cn(
                      "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                      methodCode === m.code
                        ? "border-blue-500 bg-blue-500 text-white"
                        : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                    )}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            ) : null}

            {!selectedIsCash ? (
              <div className="space-y-2">
                <input
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Catatan pembayaran (opsional)"
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm outline-none focus:border-blue-400 dark:border-white/10 dark:bg-white/5"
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

            <div className="flex gap-2">
              {canCancel(order) ? (
                <button
                  type="button"
                  onClick={() => void cancelOrder()}
                  disabled={busy !== null}
                  className="flex h-12 flex-1 items-center justify-center rounded-xl border border-rose-200 text-sm font-bold text-rose-600 disabled:opacity-50 dark:border-rose-500/30 dark:text-rose-300"
                >
                  {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : "Batalkan"}
                </button>
              ) : null}
              <button
                type="button"
                onClick={() => void pay()}
                disabled={busy !== null}
                className="flex h-12 flex-[2] items-center justify-center gap-2 rounded-xl bg-blue-600 text-sm font-bold text-white disabled:opacity-50"
              >
                {busy === "pay" ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                {selectedIsCash
                  ? `Bayar ${(selectedMethod?.label || "tunai").toLowerCase()} ${formatIDR(order.balance_due || order.grand_total)}`
                  : `Catat ${selectedMethod?.label || "pembayaran"}`}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
