"use client";

import { useState, useMemo, useEffect } from "react";
import {
  ChevronUp,
  ChevronDown,
  ShoppingCart,
  Package,
  Info,
  X,
  MessageCircle,
  Printer,
  ReceiptText,
  CreditCard,
  Landmark,
  QrCode,
  Wallet,
  Play,
  Clock3,
  CheckCircle2,
  ExternalLink,
  Image as ImageIcon,
  Plus,
  CalendarDays,
  Pencil,
  type LucideIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  FnBCatalogDialog,
  type FnBCartItem,
  type FnBMenuItem,
} from "./fnb-catalog-dialog";
import {
  ExtendSessionDialog,
  type ExtendSession,
} from "./extend-session-dialog";
import {
  AddonsCatalogDialog,
  type AddonCartItem,
  type AddonItem,
} from "./addons-catalog-dialog";
import { BookingLiveController } from "@/components/customer/booking-live-controller";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { format, differenceInSeconds, parseISO } from "date-fns";
import {
  isReceiptProEnabled,
  printReceiptBluetooth,
  type ReceiptSettings,
} from "@/lib/receipt";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { toast } from "sonner";
import { loadTenantSnap, waitForSnap as snapWait } from "@/lib/snap-loader";
import {
  formatIDR,
  getBookingStatusLabel,
  getPaymentStatusLabel,
  getSalesOrderStatusLabel,
  getSalesOrderStatusColor,
  getKasirPayLabel,
  getKasirPayColor,
  getKasirMethodLabel,
  formatTenantTime,
} from "./pos-format";
import { KasirPaymentSheet } from "./kasir-payment-sheet";

type POSLineItem = {
  id?: string;
  item_name: string;
  item_type?: string;
  quantity: number;
  unit_price?: number;
  price_at_booking?: number;
};

type POSOrderItem = {
  fnb_item_id: string;
  item_name: string;
  quantity: number;
  subtotal: number;
  price_at_purchase: number;
};

type LiveCatalogItem = {
  id: string;
  name: string;
  category?: string;
  price?: number;
  unit_price?: number;
  quantity?: number;
};

export type POSCatalogItem = {
  id: string;
  name: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
  item_type?: string;
  is_default?: boolean;
  metadata?: Record<string, unknown> | null;
};

export type POSCatalogResource = {
  resource_id: string;
  resource_name: string;
  resource_image_url?: string;
  category?: string;
  status?: string;
  operating_mode?: string;
  available_items?: POSCatalogItem[];
};

type POSPaymentMethod = {
  code: string;
  display_name: string;
  category?: string;
  verification_type: string;
  provider?: string;
  instructions?: string;
  is_active?: boolean;
  sort_order?: number;
  metadata?: Record<string, string> | null;
};

type POSPaymentAttempt = {
  id: string;
  method_code: string;
  method_label: string;
  verification_type?: string;
  payment_scope: string;
  amount?: number;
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

export type POSBookingEvent = {
  id: string;
  event_type: string;
  title?: string;
  description?: string;
  actor_name?: string;
  created_at: string;
};

export type POSSessionDetail = ExtendSession & {
  id: string;
  controller_features?: {
    enable_fnb?: boolean;
    enable_addons?: boolean;
  };
  customer_name?: string;
  customer_phone?: string;
  resource_name?: string;
  timezone?: string;
  resource_addons?: AddonItem[];
  start_time: string;
  end_time: string;
  status?: string;
  payment_status?: string;
  deposit_override_active?: boolean;
  deposit_override_reason?: string;
  deposit_override_by?: string;
  deposit_override_at?: string;
  deposit_amount?: number;
  balance_due?: number;
  paid_amount?: number;
  grand_total?: number;
  payment_methods?: POSPaymentMethod[];
  payment_attempts?: POSPaymentAttempt[];
  options?: POSLineItem[];
  orders?: POSOrderItem[];
  events?: POSBookingEvent[];
  internal_note?: string | null;
  pricing_rule_discount?: number;
  pricing_rule_snapshot?: { name?: string; delta?: number }[] | null;
};

export type POSSalesOrderItem = {
  id: string;
  resource_item_id?: string | null;
  item_name: string;
  item_type?: string;
  quantity: number;
  unit_price: number;
  subtotal: number;
};

export type POSSalesOrderEvent = {
  id: string;
  event_type: string;
  description: string;
  amount?: number;
  method_code?: string;
  created_at: string;
};

export type POSSalesOrderDetail = {
  id: string;
  resource_id: string;
  order_number?: string;
  resource_name?: string;
  customer_id?: string | null;
  customer_name?: string;
  customer_phone?: string;
  status?: string;
  payment_status?: string;
  payment_method_label?: string;
  subtotal?: number;
  discount_amount?: number;
  pricing_rule_discount?: number;
  promo_code?: string | null;
  membership_id?: string | null;
  reward_redeemed_at?: string | null;
  loyalty_points_used?: number;
  loyalty_points_redeemed_at?: string | null;
  grand_total?: number;
  paid_amount?: number;
  balance_due?: number;
  payment_method?: string;
  notes?: string;
  created_at?: string;
  updated_at?: string;
  payment_methods?: POSPaymentMethod[];
  payment_attempts?: POSPaymentAttempt[];
  items?: POSSalesOrderItem[];
  events?: POSSalesOrderEvent[];
};

export type POSControlAction =
  | { kind: "booking"; data: POSSessionDetail }
  | { kind: "sales_order"; data: POSSalesOrderDetail };

type POSControlHubProps = {
  action: POSControlAction;
  menuItems: FnBMenuItem[];
  onRefresh: (kind: "booking" | "sales_order", id: string) => Promise<void>;
  canWriteBookings: boolean;
  canConfirmBookings: boolean;
  canStartSessions: boolean;
  canCompleteSessions: boolean;
  canSettleCash: boolean;
  canManageFnb: boolean;
  canUseReceiptActions: boolean;
  onClose?: () => void;
};

function useMidtransSnap() {
  const { user: adminUser } = useAdminSession();
  const [midtransReady, setMidtransReady] = useState(
    Boolean(typeof window !== "undefined" && window.snap),
  );

  useEffect(() => {
    if (typeof window === "undefined" || !adminUser?.tenant_id) return;
    
    let mounted = true;
    loadTenantSnap(adminUser.tenant_id).then((snap) => {
      if (mounted) {
        setMidtransReady(Boolean(snap));
      }
    });

    return () => {
      mounted = false;
    };
  }, [adminUser?.tenant_id]);

  return { midtransReady, waitForSnap: snapWait };
}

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

// Tile kaca di hero untuk pasangan label→nilai (mis. Tanggal / Jam) — paritas
// DetailHeroTile mobile.
function HeroTile({
  icon: Icon,
  label,
  value,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
}) {
  return (
    <div className="min-w-0 flex-1 rounded-lg bg-white/15 px-3 py-2">
      <div className="flex items-center gap-1.5">
        <Icon className="h-3 w-3 shrink-0 text-white/70" />
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.08em] text-white/70">
          {label}
        </span>
      </div>
      <div className="mt-0.5 truncate text-sm font-bold text-white">{value}</div>
    </div>
  );
}

function getPaymentMethodIcon(code?: string) {
  if (code === "cash") return Wallet;
  if (code === "qris_static") return QrCode;
  if (code === "bank_transfer") return Landmark;
  return CreditCard;
}

function getPaymentMethodHint(method: POSPaymentMethod) {
  if (method.code === "cash") return "Bayar langsung di kasir.";
  if (method.code === "midtrans") return "Buka QRIS atau gateway otomatis.";
  if (method.code === "bank_transfer") return "Transfer lalu review bukti bayar.";
  if (method.code === "qris_static") return "Scan QR tenant lalu cek masuknya.";
  return method.instructions || "Gunakan metode ini sesuai SOP tenant.";
}

function PaymentMethodSelector({
  methods,
  selectedCode,
  onSelect,
}: {
  methods: POSPaymentMethod[];
  selectedCode?: string;
  onSelect: (code: string) => void;
}) {
  if (methods.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
        Belum ada metode pembayaran aktif untuk tenant ini.
      </div>
    );
  }

  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {methods.map((method) => {
        const Icon = getPaymentMethodIcon(method.code);
        const selected = method.code === selectedCode;
        return (
          <button
            key={method.code}
            type="button"
            onClick={() => onSelect(method.code)}
            className={cn(
              "rounded-xl border px-3 py-3 text-left transition-colors",
              selected
                ? "border-[var(--bookinaja-400)] bg-blue-50/70 ring-2 ring-[color:rgba(59,130,246,0.14)] dark:border-[var(--bookinaja-400)] dark:bg-blue-500/10"
                : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.03] dark:hover:border-white/20",
            )}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex min-w-0 items-start gap-3">
                <div
                  className={cn(
                    "mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
                    selected
                      ? "bg-[var(--bookinaja-600)] text-white"
                      : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-200",
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                    {method.display_name}
                  </p>
                  <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                    {getPaymentMethodHint(method)}
                  </p>
                </div>
              </div>
              <Badge
                className={cn(
                  "shrink-0 rounded-full border-none",
                  method.verification_type === "auto"
                    ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950"
                    : "bg-amber-500 text-white",
                )}
              >
                {method.verification_type === "auto" ? "Instan" : "Cek admin"}
              </Badge>
            </div>
          </button>
        );
      })}
    </div>
  );
}

function PaymentMethodDetails({ method }: { method?: POSPaymentMethod }) {
  if (!method) return null;

  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/[0.03]">
      <div className="flex items-center gap-2">
        <p className="text-sm font-semibold text-slate-950 dark:text-white">Metode terpilih: {method.display_name}</p>
        <Badge
          className={cn(
            "rounded-full border-none",
            method.verification_type === "auto"
              ? "bg-slate-950 text-white dark:bg-white dark:text-slate-950"
              : "bg-amber-500 text-white",
          )}
        >
          {method.verification_type === "auto" ? "Instan" : "Cek admin"}
        </Badge>
      </div>

      {method.code === "bank_transfer" ? (
        <div className="mt-3 grid gap-2 sm:grid-cols-3">
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-white/5">
            <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Bank</p>
            <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              {method.metadata?.bank_name || "-"}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-white/5">
            <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">No. Rekening</p>
            <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              {method.metadata?.account_number || "-"}
            </p>
          </div>
          <div className="rounded-lg border border-slate-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-white/5">
            <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Atas Nama</p>
            <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              {method.metadata?.account_name || "-"}
            </p>
          </div>
        </div>
      ) : null}

      {method.code === "qris_static" && method.metadata?.qr_image_url ? (
        <div className="mt-3 overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/5 sm:mx-auto sm:max-w-[420px]">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={method.metadata?.qr_image_url || ""}
            alt="QRIS static"
            className="aspect-square w-full object-contain"
          />
        </div>
      ) : null}

      <div className="mt-3 rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
        {method.instructions || "Gunakan metode ini sesuai operasional tenant."}
      </div>
    </div>
  );
}

function PendingPaymentAttemptCard({
  attempt,
  processing,
  onDecision,
}: {
  attempt: POSPaymentAttempt;
  processing: boolean;
  onDecision: (approve: boolean) => void;
}) {
  const scopeLabel = attempt.payment_scope === "deposit" ? "DP" : "Pelunasan";
  // Pratinjau bukti in-place (modal + zoom), paritas mobile — tak buka tab baru.
  const [proofPreview, setProofPreview] = useState(false);
  const [proofZoom, setProofZoom] = useState(false);

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 dark:border-amber-500/20 dark:bg-amber-950/20">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-200">
            Menunggu Verifikasi
          </p>
          <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
            {attempt.method_label}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {scopeLabel} · Ref {attempt.reference_code || "-"}
          </p>
        </div>
        <Badge className="rounded-full border-none bg-amber-500 text-white">{scopeLabel}</Badge>
      </div>

      <div className="mt-3 rounded-lg border border-amber-200 bg-white px-3 py-3 dark:border-amber-500/20 dark:bg-[#0f0f17]">
        <div className="text-sm font-semibold text-slate-950 dark:text-white">
          Rp{formatIDR(Number(attempt.amount || 0))}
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

function TimedBookingControlHub({
  session,
  menuItems,
  onRefresh,
  canWriteBookings,
  canConfirmBookings,
  canStartSessions,
  canCompleteSessions,
  canSettleCash,
  canManageFnb,
  canUseReceiptActions,
  onClose,
}: {
  session: POSSessionDetail;
  menuItems: FnBMenuItem[];
  onRefresh: (kind: "booking" | "sales_order", id: string) => Promise<void>;
  canWriteBookings: boolean;
  canConfirmBookings: boolean;
  canStartSessions: boolean;
  canCompleteSessions: boolean;
  canSettleCash: boolean;
  canManageFnb: boolean;
  canUseReceiptActions: boolean;
  onClose?: () => void;
}) {
  const refreshBooking = (id: string) => onRefresh("booking", id);
  return (
    <TimedBookingControlHubInner
      session={session}
      menuItems={menuItems}
      onRefresh={refreshBooking}
      canWriteBookings={canWriteBookings}
      canConfirmBookings={canConfirmBookings}
      canStartSessions={canStartSessions}
      canCompleteSessions={canCompleteSessions}
      canSettleCash={canSettleCash}
      canManageFnb={canManageFnb}
      canUseReceiptActions={canUseReceiptActions}
      onClose={onClose}
    />
  );
}

function TimedBookingControlHubInner({
  session,
  menuItems,
  onRefresh,
  canWriteBookings,
  canConfirmBookings,
  canStartSessions,
  canCompleteSessions,
  canSettleCash,
  canManageFnb,
  canUseReceiptActions,
  onClose,
}: {
  session: POSSessionDetail;
  menuItems: FnBMenuItem[];
  onRefresh: (id: string) => Promise<void>;
  canWriteBookings: boolean;
  canConfirmBookings: boolean;
  canStartSessions: boolean;
  canCompleteSessions: boolean;
  canSettleCash: boolean;
  canManageFnb: boolean;
  canUseReceiptActions: boolean;
  onClose?: () => void;
}) {
  const { user: adminUser } = useAdminSession();
  const [fnbOpen, setFnbOpen] = useState(false);
  const [extendOpen, setExtendOpen] = useState(false);
  const [addonsOpen, setAddonsOpen] = useState(false);
  const [servicesOpen, setServicesOpen] = useState(true);
  const [addonsSummaryOpen, setAddonsSummaryOpen] = useState(false);
  const [fnbSummaryOpen, setFnbSummaryOpen] = useState(false);
  const [now, setNow] = useState(new Date());
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings | null>(null);
  const [selectedPaymentMethod, setSelectedPaymentMethod] = useState("midtrans");
  const [paymentProcessing, setPaymentProcessing] = useState(false);
  const [processingAttemptId, setProcessingAttemptId] = useState<string | null>(null);
  const [activeStep, setActiveStep] = useState<"summary" | "payment">("summary");
  const [recordDepositDialogOpen, setRecordDepositDialogOpen] = useState(false);
  const [overrideDepositDialogOpen, setOverrideDepositDialogOpen] = useState(false);
  const [recordDepositNotes, setRecordDepositNotes] = useState("DP diterima langsung oleh admin.");
  const [overrideDepositReason, setOverrideDepositReason] = useState(
    "Booking dijalankan tanpa DP.",
  );
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [noteSaving, setNoteSaving] = useState(false);
  const { midtransReady, waitForSnap } = useMidtransSnap();

  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), 60000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!canUseReceiptActions) return;

    api
      .get("/admin/receipt-settings")
      .then((res) => setReceiptSettings(res.data || null))
      .catch(() => setReceiptSettings(null));
  }, [canUseReceiptActions]);

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);
  const sessionTimezone = session.timezone || "Asia/Jakarta";
  const sessionStartLabel = formatTenantTime(session.start_time, sessionTimezone, "HH:mm");
  const sessionEndLabel = formatTenantTime(session.end_time, sessionTimezone, "HH:mm");
  const sessionDateLabel = formatTenantTime(session.start_time, sessionTimezone, "dd MMM yyyy");
  const sessionStatus = String(session.status || "").toLowerCase();
  const paymentStatus = String(session.payment_status || "").toLowerCase();
  const balanceDue = Number(session.balance_due || 0);
  const isOutstanding =
    sessionStatus === "completed" &&
    (balanceDue > 0 || ["pending", "partial_paid", "unpaid", "failed", "expired"].includes(paymentStatus));
  const isSessionEditable = !isOutstanding && ["active", "ongoing"].includes(sessionStatus);
  const isPreSession = ["pending", "confirmed"].includes(sessionStatus);
  const canUseReceipt = canUseReceiptActions && isReceiptProEnabled(receiptSettings);
  const isPaymentSettled =
    paymentStatus === "settled" ||
    (paymentStatus === "paid" && Number(session.balance_due || 0) === 0);
  const isCompletedSettled =
    sessionStatus === "completed" &&
    balanceDue <= 0 &&
    isPaymentSettled;
  const enableFnb = session.controller_features?.enable_fnb !== false;
  const enableAddons = session.controller_features?.enable_addons !== false;
  const paymentMethods = (session.payment_methods || []).filter((item) => item.is_active !== false);
  const pendingPaymentAttempts =
    (session.payment_attempts || []).filter(
      (item) => item.status === "submitted" || item.status === "awaiting_verification",
    );
  const hasPendingPaymentReview = pendingPaymentAttempts.length > 0;
  // Riwayat pembayaran — attempt yang sudah final (diverifikasi / ditolak /
  // gagal), paritas section "Riwayat pembayaran" di booking_detail mobile.
  const historyPaymentAttempts = (session.payment_attempts || []).filter(
    (item) => ["verified", "approved", "settled", "paid", "rejected", "failed"].includes(
      String(item.status || "").toLowerCase(),
    ),
  );
  // Catatan internal & aturan harga fleksibel — paritas section mobile.
  const internalNote = String(session.internal_note || "").trim();
  const pricingRuleDiscount = Number(session.pricing_rule_discount || 0);
  const pricingRuleNames = (Array.isArray(session.pricing_rule_snapshot)
    ? session.pricing_rule_snapshot
    : [])
    .map((rule) => String(rule?.name || "").trim())
    .filter(Boolean)
    .join(" • ");
  const depositAmount = Number(session.deposit_amount || 0);
  const hasDepositOverride = Boolean(session.deposit_override_active);
  const hasPaidDp =
    paymentStatus === "partial_paid" ||
    paymentStatus === "paid" ||
    paymentStatus === "settled" ||
    depositAmount === 0;
  const canConfirm = canConfirmBookings && sessionStatus === "pending" && paymentStatus !== "awaiting_verification";
  const canStart = canStartSessions && ["pending", "confirmed"].includes(sessionStatus) && (hasPaidDp || hasDepositOverride);
  const canComplete = canCompleteSessions && ["active", "ongoing"].includes(sessionStatus);
  const canRecordDeposit =
    canSettleCash &&
    ["pending", "confirmed"].includes(sessionStatus) &&
    depositAmount > 0 &&
    !hasPaidDp &&
    !hasPendingPaymentReview &&
    !hasDepositOverride;
  const canOverrideDeposit =
    canStartSessions &&
    ["pending", "confirmed"].includes(sessionStatus) &&
    depositAmount > 0 &&
    !hasPaidDp &&
    !hasPendingPaymentReview &&
    !hasDepositOverride;
  const canPayDeposit =
    ["pending", "confirmed"].includes(sessionStatus) &&
    depositAmount > 0 &&
    !hasPaidDp &&
    !hasDepositOverride &&
    !pendingPaymentAttempts.some((item) => item.payment_scope === "deposit");
  const canSettle =
    canSettleCash &&
    sessionStatus === "completed" &&
    balanceDue > 0 &&
    !pendingPaymentAttempts.some((item) => item.payment_scope === "settlement");
  const activePaymentScope = canSettle ? "settlement" : canPayDeposit ? "deposit" : "";
  const activePaymentLabel = activePaymentScope === "settlement" ? "Pelunasan" : "DP";
  const activePaymentAmount = activePaymentScope === "deposit" ? depositAmount : balanceDue;
  const bookingStatusLabel = getBookingStatusLabel(sessionStatus);
  const bookingEvents = session.events || [];
  const paymentStatusLabel = getPaymentStatusLabel(paymentStatus, balanceDue);
  const scopePendingAttempt = pendingPaymentAttempts.find(
    (item) => item.payment_scope === activePaymentScope,
  );
  const selectablePaymentMethods = useMemo(
    () =>
      paymentMethods.filter((item) => {
        if (activePaymentScope === "deposit" && item.code === "cash") return false;
        return true;
      }),
    [paymentMethods, activePaymentScope],
  );

  useEffect(() => {
    if (selectablePaymentMethods.length === 0) return;
    if (!selectablePaymentMethods.find((item) => item.code === selectedPaymentMethod)) {
      setSelectedPaymentMethod(selectablePaymentMethods[0].code);
    }
  }, [selectablePaymentMethods, selectedPaymentMethod]);

  useEffect(() => {
    if ((hasPendingPaymentReview || isOutstanding) && activeStep !== "payment") {
      setActiveStep("payment");
      return;
    }
    if (!(hasPendingPaymentReview || isOutstanding) && activeStep !== "summary") {
      setActiveStep("summary");
    }
  }, [activeStep, hasPendingPaymentReview, isOutstanding]);

  const selectedPaymentMethodDetail =
    selectablePaymentMethods.find((item) => item.code === selectedPaymentMethod) ||
    selectablePaymentMethods[0];
  const paymentDisabledReason = scopePendingAttempt
    ? `${activePaymentLabel} sedang menunggu verifikasi admin.`
    : !activePaymentScope
      ? "Belum ada aksi pembayaran yang perlu diproses dari drawer ini."
      : selectablePaymentMethods.length === 0
        ? "Belum ada metode pembayaran yang cocok untuk tahap ini."
        : selectedPaymentMethodDetail?.verification_type === "auto" && !midtransReady
          ? "Gateway pembayaran belum siap dimuat."
          : "";

  const handleReceiptAction = async (mode: "whatsapp" | "print" | "both") => {
    if (!canUseReceipt) {
      toast.message("Fitur nota belum aktif", {
        description: "Aktifkan entitlement nota di plan tenant ini atau ubah plan tenant.",
      });
      window.location.href = "/admin/settings/billing/subscribe";
      return;
    }

    if (mode === "whatsapp" || mode === "both") {
      try {
        await api.post(`/bookings/${session.id}/receipt/send`);
        toast.success("Nota WhatsApp dikirim via Fonnte");
      } catch (error) {
        const err = error as { response?: { data?: { error?: string } } };
        toast.error(err.response?.data?.error || "Gagal mengirim nota WhatsApp");
        if (mode === "whatsapp") return;
      }
    }

    if (mode === "print" || mode === "both") {
      try {
        await printReceiptBluetooth(receiptSettings, {
          ...session,
          receipt_kind: "pos",
          cashier_name: adminUser?.name || "Admin",
        });
        toast.success("Nota dikirim ke printer Bluetooth");
      } catch (error) {
        const err = error as Error;
        toast.error(err.message || "Gagal cetak ke printer Bluetooth");
      }
    }
  };

  const handleStatusUpdate = async (nextStatus: "confirmed" | "active" | "completed") => {
    try {
      setPaymentProcessing(true);
      await api.put(`/bookings/${session.id}/status`, { status: nextStatus });
      toast.success(
        nextStatus === "confirmed"
          ? "Booking dikonfirmasi"
          : nextStatus === "active"
            ? "Sesi dimulai"
            : "Sesi diakhiri",
      );
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memperbarui status sesi");
    } finally {
      setPaymentProcessing(false);
    }
  };

  const openNoteDialog = () => {
    setNoteDraft(internalNote);
    setNoteDialogOpen(true);
  };

  const handleSaveNote = async () => {
    try {
      setNoteSaving(true);
      await api.put(`/bookings/${session.id}/note`, {
        note: String(noteDraft || "").trim(),
      });
      toast.success("Catatan disimpan");
      setNoteDialogOpen(false);
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal menyimpan catatan");
    } finally {
      setNoteSaving(false);
    }
  };

  const handleRecordDeposit = async () => {
    try {
      setPaymentProcessing(true);
      await api.post(`/bookings/${session.id}/record-deposit`, {
        notes: String(recordDepositNotes || "").trim(),
      });
      toast.success("DP berhasil dicatat");
      setRecordDepositDialogOpen(false);
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal mencatat DP");
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleOverrideDeposit = async () => {
    try {
      setPaymentProcessing(true);
      await api.post(`/bookings/${session.id}/override-deposit`, {
        reason: String(overrideDepositReason || "").trim(),
      });
      toast.success("Mode tanpa DP aktif");
      setOverrideDepositDialogOpen(false);
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal mengaktifkan override DP");
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleLiveExtend = async (count: number) => {
    await api.post(`/bookings/${session.id}/extend`, {
      additional_duration: count,
    });
    toast.success("Sesi diperpanjang");
    await onRefresh(session.id);
  };

  const handleLiveAddFnb = async (cartItems: LiveCatalogItem[]) => {
    for (const item of cartItems) {
      await api.post(`/bookings/pos/order/${session.id}`, {
        fnb_item_id: item.id,
        quantity: item.quantity,
      });
    }
    toast.success("Pesanan Menu ditambahkan");
    await onRefresh(session.id);
  };

  const handleLiveAddons = async (cartItems: LiveCatalogItem[]) => {
    for (const item of cartItems) {
      for (let i = 0; i < Number(item.quantity || 0); i += 1) {
        await api.post(`/bookings/${session.id}/addons`, {
          item_id: item.id,
        });
      }
    }
    toast.success("Add-on ditambahkan");
    await onRefresh(session.id);
  };

  const handleProceedPayment = async () => {
    if (!selectedPaymentMethodDetail || !activePaymentScope) return;
    try {
      setPaymentProcessing(true);
      if (selectedPaymentMethodDetail.code === "cash") {
        if (activePaymentScope !== "settlement") {
          toast.error("Cash tidak tersedia untuk pembayaran DP");
          return;
        }
        await api.post(`/bookings/${session.id}/settle-cash`);
        toast.success(`${activePaymentLabel} cash berhasil dicatat`);
        await onRefresh(session.id);
        return;
      }

      if (selectedPaymentMethodDetail.verification_type === "auto") {
        const snap = await waitForSnap();
        if (!snap) {
          toast.error("Gateway belum siap");
          return;
        }
        const res = await api.post(
          `/billing/bookings/checkout?mode=${activePaymentScope}&method=${selectedPaymentMethodDetail.code}`,
          { booking_id: session.id },
        );
        if (!res.data?.snap_token && res.data?.redirect_url) {
          window.location.assign(res.data.redirect_url);
          return;
        }
        snap.pay(res.data.snap_token, {
          onSuccess: () => {
            toast.success(`${activePaymentLabel} berhasil dibayar`);
            void onRefresh(session.id);
          },
          onPending: () => toast.message("Pembayaran menunggu konfirmasi"),
          onError: () => toast.error("Pembayaran gagal"),
          onClose: () => void onRefresh(session.id),
        });
        return;
      }

      const res = await api.post(`/bookings/${session.id}/manual-payment`, {
        booking_id: session.id,
        scope: activePaymentScope,
        method: selectedPaymentMethodDetail.code,
      });
      toast.success(`Transaksi manual dibuat (${res.data.reference})`);
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || `Gagal memproses ${activePaymentLabel.toLowerCase()}`);
    } finally {
      setPaymentProcessing(false);
    }
  };

  const handleVerifyAttempt = async (attemptID: string, approve: boolean) => {
    try {
      setProcessingAttemptId(attemptID);
      await api.post(`/bookings/payment-attempts/${attemptID}/${approve ? "verify" : "reject"}`, {
        notes: "",
      });
      toast.success(approve ? "Pembayaran manual diverifikasi" : "Pembayaran manual ditolak");
      await onRefresh(session.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memproses verifikasi");
    } finally {
      setProcessingAttemptId(null);
    }
  };

  const countdownMeta = useMemo(() => {
    const formatCountdown = (seconds: number) => {
      if (seconds <= 0) return "0m";
      const totalMinutes = Math.ceil(seconds / 60);
      const hours = Math.floor(totalMinutes / 60);
      const minutes = totalMinutes % 60;
      if (hours <= 0) return `${minutes}m`;
      return minutes === 0 ? `${hours}j` : `${hours}j ${minutes}m`;
    };

    if (["active", "ongoing"].includes(sessionStatus) && session.end_time) {
      const diff = differenceInSeconds(parseISO(session.end_time), now);
      return {
        label: "Sisa sesi",
        value: diff <= 0 ? "Habis" : formatCountdown(diff),
        hint: diff <= 0 ? "Overtime" : "Sesi berjalan",
        tone: diff <= 0 ? ("red" as const) : diff <= 900 ? ("amber" as const) : ("emerald" as const),
      };
    }

    if (isPreSession && session.start_time) {
      const diff = differenceInSeconds(parseISO(session.start_time), now);
      return {
        label: "Mulai",
        value: diff <= 0 ? "Siap" : formatCountdown(diff),
        hint: diff <= 0 ? "Jadwal tiba" : "Waktu tunggu",
        tone: diff <= 900 ? ("amber" as const) : ("blue" as const),
      };
    }

    if (session.end_time) {
      const diff = differenceInSeconds(parseISO(session.end_time), now);
      return {
        label: "Sesi",
        value: diff <= 0 ? "Selesai" : formatCountdown(diff),
        hint: "Ringkasan booking",
        tone: "slate" as const,
      };
    }

    return null;
  }, [isPreSession, now, session.end_time, session.start_time, sessionStatus]);

  // --- LOGIKA GROUPING REFACTORED (Data Direct from Backend) ---
  const groupedOptions = useMemo(() => {
    if (!session.options) return [];
    const groups = session.options.reduce<Record<string, POSLineItem & {
      unitPrice: number;
      total_price: number;
    }>>((acc, item) => {
      const key = item.item_name;
      if (!acc[key]) {
        acc[key] = {
          ...item,
          unitPrice: item.unit_price || 0,
          total_price: item.price_at_booking || 0,
        };
      } else {
        acc[key].quantity += item.quantity;
        acc[key].total_price += item.price_at_booking || 0;
      }
      return acc;
    }, {});
    return Object.values(groups);
  }, [session.options]);

  const groupedServices = useMemo(
    () =>
      groupedOptions.filter((item) =>
        ["main_option", "main", "console_option"].includes(String(item.item_type || "")),
      ),
    [groupedOptions],
  );

  const groupedAddons = useMemo(
    () =>
      groupedOptions.filter((item) =>
        ["add_on", "addon"].includes(String(item.item_type || "")),
      ),
    [groupedOptions],
  );

  const groupedFnb = useMemo(() => {
    if (!session.orders) return [];
    const groups = session.orders.reduce<Record<string, POSOrderItem>>((acc, item) => {
      const id = item.fnb_item_id;
      if (!acc[id]) acc[id] = { ...item };
      else {
        acc[id].quantity += item.quantity;
        acc[id].subtotal += item.subtotal;
      }
      return acc;
    }, {});
    return Object.values(groups);
  }, [session.orders]);

  const renderSummarySection = ({
    title,
    caption,
    icon,
    tone,
    count,
    total,
    open,
    setOpen,
    emptyMessage,
    children,
  }: {
    title: string;
    caption: string;
    icon: React.ReactNode;
    tone: "slate" | "emerald" | "orange";
    count: number;
    total: number;
    open: boolean;
    setOpen: React.Dispatch<React.SetStateAction<boolean>>;
    emptyMessage: string;
    children: React.ReactNode;
  }) => {
    const toneClass =
      tone === "emerald"
        ? "text-emerald-600 dark:text-emerald-300"
        : tone === "orange"
        ? "text-orange-600 dark:text-orange-300"
        : "text-slate-700 dark:text-slate-200";
    const pillClass =
      tone === "emerald"
        ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
        : tone === "orange"
        ? "bg-orange-50 text-orange-700 dark:bg-orange-500/10 dark:text-orange-200"
        : "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200";

    return (
      <section className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
        <button
          type="button"
          onClick={() => setOpen((prev) => !prev)}
          className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left sm:pointer-events-none sm:cursor-default"
        >
          <div className="min-w-0">
            <div className={cn("flex items-center gap-2 text-sm font-semibold", toneClass)}>
              {icon}
              <span>{title}</span>
            </div>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">{caption}</p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span className={cn("rounded-full px-2.5 py-1 text-[11px] font-semibold", pillClass)}>
              {count} item
            </span>
            <span className="hidden text-xs font-semibold text-slate-500 dark:text-slate-400 sm:inline">
              Rp{formatIDR(total)}
            </span>
            <span className="sm:hidden">
              {open ? (
                <ChevronUp className="h-4 w-4 text-slate-400" />
              ) : (
                <ChevronDown className="h-4 w-4 text-slate-400" />
              )}
            </span>
          </div>
        </button>
        <div
          className={cn(
            "border-t border-slate-100 px-4 py-4 dark:border-white/5",
            !open && "hidden sm:block",
          )}
        >
          {count > 0 ? (
            <div className="space-y-3">{children}</div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 px-3 py-4 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
              {emptyMessage}
            </div>
          )}
        </div>
      </section>
    );
  };

  const hasPreSessionDepositFlow =
    isPreSession && depositAmount > 0 && !hasPaidDp && !hasDepositOverride;
  const shouldKeepBookingPreStartSimple =
    hasPreSessionDepositFlow && !hasPendingPaymentReview && !isOutstanding;
  const canOpenPaymentStep = Boolean(
    pendingPaymentAttempts.length > 0 || (!shouldKeepBookingPreStartSimple && activePaymentScope),
  );
  const showLiveController = isSessionEditable && canWriteBookings;
  const showPrestartSummaryOutsidePayment = shouldKeepBookingPreStartSimple && activeStep !== "payment";

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white font-plus-jakarta dark:bg-slate-950">
      {/* Hero gradient biru brand — paritas DetailHero mobile: chip status, nama
          pelanggan besar, unit·telp subjudul, tile Tanggal/Jam, footer countdown. */}
      <div className="shrink-0 bg-gradient-to-br from-[#1C47C9] to-[#12224A] px-4 py-4 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DetailChip
                label={bookingStatusLabel}
                dot={
                  sessionStatus === "completed"
                    ? "#12B76A"
                    : sessionStatus === "cancelled"
                      ? "#F04438"
                      : "#2F6BFF"
                }
              />
              <DetailChip
                label={paymentStatusLabel}
                dot={isOutstanding ? "#2F6BFF" : "#12B76A"}
              />
            </div>
            <h2 className="mt-3 truncate text-xl font-extrabold tracking-tight text-white">
              {session.customer_name || "Customer"}
            </h2>
            <p className="mt-0.5 truncate text-xs font-medium text-white/70">
              {session.resource_name || "Unit"}
              {session.customer_phone ? ` · ${session.customer_phone}` : ""}
            </p>
            <div className="mt-3 flex gap-2">
              <HeroTile icon={CalendarDays} label="Tanggal" value={sessionDateLabel} />
              <HeroTile
                icon={Clock3}
                label="Jam"
                value={`${sessionStartLabel} - ${sessionEndLabel}`}
              />
            </div>
            {countdownMeta ? (
              <div
                className={cn(
                  "mt-2 flex items-center justify-between gap-3 rounded-lg px-3 py-2",
                  countdownMeta.tone === "red" ? "bg-rose-500/25" : "bg-white/15",
                )}
              >
                <span className="text-[10px] font-semibold uppercase tracking-[0.1em] text-white/70">
                  {countdownMeta.label}
                </span>
                <div className="flex items-baseline gap-2">
                  <span className="text-sm font-bold text-white">{countdownMeta.value}</span>
                  <span className="text-[10px] font-medium text-white/60">
                    {countdownMeta.hint}
                  </span>
                </div>
              </div>
            ) : null}
          </div>

          {onClose && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-9 w-9 shrink-0 rounded-xl text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="shrink-0 border-b border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-slate-950">
        {!showLiveController && (canConfirm || canRecordDeposit || canOverrideDeposit || canStart || canComplete) ? (
          <div className="mb-3 grid grid-cols-2 gap-2 lg:grid-cols-3">
            {canConfirm ? (
              <Button
                onClick={() => void handleStatusUpdate("confirmed")}
                disabled={paymentProcessing}
                className="h-11 rounded-2xl bg-slate-950 text-white hover:bg-slate-800"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Konfirmasi
              </Button>
            ) : null}
            {canStart ? (
              <Button
                onClick={() => void handleStatusUpdate("active")}
                disabled={paymentProcessing}
                className="h-11 rounded-2xl bg-emerald-600 text-white hover:bg-emerald-700"
              >
                <Play className="mr-2 h-4 w-4" />
                Mulai sesi
              </Button>
            ) : null}
            {canRecordDeposit ? (
              <Button
                onClick={() => setRecordDepositDialogOpen(true)}
                disabled={paymentProcessing}
                className="h-11 rounded-2xl bg-blue-600 text-white hover:bg-blue-700"
              >
                <ReceiptText className="mr-2 h-4 w-4" />
                Catat DP
              </Button>
            ) : null}
            {canOverrideDeposit ? (
              <Button
                onClick={() => setOverrideDepositDialogOpen(true)}
                disabled={paymentProcessing}
                variant="outline"
                className="h-11 rounded-2xl border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100"
              >
                <Clock3 className="mr-2 h-4 w-4" />
                Tanpa DP
              </Button>
            ) : null}
            {canComplete ? (
              <Button
                onClick={() => void handleStatusUpdate("completed")}
                disabled={paymentProcessing}
                className="h-11 rounded-2xl bg-amber-600 text-white hover:bg-amber-700"
              >
                <CheckCircle2 className="mr-2 h-4 w-4" />
                Akhiri sesi
              </Button>
            ) : null}
          </div>
        ) : null}

        {hasDepositOverride ? (
          <div className="mb-2 rounded-xl border border-amber-200 bg-amber-50 px-3 py-3 text-xs leading-5 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
            <span className="font-semibold">Tanpa DP aktif.</span>{" "}
            {session.deposit_override_reason || "Booking jalan tanpa DP dan pelunasan nanti memakai total penuh."}
            {session.deposit_override_by ? ` Disetujui oleh ${session.deposit_override_by}.` : ""}
          </div>
        ) : null}

        {showLiveController ? (
          <div className="mb-1">
            <BookingLiveController
              active
              booking={{
                unit_duration: session.unit_duration,
                unit_price: session.unit_price,
              }}
              menuItems={enableFnb ? menuItems : []}
              addonItems={enableAddons ? session.resource_addons || [] : []}
              enableFnb={enableFnb}
              enableAddons={enableAddons}
              canExtend={canWriteBookings}
              canOrderFnb={canManageFnb}
              canOrderAddon={canWriteBookings}
              canComplete={canCompleteSessions}
              onExtend={handleLiveExtend}
              onOrderFnb={handleLiveAddFnb}
              onOrderAddon={handleLiveAddons}
              onComplete={() => handleStatusUpdate("completed")}
            />
          </div>
        ) : !hasDepositOverride ? (
          <div className="rounded-xl bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:bg-amber-950/20 dark:text-amber-200">
            {canWriteBookings
              ? isCompletedSettled
                ? "Sesi selesai dan tagihan sudah lunas."
                : isOutstanding
                ? "Sesi selesai. Lanjutkan pelunasan tagihan."
                : isPreSession
                  ? hasDepositOverride
                    ? "Booking ini jalan tanpa DP."
                    : "Booking belum mulai. Fokuskan dulu ke konfirmasi, catat DP, atau aktifkan tanpa DP."
                  : "Sesi ini tidak sedang aktif untuk aksi POS langsung."
              : "Akun ini hanya bisa melihat ringkasan sesi. Aksi POS dibatasi."}
          </div>
        ) : null}
      </div>

        <div className="flex-1 overflow-y-auto bg-white pr-1 scrollbar-hide scroll-smooth dark:bg-slate-950">
        <div className="space-y-4 p-4 sm:space-y-5 sm:p-6">
          {activeStep !== "payment" ? (
            <>
              <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                <div className="flex items-start gap-3">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-500" />
                  <div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      {shouldKeepBookingPreStartSimple
                        ? "Booking pramulai"
                        : isCompletedSettled
                          ? "Ringkasan booking selesai"
                          : "Ringkasan booking aktif"}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                      {shouldKeepBookingPreStartSimple
                        ? "Booking ini belum masuk tahap billing POS. Operator cukup konfirmasi booking, mencatat DP yang benar-benar diterima, atau mengaktifkan tanpa DP."
                        : isCompletedSettled
                        ? "Booking ini sudah selesai dan lunas. Tinggal kirim atau cetak nota jika dibutuhkan."
                        : isOutstanding
                        ? "Sesi sudah selesai. Fokus utama sekarang adalah menutup sisa tagihan booking."
                        : `Booking timed ini bisa kamu kelola per kategori: ${[
                            "layanan utama",
                            enableAddons ? "add-on" : null,
                            enableFnb ? "Menu" : null,
                          ]
                            .filter(Boolean)
                            .join(", ")}.`}
                    </p>
                  </div>
                </div>
              </div>

              {showPrestartSummaryOutsidePayment ? (
                <div className="grid grid-cols-2 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total booking</div>
                    <div className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                      Rp{formatIDR(Number(session.grand_total || 0))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">DP syarat</div>
                    <div className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                      Rp{formatIDR(depositAmount)}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Jadwal</div>
                    <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                      {sessionStartLabel} - {sessionEndLabel}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Langkah admin</div>
                    <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                      Konfirmasi atau DP
                    </div>
                  </div>
                </div>
              ) : !shouldKeepBookingPreStartSimple ? (
                <div className="space-y-2">
                  <div className="text-sm font-semibold text-slate-950 dark:text-white">
                    Ringkasan pembayaran
                  </div>
                  <div className="grid grid-cols-3 gap-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total</div>
                    <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                      Rp{formatIDR(Number(session.grand_total || 0))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dibayar</div>
                    <div className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                      Rp{formatIDR(Number(session.paid_amount || 0))}
                    </div>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      {balanceDue > 0 ? "Belum dibayar" : "Status"}
                    </div>
                    <div
                      className={cn(
                        "mt-1 text-sm font-semibold",
                        balanceDue > 0
                          ? "text-rose-600 dark:text-rose-400"
                          : "text-emerald-600 dark:text-emerald-400",
                      )}
                    >
                      {balanceDue > 0 ? `Rp${formatIDR(balanceDue)}` : "Lunas"}
                    </div>
                  </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {activeStep === "payment" && (activePaymentScope || pendingPaymentAttempts.length > 0) && (
            <section className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
              <div className="border-b border-slate-100 px-4 py-3 dark:border-white/5">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-950 dark:text-white">
                      {activePaymentScope === "deposit" ? "Bayar DP" : "Bayar tagihan"}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {activePaymentScope
                        ? "Pilih metode bayar yang paling cocok."
                        : "Selesaikan review pembayaran manual yang masih antre."}
                    </p>
                  </div>
                  {activePaymentScope ? (
                    <Badge className="rounded-full border-none bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200">
                      Rp{formatIDR(activePaymentAmount)}
                    </Badge>
                  ) : null}
                </div>
              </div>

              <div className="space-y-4 p-4">
                {shouldKeepBookingPreStartSimple ? (
                  <div className="rounded-xl border border-blue-100 bg-blue-50/60 px-4 py-4 dark:border-blue-500/20 dark:bg-blue-500/[0.08]">
                    <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-blue-700 dark:text-blue-200">
                          Ringkasan DP
                        </p>
                        <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          Booking belum mulai. Selesaikan DP atau verifikasi dulu.
                        </p>
                      </div>
                      <div className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-2 text-slate-950 shadow-sm dark:bg-white/10 dark:text-white">
                        <span className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                          DP
                        </span>
                        <span className="text-base font-black leading-none">
                          Rp{formatIDR(depositAmount)}
                        </span>
                      </div>
                    </div>
                    <div className="mt-4 grid gap-3 sm:grid-cols-3">
                      <div className="rounded-xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Total booking</p>
                        <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          Rp{formatIDR(Number(session.grand_total || 0))}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Jadwal</p>
                        <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          {sessionStartLabel} - {sessionEndLabel}
                        </p>
                      </div>
                      <div className="rounded-xl border border-white/70 bg-white/80 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                        <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">Status</p>
                        <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          {hasPendingPaymentReview ? "Menunggu verifikasi" : "Menunggu DP"}
                        </p>
                      </div>
                    </div>
                  </div>
                ) : null}

                {pendingPaymentAttempts.length > 0 ? (
                  <div className="space-y-3">
                    {pendingPaymentAttempts.map((attempt) => (
                      <PendingPaymentAttemptCard
                        key={attempt.id}
                        attempt={attempt}
                        processing={processingAttemptId === attempt.id}
                        onDecision={(approve) => void handleVerifyAttempt(attempt.id, approve)}
                      />
                    ))}
                  </div>
                ) : null}

                {(canRecordDeposit || canOverrideDeposit) && !hasPendingPaymentReview ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-4 dark:border-white/10 dark:bg-white/[0.03]">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                      Aksi cepat
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Catat pembayaran yang sudah masuk atau izinkan mulai tanpa DP.
                    </p>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2">
                      {canRecordDeposit ? (
                        <Button
                          onClick={() => void handleRecordDeposit()}
                          disabled={paymentProcessing}
                          className="h-11 rounded-xl bg-blue-600 text-white hover:bg-blue-700"
                        >
                          <ReceiptText className="mr-2 h-4 w-4" />
                          Catat DP masuk
                        </Button>
                      ) : null}
                      {canOverrideDeposit ? (
                        <Button
                          onClick={() => void handleOverrideDeposit()}
                          disabled={paymentProcessing}
                          variant="outline"
                          className="h-11 rounded-xl border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100"
                        >
                          <Clock3 className="mr-2 h-4 w-4" />
                          Mulai tanpa DP
                        </Button>
                      ) : null}
                    </div>
                  </div>
                ) : null}

                {hasPendingPaymentReview ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-4 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
                    Review pembayaran manual yang antre dulu sebelum membuka metode lain.
                  </div>
                ) : null}

                {activePaymentScope && !hasPendingPaymentReview ? (
                  <div className="space-y-4">
                    <PaymentMethodSelector
                      methods={selectablePaymentMethods}
                      selectedCode={selectedPaymentMethodDetail?.code}
                      onSelect={setSelectedPaymentMethod}
                    />
                    <PaymentMethodDetails method={selectedPaymentMethodDetail} />
                    <div className="rounded-xl border border-slate-200 bg-slate-50/70 px-4 py-4 dark:border-white/10 dark:bg-white/[0.03]">
                      <div className="flex flex-col gap-4">
                        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px] sm:items-start">
                          <div className="min-w-0">
                            <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                              Langkah berikutnya
                            </p>
                            <p className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                              {selectedPaymentMethodDetail?.code === "cash"
                                ? `Terima ${activePaymentLabel.toLowerCase()} cash`
                                : selectedPaymentMethodDetail?.verification_type === "auto"
                                  ? "Buka gateway pembayaran"
                                  : "Buat pembayaran manual"}
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {paymentDisabledReason || "Status booking akan ikut diperbarui otomatis."}
                            </p>
                          </div>
                          <div className="rounded-2xl border border-slate-200 bg-white px-4 py-3 sm:text-right dark:border-white/10 dark:bg-white/[0.04]">
                            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                              {activePaymentScope === "deposit" ? "DP" : "Sisa tagihan"}
                            </p>
                            <p className="mt-1 text-2xl font-black leading-none text-slate-950 dark:text-white">
                              Rp{formatIDR(activePaymentAmount)}
                            </p>
                          </div>
                        </div>
                        <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_220px]">
                          <Button
                            onClick={() => void handleProceedPayment()}
                            disabled={Boolean(paymentDisabledReason || paymentProcessing || !selectedPaymentMethodDetail)}
                            className="h-11 flex-1 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                          >
                            {paymentProcessing
                              ? "Memproses..."
                              : selectedPaymentMethodDetail?.code === "cash"
                                ? `Terima ${activePaymentLabel} cash`
                                : selectedPaymentMethodDetail?.verification_type === "auto"
                                  ? "Lanjut ke gateway"
                                  : "Buat pembayaran manual"}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => (window.location.href = `/admin/bookings/${session.id}`)}
                            className="h-11 rounded-xl border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-white/10 dark:bg-transparent dark:text-slate-200 dark:hover:bg-white/[0.03] dark:hover:text-white"
                          >
                            Lihat detail booking
                          </Button>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            </section>
          )}

          {activeStep === "summary" && !shouldKeepBookingPreStartSimple ? (
            <>
              <div className="text-sm font-semibold text-slate-950 dark:text-white">
                Rincian pesanan
              </div>
              {renderSummarySection({
                title: "Layanan",
                caption: "Paket utama dan item sewa sesi",
                icon: <Package className="h-4 w-4" />,
                tone: "slate",
                count: groupedServices.length,
                total: groupedServices.reduce((sum, item) => sum + Number(item.total_price || 0), 0),
                open: servicesOpen,
                setOpen: setServicesOpen,
                emptyMessage: "Belum ada item layanan di billing sesi ini.",
                children: groupedServices.map((opt) => (
                  <div
                    key={opt.id || `${opt.item_name}-${opt.item_type}`}
                    className="flex items-start justify-between gap-3 rounded-xl bg-slate-50/90 px-3 py-3 dark:bg-white/[0.03]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {opt.item_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {opt.quantity}x @ Rp{formatIDR(opt.unitPrice)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white">
                      Rp{formatIDR(opt.total_price)}
                    </span>
                  </div>
                )),
              })}

              {enableAddons ? renderSummarySection({
                title: "Add-on",
                caption: "Tambahan manual di luar paket utama",
                icon: <Package className="h-4 w-4" />,
                tone: "emerald",
                count: groupedAddons.length,
                total: groupedAddons.reduce((sum, item) => sum + Number(item.total_price || 0), 0),
                open: addonsSummaryOpen,
                setOpen: setAddonsSummaryOpen,
                emptyMessage: "Belum ada add-on tambahan untuk sesi ini.",
                children: groupedAddons.map((opt) => (
                  <div
                    key={opt.id || `${opt.item_name}-${opt.item_type}`}
                    className="flex items-start justify-between gap-3 rounded-xl bg-emerald-50/60 px-3 py-3 dark:bg-emerald-500/[0.05]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {opt.item_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {opt.quantity}x @ Rp{formatIDR(opt.unitPrice)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
                      Rp{formatIDR(opt.total_price)}
                    </span>
                  </div>
                )),
              }) : null}

              {enableFnb ? renderSummarySection({
                title: "Menu",
                caption: "Pesanan makanan dan minuman customer",
                icon: <ShoppingCart className="h-4 w-4" />,
                tone: "orange",
                count: groupedFnb.length,
                total: groupedFnb.reduce((sum, item) => sum + Number(item.subtotal || 0), 0),
                open: fnbSummaryOpen,
                setOpen: setFnbSummaryOpen,
                emptyMessage: "Belum ada pesanan menu untuk sesi ini.",
                children: groupedFnb.map((order) => (
                  <div
                    key={order.fnb_item_id}
                    className="flex items-start justify-between gap-3 rounded-xl bg-orange-50/60 px-3 py-3 dark:bg-orange-500/[0.05]"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {order.item_name}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {order.quantity}x @ Rp{formatIDR(order.price_at_purchase)}
                      </p>
                    </div>
                    <span className="shrink-0 text-sm font-semibold text-orange-700 dark:text-orange-300">
                      Rp{formatIDR(order.subtotal)}
                    </span>
                  </div>
                )),
              }) : null}
            </>
          ) : null}

          {(activeStep === "payment" ||
            canOpenPaymentStep ||
            isOutstanding ||
            hasPendingPaymentReview ||
            shouldKeepBookingPreStartSimple ||
            (isPaymentSettled && canUseReceiptActions)) &&
          !(activePaymentScope && !hasPendingPaymentReview) &&
          !isPreSession ? (
            <div
              className={cn(
                "rounded-2xl border px-4 py-4 shadow-sm",
                isCompletedSettled
                  ? "border-slate-200 bg-slate-50/80 text-slate-950 dark:border-white/10 dark:bg-white/[0.03] dark:text-white"
                  : "border-slate-200 bg-slate-950 text-white dark:border-white/10 dark:bg-[#0f172a]",
              )}
            >
              <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="space-y-1">
                  <p
                    className={cn(
                      "text-[10px] font-semibold uppercase tracking-[0.16em]",
                      isCompletedSettled ? "text-slate-400" : "text-slate-400",
                    )}
                  >
                    {isOutstanding ? "Sisa tagihan" : isCompletedSettled ? "Total transaksi" : "Total billing"}
                  </p>
                  <p className={cn("text-2xl font-black leading-none tracking-tight sm:text-[2rem]", isCompletedSettled ? "text-slate-950 dark:text-white" : "text-white")}>
                    <span className={cn("mr-1.5 text-base", isCompletedSettled ? "text-blue-600 dark:text-blue-300" : "text-blue-400")}>Rp</span>
                    {formatIDR(isOutstanding ? balanceDue : session.grand_total || 0)}
                  </p>
                  {isCompletedSettled ? (
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Booking sudah selesai dan lunas. Nota bisa langsung dikirim atau dicetak.
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeStep === "payment" ? (
                    <Button
                      variant="outline"
                      onClick={() => setActiveStep("summary")}
                      className={cn(
                        "h-11 rounded-xl px-3",
                        isCompletedSettled
                          ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-white/10 dark:bg-transparent dark:text-slate-200 dark:hover:bg-white/[0.03] dark:hover:text-white"
                          : "border-white/10 bg-white/10 text-white hover:bg-white/15 hover:text-white",
                      )}
                    >
                      Kembali
                    </Button>
                  ) : null}
                  {activeStep === "summary" && !isCompletedSettled ? (
                    <Button
                      onClick={() => {
                        if (canOpenPaymentStep) {
                          setActiveStep("payment");
                          return;
                        }
                        window.location.href = `/admin/bookings/${session.id}`;
                      }}
                      className="group h-11 gap-2 rounded-xl bg-blue-600 px-4 pr-3 text-xs font-semibold text-white shadow-lg hover:bg-blue-500 sm:h-12 sm:px-6"
                    >
                      {canOpenPaymentStep
                        ? hasPendingPaymentReview
                          ? "Review pembayaran"
                          : isPreSession
                            ? "Buka kontrol pembayaran"
                            : "Lanjutkan ke pembayaran"
                        : isOutstanding
                          ? "Buka pelunasan"
                          : isPreSession
                            ? "Buka detail booking"
                            : "Checkout"}
                      <ChevronUp className="h-4 w-4 transition-transform group-hover:-translate-y-0.5" />
                    </Button>
                  ) : null}
                </div>
              </div>
              {isPaymentSettled && canUseReceiptActions ? (
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <Button
                      variant="outline"
                      className={cn(
                        "mt-4 h-10 w-full rounded-xl",
                        isCompletedSettled
                          ? "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 hover:text-slate-950 dark:border-white/10 dark:bg-transparent dark:text-slate-200 dark:hover:bg-white/[0.03] dark:hover:text-white"
                          : "border-white/10 bg-white/10 text-white hover:bg-white/15 hover:text-white",
                      )}
                    >
                      <ReceiptText className="mr-2 h-4 w-4" />
                      Nota pelanggan
                    </Button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-56 rounded-2xl p-2 dark:bg-slate-900">
                    {!canUseReceipt && (
                      <DropdownMenuItem
                        onClick={() => (window.location.href = "/admin/settings/billing/subscribe")}
                        className="rounded-xl text-amber-700"
                      >
                        Upgrade Pro untuk pakai nota
                      </DropdownMenuItem>
                    )}
                    <DropdownMenuItem
                      onClick={() => handleReceiptAction("whatsapp")}
                      className="rounded-xl"
                      disabled={!canUseReceipt}
                    >
                      <MessageCircle size={14} className="mr-2" /> Kirim nota WA
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => handleReceiptAction("print")}
                      className="rounded-xl"
                      disabled={!canUseReceipt}
                    >
                      <Printer size={14} className="mr-2" /> Cetak nota fisik
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onClick={() => handleReceiptAction("both")}
                      className="rounded-xl"
                      disabled={!canUseReceipt}
                    >
                      <ReceiptText size={14} className="mr-2" /> WA + cetak
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
              ) : null}
            </div>
          ) : null}

          {/* Catatan internal — paritas _notesCard mobile (komunikasi antar-shift). */}
          <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-semibold text-slate-950 dark:text-white">
                Catatan internal
              </div>
              {canWriteBookings ? (
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={openNoteDialog}
                  className="h-8 w-8 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
                >
                  <Pencil className="h-4 w-4" />
                </Button>
              ) : null}
            </div>
            <p
              className={cn(
                "mt-2 text-sm leading-relaxed",
                internalNote
                  ? "text-slate-700 dark:text-slate-200"
                  : "italic text-slate-400 dark:text-slate-500",
              )}
            >
              {internalNote ||
                "Belum ada catatan. Pakai ini untuk komunikasi antar-shift (mis. permintaan khusus customer)."}
            </p>
          </section>

          {historyPaymentAttempts.length > 0 ? (
            <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="text-sm font-semibold text-slate-950 dark:text-white">
                Riwayat pembayaran
              </div>
              <div className="mt-3 divide-y divide-slate-100 dark:divide-white/5">
                {historyPaymentAttempts.map((attempt) => {
                  const rejected = ["rejected", "failed"].includes(
                    String(attempt.status || "").toLowerCase(),
                  );
                  const when = attempt.verified_at || attempt.rejected_at || attempt.created_at;
                  const note = [attempt.payer_note, attempt.admin_note ? `Catatan: ${attempt.admin_note}` : ""]
                    .filter(Boolean)
                    .join(" · ");
                  return (
                    <div key={attempt.id} className="flex items-start justify-between gap-3 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                          {attempt.method_label}
                          {attempt.reference_code ? ` · Ref ${attempt.reference_code}` : ""}
                        </p>
                        <p className="mt-0.5 text-[11px] text-slate-400">
                          {when ? formatTenantTime(when, sessionTimezone, "dd MMM HH:mm") : ""}
                          {note ? ` · ${note}` : ""}
                        </p>
                      </div>
                      <div className="shrink-0 text-right">
                        <p className="text-sm font-semibold text-slate-900 dark:text-white">
                          Rp{formatIDR(Number(attempt.amount || 0))}
                        </p>
                        <p
                          className={cn(
                            "text-[11px] font-semibold",
                            rejected
                              ? "text-rose-600 dark:text-rose-400"
                              : "text-emerald-600 dark:text-emerald-400",
                          )}
                        >
                          {rejected ? "Ditolak" : "Terverifikasi"}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          ) : null}

          {/* Aturan harga fleksibel (happy hour / peak) — snapshot saat booking
              dibuat, paritas section "Aturan harga" mobile. */}
          {pricingRuleDiscount !== 0 && pricingRuleNames ? (
            <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="text-sm font-semibold text-slate-950 dark:text-white">
                Aturan harga
              </div>
              <div className="mt-2 flex items-start justify-between gap-3">
                <p className="min-w-0 text-sm text-slate-700 dark:text-slate-200">
                  {pricingRuleNames}
                </p>
                <p
                  className={cn(
                    "shrink-0 text-sm font-semibold",
                    pricingRuleDiscount < 0
                      ? "text-emerald-600 dark:text-emerald-400"
                      : "text-slate-900 dark:text-white",
                  )}
                >
                  {pricingRuleDiscount < 0 ? "− " : "+ "}
                  Rp{formatIDR(Math.abs(pricingRuleDiscount))}
                </p>
              </div>
            </section>
          ) : null}

          {bookingEvents.length > 0 ? (
            <section className="mt-4 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
              <div className="flex items-center justify-between">
                <div>
                  <div className="text-sm font-semibold text-slate-950 dark:text-white">Timeline</div>
                  <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Jejak status dan aktivitas pesanan
                  </div>
                </div>
                <span className="text-xs font-medium text-slate-400">{bookingEvents.length}</span>
              </div>
              <div className="mt-3 space-y-3">
                {bookingEvents.map((ev) => (
                  <div key={ev.id} className="flex gap-3">
                    <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--bookinaja-500)]" />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm text-slate-900 dark:text-white">
                        {ev.title || ev.description || ev.event_type}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {formatTenantTime(ev.created_at, sessionTimezone, "dd MMM HH:mm")}
                        {ev.actor_name ? ` · ${ev.actor_name}` : ""}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}
        </div>
      </div>

      {/* DIALOGS */}
      <Dialog open={noteDialogOpen} onOpenChange={setNoteDialogOpen}>
        <DialogContent className="max-w-md gap-0 overflow-hidden rounded-3xl p-0">
          <DialogHeader className="px-6 pt-6">
            <DialogTitle>Catatan internal</DialogTitle>
            <DialogDescription>
              Catatan ini hanya terlihat oleh tim, bukan customer.
            </DialogDescription>
          </DialogHeader>
          <div className="px-6 py-5">
            <textarea
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              className="min-h-[120px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
              placeholder="Contoh: Customer minta meja dekat jendela."
            />
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-white/10">
            <Button
              type="button"
              variant="outline"
              className="rounded-2xl"
              onClick={() => setNoteDialogOpen(false)}
              disabled={noteSaving}
            >
              Batal
            </Button>
            <Button
              type="button"
              className="rounded-2xl bg-blue-600 text-white hover:bg-blue-700"
              onClick={() => void handleSaveNote()}
              disabled={noteSaving}
            >
              {noteSaving ? "Menyimpan..." : "Simpan catatan"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={recordDepositDialogOpen} onOpenChange={setRecordDepositDialogOpen}>
        <DialogContent
          className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left">
            <DialogTitle>Catat DP masuk</DialogTitle>
            <DialogDescription>
              Pakai ini jika DP{" "}
              <span className="font-semibold text-slate-900">Rp{formatIDR(depositAmount)}</span>{" "}
              sudah benar-benar diterima.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5">
            <div className="rounded-2xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
              Setelah dicatat, booking tidak lagi menunggu DP.
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900">Catatan admin</label>
              <textarea
                value={recordDepositNotes}
                onChange={(event) => setRecordDepositNotes(event.target.value)}
                className="min-h-[96px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                placeholder="Contoh: DP diterima tunai oleh admin shift pagi."
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="rounded-2xl"
              onClick={() => setRecordDepositDialogOpen(false)}
              disabled={paymentProcessing}
            >
              Batal
            </Button>
            <Button
              type="button"
              className="rounded-2xl bg-blue-600 text-white hover:bg-blue-700"
              onClick={() => void handleRecordDeposit()}
              disabled={paymentProcessing}
            >
              {paymentProcessing ? "Memproses..." : "Catat DP"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={overrideDepositDialogOpen} onOpenChange={setOverrideDepositDialogOpen}>
        <DialogContent
          className="overflow-hidden rounded-3xl p-0 sm:max-w-xl"
          onOpenAutoFocus={(event) => event.preventDefault()}
        >
          <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left">
            <DialogTitle>Jalankan tanpa DP</DialogTitle>
            <DialogDescription>
              Booking ini jalan tanpa DP.{" "}
              <span className="font-semibold text-slate-900">Rp{formatIDR(depositAmount)}</span>{" "}
              tidak dibayar di depan dan pelunasan nanti memakai total penuh.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 px-6 py-5">
            <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Tidak ada transaksi DP terpisah setelah ini.
            </div>
            <div className="space-y-2">
              <label className="text-sm font-semibold text-slate-900">Catatan admin</label>
              <textarea
                value={overrideDepositReason}
                onChange={(event) => setOverrideDepositReason(event.target.value)}
                className="min-h-[96px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                placeholder="Contoh: Booking dijalankan tanpa DP."
              />
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
            <Button
              type="button"
              variant="outline"
              className="rounded-2xl"
              onClick={() => setOverrideDepositDialogOpen(false)}
              disabled={paymentProcessing}
            >
              Batal
            </Button>
            <Button
              type="button"
              className="rounded-2xl bg-amber-500 text-white hover:bg-amber-600"
              onClick={() => void handleOverrideDeposit()}
              disabled={paymentProcessing || !String(overrideDepositReason || "").trim()}
            >
              {paymentProcessing ? "Memproses..." : "Aktifkan tanpa DP"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <FnBCatalogDialog
        open={fnbOpen}
        onOpenChange={setFnbOpen}
        menuItems={menuItems}
        onConfirmOrder={async (cartItems: FnBCartItem[]) => {
          for (const item of cartItems) {
            await api.post(`/bookings/pos/order/${session.id}`, {
              fnb_item_id: item.id,
              quantity: item.quantity,
            });
          }
          await onRefresh(session.id);
        }}
      />
      <AddonsCatalogDialog
        open={addonsOpen}
        onOpenChange={setAddonsOpen}
        availableAddons={session.resource_addons || []}
        onConfirmAddons={async (cartItems: AddonCartItem[]) => {
          for (const item of cartItems) {
            for (let i = 0; i < item.quantity; i++) {
              await api.post(`/bookings/${session.id}/addons`, {
                item_id: item.id,
              });
            }
          }
          await onRefresh(session.id);
        }}
      />
      <ExtendSessionDialog
        open={extendOpen}
        onOpenChange={setExtendOpen}
        session={session}
        onExtend={async (count: number) => {
          await api.post(`/bookings/${session.id}/extend`, {
            additional_duration: count,
          });
          await onRefresh(session.id);
          setExtendOpen(false);
        }}
      />
    </div>
  );
}

function DirectSaleControlHub({
  order,
  menuItems,
  onRefresh,
  canWriteBookings,
  canSettleCash,
  canManageFnb,
  canUseReceiptActions,
  onClose,
}: {
  order: POSSalesOrderDetail;
  menuItems: FnBMenuItem[];
  onRefresh: (kind: "booking" | "sales_order", id: string) => Promise<void>;
  canWriteBookings: boolean;
  canSettleCash: boolean;
  canManageFnb: boolean;
  canUseReceiptActions: boolean;
  onClose?: () => void;
}) {
  const { user: adminUser } = useAdminSession();
  const [receiptSettings, setReceiptSettings] = useState<ReceiptSettings | null>(null);
  const [busy, setBusy] = useState(false);
  const [processingAttemptId, setProcessingAttemptId] = useState<string | null>(null);
  const [promoInput, setPromoInput] = useState("");
  // Tukar poin loyalti (Fase 1b): saldo poin pelanggan terpilih + input jumlah tukar.
  const [pointsInfo, setPointsInfo] = useState<{ available: boolean; balance: number; rp_per_point: number; reward_available?: boolean; reward_value?: number; reward_label?: string } | null>(null);
  const [pointsInput, setPointsInput] = useState("");
  // Paritas mobile: "Bayar & tutup" buka sheet metode bayar; "Tambah item" buka katalog.
  const [payOpen, setPayOpen] = useState(false);
  const [addItemsOpen, setAddItemsOpen] = useState(false);
  const status = String(order.status || "").toLowerCase();
  const paymentStatus = String(order.payment_status || "").toLowerCase();
  const balanceDue = Number(order.balance_due || 0);
  const paidAmount = Number(order.paid_amount || 0);
  const grandTotal = Number(order.grand_total || 0);
  const hasBalance = balanceDue > 0;
  // Paritas mobile: header = no. order + waktu; chip status, status bayar & metode.
  const orderStatusLabel = getSalesOrderStatusLabel(status);
  const orderStatusDot = getSalesOrderStatusColor(status);
  const paymentStatusLabel = getKasirPayLabel(paymentStatus);
  const paymentStatusDot = getKasirPayColor(paymentStatus);
  const methodLabel = getKasirMethodLabel(order.payment_method || "", order.payment_method_label || "");
  const resolvedOrderItems = useMemo(
    () =>
      (order.items || []).map((item) => ({
        ...item,
        resource_name: order.resource_name || "Transaksi kasir",
      })),
    [order.items, order.resource_name],
  );
  const resourceNames = useMemo(
    () =>
      Array.from(
        new Set(
          resolvedOrderItems
            .map((item) => item.resource_name)
            .filter((value): value is string => Boolean(value)),
        ),
      ),
    [resolvedOrderItems],
  );
  const hasMixedResources = resourceNames.length > 1;
  const itemCount = resolvedOrderItems.reduce((sum, item) => sum + Number(item.quantity || 0), 0);
  const pendingPaymentAttempts = (order.payment_attempts || []).filter(
    (item) => item.status === "submitted" || item.status === "awaiting_verification",
  );
  const hasPendingPaymentReview = pendingPaymentAttempts.length > 0;
  const canClose = canWriteBookings && !["completed", "cancelled"].includes(status) && balanceDue <= 0;
  const canMarkPending = canWriteBookings && status === "open" && itemCount > 0;
  const canProcessPayment = canWriteBookings && !["completed", "cancelled"].includes(status) && balanceDue > 0;
  const discountAmount = Number(order.discount_amount || 0);
  const promoCode = order.promo_code || "";
  const hasReward = Boolean(order.membership_id);
  const hasPointsRedeem = Number(order.loyalty_points_used || 0) > 0;
  const customerId = order.customer_id || "";
  const canEditPromo = canWriteBookings && !["completed", "cancelled"].includes(status);
  const events = order.events || [];
  const showPromoSection = canEditPromo || Boolean(promoCode) || hasReward || hasPointsRedeem || discountAmount > 0;
  const canUseReceipt = canUseReceiptActions && isReceiptProEnabled(receiptSettings);
  const isSettled = balanceDue <= 0 && ["completed", "closed", "paid"].includes(status);
  const showReceiptCta = isSettled && canUseReceiptActions;
  // Paritas mobile bottom bar: order masih terbuka → bisa tambah item; bon
  // prabayar (lunas tapi masih terbuka) → aksi utama "Tutup bon".
  const isTerminal = ["completed", "closed", "cancelled"].includes(status);
  const canAddItems = canManageFnb && !isTerminal;
  const isPrepaidSettled = !isTerminal && balanceDue <= 0;

  useEffect(() => {
    if (!canUseReceiptActions) return;
    api
      .get("/admin/receipt-settings")
      .then((res) => setReceiptSettings(res.data || null))
      .catch(() => setReceiptSettings(null));
  }, [canUseReceiptActions]);

  // Ambil saldo poin pelanggan untuk opsi tukar poin (Fase 1b). Diam-diam no-op
  // bila program bukan tipe poin / pelanggan tak punya poin (available=false).
  useEffect(() => {
    if (!canEditPromo || !customerId) {
      setPointsInfo(null);
      return;
    }
    let active = true;
    api
      .get(`/admin/loyalty/points`, { params: { customer_id: customerId } })
      .then((res) => {
        if (active) setPointsInfo(res.data || null);
      })
      .catch(() => {
        if (active) setPointsInfo(null);
      });
    return () => {
      active = false;
    };
  }, [canEditPromo, customerId, order.id, order.loyalty_points_used, discountAmount]);

  const handleMarkPending = async () => {
    try {
      setBusy(true);
      await api.post(`/sales-orders/${order.id}/checkout`, {
        payment_method: order.payment_method || "",
        notes: order.notes || "",
      });
      await onRefresh("sales_order", order.id);
      toast.success("Transaksi dipindahkan ke status menunggu pembayaran");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Checkout transaksi gagal");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPromo = async () => {
    const code = promoInput.trim();
    if (!code) return;
    try {
      setBusy(true);
      await api.post(`/sales-orders/${order.id}/apply-promo`, { code });
      await onRefresh("sales_order", order.id);
      toast.success("Promo diterapkan");
      setPromoInput("");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Kode promo tidak valid");
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePromo = async () => {
    try {
      setBusy(true);
      await api.delete(`/sales-orders/${order.id}/promo`);
      await onRefresh("sales_order", order.id);
      toast.success("Promo dilepas");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal melepas promo");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyReward = async () => {
    try {
      setBusy(true);
      await api.post(`/sales-orders/${order.id}/apply-reward`);
      await onRefresh("sales_order", order.id);
      toast.success("Hadiah ditebus");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal menebus hadiah");
    } finally {
      setBusy(false);
    }
  };

  const handleRemoveReward = async () => {
    try {
      setBusy(true);
      await api.delete(`/sales-orders/${order.id}/reward`);
      await onRefresh("sales_order", order.id);
      toast.success("Hadiah dilepas");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal melepas hadiah");
    } finally {
      setBusy(false);
    }
  };

  const handleApplyPoints = async () => {
    const points = Math.floor(Number(pointsInput));
    if (!points || points <= 0) return;
    try {
      setBusy(true);
      await api.post(`/sales-orders/${order.id}/apply-points`, { points });
      await onRefresh("sales_order", order.id);
      toast.success("Poin ditukar jadi diskon");
      setPointsInput("");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal menukar poin");
    } finally {
      setBusy(false);
    }
  };

  const handleRemovePoints = async () => {
    try {
      setBusy(true);
      await api.delete(`/sales-orders/${order.id}/points`);
      await onRefresh("sales_order", order.id);
      toast.success("Tukar poin dilepas");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal melepas tukar poin");
    } finally {
      setBusy(false);
    }
  };

  const handleVerifyAttempt = async (attemptID: string, approve: boolean) => {
    try {
      setProcessingAttemptId(attemptID);
      await api.post(`/sales-orders/payment-attempts/${attemptID}/${approve ? "verify" : "reject"}`, {
        notes: "",
      });
      toast.success(approve ? "Pembayaran manual diverifikasi" : "Pembayaran manual ditolak");
      await onRefresh("sales_order", order.id);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memproses verifikasi");
    } finally {
      setProcessingAttemptId(null);
    }
  };

  const handleAddItems = async (cartItems: FnBCartItem[]) => {
    for (const item of cartItems) {
      await api.post(`/sales-orders/${order.id}/items`, {
        item_name: item.name,
        item_type: "fnb",
        quantity: item.quantity,
        unit_price: item.price,
      });
    }
    await onRefresh("sales_order", order.id);
    toast.success("Item ditambahkan");
  };

  const handleCloseOrder = async () => {
    try {
      setBusy(true);
      await api.post(`/sales-orders/${order.id}/close`);
      await onRefresh("sales_order", order.id);
      toast.success("Transaksi ditutup");
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal menutup transaksi");
    } finally {
      setBusy(false);
    }
  };

  const handlePrintReceipt = async () => {
    if (!canUseReceipt) {
      toast.message("Fitur nota belum aktif", {
        description: "Aktifkan entitlement nota di plan tenant ini atau ubah plan tenant.",
      });
      return;
    }
    try {
      await printReceiptBluetooth(receiptSettings, {
        id: order.id,
        customer_name: order.customer_name,
        customer_phone: order.customer_phone,
        resource_name: order.resource_name || "Transaksi kasir",
        cashier_name: adminUser?.name || "Admin",
        receipt_kind: "pos",
        grand_total: Number(order.grand_total || 0),
        paid_amount: Number(order.paid_amount || 0),
        balance_due: balanceDue,
        payment_status: order.payment_status,
        payment_method: order.payment_method,
        orders: resolvedOrderItems.map((item) => ({
          item_name: item.item_name,
          quantity: Number(item.quantity || 0),
          subtotal: Number(item.subtotal || 0),
          price_at_purchase: Number(item.unit_price || 0),
        })),
      });
      toast.success("Nota dikirim ke printer Bluetooth");
    } catch (error) {
      const err = error as Error;
      toast.error(err.message || "Gagal cetak ke printer Bluetooth");
    }
  };

  return (
    <div className="flex h-full w-full flex-col overflow-hidden bg-white font-plus-jakarta dark:bg-slate-950">
      {/* Hero gradient biru brand — paritas DetailHero mobile: chip status di
          atas, no. order besar putih, waktu sebagai subjudul. */}
      <div className="shrink-0 bg-gradient-to-br from-[#1C47C9] to-[#12224A] px-4 py-4 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <DetailChip label={orderStatusLabel} dot={orderStatusDot} />
              <DetailChip label={paymentStatusLabel} dot={paymentStatusDot} />
              <DetailChip label={methodLabel} icon={Wallet} />
              {hasMixedResources ? (
                <DetailChip label={`${resourceNames.length} resource`} />
              ) : null}
            </div>
            <h2 className="mt-3 truncate text-xl font-extrabold tracking-tight text-white">
              {order.order_number || order.resource_name || "Transaksi kasir"}
            </h2>
            <p className="mt-0.5 text-xs font-medium text-white/70">
              {order.created_at
                ? formatTenantTime(order.created_at, "Asia/Jakarta", "dd/MM/yyyy HH:mm")
                : order.customer_name || "Walk-in order"}
            </p>
          </div>

          {onClose && (
            <Button
              variant="ghost"
              size="icon"
              onClick={onClose}
              className="h-9 w-9 shrink-0 rounded-xl text-white/80 hover:bg-white/15 hover:text-white"
            >
              <X className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <div className="flex-1 space-y-4 overflow-y-auto p-4 sm:p-6">
        <div className="grid grid-cols-3 gap-3">
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total</div>
            <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
              Rp{formatIDR(grandTotal)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dibayar</div>
            <div className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
              Rp{formatIDR(paidAmount)}
            </div>
          </div>
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              {hasBalance ? "Sisa" : "Status"}
            </div>
            <div
              className={cn(
                "mt-1 text-sm font-semibold",
                hasBalance
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-emerald-600 dark:text-emerald-400",
              )}
            >
              {hasBalance ? `Rp${formatIDR(balanceDue)}` : "Lunas"}
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/[0.03]">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3 dark:border-white/5">
            <div>
              <div className="text-sm font-semibold text-slate-950 dark:text-white">Item transaksi</div>
              <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {hasMixedResources
                  ? "Setiap item menampilkan resource asalnya."
                  : `${resolvedOrderItems.length} item unik`}
              </div>
            </div>
          </div>
          <div className="space-y-2 p-4">
            {resolvedOrderItems.length > 0 ? (
              resolvedOrderItems.map((item) => (
                <div
                  key={item.id}
                  className="flex items-start justify-between gap-3 rounded-xl bg-slate-50 px-3 py-3 dark:bg-white/[0.03]"
                >
                  <div className="min-w-0">
                    {hasMixedResources ? (
                      <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500">
                        {item.resource_name}
                      </p>
                    ) : null}
                    <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                      {item.item_name}
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {item.quantity}x @ Rp{formatIDR(Number(item.unit_price || 0))}
                    </p>
                  </div>
                  <div className="text-sm font-semibold text-slate-950 dark:text-white">
                    Rp{formatIDR(Number(item.subtotal || 0))}
                  </div>
                </div>
              ))
            ) : (
              <div className="rounded-xl border border-dashed border-slate-200 px-3 py-5 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                Belum ada item di transaksi ini.
              </div>
            )}
          </div>
        </div>

        {showPromoSection ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="text-sm font-semibold text-slate-950 dark:text-white">Promo &amp; diskon</div>
            {promoCode ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-white/[0.03]">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">Promo {promoCode}</p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-300">-Rp{formatIDR(discountAmount)}</p>
                </div>
                {canEditPromo ? (
                  <Button variant="ghost" onClick={() => void handleRemovePromo()} disabled={busy} className="h-8 rounded-lg px-2 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10">
                    Lepas
                  </Button>
                ) : null}
              </div>
            ) : hasReward ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-amber-50 px-3 py-2.5 dark:bg-amber-500/10">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    Hadiah stempel {pointsInfo?.reward_label ? `· ${pointsInfo.reward_label}` : ""}
                  </p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-300">-Rp{formatIDR(discountAmount)}</p>
                </div>
                {canEditPromo ? (
                  <Button variant="ghost" onClick={() => void handleRemoveReward()} disabled={busy} className="h-8 rounded-lg px-2 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10">
                    Lepas
                  </Button>
                ) : null}
              </div>
            ) : hasPointsRedeem ? (
              <div className="mt-3 flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 dark:bg-white/[0.03]">
                <div className="min-w-0">
                  <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                    Tukar {Number(order.loyalty_points_used || 0)} poin
                  </p>
                  <p className="text-xs text-emerald-600 dark:text-emerald-300">-Rp{formatIDR(discountAmount)}</p>
                </div>
                {canEditPromo ? (
                  <Button variant="ghost" onClick={() => void handleRemovePoints()} disabled={busy} className="h-8 rounded-lg px-2 text-xs text-rose-600 hover:bg-rose-50 dark:text-rose-300 dark:hover:bg-rose-500/10">
                    Lepas
                  </Button>
                ) : null}
              </div>
            ) : canEditPromo ? (
              <div className="mt-3 space-y-3">
                <div className="flex items-center gap-2">
                  <input
                    value={promoInput}
                    onChange={(event) => setPromoInput(event.target.value)}
                    placeholder="Kode promo"
                    className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-[var(--bookinaja-500)] dark:border-white/10 dark:bg-white/5 dark:text-white"
                  />
                  <Button
                    onClick={() => void handleApplyPromo()}
                    disabled={busy || !promoInput.trim()}
                    className="h-10 rounded-lg bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
                  >
                    Terapkan
                  </Button>
                </div>
                {pointsInfo?.available ? (
                  <div className="rounded-xl border border-slate-200 bg-slate-50/60 p-3 dark:border-white/10 dark:bg-white/[0.02]">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Pelanggan punya <span className="font-semibold text-slate-700 dark:text-slate-200">{Number(pointsInfo.balance).toLocaleString("id-ID")} poin</span>
                      {" "}(Rp{formatIDR(pointsInfo.rp_per_point)}/poin)
                    </p>
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        type="number"
                        min={1}
                        max={pointsInfo.balance}
                        value={pointsInput}
                        onChange={(event) => setPointsInput(event.target.value)}
                        placeholder="Jumlah poin"
                        className="h-10 flex-1 rounded-lg border border-slate-200 bg-white px-3 text-sm outline-none transition focus:border-[var(--bookinaja-500)] dark:border-white/10 dark:bg-white/5 dark:text-white"
                      />
                      <Button
                        onClick={() => void handleApplyPoints()}
                        disabled={busy || !pointsInput || Number(pointsInput) <= 0}
                        className="h-10 rounded-lg bg-[var(--bookinaja-600)] px-4 text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
                      >
                        Tukar poin
                      </Button>
                    </div>
                  </div>
                ) : null}
                {pointsInfo?.reward_available ? (
                  <button
                    type="button"
                    onClick={() => void handleApplyReward()}
                    disabled={busy}
                    className="flex w-full items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-left transition hover:border-amber-300 disabled:opacity-60 dark:border-amber-500/20 dark:bg-amber-500/10"
                  >
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold text-slate-900 dark:text-white">
                        Tebus hadiah{pointsInfo.reward_label ? ` · ${pointsInfo.reward_label}` : ""}
                      </span>
                      <span className="block text-xs text-amber-600 dark:text-amber-300">Kartu stempel penuh — diskon Rp{formatIDR(pointsInfo.reward_value ?? 0)}</span>
                    </span>
                    <span className="shrink-0 text-sm font-bold text-amber-700 dark:text-amber-300">Tebus</span>
                  </button>
                ) : null}
              </div>
            ) : discountAmount > 0 ? (
              <div className="mt-3 text-sm text-emerald-600 dark:text-emerald-300">Diskon -Rp{formatIDR(discountAmount)}</div>
            ) : null}
          </div>
        ) : null}

        {pendingPaymentAttempts.length > 0 ? (
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-[0.12em] text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
              Perlu verifikasi
            </div>
            {pendingPaymentAttempts.map((attempt) => (
              <PendingPaymentAttemptCard
                key={attempt.id}
                attempt={attempt}
                processing={processingAttemptId === attempt.id}
                onDecision={(approve) => void handleVerifyAttempt(attempt.id, approve)}
              />
            ))}
          </div>
        ) : null}

        {isPrepaidSettled && !hasPendingPaymentReview && itemCount > 0 ? (
          <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3.5 text-sm text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Pembayaran sudah masuk, tapi bon masih terbuka untuk tambah item. Tutup bon setelah selesai.
            </span>
          </div>
        ) : null}

        {events.length > 0 ? (
          <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold text-slate-950 dark:text-white">Riwayat</div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Jejak status dan aktivitas pesanan
                </div>
              </div>
              <span className="text-xs font-medium text-slate-400">{events.length}</span>
            </div>
            <div className="mt-3 space-y-3">
              {events.map((ev) => (
                <div key={ev.id} className="flex gap-3">
                  <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[var(--bookinaja-500)]" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm text-slate-900 dark:text-white">{ev.description || ev.event_type}</p>
                    <p className="text-[11px] text-slate-400">
                      {formatTenantTime(ev.created_at, "Asia/Jakarta", "dd MMM HH:mm")}
                      {Number(ev.amount || 0) > 0 ? ` · Rp${formatIDR(Number(ev.amount))}` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

      </div>

      {/* Bottom action bar ala mobile: Tambah item + Bayar & tutup / Tutup bon. */}
      {showReceiptCta || canAddItems || canProcessPayment || canClose ? (
        <div className="shrink-0 border-t border-slate-200 bg-white px-4 py-3 dark:border-white/10 dark:bg-slate-950">
          {showReceiptCta ? (
            <Button
              variant="outline"
              onClick={() => void handlePrintReceipt()}
              disabled={!canUseReceipt}
              className="h-12 w-full rounded-xl border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] text-sm font-semibold text-[var(--bookinaja-700)] hover:bg-[var(--bookinaja-100)] dark:border-white/10 dark:bg-white/5 dark:text-white"
            >
              <Printer className="mr-2 h-4 w-4" /> Cetak nota
            </Button>
          ) : (
            <div className="flex items-center gap-2.5">
              {canMarkPending ? (
                <Button
                  variant="outline"
                  size="icon"
                  onClick={() => void handleMarkPending()}
                  disabled={busy}
                  title="Tandai pending"
                  className="h-12 w-12 shrink-0 rounded-xl border-slate-200 text-slate-500 hover:bg-slate-100 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/10"
                >
                  <Clock3 className="h-5 w-5" />
                </Button>
              ) : null}
              {canAddItems ? (
                <Button
                  variant="outline"
                  onClick={() => setAddItemsOpen(true)}
                  disabled={busy}
                  className="h-12 flex-1 rounded-xl border-[var(--bookinaja-300)] text-sm font-semibold text-[var(--bookinaja-700)] hover:bg-[var(--bookinaja-50)] dark:border-white/15 dark:text-white dark:hover:bg-white/10"
                >
                  <Plus className="mr-1.5 h-5 w-5" /> Tambah item
                </Button>
              ) : null}
              {isPrepaidSettled ? (
                canClose ? (
                  <Button
                    onClick={() => void handleCloseOrder()}
                    disabled={busy}
                    className="h-12 flex-1 rounded-xl bg-emerald-600 text-sm font-semibold text-white hover:bg-emerald-700"
                  >
                    <CheckCircle2 className="mr-1.5 h-5 w-5" />
                    {busy ? "Memproses..." : "Tutup bon"}
                  </Button>
                ) : null
              ) : canProcessPayment ? (
                <Button
                  onClick={() => setPayOpen(true)}
                  disabled={busy || hasPendingPaymentReview}
                  className="h-12 flex-1 rounded-xl bg-[var(--bookinaja-600)] text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
                >
                  <ReceiptText className="mr-1.5 h-5 w-5" /> Bayar &amp; tutup
                </Button>
              ) : null}
            </div>
          )}
        </div>
      ) : null}

      {/* Sheet pembayaran kasir (dibuka dari "Bayar & tutup") — paritas mobile. */}
      <KasirPaymentSheet
        open={payOpen}
        onOpenChange={setPayOpen}
        orderId={order.id}
        total={balanceDue}
        methods={order.payment_methods || []}
        canSettleCash={canSettleCash}
        onDone={() => onRefresh("sales_order", order.id)}
      />

      {/* Katalog tambah item ke order kasir (POST /sales-orders/:id/items). */}
      <FnBCatalogDialog
        open={addItemsOpen}
        onOpenChange={setAddItemsOpen}
        menuItems={menuItems}
        onConfirmOrder={handleAddItems}
      />
    </div>
  );
}

export function POSControlHub({
  action,
  menuItems,
  onRefresh,
  canWriteBookings,
  canConfirmBookings,
  canStartSessions,
  canCompleteSessions,
  canSettleCash,
  canManageFnb,
  canUseReceiptActions,
  onClose,
}: POSControlHubProps) {
  if (action.kind === "sales_order") {
    return (
      <DirectSaleControlHub
        order={action.data}
        menuItems={menuItems}
        onRefresh={onRefresh}
        canWriteBookings={canWriteBookings}
        canSettleCash={canSettleCash}
        canManageFnb={canManageFnb}
        canUseReceiptActions={canUseReceiptActions}
        onClose={onClose}
      />
    );
  }

  return (
    <TimedBookingControlHub
      session={action.data}
      menuItems={menuItems}
      onRefresh={onRefresh}
      canWriteBookings={canWriteBookings}
      canConfirmBookings={canConfirmBookings}
      canStartSessions={canStartSessions}
      canCompleteSessions={canCompleteSessions}
      canSettleCash={canSettleCash}
      canManageFnb={canManageFnb}
      canUseReceiptActions={canUseReceiptActions}
      onClose={onClose}
    />
  );
}

