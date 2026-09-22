"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import api from "@/lib/api";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { getTenantUrl } from "@/lib/tenant";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { customerBookingChannel } from "@/lib/realtime/channels";
import { BOOKING_EVENT_PREFIXES, matchesRealtimePrefix } from "@/lib/realtime/event-types";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import {
  ArrowRight,
  CalendarDays,
  Clock3,
  ExternalLink,
  Info,
  Radio,
  Tag,
  Wallet,
} from "lucide-react";
import type { AxiosError } from "axios";
import { BkCard, KVRow, SectionTitle, StatusPill, rupiah, ink3, type PillTone } from "@/components/customer/customer-kit";
import { PaymentPanel, type PaymentMethod } from "@/components/customer/customer-payment-panel";

const REALTIME_REFRESH_THROTTLE_MS = 1200;

type BookingDetail = {
  id?: string;
  customer_id?: string;
  tenant_id?: string;
  tenant_name?: string;
  tenant_slug?: string;
  resource_name?: string;
  resource?: string;
  status?: string;
  payment_status?: string;
  payment_mode?: string;
  start_time?: string;
  end_time?: string;
  promo_code?: string;
  original_grand_total?: number;
  discount_amount?: number;
  grand_total?: number;
  deposit_amount?: number;
  paid_amount?: number;
  balance_due?: number;
  can_customer_cancel?: boolean;
  cancel_require_reason?: boolean;
  payment_methods?: PaymentMethod[];
  payment_attempts?: { status?: string; method_code?: string }[];
};

export default function UserBookingDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const lastBg = useRef(0);

  const fetchDetail = useCallback(
    async (mode: "initial" | "background" = "initial") => {
      try {
        if (mode === "background") setRefreshing(true);
        const res = await api.get(`/user/me/bookings/${params.id}`);
        setBooking(res.data);
      } catch (error) {
        if (isTenantAuthError(error)) {
          clearTenantSession({ keepTenantSlug: true });
          router.replace("/user/login");
          return;
        }
        toast.error("Gagal memuat booking");
      } finally {
        if (mode === "background") setRefreshing(false);
        else setLoading(false);
      }
    },
    [params.id, router],
  );

  useEffect(() => {
    if (params.id) void fetchDetail("initial");
  }, [fetchDetail, params.id]);

  const customerID = String(booking?.customer_id || "");
  const { connected } = useRealtime({
    enabled: Boolean(customerID && params.id),
    channels: customerID && params.id ? [customerBookingChannel(customerID, String(params.id))] : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setBooking((cur) =>
        cur
          ? {
              ...cur,
              status: String(event.summary?.status ?? cur.status ?? ""),
              payment_status: String(event.summary?.payment_status ?? cur.payment_status ?? ""),
              grand_total:
                typeof event.summary?.grand_total === "number" ? Number(event.summary.grand_total) : cur.grand_total,
              balance_due:
                typeof event.summary?.balance_due === "number" ? Number(event.summary.balance_due) : cur.balance_due,
            }
          : cur,
      );
      const now = Date.now();
      if (now - lastBg.current < REALTIME_REFRESH_THROTTLE_MS) return;
      lastBg.current = now;
      void fetchDetail("background");
    },
    onReconnect: () => void fetchDetail("background"),
  });

  const handleCancel = useCallback(async () => {
    if (booking?.cancel_require_reason && !cancelReason.trim()) {
      toast.error("Alasan pembatalan wajib diisi.");
      return;
    }
    setCancelling(true);
    try {
      const res = await api.post(`/user/me/bookings/${params.id}/cancel`, { reason: cancelReason.trim() });
      setBooking(res.data);
      setCancelOpen(false);
      setCancelReason("");
      toast.success("Booking dibatalkan.");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal membatalkan booking.");
    } finally {
      setCancelling(false);
    }
  }, [booking?.cancel_require_reason, cancelReason, params.id]);

  const tenantUrl = useMemo(
    () => (booking?.tenant_slug ? getTenantUrl(booking.tenant_slug) : null),
    [booking?.tenant_slug],
  );

  const meta = useMemo(() => deriveBookingMeta(booking), [booking]);

  if (loading) {
    return (
      <div className="mx-auto max-w-2xl space-y-3">
        <div className="h-28 animate-pulse rounded-[1.2rem] bg-slate-200/70 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-[1.2rem] bg-slate-200/70 dark:bg-white/5" />
      </div>
    );
  }
  if (!booking) {
    return (
      <div className="mx-auto max-w-2xl py-10">
        <BkCard>Booking tidak ditemukan.</BkCard>
      </div>
    );
  }

  const b = booking;
  const hasPromo = Number(b.discount_amount || 0) > 0 && String(b.promo_code || "").trim() !== "";

  return (
    <div className="mx-auto max-w-2xl space-y-3">
      {/* HERO */}
      <BkCard>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[18px] font-extrabold leading-tight text-[#0D1526] dark:text-white">
              {b.resource_name || b.resource || "Booking"}
            </div>
            <div className="mt-1 text-[12.5px] text-[#475069] dark:text-slate-400">
              {[b.tenant_name || "Tenant", b.tenant_slug].filter(Boolean).join(" · ")}
            </div>
            <div className={`mt-1 text-[11px] ${ink3}`}>
              Ref {String(b.id || "").slice(0, 8).toUpperCase()}
            </div>
          </div>
          <StatusPill label={meta.session.label} tone={meta.session.tone} dot={meta.session.tone === "live"} />
        </div>
        <div className={`mt-2 text-[11px] ${ink3}`}>
          {connected ? "Realtime aktif" : refreshing ? "Memuat ulang…" : "Auto update aktif"}
        </div>
      </BkCard>

      {/* JADWAL */}
      <BkCard>
        <SectionTitle icon={CalendarDays}>Jadwal</SectionTitle>
        <div className="mt-2.5 grid grid-cols-2 gap-2">
          <ScheduleBox icon={CalendarDays} label="Tanggal" value={formatDate(b.start_time)} />
          <ScheduleBox icon={Clock3} label="Jam" value={formatTimeRange(b.start_time, b.end_time)} />
        </div>
      </BkCard>

      {/* PROMO */}
      {hasPromo ? (
        <BkCard>
          <div className="flex items-center justify-between gap-2">
            <SectionTitle icon={Tag}>Promo</SectionTitle>
            <StatusPill label={`- ${rupiah(b.discount_amount)}`} tone="live" />
          </div>
          <div className="mt-2">
            <KVRow label={`Kode ${b.promo_code}`} value={rupiah(b.grand_total)} />
            <KVRow label="Sebelum diskon" value={rupiah(b.original_grand_total)} />
          </div>
        </BkCard>
      ) : null}

      {/* PEMBAYARAN */}
      <BkCard>
        <div className="flex items-center justify-between gap-2">
          <SectionTitle icon={Wallet}>Pembayaran</SectionTitle>
          <StatusPill label={meta.payment.label} tone={meta.payment.tone} />
        </div>
        <div className="mt-2.5">
          <KVRow label="Total" value={rupiah(b.grand_total)} strong />
          {Number(b.deposit_amount || 0) > 0 ? <KVRow label="DP" value={rupiah(b.deposit_amount)} /> : null}
          {Number(b.paid_amount || 0) > 0 ? <KVRow label="Sudah dibayar" value={rupiah(b.paid_amount)} /> : null}
          {Number(b.balance_due || 0) > 0 ? (
            <KVRow label="Sisa tagihan" value={rupiah(b.balance_due)} danger />
          ) : null}
        </div>
        {meta.hint ? (
          <div className="mt-2.5 flex items-start gap-2 rounded-[0.7rem] bg-[#E7EFFF] p-2.5 dark:bg-[#2F6BFF]/10">
            <Info className="mt-0.5 h-[15px] w-[15px] shrink-0 text-[#2F6BFF]" />
            <p className="text-[11.5px] leading-snug text-[#475069] dark:text-slate-300">{meta.hint}</p>
          </div>
        ) : null}
      </BkCard>

      {/* PANEL BAYAR (menyatu) — DP saat menunggu, atau pelunasan saat sesi selesai */}
      {meta.pay ? (
        <PaymentPanel
          amount={meta.pay.amount}
          methods={meta.pay.methods}
          tenantId={String(b.tenant_id || "")}
          manualExtra={{ scope: meta.pay.scope }}
          onCheckout={async (methodCode) => {
            const mode = meta.pay!.scope === "deposit" ? "dp" : "settlement";
            const res = await api.post(
              `/public/bookings/${params.id}/checkout?mode=${mode}&method=${methodCode}`,
            );
            return res.data;
          }}
          endpoints={{
            uploadProof: `/user/me/bookings/${params.id}/upload-proof`,
            manualPay: `/user/me/bookings/${params.id}/manual-payment`,
            checkout: "",
            detail: `/user/me/bookings/${params.id}`,
          }}
          onPaid={() => void fetchDetail("background")}
        />
      ) : null}

      {/* AKSI */}
      <div className="grid gap-2 sm:grid-cols-2">
        <Link
          href={`/user/me/bookings/${b.id}/live`}
          className="flex h-12 items-center justify-center gap-2 rounded-[0.9rem] bg-[#0D1526] text-[14px] font-extrabold text-white dark:bg-white dark:text-[#0D1526]"
        >
          <Radio className="h-4 w-4" /> Live controller <ArrowRight className="h-4 w-4" />
        </Link>
        {tenantUrl ? (
          <Link
            href={tenantUrl}
            target="_blank"
            rel="noreferrer"
            className="flex h-12 items-center justify-center gap-2 rounded-[0.9rem] border border-[#E2E6EE] text-[14px] font-bold text-[#475069] dark:border-white/10 dark:text-slate-300"
          >
            Buka halaman tenant <ExternalLink className="h-4 w-4" />
          </Link>
        ) : null}
      </div>

      {b.can_customer_cancel ? (
        <button
          type="button"
          onClick={() => setCancelOpen(true)}
          className="mx-auto block text-[13px] font-bold text-[#e23b30]"
        >
          Batalkan booking
        </button>
      ) : null}

      <Dialog open={cancelOpen} onOpenChange={(open) => !cancelling && setCancelOpen(open)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Batalkan booking?</DialogTitle>
            <DialogDescription>
              Setelah dibatalkan, jadwal ini dilepas dan tidak bisa dikembalikan. Pembayaran yang sudah masuk (bila ada)
              diproses sesuai kebijakan bisnis.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Alasan {booking.cancel_require_reason ? "(wajib)" : "(opsional)"}
            </label>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Contoh: berhalangan hadir"
              className="min-h-24"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCancelOpen(false)} disabled={cancelling}>
              Kembali
            </Button>
            <Button
              onClick={() => void handleCancel()}
              disabled={cancelling}
              className="bg-red-600 text-white hover:bg-red-500"
            >
              {cancelling ? "Membatalkan..." : "Ya, batalkan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function ScheduleBox({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-[0.9rem] border border-[#E2E6EE] bg-[#F7F9FC] p-3 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#8A93A8]">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <div className="mt-1.5 text-[14px] font-bold text-[#0D1526] dark:text-white">{value}</div>
    </div>
  );
}

type Meta = {
  session: { label: string; tone: PillTone };
  payment: { label: string; tone: PillTone };
  hint?: string;
  pay?: { scope: "deposit" | "settlement"; amount: number; methods: PaymentMethod[] };
};

function deriveBookingMeta(b: BookingDetail | null): Meta {
  const status = String(b?.status || "").toLowerCase();
  const payment = String(b?.payment_status || "").toLowerCase();
  const deposit = Number(b?.deposit_amount || 0);
  const balance = Number(b?.balance_due || 0);
  const methods = b?.payment_methods || [];

  const session: { label: string; tone: PillTone } =
    status === "active" || status === "ongoing"
      ? { label: "Sesi berjalan", tone: "live" }
      : status === "completed"
        ? { label: "Sesi selesai", tone: "mut" }
        : status === "confirmed"
          ? { label: "Siap dimulai", tone: "acc" }
          : status === "cancelled"
            ? { label: "Dibatalkan", tone: "crit" }
            : { label: "Menunggu", tone: "pend" };

  const paymentPill: { label: string; tone: PillTone } =
    payment === "awaiting_verification"
      ? { label: "Menunggu verifikasi", tone: "pend" }
      : payment === "settled" || payment === "paid"
        ? { label: "Lunas", tone: "live" }
        : payment === "partial_paid"
          ? { label: "DP masuk", tone: "acc" }
          : payment === "expired" || payment === "failed" || payment === "denied" || payment === "cancelled"
            ? { label: payment === "expired" ? "Kedaluwarsa" : "Gagal", tone: "crit" }
            : { label: "Belum dibayar", tone: "mut" };

  // Scope pembayaran aktif: DP saat masih menunggu bayar; pelunasan saat sesi
  // sudah selesai tapi masih ada sisa tagihan.
  // Kejelasan kapan & berapa bayar, diturunkan dari mode kebijakan tenant:
  // full = bayar penuh di depan, partial = DP %, none = bayar saat datang.
  const mode = String(b?.payment_mode || "").toLowerCase();
  const paidUp = payment === "settled" || payment === "paid";
  let pay: Meta["pay"];
  let hint: string | undefined;
  if (status === "cancelled") {
    hint = undefined;
  } else if (payment === "awaiting_verification") {
    const awaitingBookinaja = (b?.payment_attempts || []).some(
      (a) =>
        String(a.status || "").toLowerCase() === "awaiting_verification" &&
        String(a.method_code || "").toLowerCase() === "bookinaja_qris_static",
    );
    hint = awaitingBookinaja
      ? "Pembayaran sedang diverifikasi tim Bookinaja."
      : "Bukti bayar sedang diverifikasi tenant.";
  } else if (status === "completed" && balance > 0) {
    hint = `Sesi selesai. Lunasi sisa ${rupiah(balance)} di bawah.`;
    pay = { scope: "settlement", amount: balance, methods };
  } else if (paidUp) {
    hint = status === "completed" ? undefined : "Lunas. Buka Live saat jadwal untuk mengaktifkan sesi.";
  } else if (payment === "partial_paid") {
    hint = `DP sudah masuk. Sisa ${rupiah(balance)} dibayar saat datang.`;
  } else if (deposit > 0) {
    // Ada tagihan di muka → full (deposit = total) atau DP parsial.
    hint = mode === "full"
      ? `Bayar penuh ${rupiah(deposit)} sebelum sesi bisa diaktifkan.`
      : `Bayar DP ${rupiah(deposit)} sekarang; sisa ${rupiah(balance)} saat datang.`;
    // DP/penuh di muka butuh jalur online/manual berbukti — cash tak berlaku.
    pay = {
      scope: "deposit",
      amount: deposit,
      methods: methods.filter((m) => String(m.code || "").toLowerCase() !== "cash"),
    };
  } else {
    // Mode "bayar nanti": tanpa uang muka.
    hint = "Tanpa bayar di muka — bayar langsung di tempat saat datang.";
  }

  return { session, payment: paymentPill, hint, pay };
}

function formatDate(value?: string) {
  if (!value) return "-";
  return new Date(value).toLocaleDateString("id-ID", { day: "2-digit", month: "short", year: "numeric" });
}

function formatTimeRange(start?: string, end?: string) {
  if (!start) return "-";
  const s = new Date(start).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" });
  const e = end ? new Date(end).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "-";
  return `${s} - ${e}`;
}
