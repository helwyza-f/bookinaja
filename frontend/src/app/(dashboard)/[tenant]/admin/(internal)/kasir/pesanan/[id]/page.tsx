"use client";

// Detail satu bon kasir - mirror `kasir_order_detail.dart` mobile. Bon terbuka
// bisa dibayar tunai atau dibatalkan di sini. GET/POST /sales-orders/:id/*.
import { use, useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, Check, Loader2, Minus, Pencil, Plus, Printer, SlidersHorizontal, Trash2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { formatTableLabel } from "@/lib/table-label";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { tenantOrdersChannel } from "@/lib/realtime/channels";
import { PromoPicker } from "@/components/pos/promo-picker";
import { ReceiptShareButton } from "@/components/pos/receipt-share";
import { printReceiptBluetooth, type ReceiptBooking } from "@/lib/receipt";
import { cn } from "@/lib/utils";
import { uploadImage } from "@/lib/upload";
import { getKasirMethodLabel } from "@/components/pos/pos-format";
import { optionLabelsFromMetadata, splitOptionLabels, parseOptionGroups, parseVariants, sellableVariants } from "@/lib/menu-options";
import { QrisClaimPanel } from "@/components/pos/qris-claim-panel";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { OptionPickerDialog, type OptionPickerTarget } from "@/components/pos/option-picker-dialog";
import { OrderRefundDialog } from "@/components/pos/order-refund-dialog";
import { hasPermission } from "@/lib/admin-access";
import { Ban, Undo2 } from "lucide-react";

// Id pilihan opsi tersimpan di metadata baris (utk buka ulang pemilih).
const choiceIdsOf = (metadata: unknown): string[] => {
  let m = metadata;
  if (typeof m === "string") {
    try {
      m = JSON.parse(m);
    } catch {
      return [];
    }
  }
  const opts = (m as { options?: { choice_id?: string }[] } | null)?.options;
  return Array.isArray(opts) ? opts.map((o) => String(o.choice_id || "")).filter(Boolean) : [];
};

const formatIDR = (n: number) => `Rp${Math.round(n).toLocaleString("id-ID")}`;

type OrderItem = {
  id?: string;
  fnb_item_id?: string | null;
  metadata?: unknown;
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
  actor_type?: string;
  actor_name?: string;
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
  refunded_amount?: number;
  balance_due: number;
  discount_amount?: number;
  promo_code?: string;
  promo_name?: string;
  reward_redeemed_at?: string | null;
  loyalty_points_used?: number;
  channel: string;
  table_label?: string;
  created_by_name?: string;
  customer_id?: string;
  customer_name?: string;
  customer_phone?: string;
  notes?: string;
  payment_method?: string; // kode metode (cash, qris_…, custom_…)
  payment_attempts?: { id: string; status: string; amount: number; pay_amount?: number; reported_at?: string; report_proof_url?: string }[];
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

// Pelaku event riwayat - paritas _eventToTl mobile: "dibuat" tanpa pelaku
// diturunkan dari pesanan (staf pembuat utk kasir, nama pemesan utk lainnya).
function eventActor(
  e: { event_type: string; actor_name?: string; actor_type?: string },
  o: { channel: string; customer_name?: string; created_by_name?: string },
): string {
  const actor = (e.actor_name || "").trim();
  if (actor) return actor;
  const customer = (o.customer_name || "").trim();
  if (e.actor_type === "customer") return customer || "Customer";
  if (e.event_type === "created") {
    if (o.channel === "kasir" && (o.created_by_name || "").trim()) return (o.created_by_name || "").trim();
    if (customer) return customer;
    if (o.channel !== "kasir") return "Customer";
  }
  return "";
}

const EVENT_LABEL: Record<string, string> = {
  created: "Pesanan dibuat",
  item_added: "Item ditambah",
  item_updated: "Item diubah",
  item_removed: "Item dihapus",
  payment: "Pembayaran",
  payment_submitted: "Bukti bayar diunggah",
  payment_rejected: "Pembayaran ditolak",
  fulfillment: "Penyiapan",
  closed: "Ditutup",
  cancelled: "Dibatalkan",
};

export default function KasirPesananDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"pay" | "cancel" | null>(null);
  // Refund: null = tertutup; "refund" sebagian/penuh; "cancel" = batalkan & refund penuh.
  const [refundMode, setRefundMode] = useState<"refund" | "cancel" | null>(null);
  const [refundPreset, setRefundPreset] = useState<{ amount?: number; reason?: string; onDone?: () => void }>({});
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [methods, setMethods] = useState<PaymentMethod[]>([]);
  const [methodCode, setMethodCode] = useState("cash");
  const [note, setNote] = useState("");
  const [promoBusy, setPromoBusy] = useState(false);
  const [proofUrl, setProofUrl] = useState("");
  const [uploadingProof, setUploadingProof] = useState(false);
  const [printingReceipt, setPrintingReceipt] = useState(false);
  const [completing, setCompleting] = useState(false);
  const [claimOpen, setClaimOpen] = useState(false);
  // Loyalti pelanggan di order ini - type-aware: poin (tukar poin) / stempel penuh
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
            label: String(m.display_name || m.label || m.name || m.code || ""),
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
        toast.success(`Lunas: ${formatIDR(order.balance_due || order.grand_total)}`);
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

  // ── Ubah / hapus item bon terbuka ─────────────────────────────────────────
  const [itemBusy, setItemBusy] = useState<string | null>(null);
  const [editingItems, setEditingItems] = useState(false);
  const [optTarget, setOptTarget] = useState<(OptionPickerTarget & { itemId: string }) | null>(null);
  const errMsg = (e: unknown, fb: string) =>
    (e as { response?: { data?: { error?: string } } })?.response?.data?.error || fb;

  const putItem = async (it: OrderItem, qty: number, extra?: { choice_ids?: string[]; fnb_item_id?: string }) => {
    if (!order || !it.id) return;
    setItemBusy(it.id);
    try {
      if (qty <= 0) {
        await api.delete(`/sales-orders/${order.id}/items/${it.id}`);
        toast.success("Item dihapus");
      } else {
        await api.put(`/sales-orders/${order.id}/items/${it.id}`, {
          item_name: it.item_name,
          item_type: "fnb",
          quantity: qty,
          unit_price: it.unit_price,
          fnb_item_id: extra?.fnb_item_id || it.fnb_item_id || undefined,
          ...(extra?.choice_ids ? { choice_ids: extra.choice_ids } : {}),
        });
      }
      await load();
    } catch (e) {
      const msg = errMsg(e, "Gagal mengubah item");
      // Mengurangi item pesanan yg sudah dibayar → kembalikan selisihnya dulu
      // lewat refund, lalu ulangi perubahan item (sama dgn app).
      if (msg.includes("kurangi lewat refund") && canRefund && qty < it.quantity) {
        const unit = it.quantity > 0 ? Math.round(Number(it.subtotal || it.unit_price * it.quantity) / it.quantity) : it.unit_price;
        const diff = Math.round(order.paid_amount - (order.grand_total - unit * (it.quantity - qty)));
        if (diff > 0) {
          setRefundPreset({ amount: diff, reason: `Item dikurangi: ${it.item_name}`, onDone: () => void putItem(it, qty, extra) });
          setRefundMode("refund");
          return;
        }
      }
      toast.error(msg);
    } finally {
      setItemBusy(null);
    }
  };

  const removeItem = (it: OrderItem) => {
    if (!window.confirm(`Hapus ${it.quantity}× ${it.item_name} dari pesanan?`)) return;
    void putItem(it, 0);
  };

  // Ubah opsi/varian: cari menu induk di katalog lalu buka pemilih terisi.
  const editOptions = async (it: OrderItem) => {
    if (!it.id || !it.fnb_item_id) return;
    setItemBusy(it.id);
    try {
      const res = await api.get("/fnb");
      const raw: Record<string, unknown>[] = Array.isArray(res.data) ? res.data : res.data?.items || [];
      const parent = raw.find(
        (m) =>
          String(m.id) === it.fnb_item_id ||
          parseVariants(m.variants).some((v) => v.id === it.fnb_item_id),
      );
      const groups = parent ? parseOptionGroups(parent.option_groups) : [];
      const variants = parent ? sellableVariants(parseVariants(parent.variants)) : [];
      if (!parent || (!groups.length && !variants.length)) {
        toast.error("Menu ini tak punya opsi / varian");
        return;
      }
      setOptTarget({
        itemId: it.id,
        id: String(parent.id),
        name: String(parent.name || it.item_name),
        price: Number(parent.price || 0),
        groups,
        variants: variants.map((v) => ({ id: v.id, name: v.name, price: v.price, optionOverrides: v.option_overrides })),
        edit: { key: it.id, choiceIds: choiceIdsOf(it.metadata), qty: it.quantity, variantId: it.fnb_item_id },
      });
    } catch (e) {
      toast.error(errMsg(e, "Gagal memuat menu"));
    } finally {
      setItemBusy(null);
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
  const router = useRouter();
  // Aturan refund/hapus - sama dgn app (PosOrder.canRefund, _canDeleteOrder).
  const paidAmount = Number(order?.paid_amount || 0);
  const canRefund = paidAmount > 0 && hasPermission(sessionUser, "orders.cancel");
  const cancelledWithFunds = paidAmount > 0 && order?.status === "cancelled";
  const overpaid = order && paidAmount > Number(order.grand_total || 0) ? paidAmount - Number(order.grand_total || 0) : 0;
  const canDeleteOrder =
    !!order && ["completed", "closed", "cancelled"].includes(order.status) && hasPermission(sessionUser, "orders.delete");
  const openRefund = (mode: "refund" | "cancel", preset: { amount?: number; reason?: string; onDone?: () => void } = {}) => {
    setRefundPreset(preset);
    setRefundMode(mode);
  };
  const deleteOrder = async () => {
    if (!order || !deleteReason.trim()) return;
    setDeleting(true);
    try {
      await api.delete(`/sales-orders/${order.id}`, { data: { reason: deleteReason.trim() } });
      toast.success("Order dihapus dari laporan");
      router.push("/admin/pos");
    } catch (e) {
      toast.error("Gagal menghapus", { description: errMsg(e, "") || undefined });
    } finally {
      setDeleting(false);
    }
  };
  // Pembayaran QRIS (webhook) / aksi dari perangkat lain → muat ulang otomatis
  // tanpa skeleton (data lama tetap tampil sampai yang baru datang).
  const refreshSilently = async () => {
    try {
      const res = await api.get(`/sales-orders/${id}`);
      if (res.data) setOrder(res.data);
    } catch {
      /* biarkan data lama */
    }
  };
  const realtimeTenantId = sessionUser?.tenant_id || "";
  useRealtime({
    enabled: Boolean(realtimeTenantId),
    channels: realtimeTenantId ? [tenantOrdersChannel(realtimeTenantId)] : [],
    onEvent: (event) => {
      if (String(event.refs?.order_id || "") === id) void refreshSilently();
    },
    onReconnect: () => void refreshSilently(),
  });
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
            : order.payment_status === "unpaid" || order.status === "open" || Number(order.balance_due || 0) > 0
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

  // Self-order QR meja menunggu QRIS = status pending_payment → tetap belum
  // dibayar selama masih ada sisa tagihan.
  const unpaid =
    order.status === "open" ||
    order.payment_status === "unpaid" ||
    (order.status !== "cancelled" && order.status !== "completed" && Number(order.balance_due || 0) > 0);
  // Item bisa diubah selama bon belum ditutup/dibatalkan (server menjaga sisanya).
  const editable = !["completed", "cancelled"].includes(order.status);

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pb-28 md:p-6">
      <Link
        href="/admin/pos"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
      >
        <ArrowLeft className="h-4 w-4" /> Pesanan
      </Link>

      {(() => {
        // Pelanggan lapor "sudah bayar QRIS tapi belum terdeteksi" → kasir cek
        // bukti/mutasi lalu catat klaim (pesanan belum lunas sebelum itu).
        const rep = unpaid ? order.payment_attempts?.find((a) => a.reported_at && a.status !== "paid" && a.status !== "claimed") : undefined;
        if (!rep) return null;
        return (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
            <div className="font-bold">Pelanggan lapor sudah bayar QRIS</div>
            <div className="mt-1 text-xs leading-5">
              Belum terdeteksi otomatis. Tagihan Rp{Number(rep.amount || 0).toLocaleString("id-ID")}
              {rep.pay_amount && rep.pay_amount !== rep.amount
                ? ` · di HP pelanggan Rp${Number(rep.pay_amount).toLocaleString("id-ID")} (termasuk kode unik)`
                : ""}
              . Cek bukti di HP pelanggan, lalu catat bila benar berhasil.
              {rep.report_proof_url ? (
                <>
                  {" "}
                  <a href={rep.report_proof_url} target="_blank" rel="noreferrer" className="font-semibold underline">
                    Lihat bukti
                  </a>
                </>
              ) : null}
            </div>
            <button
              type="button"
              onClick={() => setClaimOpen(true)}
              className="mt-3 rounded-xl bg-amber-500 px-3 py-2 text-xs font-bold text-white hover:bg-amber-600"
            >
              Catat sudah bayar
            </button>
            <Dialog open={claimOpen} onOpenChange={setClaimOpen}>
              <DialogContent className="max-w-sm">
                <DialogTitle className="sr-only">Catat QRIS sudah bayar</DialogTitle>
                {claimOpen ? (
                  <QrisClaimPanel
                    orderId={order.id}
                    payAmount={rep.pay_amount || rep.amount}
                    billAmount={rep.amount}
                    onClose={() => setClaimOpen(false)}
                    onClaimed={() => {
                      setClaimOpen(false);
                      void load();
                    }}
                  />
                ) : null}
              </DialogContent>
            </Dialog>
          </div>
        );
      })()}

      <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-base font-bold text-slate-900 dark:text-white">{order.order_number}</div>
            <div className="mt-0.5 text-xs text-slate-400">{fmtDateTime(order.created_at)}</div>
          </div>
          <span
            className={cn(
              "rounded-full px-2.5 py-1 text-[11px] font-bold",
              order.status === "cancelled"
                ? "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300"
                : unpaid
                  ? "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300"
                  : "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
            )}
          >
            {order.status === "cancelled"
              ? order.payment_status === "refunded"
                ? "Dibatalkan · dikembalikan"
                : cancelledWithFunds
                  ? "Dibatalkan · perlu refund"
                  : "Dibatalkan"
              : order.status === "completed"
              ? "Selesai"
              : unpaid
                ? "Belum dibayar"
                : order.status === "paid" || order.status === "open"
                  ? // Lunas tapi bon belum ditutup - paritas mobile.
                    order.table_label?.trim() || order.channel === "dinein"
                    ? "Lunas · belum diantar"
                    : "Lunas · terbuka"
                  : "Lunas"}
          </span>
        </div>
        {order.customer_name || order.table_label ? (
          <div className="mt-2 text-xs text-slate-500 dark:text-slate-400">
            {order.customer_name || ""}
            {order.customer_name && order.table_label ? " · " : ""}
            {order.table_label ? formatTableLabel(order.table_label) : ""}
          </div>
        ) : null}
      </div>

      {/* Lunas tapi belum selesai → satu penanda "sudah diantar/diambil"
          (= tutup bon). Customer ikut melihat status selesai. */}
      {!["completed", "cancelled"].includes(order.status) && order.balance_due <= 0 && order.paid_amount > 0 ? (
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50/60 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/5">
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            {order.channel === "dinein" || order.table_label
              ? "Antar pesanan ke meja"
              : order.channel === "takeaway"
                ? "Serahkan pesanan ke customer"
                : "Pesanan sudah lunas"}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Tandai setelah pesanan diserahkan. Customer akan melihat pesanannya selesai.
          </div>
          <button
            type="button"
            disabled={completing}
            onClick={async () => {
              setCompleting(true);
              try {
                await api.post(`/sales-orders/${order.id}/close`);
                toast.success("Pesanan selesai");
                const res = await api.get(`/sales-orders/${order.id}`);
                if (res.data) setOrder(res.data);
              } catch (e) {
                toast.error((e as { response?: { data?: { error?: string } } }).response?.data?.error || "Gagal menandai selesai");
              } finally {
                setCompleting(false);
              }
            }}
            className="mt-3 flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-emerald-600 text-sm font-bold text-white transition hover:bg-emerald-700 disabled:opacity-50"
          >
            {completing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
            {order.channel === "dinein" || order.table_label
              ? "Sudah diantar"
              : order.channel === "takeaway"
                ? "Sudah diambil"
                : "Tandai selesai"}
          </button>
        </div>
      ) : null}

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

      {/* Aksi lanjutan (padanan menu titik-3 di app): refund, batalkan &
          refund, hapus dari laporan. PIN manajer diminta otomatis. */}
      {canRefund || canDeleteOrder ? (
        <div className="flex flex-wrap items-center justify-end gap-2">
          {canRefund ? (
            <button
              type="button"
              onClick={() =>
                openRefund(
                  "refund",
                  cancelledWithFunds
                    ? { amount: paidAmount, reason: "Dibayar setelah pesanan dibatalkan" }
                    : overpaid > 0
                      ? { amount: overpaid, reason: "Kelebihan bayar" }
                      : {},
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-slate-600 transition hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"
            >
              <Undo2 className="h-3.5 w-3.5" />
              {cancelledWithFunds ? "Kembalikan dana" : overpaid > 0 ? "Kembalikan kelebihan bayar" : "Refund sebagian"}
            </button>
          ) : null}
          {canRefund && !cancelledWithFunds ? (
            <button
              type="button"
              onClick={() => openRefund("cancel")}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              <Ban className="h-3.5 w-3.5" />
              Batalkan & refund
            </button>
          ) : null}
          {canDeleteOrder ? (
            <button
              type="button"
              onClick={() => {
                setDeleteReason("");
                setDeleteOpen(true);
              }}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg px-3 text-xs font-semibold text-rose-600 transition hover:bg-rose-50 dark:hover:bg-rose-500/10"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Hapus dari laporan
            </button>
          ) : null}
        </div>
      ) : null}

      <OrderRefundDialog
        open={refundMode !== null}
        onOpenChange={(v) => !v && setRefundMode(null)}
        order={order}
        cancel={refundMode === "cancel"}
        initialAmount={refundPreset.amount}
        initialReason={refundPreset.reason}
        onDone={() => {
          if (refundPreset.onDone) refundPreset.onDone();
          else void load();
        }}
      />

      <Dialog open={deleteOpen} onOpenChange={(v) => !deleting && setDeleteOpen(v)}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Hapus order?</DialogTitle>
          <p className="text-sm leading-6 text-slate-600 dark:text-slate-300">
            Transaksi akan dihapus dari SEMUA laporan (omzet, transaksi, dll) secara permanen. Tindakan ini TIDAK BISA
            dibalikkan.
          </p>
          <input
            autoFocus
            value={deleteReason}
            onChange={(e) => setDeleteReason(e.target.value)}
            placeholder="Alasan hapus (wajib)"
            className="h-11 w-full rounded-xl border border-slate-200 bg-transparent px-3 text-sm outline-none focus:border-rose-500 dark:border-white/10"
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setDeleteOpen(false)}
              disabled={deleting}
              className="h-10 rounded-xl px-4 text-sm font-semibold text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5"
            >
              Batal
            </button>
            <button
              type="button"
              onClick={() => void deleteOrder()}
              disabled={deleting || !deleteReason.trim()}
              className="flex h-10 items-center gap-2 rounded-xl bg-rose-600 px-4 text-sm font-bold text-white hover:bg-rose-700 disabled:opacity-50"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Hapus permanen
            </button>
          </div>
        </DialogContent>
      </Dialog>

      <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-center border-b border-slate-100 px-4 py-2 dark:border-white/5">
          <span className="flex-1 text-xs font-semibold uppercase tracking-wide text-slate-400">Item</span>
          {editable && order.items.some((x) => x.id) ? (
            <button
              type="button"
              onClick={() => setEditingItems((v) => !v)}
              className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
            >
              {editingItems ? <Check className="h-3.5 w-3.5" /> : <Pencil className="h-3.5 w-3.5" />}
              {editingItems ? "Selesai" : "Ubah"}
            </button>
          ) : null}
        </div>
        <div className="divide-y divide-slate-100 dark:divide-white/5">
          {order.items.map((it, i) => {
            const labels = optionLabelsFromMetadata(it.metadata);
            const sp = splitOptionLabels(labels);
            const optLine = [...sp.free, ...sp.paid.map((p) => `+ ${p.name} ${Math.round(p.delta).toLocaleString("id-ID")}`)].join(" · ");
            const editing = editingItems && editable && !!it.id;
            const busyRow = itemBusy === it.id;
            return (
              <div key={it.id || i} className="px-4 py-2.5">
                <div className="flex items-start gap-2">
                  {!editing ? (
                    <span className="w-7 shrink-0 text-sm font-bold text-blue-600 dark:text-blue-300">{it.quantity}×</span>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-semibold text-slate-900 dark:text-white">{it.item_name}</div>
                    {optLine ? <div className="text-xs text-slate-400">{optLine}</div> : null}
                    {it.quantity > 1 && !editing ? <div className="text-xs text-slate-400">@ {formatIDR(it.unit_price)}</div> : null}
                  </div>
                  <span className="shrink-0 text-sm font-bold tabular-nums text-slate-900 dark:text-white">
                    {formatIDR(it.subtotal)}
                  </span>
                </div>
                {editing ? (
                  <div className={cn("mt-1.5 flex items-center gap-1", busyRow && "pointer-events-none opacity-50")}>
                    {it.fnb_item_id && labels.length ? (
                      <button
                        type="button"
                        onClick={() => void editOptions(it)}
                        className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1.5 text-xs font-semibold text-blue-600 hover:bg-blue-50 dark:text-blue-300 dark:hover:bg-blue-500/10"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        Opsi
                      </button>
                    ) : null}
                    <div className="ml-auto flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => (it.quantity <= 1 ? removeItem(it) : void putItem(it, it.quantity - 1))}
                        aria-label={it.quantity <= 1 ? "Hapus" : "Kurangi"}
                        className={cn(
                          "flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 dark:bg-white/10",
                          it.quantity <= 1 ? "text-red-500" : "text-slate-700 dark:text-slate-200",
                        )}
                      >
                        {it.quantity <= 1 ? <Trash2 className="h-4 w-4" /> : <Minus className="h-4 w-4" />}
                      </button>
                      <span className="w-9 text-center text-sm font-bold tabular-nums">{it.quantity}</span>
                      <button
                        type="button"
                        onClick={() => void putItem(it, it.quantity + 1)}
                        aria-label="Tambah"
                        className="flex h-9 w-9 items-center justify-center rounded-lg bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200"
                      >
                        <Plus className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ) : null}
              </div>
            );
          })}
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
        {Number(order.refunded_amount || 0) > 0 ? (
          <div className="flex items-center justify-between px-4 pb-3 text-xs text-amber-600 dark:text-amber-400">
            <span>Dikembalikan</span>
            <span className="tabular-nums">{formatIDR(Number(order.refunded_amount))}</span>
          </div>
        ) : null}
        {overpaid > 0 && order.status !== "cancelled" ? (
          <div className="flex items-center justify-between px-4 pb-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <span>Kelebihan bayar</span>
            <span className="tabular-nums">{formatIDR(overpaid)}</span>
          </div>
        ) : null}
        {cancelledWithFunds ? (
          <div className="flex items-center justify-between px-4 pb-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
            <span>Status</span>
            <span>Dibatalkan · perlu refund</span>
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
                      ? "Tukar poin sedang dipakai, lepas poin dulu untuk memakai promo."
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
                  <div className="text-xs text-slate-400">
                    {fmtDateTime(e.created_at)}
                    {eventActor(e, order) ? ` · oleh ${eventActor(e, order)}` : ""}
                  </div>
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
      <OptionPickerDialog
        target={optTarget}
        onClose={() => setOptTarget(null)}
        onConfirm={(choiceIds, qty, variantId) => {
          const t = optTarget;
          const it = order.items.find((x) => x.id === t?.itemId);
          setOptTarget(null);
          if (it) void putItem(it, qty, { choice_ids: choiceIds, fnb_item_id: variantId || t?.id });
        }}
      />
    </div>
  );
}

