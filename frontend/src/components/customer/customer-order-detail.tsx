"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import {
  Check,
  History,
  Info,
  ReceiptText,
  StickyNote,
  Undo2,
  UtensilsCrossed,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { useConfirm } from "@/components/ui/confirm-dialog";
import { formatTableLabel } from "@/lib/table-label";
import { optionLabelsFromMetadata } from "@/lib/menu-options";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { customerOrderChannel, customerOrdersChannel } from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  matchesRealtimePrefix,
  type RealtimeEvent,
} from "@/lib/realtime/event-types";
import { BkCard, KVRow, SectionTitle, StatusPill, rupiah, ink3 } from "@/components/customer/customer-kit";
import {
  PaymentPanel,
  type PaymentMethod,
} from "@/components/customer/customer-payment-panel";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { fulfillmentIndex } from "@/components/customer/fulfillment-stepper";

const REALTIME_REFRESH_THROTTLE_MS = 1200;

type OrderItem = {
  id: string;
  item_name: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
};

type OrderAttempt = {
  id: string;
  method_label?: string;
  status?: string;
  amount?: number;
  created_at?: string;
  reference_code?: string;
  payer_note?: string;
  admin_note?: string;
};

type CustomerOrderDetail = {
  id?: string;
  status?: string;
  payment_status?: string;
  customer_id?: string;
  tenant_id?: string;
  order_number?: string;
  order_kind?: string;
  channel?: string;
  table_label?: string;
  fulfillment_status?: string;
  resource_name?: string;
  notes?: string;
  subtotal?: number;
  discount_amount?: number;
  grand_total?: number;
  pricing_rule_discount?: number;
  pricing_rule_snapshot?: { name?: string; delta?: number }[] | null;
  paid_amount?: number;
  refunded_amount?: number;
  balance_due?: number;
  self_order_payment_timing?: string; // pay_first | pay_later
  items?: OrderItem[];
  payment_methods?: PaymentMethod[];
  payment_attempts?: OrderAttempt[];
};

function patchFromEvent(current: CustomerOrderDetail | null, event: RealtimeEvent) {
  const orderID = String(event.refs?.order_id || event.entity_id || "");
  if (!current || !orderID || String(current.id || "") !== orderID) return current;
  return {
    ...current,
    status: String(event.summary?.status ?? current.status ?? ""),
    payment_status: String(event.summary?.payment_status ?? current.payment_status ?? ""),
    grand_total:
      typeof event.summary?.grand_total === "number" ? Number(event.summary.grand_total) : current.grand_total,
    balance_due:
      typeof event.summary?.balance_due === "number" ? Number(event.summary.balance_due) : current.balance_due,
    paid_amount:
      typeof event.summary?.paid_amount === "number" ? Number(event.summary.paid_amount) : current.paid_amount,
  };
}

export default function CustomerOrderDetail({ guest = false }: { guest?: boolean }) {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const orderEndpoint = guest ? `/public/guest-orders/${params.id}` : `/user/me/orders/${params.id}`;
  const [order, setOrder] = useState<CustomerOrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [refreshing, setRefreshing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirm, confirmDialog] = useConfirm();
  // Metode bayar disembunyikan sampai user menekan CTA (mirror mobile).
  const [showPay, setShowPay] = useState(false);
  const lastBg = useRef(0);

  const fetchDetail = useCallback(
    async (mode: "initial" | "background" = "initial") => {
      const bg = mode === "background";
      try {
        if (bg) setRefreshing(true);
        const res = await api.get(orderEndpoint);
        setOrder(res.data);
        setLoadError("");
      } catch (error) {
        if (guest) {
          const status = (error as { response?: { status?: number } })?.response?.status;
          if (status === 401 || status === 403 || status === 404) {
            setOrder(null);
            setLoadError(
              "Pesanan ini tidak bisa dibuka dari perangkat ini. Buka lagi dari perangkat yang dipakai memesan, atau tanyakan ke kasir.",
            );
          } else if (!bg) {
            setLoadError("Pesanan belum bisa dimuat. Coba muat ulang halaman.");
          }
          return;
        }
        if (isTenantAuthError(error)) {
          clearTenantSession({ keepTenantSlug: true });
          router.replace("/user/login");
          return;
        }
        toast.error("Gagal memuat order");
      } finally {
        if (bg) setRefreshing(false);
        else setLoading(false);
      }
    },
    [guest, orderEndpoint, router],
  );

  useEffect(() => {
    void fetchDetail("initial");
  }, [fetchDetail]);

  const trackGuestOrder = guest && Boolean(order?.id) && order?.status !== "completed" && order?.status !== "cancelled";
  useEffect(() => {
    if (!trackGuestOrder) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void fetchDetail("background");
    }, 8000);
    return () => window.clearInterval(timer);
  }, [trackGuestOrder, fetchDetail]);

  const customerID = String(order?.customer_id || "");
  useRealtime({
    enabled: !guest && Boolean(customerID && params.id),
    channels:
      customerID && params.id
        ? [customerOrdersChannel(customerID), customerOrderChannel(customerID, String(params.id))]
        : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setOrder((cur) => patchFromEvent(cur, event));
      const now = Date.now();
      if (now - lastBg.current < REALTIME_REFRESH_THROTTLE_MS) return;
      lastBg.current = now;
      void fetchDetail("background");
    },
    onReconnect: () => void fetchDetail("background"),
  });

  const meta = useMemo(() => deriveMeta(order), [order]);

  const cancelOrder = async () => {
    if (busy) return;
    const ok = await confirm({
      title: "Batalkan pesanan?",
      description:
        "Pesanan ini belum dibayar, jadi pembatalan gratis tanpa biaya. Hanya bisa sebelum dapur mulai menyiapkan.",
      confirmLabel: "Ya, batalkan",
      cancelLabel: "Tidak jadi",
      destructive: true,
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.post(`${orderEndpoint}/cancel`);
      toast.success("Pesanan dibatalkan");
      await fetchDetail("background");
    } catch (err) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Gagal membatalkan");
    } finally {
      setBusy(false);
    }
  };

  const withdrawPayment = async () => {
    if (busy) return;
    const ok = await confirm({
      title: "Tarik pengajuan pembayaran?",
      description: "Pengajuan yang sedang menunggu verifikasi kasir akan dibatalkan. Kamu bisa bayar ulang setelahnya.",
      confirmLabel: "Ya, tarik",
      cancelLabel: "Tidak jadi",
    });
    if (!ok) return;
    setBusy(true);
    try {
      await api.post(`${orderEndpoint}/cancel-payment`);
      toast.success("Pengajuan ditarik");
      await fetchDetail("background");
    } catch (err) {
      toast.error((err as { response?: { data?: { error?: string } } })?.response?.data?.error || "Gagal menarik");
    } finally {
      setBusy(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <div className="h-24 animate-pulse rounded-xl bg-slate-200/70 dark:bg-white/5" />
        <div className="h-72 animate-pulse rounded-xl bg-slate-200/70 dark:bg-white/5" />
      </div>
    );
  }
  if (!order) {
    return loadError ? <p role="alert" className="p-6 text-center text-sm">{loadError}</p> : null;
  }

  const o = order;
  const refunded = Number(o.refunded_amount || 0);
  const items = o.items || [];
  const attempts = o.payment_attempts || [];

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {/* HERO */}
      <BkCard>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[18px] font-extrabold text-[#0D1526] dark:text-white">
              {o.order_number ? `#${o.order_number}` : meta.kindLabel}
            </div>
            <div className="mt-1 text-[12.5px] text-[#475069] dark:text-slate-400">
              {meta.subtitle}
            </div>
          </div>
          <StatusPill label={meta.status.label} tone={meta.status.tone} dot={meta.status.tone === "live"} />
        </div>
        <div className={`mt-2 text-[11px] ${ink3}`}>
          {refreshing ? "Memuat ulang…" : meta.isFinal ? null : "Auto update aktif"}
        </div>
      </BkCard>

      {/* FULFILLMENT (self-order berjalan) */}
      {meta.showFulfillment ? (
        <BkCard>
          <div className="flex items-center gap-2">
            <UtensilsCrossed className="h-[18px] w-[18px] text-[#F5730A]" />
            <div className="flex-1 text-[14.5px] font-extrabold text-[#0D1526] dark:text-white">
              {meta.fulfillHeadline}
            </div>
          </div>
          <p className={`mt-1.5 text-[12px] ${ink3}`}>{meta.fulfillSub}</p>
          {meta.readyUnsettled ? (
            <div className="mt-3 rounded-[0.9rem] bg-[#0D1526] px-4 py-3 text-center text-white">
              <div className="text-[11px] uppercase tracking-[0.16em] text-white/60">Tunjukkan ke kasir</div>
              <div className="mt-1 text-[22px] font-black tracking-[1.5px]">
                {o.order_number || String(o.id || "").slice(0, 6).toUpperCase()}
              </div>
              {o.table_label ? (
                <div className="mt-0.5 text-[12px] font-bold text-white/80">{formatTableLabel(o.table_label)}</div>
              ) : null}
              <div className="mt-1 text-[13px] font-extrabold text-[#8fb3ff]">Total {rupiah(o.grand_total)}</div>
            </div>
          ) : null}
          {meta.canCancel ? (
            <button
              type="button"
              onClick={() => void cancelOrder()}
              disabled={busy}
              className="mt-2 text-[13px] font-bold text-[#e23b30] disabled:opacity-50"
            >
              Batalkan pesanan
            </button>
          ) : null}
        </BkCard>
      ) : null}

      {/* RINCIAN */}
      {items.length ? (
        <BkCard>
          <SectionTitle icon={ReceiptText}>Rincian</SectionTitle>
          <div className="mt-2.5">
            {items.map((it) => (
              <div key={it.id} className="flex items-start justify-between gap-2 py-1.5">
                <span className="text-[13.5px] text-[#0D1526] dark:text-white">
                  {it.quantity > 1 ? `${it.item_name}  ×${it.quantity}` : it.item_name}
                  {optionLabelsFromMetadata((it as { metadata?: unknown }).metadata).length ? (
                    <span className="block text-xs text-slate-500 dark:text-slate-400">
                      {optionLabelsFromMetadata((it as { metadata?: unknown }).metadata).join(", ")}
                    </span>
                  ) : null}
                </span>
                <span className="shrink-0 text-[13.5px] font-bold text-[#0D1526] dark:text-white">
                  {rupiah(it.subtotal)}
                </span>
              </div>
            ))}
          </div>
        </BkCard>
      ) : null}

      {/* PEMBAYARAN */}
      <BkCard>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle icon={Wallet}>Pembayaran</SectionTitle>
          {meta.isSettled ? (
            <StatusPill label="Lunas" tone="live" />
          ) : meta.hasPending ? (
            <StatusPill label="Menunggu verifikasi" tone="pend" />
          ) : (
            <StatusPill label={meta.paymentLabel} tone="mut" />
          )}
        </div>
        <div className="mt-2.5">
          {(o.discount_amount || 0) > 0 || (o.pricing_rule_discount || 0) !== 0 ? (
            <KVRow label="Subtotal" value={rupiah(o.subtotal)} />
          ) : null}
          {(o.pricing_rule_discount || 0) !== 0 ? (
            <KVRow
              label={(o.pricing_rule_snapshot || []).map((r) => r?.name).filter(Boolean).join(" • ") || "Aturan harga"}
              value={`${(o.pricing_rule_discount || 0) < 0 ? "- " : "+ "}${rupiah(Math.abs(o.pricing_rule_discount || 0))}`}
            />
          ) : null}
          {(o.discount_amount || 0) > 0 ? (
            <KVRow label="Diskon" value={`- ${rupiah(o.discount_amount)}`} />
          ) : null}
          <KVRow label="Total" value={rupiah(o.grand_total)} strong />
          {(o.paid_amount || 0) > 0 ? <KVRow label="Sudah dibayar" value={rupiah(o.paid_amount)} /> : null}
          {(o.balance_due || 0) > 0 ? (
            <KVRow label="Sisa tagihan" value={rupiah(o.balance_due)} danger />
          ) : null}
        </div>

        {meta.payHint ? (
          <div className="mt-2.5 flex items-start gap-2 rounded-[0.7rem] bg-[#FDEEDD] p-2.5 dark:bg-[#F5730A]/10">
            <Info className="mt-0.5 h-[15px] w-[15px] shrink-0 text-[#F5730A]" />
            <p className="text-[11.5px] leading-snug text-[#475069] dark:text-slate-300">
              {meta.payHint}
            </p>
          </div>
        ) : null}

        {meta.hasPending ? (
          <button
            type="button"
            onClick={() => void withdrawPayment()}
            disabled={busy}
            className="mt-3 inline-flex items-center gap-1.5 text-[13px] font-bold text-[#e23b30] disabled:opacity-50"
          >
            <Undo2 className="h-4 w-4" /> Tarik pengajuan pembayaran
          </button>
        ) : null}
      </BkCard>

      {/* CTA bayar → buka metode di sheet (mirror layar bayar mobile). */}
      {meta.canPay ? (
        <>
          <button
            type="button"
            onClick={() => setShowPay(true)}
            className="flex h-12 w-full items-center justify-center gap-2 rounded-[0.9rem] bg-[#F5730A] text-[15px] font-extrabold text-white"
          >
            <Wallet className="h-4 w-4" /> Lanjutkan pembayaran · Rp
            {Number(o.balance_due || 0).toLocaleString("id-ID")}
          </button>
          <Sheet open={showPay} onOpenChange={setShowPay}>
            <SheetContent
              side="bottom"
              className="max-h-[92dvh] overflow-y-auto rounded-t-2xl p-4"
            >
              <SheetHeader className="text-left">
                <SheetTitle>Pembayaran</SheetTitle>
              </SheetHeader>
              <div className="mt-3">
                <PaymentPanel
                  amount={Number(o.balance_due || 0)}
                  methods={o.payment_methods || []}
                  tenantId={String(o.tenant_id || "")}
                  accent="#F5730A"
                  endpoints={{
                    uploadProof: `${orderEndpoint}/upload-proof`,
                    qrisReport: `${orderEndpoint}/qris-report`,
                    manualPay: `${orderEndpoint}/manual-payment`,
                    checkout: `${orderEndpoint}/payment-checkout`,
                    detail: orderEndpoint,
                  }}
                  fullPayment
                  onPaid={() => {
                    setShowPay(false);
                    void fetchDetail("background");
                  }}
                />
              </div>
            </SheetContent>
          </Sheet>
        </>
      ) : null}

      {/* RIWAYAT PEMBAYARAN */}
      {attempts.length || refunded > 0 ? (
        <BkCard>
          <SectionTitle icon={History}>Riwayat pembayaran</SectionTitle>
          <div className="mt-1.5">
            {refunded > 0 ? (
              <div className="flex items-start justify-between gap-2 py-1.5">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-extrabold text-[#0D1526] dark:text-white">
                    {rupiah(refunded)}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#475069] dark:text-slate-400">
                    Dana dikembalikan
                  </div>
                </div>
                <StatusPill label="Dikembalikan" tone="pend" />
              </div>
            ) : null}
            {attempts.map((a) => (
              <div key={a.id} className="flex items-start justify-between gap-2 py-1.5">
                <div className="min-w-0">
                  <div className="text-[13.5px] font-extrabold text-[#0D1526] dark:text-white">
                    {rupiah(a.amount)}
                  </div>
                  <div className="mt-0.5 text-[12px] text-[#475069] dark:text-slate-400">
                    {a.method_label || "Pembayaran"}
                  </div>
                  {/* admin_note = catatan internal kasir, tidak ditampilkan ke pelanggan. */}
                  {String(a.status || "").toLowerCase() === "rejected" ? (
                    <div className="mt-0.5 text-[11px] text-[#e23b30]">
                      Pembayaran tidak ditemukan. Hubungi kasir atau bayar ulang.
                    </div>
                  ) : null}
                </div>
                <AttemptPill status={a.status} />
              </div>
            ))}
          </div>
        </BkCard>
      ) : null}

      {/* CATATAN */}
      {o.notes ? (
        <BkCard>
          <SectionTitle icon={StickyNote}>Catatan</SectionTitle>
          <p className="mt-1.5 text-[13px] text-[#475069] dark:text-slate-300">{o.notes}</p>
        </BkCard>
      ) : null}

      {meta.isSettled ? (
        <BkCard tone="accent" className="flex items-center gap-2">
          <Check className="h-4 w-4 text-[#12B76A]" />
          <span className="text-[13px] font-semibold text-[#0D1526] dark:text-white">
            Pembayaran sudah beres. Terima kasih!
          </span>
        </BkCard>
      ) : null}
      {confirmDialog}
    </div>
  );
}

function AttemptPill({ status }: { status?: string }) {
  const s = String(status || "").toLowerCase();
  if (s === "paid" || s === "settlement") return <StatusPill label="Lunas" tone="live" />;
  if (s === "verified" || s === "approved" || s === "settled") return <StatusPill label="Terverifikasi" tone="live" />;
  if (s === "expired" || s === "expire") return <StatusPill label="Kedaluwarsa" tone="crit" />;
  if (s === "cancelled" || s === "cancel" || s === "withdrawn") return <StatusPill label="Dibatalkan" tone="crit" />;
  if (s === "rejected" || s === "denied") return <StatusPill label="Ditolak" tone="crit" />;
  return <StatusPill label="Menunggu" tone="pend" />;
}

function deriveMeta(o: CustomerOrderDetail | null) {
  const status = String(o?.status || "").toLowerCase();
  const payment = String(o?.payment_status || "").toLowerCase();
  const balance = Number(o?.balance_due || 0);
  const channel = String(o?.channel || "").toLowerCase();
  const kind = String(o?.order_kind || "").toLowerCase();
  const isCancelled = status === "cancelled";
  const isCompleted = status === "completed";
  const isSettled = balance <= 0 && (payment === "settled" || payment === "paid" || isCompleted);
  const isDineIn = channel === "dinein" || channel === "dine_in" || Boolean(o?.table_label);
  const isSelfOrder = channel === "self_order" || isDineIn || channel === "takeaway" || kind === "menu";
  const hasPending = (o?.payment_attempts || []).some(
    (a) => a.status === "submitted" || a.status === "awaiting_verification",
  );
  const canPay = !isCancelled && !isSettled && balance > 0 && !hasPending;
  // Kejelasan kapan bayar dari kebijakan self-order tenant:
  // pay_first = bayar dulu agar diproses, pay_later = boleh bayar di kasir.
  const payFirst = String(o?.self_order_payment_timing || "pay_first").toLowerCase() !== "pay_later";
  const payHint = !canPay
    ? undefined
    : payFirst
      ? `Bayar dulu ${rupiah(balance)} agar pesanan diproses.`
      : `Bayar di kasir, atau bayar online sekarang (${rupiah(balance)}).`;
  const fIdx = fulfillmentIndex(o?.fulfillment_status);
  const showFulfillment = isSelfOrder && !isCancelled;
  // Tanpa langkah penyiapan: belum lunas & boleh bayar belakangan → tunjukkan
  // nomor pesanan ke kasir.
  const readyUnsettled = !isSettled && !payFirst && !hasPending && !isCompleted;
  const canCancel = isSelfOrder && fIdx === 0 && !isCancelled && !isSettled && !isCompleted;

  const kindLabel = isDineIn ? "Pesan di Meja" : o?.resource_name || "Order";
  const subtitle = [
    isDineIn ? "Pesan di Meja" : kindLabel,
    isDineIn && o?.table_label ? formatTableLabel(o.table_label) : "",
    !isDineIn && o?.resource_name ? o.resource_name : "",
  ]
    .filter(Boolean)
    .join(" · ");

  const statusPill: { label: string; tone: "live" | "pend" | "crit" | "acc" | "mut" } = isCancelled
    ? { label: Number(o?.refunded_amount || 0) > 0 ? "Dibatalkan · dikembalikan" : "Dibatalkan", tone: "crit" }
    : isCompleted
      ? { label: "Selesai", tone: "acc" }
      : isSettled
        ? { label: "Lunas", tone: "live" }
        : { label: "Berjalan", tone: "pend" };

  const waitingPay = !isSettled && payFirst;
  const fulfillHeadline = isCompleted
    ? isDineIn
      ? "Pesanan sudah diantar"
      : "Pesanan sudah diambil"
    : waitingPay
      ? "Menunggu pembayaran"
      : "Pesanan diterima";
  const fulfillSub = isCompleted
    ? "Terima kasih sudah memesan. Selamat menikmati!"
    : waitingPay
    ? "Pesanan disiapkan setelah pembayaran diterima."
    : !isSettled
      ? "Pesanan sedang disiapkan. Bayar di kasir dengan menunjukkan nomor pesanan ini."
      : isDineIn
        ? "Pesanan sedang disiapkan dan akan diantar ke mejamu."
        : "Pesanan sedang disiapkan. Ambil di kasir saat dipanggil.";

  const PAYMENT_LABELS: Record<string, string> = {
    unpaid: "Belum dibayar",
    pending: "Belum dibayar",
    partial: "Bayar sebagian",
    partially_paid: "Bayar sebagian",
    paid: "Lunas",
    settled: "Lunas",
    refunded: "Dikembalikan",
    expired: "Belum dibayar",
    failed: "Belum dibayar",
  };
  const refundedAmt = Number(o?.refunded_amount || 0);
  const paymentLabel = isCancelled && refundedAmt > 0 ? "Dikembalikan" : isCancelled ? "Dibatalkan" : !payment ? "Belum dibayar" : PAYMENT_LABELS[payment] ?? payment;

  return {
    isFinal: isCancelled || isCompleted,
    isSettled,
    hasPending,
    canPay,
    showFulfillment,
    readyUnsettled,
    canCancel,
    kindLabel,
    subtitle,
    status: statusPill,
    fulfillHeadline,
    fulfillSub,
    paymentLabel,
    payHint,
  };
}
