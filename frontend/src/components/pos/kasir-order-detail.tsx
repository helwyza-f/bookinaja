"use client";

// Detail satu bon kasir - mirror `kasir_order_detail.dart` mobile. SATU komponen
// utk halaman /admin/kasir/pesanan/[id] dan laci di /admin/pos (embedded), agar
// bentuk & aksinya tak pernah beda lagi. GET/POST /sales-orders/:id/*.
import { confirmAction } from "@/components/ui/confirm-dialog";
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  Ban,
  Check,
  Clock3,
  ExternalLink,
  Image as ImageIcon,
  Loader2,
  Minus,
  MoreVertical,
  Pencil,
  Plus,
  Printer,
  ReceiptText,
  SlidersHorizontal,
  Trash2,
  Undo2,
  Wallet,
  X,
  type LucideIcon,
} from "lucide-react";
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
import { formatIDR as formatNumber, getKasirMethodLabel } from "@/components/pos/pos-format";
import { optionLabelsFromMetadata, splitOptionLabels, parseOptionGroups, parseVariants, sellableVariants } from "@/lib/menu-options";
import { QrisClaimPanel } from "@/components/pos/qris-claim-panel";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { OptionPickerDialog, type OptionPickerTarget } from "@/components/pos/option-picker-dialog";
import { OrderRefundDialog } from "@/components/pos/order-refund-dialog";
import { hasPermission } from "@/lib/admin-access";
import { format } from "date-fns";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { FnBCatalogDialog, type FnBCartItem, type FnBMenuItem } from "@/components/pos/fnb-catalog-dialog";
import { KasirPaymentSheet, type KasirPaymentMethod } from "@/components/pos/kasir-payment-sheet";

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

type PaymentAttempt = {
  id: string;
  method_code: string;
  method_label: string;
  verification_type?: string;
  payment_scope: string;
  amount: number;
  status: string;
  reference_code?: string;
  payer_note?: string;
  admin_note?: string;
  proof_url?: string;
  created_at?: string;
  submitted_at?: string;
  verified_at?: string;
  rejected_at?: string;
};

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
  payment_attempts?: (PaymentAttempt & { pay_amount?: number; reported_at?: string; report_proof_url?: string })[];
  payment_methods?: KasirPaymentMethod[];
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

// Chip hero ala DetailHeroChip mobile: pil putih transparan di atas gradient
// biru, dengan titik warna ber-glow atau ikon.
function DetailChip({
  label,
  dot,
  icon: Icon,
}: {
  label: string;
  dot?: string;
  icon?: LucideIcon;
}) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-white/25 bg-white/15 px-2.5 py-1 text-[11px] font-bold text-white">
      {dot ? (
        <span
          className="h-[7px] w-[7px] shrink-0 rounded-full"
          style={{ backgroundColor: dot, boxShadow: `0 0 4px 1px ${dot}80` }}
        />
      ) : null}
      {Icon ? <Icon className="h-3 w-3 shrink-0 text-white/90" /> : null}
      {label}
    </span>
  );
}

function PendingPaymentAttemptCard({
  attempt,
  processing,
  onDecision,
}: {
  attempt: PaymentAttempt;
  processing: boolean;
  onDecision: (approve: boolean) => void;
}) {
  const scopeLabel = attempt.payment_scope === "deposit" ? "DP" : "Pelunasan";
  // Pratinjau bukti in-place (modal + zoom), paritas mobile - tak buka tab baru.
  const [proofPreview, setProofPreview] = useState(false);
  const [proofZoom, setProofZoom] = useState(false);

  return (
    <div className="rounded-xl border border-blue-200 bg-blue-50/80 p-4 dark:border-blue-500/20 dark:bg-blue-950/20">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-700 dark:text-blue-200">
            Menunggu Verifikasi
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
            {attempt.method_label}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {scopeLabel} · Ref {attempt.reference_code || "-"}
          </p>
        </div>
        <Badge className="rounded-full border-none bg-blue-500 text-white">{scopeLabel}</Badge>
      </div>

      <div className="mt-3 rounded-lg border border-blue-200 bg-white px-3 py-3 dark:border-blue-500/20 dark:bg-[#0f0f17]">
        <div className="text-sm font-semibold text-slate-950 dark:text-white">
          Rp{formatNumber(Number(attempt.amount || 0))}
        </div>
        <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          {attempt.submitted_at
            ? format(new Date(attempt.submitted_at), "dd MMM yyyy, HH:mm")
            : "Menunggu review admin"}
        </div>
        {attempt.payer_note ? (
          <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">{attempt.payer_note}</p>
        ) : null}
        {attempt.proof_url ? (
          <button
            type="button"
            onClick={() => {
              setProofZoom(false);
              setProofPreview(true);
            }}
            className="group mt-3 block w-full overflow-hidden rounded-lg border border-slate-200 bg-slate-50 text-left dark:border-white/10 dark:bg-white/5"
          >
            <img
              src={attempt.proof_url}
              alt="Bukti pembayaran"
              className="h-40 w-full object-cover transition group-hover:opacity-90"
            />
            <span className="flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-slate-600 dark:text-slate-300">
              <ImageIcon className="h-3.5 w-3.5" />
              Ketuk untuk perbesar
            </span>
          </button>
        ) : null}
      </div>

      {attempt.proof_url ? (
        <Dialog
          open={proofPreview}
          onOpenChange={(open) => {
            setProofPreview(open);
            if (!open) setProofZoom(false);
          }}
        >
          <DialogContent className="max-w-3xl overflow-hidden rounded-3xl p-0">
            <DialogHeader className="border-b border-slate-200 px-6 py-4 text-left dark:border-white/10">
              <DialogTitle>Bukti pembayaran</DialogTitle>
              <DialogDescription>Ketuk gambar untuk {proofZoom ? "perkecil" : "perbesar"}.</DialogDescription>
            </DialogHeader>
            <div className="max-h-[75vh] overflow-auto bg-slate-900/95 p-3">
              <img
                src={attempt.proof_url}
                alt="Bukti pembayaran"
                onClick={() => setProofZoom((z) => !z)}
                className={cn(
                  "mx-auto rounded-lg",
                  proofZoom
                    ? "max-w-none cursor-zoom-out"
                    : "max-h-[68vh] w-auto max-w-full cursor-zoom-in object-contain",
                )}
              />
            </div>
            <div className="flex justify-end border-t border-slate-200 px-6 py-3 dark:border-white/10">
              <a
                href={attempt.proof_url}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-200)]"
              >
                Buka di tab baru
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </div>
          </DialogContent>
        </Dialog>
      ) : null}

      {String(attempt.method_code || "").toLowerCase() === "bookinaja_qris_static" ? (
        <div className="mt-3 rounded-lg border border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] px-3 py-3 text-xs leading-5 text-[var(--bookinaja-700)] dark:border-[rgba(74,141,255,0.28)] dark:bg-[rgba(74,141,255,0.1)] dark:text-[var(--bookinaja-200)]">
          Diverifikasi oleh tim Bookinaja. Verifikasi manual tidak tersedia untuk
          QRIS Bookinaja.
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <Button
            onClick={() => onDecision(true)}
            disabled={processing}
            className="h-10 flex-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
          >
            Verifikasi
          </Button>
          <Button
            variant="outline"
            onClick={() => onDecision(false)}
            disabled={processing}
            className="h-10 flex-1 rounded-lg border-red-200 text-red-600 hover:bg-red-50"
          >
            Tolak
          </Button>
        </div>
      )}
    </div>
  );
}

export function KasirOrderDetail({
  orderId: id,
  embedded = false,
  onClose,
  onChanged,
}: {
  orderId: string;
  /** Di dalam laci /admin/pos: tombol tutup menggantikan tautan kembali. */
  embedded?: boolean;
  onClose?: () => void;
  /** Data pesanan berubah → pemanggil menyegarkan daftarnya. */
  onChanged?: () => void;
}) {
  const [order, setOrder] = useState<Order | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"pending" | "cancel" | null>(null);
  // Refund: null = tertutup; "refund" sebagian/penuh; "cancel" = batalkan & refund penuh.
  const [refundMode, setRefundMode] = useState<"refund" | "cancel" | null>(null);
  const [refundPreset, setRefundPreset] = useState<{ amount?: number; reason?: string; onDone?: () => void }>({});
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteReason, setDeleteReason] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [addLoading, setAddLoading] = useState(false);
  const [menuItems, setMenuItems] = useState<FnBMenuItem[]>([]);
  const [attemptBusy, setAttemptBusy] = useState<string | null>(null);
  const [autoPrintPending, setAutoPrintPending] = useState(false);
  const [promoBusy, setPromoBusy] = useState(false);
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

  // Muat ulang tanpa skeleton: data lama tetap tampil (sheet bayar & dialog yang
  // sedang terbuka tak ikut hilang) sampai yang baru datang.
  const refreshSilently = useCallback(async () => {
    try {
      const res = await api.get(`/sales-orders/${id}`);
      if (res.data) setOrder(res.data);
    } catch {
      /* biarkan data lama */
    }
  }, [id]);
  // Setelah aksi di sini: segarkan detail + daftar milik pemanggil.
  const reload = async () => {
    await refreshSilently();
    onChanged?.();
  };

  const canCancel = (o: Order) => {
    const hasMoneyIn = o.paid_amount > 0 || o.payment_status === "partial_paid" || o.payment_status === "settled";
    if (hasMoneyIn) return false;
    return o.status === "open" || o.status === "pending_payment";
  };

  const verifyAttempt = async (attemptId: string, approve: boolean) => {
    setAttemptBusy(attemptId);
    try {
      await api.post(`/sales-orders/payment-attempts/${attemptId}/${approve ? "verify" : "reject"}`, { notes: "" });
      toast.success(approve ? "Pembayaran manual diverifikasi" : "Pembayaran manual ditolak");
      await reload();
    } catch (e) {
      toast.error(errMsg(e, "Gagal memproses verifikasi"));
    } finally {
      setAttemptBusy(null);
    }
  };

  const markPending = async () => {
    if (!order) return;
    setBusy("pending");
    try {
      await api.post(`/sales-orders/${order.id}/checkout`, {
        payment_method: order.payment_method || "",
        notes: order.notes || "",
      });
      toast.success("Pesanan ditandai menunggu pembayaran");
      await reload();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menandai pesanan"));
    } finally {
      setBusy(null);
    }
  };

  const openAddItems = async () => {
    setAddLoading(true);
    try {
      const res = await api.get("/fnb");
      setMenuItems(Array.isArray(res.data) ? res.data : res.data?.items || []);
      setAddOpen(true);
    } catch (e) {
      toast.error(errMsg(e, "Gagal memuat menu"));
    } finally {
      setAddLoading(false);
    }
  };

  const addItems = async (cart: FnBCartItem[]) => {
    if (!order) return;
    for (const item of cart) {
      await api.post(`/sales-orders/${order.id}/items`, {
        item_name: item.name,
        item_type: "fnb",
        quantity: item.quantity,
        unit_price: item.price,
        // Tautan katalog → stok terpotong + opsi menu dihitung server.
        fnb_item_id: item.id,
        ...(item.choice_ids?.length ? { choice_ids: item.choice_ids } : {}),
      });
    }
    toast.success("Item ditambahkan");
    await reload();
  };

  const applyPromo = async (code: string) => {
    if (!order || !code.trim()) return;
    setPromoBusy(true);
    try {
      await api.post(`/sales-orders/${order.id}/apply-promo`, { code: code.trim() });
      toast.success("Promo diterapkan");
      await reload();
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
      await reload();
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
      await reload();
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
      await reload();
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
      await reload();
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
      await reload();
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
      await reload();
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

  const removeItem = async (it: OrderItem) => {
    if (!(await confirmAction({ title: `Hapus ${it.quantity}× ${it.item_name}?`, description: "Item ini dikeluarkan dari pesanan.", confirmLabel: "Hapus", destructive: true }))) return;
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
    if (!(await confirmAction({ title: `Batalkan pesanan ${order.order_number}?`, cancelLabel: "Kembali", confirmLabel: "Ya, batalkan", destructive: true }))) return;
    setBusy("cancel");
    try {
      await api.post(`/sales-orders/${order.id}/cancel`);
      toast.success("Pesanan dibatalkan");
      await reload();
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
      if (embedded) {
        setDeleteOpen(false);
        onChanged?.();
        onClose?.();
      } else {
        router.push("/admin/pos");
      }
    } catch (e) {
      toast.error("Gagal menghapus", { description: errMsg(e, "") || undefined });
    } finally {
      setDeleting(false);
    }
  };
  // Pembayaran QRIS (webhook) / aksi dari perangkat lain → muat ulang otomatis.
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

  // Cetak otomatis setelah lunas: tunggu data lunas masuk dulu supaya status di
  // nota benar, bukan snapshot sebelum bayar.
  const settledNow = !!order && Number(order.balance_due || 0) <= 0;
  useEffect(() => {
    if (!autoPrintPending || !settledNow || !receiptBooking) return;
    setAutoPrintPending(false);
    api
      .get("/admin/receipt-settings")
      .then(({ data }) => (data?.printer_auto_print ? printReceiptBluetooth(data, receiptBooking) : undefined))
      .catch(() => {});
  }, [autoPrintPending, settledNow, receiptBooking]);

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

  const canOperate = hasPermission(sessionUser, ["pos.order.add", "pos.checkout", "pos.cash.settle"]);
  const canAddItems = editable && hasPermission(sessionUser, ["fnb.create", "fnb.update", "fnb.delete"]);
  const pendingAttempts = (order.payment_attempts || []).filter(
    (a) => a.status === "submitted" || a.status === "awaiting_verification",
  );
  const canPay = unpaid && canOperate && Number(order.balance_due || 0) > 0;
  const canMarkPending = canOperate && order.status === "open" && unpaid && order.items.length > 0;
  const showCancel = canCancel(order) && canOperate;
  const methodLabel = getKasirMethodLabel(order.payment_method || "", order.payment_method_label || "");
  const statusLabel =
    order.status === "cancelled"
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
            : "Lunas";
  const statusDot = order.status === "cancelled" ? "#FB7185" : unpaid ? "#FBBF24" : "#34D399";
  const heroButton =
    "flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white/80 transition hover:bg-white/15 hover:text-white";

  return (
    <div
      className={cn(
        "font-plus-jakarta",
        embedded ? "flex min-h-full flex-col" : "mx-auto max-w-xl p-4 pb-28 md:p-6",
      )}
    >
      {!embedded ? (
        <Link
          href="/admin/pos"
          className="mb-4 inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"
        >
          <ArrowLeft className="h-4 w-4" /> Pesanan
        </Link>
      ) : null}

      {/* Hero gradient brand (paritas DetailHero mobile). Aksi jarang & berisiko
          (refund, batalkan, hapus) ada di menu titik tiga, sama seperti app. */}
      <div
        className={cn(
          "bg-gradient-to-br from-[#1C47C9] to-[#12224A] px-4 py-4 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]",
          embedded ? "" : "rounded-2xl",
        )}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DetailChip label={statusLabel} dot={statusDot} />
              {order.paid_amount > 0 && methodLabel ? <DetailChip label={methodLabel} icon={Wallet} /> : null}
              {order.channel === "dinein" || order.table_label?.trim() ? (
                <DetailChip label={order.table_label?.trim() ? formatTableLabel(order.table_label.trim()) : "Pesan di Meja"} />
              ) : order.channel === "takeaway" ? (
                <DetailChip label="Bawa pulang" />
              ) : null}
            </div>
            <h2 className="mt-3 truncate text-xl font-extrabold tracking-tight text-white">{order.order_number}</h2>
            <p className="mt-0.5 text-xs font-medium text-white/70">
              {fmtDateTime(order.created_at)}
              {order.customer_name ? ` · ${order.customer_name}` : ""}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            {canRefund || canDeleteOrder || canMarkPending ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label="Aksi lainnya" className={heroButton}>
                    <MoreVertical className="h-5 w-5" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 rounded-2xl p-2 dark:bg-[#0f0f17]">
                  {canMarkPending ? (
                    <DropdownMenuItem className="rounded-xl" disabled={busy !== null} onClick={() => void markPending()}>
                      <Clock3 /> Tandai menunggu bayar
                    </DropdownMenuItem>
                  ) : null}
                  {canRefund ? (
                    <DropdownMenuItem
                      className="rounded-xl"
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
                    >
                      <Undo2 />
                      {cancelledWithFunds
                        ? "Kembalikan dana"
                        : overpaid > 0
                          ? "Kembalikan kelebihan bayar"
                          : "Refund sebagian"}
                    </DropdownMenuItem>
                  ) : null}
                  {canRefund && !cancelledWithFunds ? (
                    <DropdownMenuItem variant="destructive" className="rounded-xl" onClick={() => openRefund("cancel")}>
                      <Ban /> Batalkan & refund
                    </DropdownMenuItem>
                  ) : null}
                  {canDeleteOrder ? (
                    <DropdownMenuItem
                      variant="destructive"
                      className="rounded-xl"
                      onClick={() => {
                        setDeleteReason("");
                        setDeleteOpen(true);
                      }}
                    >
                      <Trash2 /> Hapus dari laporan
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
            {embedded && onClose ? (
              <button type="button" aria-label="Tutup" onClick={onClose} className={heroButton}>
                <X className="h-5 w-5" />
              </button>
            ) : null}
          </div>
        </div>
      </div>

      <div className={cn("space-y-4", embedded ? "flex-1 p-4 sm:p-6" : "mt-4")}>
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
                      void reload();
                    }}
                  />
                ) : null}
              </DialogContent>
            </Dialog>
          </div>
        );
      })()}

      {pendingAttempts.map((attempt) => (
        <PendingPaymentAttemptCard
          key={attempt.id}
          attempt={attempt}
          processing={attemptBusy === attempt.id}
          onDecision={(approve) => void verifyAttempt(attempt.id, approve)}
        />
      ))}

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
                await reload();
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
            className="h-11 w-full justify-center rounded-xl"
          />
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
          else void reload();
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

      </div>

      {/* Bilah aksi bawah (paritas mobile): batalkan · tambah item · bayar. */}
      {canPay || canAddItems || showCancel ? (
        <div
          className={cn(
            "border-t border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]",
            embedded
              ? "sticky bottom-0 z-10"
              : "fixed inset-x-0 bottom-0 z-10 md:sticky md:mt-4 md:rounded-2xl md:border",
          )}
        >
          <div className="mx-auto flex max-w-xl items-center gap-2">
            {showCancel ? (
              <button
                type="button"
                onClick={() => void cancelOrder()}
                disabled={busy !== null}
                aria-label="Batalkan pesanan"
                title="Batalkan pesanan"
                className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-rose-200 text-rose-600 disabled:opacity-50 dark:border-rose-500/30 dark:text-rose-300"
              >
                {busy === "cancel" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Ban className="h-5 w-5" />}
              </button>
            ) : null}
            {canAddItems ? (
              <button
                type="button"
                onClick={() => void openAddItems()}
                disabled={addLoading}
                className="flex h-12 flex-1 items-center justify-center gap-1.5 rounded-xl border border-blue-300 text-sm font-bold text-blue-700 disabled:opacity-50 dark:border-blue-500/30 dark:text-blue-300"
              >
                {addLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-5 w-5" />}
                Tambah item
              </button>
            ) : null}
            {canPay ? (
              <button
                type="button"
                onClick={() => setPayOpen(true)}
                disabled={pendingAttempts.length > 0}
                className="flex h-12 flex-[1.4] items-center justify-center gap-1.5 rounded-xl bg-blue-600 text-sm font-bold text-white disabled:opacity-50"
              >
                <ReceiptText className="h-5 w-5" />
                Bayar {formatIDR(order.balance_due)}
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      <KasirPaymentSheet
        open={payOpen}
        onOpenChange={setPayOpen}
        orderId={order.id}
        total={Number(order.balance_due || 0)}
        methods={order.payment_methods || []}
        canSettleCash={hasPermission(sessionUser, "pos.cash.settle")}
        onDone={reload}
        onSettled={() => setAutoPrintPending(true)}
        onPrint={printReceipt}
      />
      <FnBCatalogDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        menuItems={menuItems}
        onConfirmOrder={addItems}
        withOptions
      />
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

