"use client";

import { type BookingFormAnswer } from "@/components/booking/booking-questions";
import { BookingAnswersCard } from "@/components/booking/booking-answers-editor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { differenceInSeconds, format, parseISO } from "date-fns";
import { id as localeID } from "date-fns/locale";
import {
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Utensils,
  Package,
  Receipt,
  CreditCard,
  ShieldCheck,
  Layers,
  Zap,
  MoreVertical,
  Trash2,
  ExternalLink,
  ImageIcon,
  Pencil,
  Landmark,
  QrCode,
  Wallet,
  type LucideIcon,
  Link2,
  Repeat,
  MinusCircle,
  PlusCircle,
  TimerReset,
  Play,
  BadgeCheck,
  Banknote,
  History,
} from "lucide-react";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { toast } from "sonner";
import { GoogleReviewRequest } from "@/components/admin/google-review-request";
import { cn } from "@/lib/utils";
import { BookingDetailSkeleton } from "@/components/dashboard/booking-detail-skeleton";
import { hasPermission } from "@/lib/admin-access";
import { ReceiptShareButton } from "@/components/pos/receipt-share";
import type { ReceiptBooking } from "@/lib/receipt";
import { RealtimePill } from "@/components/dashboard/realtime-pill";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { tenantBookingChannel } from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  type RealtimeEvent,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";
import { BookingLiveController, type ExtendPackage } from "@/components/customer/booking-live-controller";
import { TimePickerField } from "@/components/bk/time-picker-field";
import {
  BookingItemAdder,
  ReduceItemButton,
  SwapPackageButton,
  packageRuleReason,
  type PackageRule,
} from "@/components/booking/booking-items-editor";

type BookingOption = {
  id?: string;
  /** Semua id baris asli yang tergabung (untuk kurangi 1 unit). */
  ids?: string[];
  post_session?: boolean;
  /** Unit paket awal (tak bisa dikurangi; ganti lewat "Ganti"). */
  base_quantity?: number;
  resource_item_id?: string | null;
  item_name?: string;
  item_type?: string;
  quantity?: number;
  unit_price?: number;
  price_at_booking?: number;
  totalPrice?: number;
  displayUnitPrice?: number;
};

type BookingOrder = {
  id?: string;
  ids?: string[];
  fnb_item_id?: string;
  item_name?: string;
  quantity?: number;
  price_at_purchase?: number;
  subtotal?: number;
};

type ResourceAddon = {
  id: string;
  name?: string;
  price?: number;
  unit_price?: number;
  quantity?: number;
};

type FnbCatalogItem = {
  id: string;
  name: string;
  category?: string;
  price?: number;
  unit_price?: number;
  quantity?: number;
  is_available?: boolean;
};

type BookingEvent = {
  id: string;
  actor_user_id?: string;
  actor_type?: string;
  actor_name?: string;
  actor_email?: string;
  actor_role?: string;
  event_type?: string;
  title?: string;
  description?: string;
  created_at?: string;
};

type BookingPaymentMethod = {
  code: string;
  display_name: string;
  verification_type: string;
  instructions?: string;
  metadata?: Record<string, string>;
  is_active?: boolean;
};

type BookingPaymentAttempt = {
  id: string;
  method_code: string;
  method_label: string;
  payment_scope: string;
  status: string;
  reference_code: string;
  amount?: number;
  proof_url?: string;
  payer_note?: string;
  admin_note?: string;
  submitted_at?: string;
  verified_at?: string;
};

type BookingDetail = {
  id: string;
  // Aksi sah dari server — sumber tunggal gating web + mobile.
  allowed_actions?: Record<string, boolean>;
  customer_link?: string;
  needs_refund?: boolean;
  needs_refund_reason?: string;
  status?: string;
  payment_status?: string;
  controller_features?: {
    enable_fnb?: boolean;
    enable_addons?: boolean;
  };
  deposit_override_active?: boolean;
  deposit_override_reason?: string;
  deposit_override_by?: string;
  deposit_override_at?: string;
  customer_name?: string;
  customer_phone?: string;
  tenant_name?: string;
  tenant_google_place_id?: string;
  resource_name?: string;
  start_time: string;
  end_time: string;
  unit_price?: number;
  unit_duration?: number;
  promo_code?: string;
  original_grand_total?: number;
  discount_amount?: number;
  grand_total?: number;
  deposit_amount?: number;
  paid_amount?: number;
  balance_due?: number;
  total_fnb?: number;
  access_token?: string;
  resource_addons?: ResourceAddon[];
  payment_methods?: BookingPaymentMethod[];
  payment_attempts?: BookingPaymentAttempt[];
  options?: BookingOption[];
  orders?: BookingOrder[];
  events?: BookingEvent[];
  internal_note?: string;
  form_answers?: BookingFormAnswer[];
  resource_id?: string;
  reschedule_count?: number;
  no_show_at?: string;
  hold_until?: string;
  pricing_rule_discount?: number;
  pricing_rule_snapshot?: { name?: string; delta?: number }[] | null;
};

function patchBookingDetailFromEvent(
  current: BookingDetail | null,
  event: RealtimeEvent,
) {
  const bookingID = String(event.refs?.booking_id || event.entity_id || "");
  if (!current || !bookingID || current.id !== bookingID) return current;

  return {
    ...current,
    status: String(event.summary?.status ?? current.status ?? ""),
    payment_status: String(
      event.summary?.payment_status ?? current.payment_status ?? "",
    ),
    resource_name: String(
      event.summary?.resource_name ?? current.resource_name ?? "",
    ),
    customer_name: String(
      event.summary?.customer_name ?? current.customer_name ?? "",
    ),
    start_time: String(event.summary?.start_time ?? current.start_time),
    end_time: String(event.summary?.end_time ?? current.end_time),
    grand_total:
      typeof event.summary?.grand_total === "number"
        ? Number(event.summary.grand_total)
        : current.grand_total,
    balance_due:
      typeof event.summary?.balance_due === "number"
        ? Number(event.summary.balance_due)
        : current.balance_due,
    deposit_override_active:
      typeof event.summary?.deposit_override_active === "boolean"
        ? Boolean(event.summary.deposit_override_active)
        : current.deposit_override_active,
    deposit_override_reason: String(
      event.summary?.deposit_override_reason ?? current.deposit_override_reason ?? "",
    ),
    deposit_override_by: String(
      event.summary?.deposit_override_by ?? current.deposit_override_by ?? "",
    ),
    deposit_override_at: String(
      event.summary?.deposit_override_at ?? current.deposit_override_at ?? "",
    ),
  };
}

function actorLabel(event: BookingEvent) {
  const name = String(event.actor_name || "").trim();
  const role = String(event.actor_role || "").trim();
  const actorType = String(event.actor_type || "").trim();

  if (name && role) return `${name} | ${role}`;
  if (name) return name;
  if (actorType === "admin") return "Tim admin";
  if (actorType === "customer") return "Customer";
  if (actorType === "payment") return "Payment gateway";
  if (actorType === "system") return "Sistem";
  return actorType || "Sistem";
}

function safeDate(value?: string | null) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function formatShortDate(value?: string | null) {
  const parsed = safeDate(value);
  if (!parsed) return "-";
  return format(parsed, "dd MMM yyyy", { locale: localeID });
}

function formatShortTime(value?: string | null) {
  const parsed = safeDate(value);
  if (!parsed) return "-";
  return format(parsed, "HH:mm");
}

// Parsing & saran nominal uang tunai — paritas _ManualPaySheet mobile.
function parseThousands(value: string) {
  return Number(String(value).replace(/[^\d]/g, "")) || 0;
}

function quickCashAmounts(total: number) {
  const out = new Set<number>([total]);
  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) out.add(rounded);
  }
  return Array.from(out)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

// Ikon per metode bayar — paritas _methodIcon mobile.
function paymentMethodIcon(code?: string): LucideIcon {
  const normalized = String(code || "").toLowerCase();
  if (normalized === "cash") return Wallet;
  if (normalized.includes("qris") || normalized.includes("qr")) return QrCode;
  if (normalized.includes("bank") || normalized.includes("transfer") || normalized.includes("va")) {
    return Landmark;
  }
  return CreditCard;
}

function adminSessionStatusMeta(status?: string) {
  const normalized = String(status || "").toLowerCase();
  if (normalized === "active" || normalized === "ongoing") {
    return { label: "Sedang Berjalan", className: "bg-emerald-500 text-white" };
  }
  if (normalized === "completed") {
    return { label: "Selesai", className: "bg-slate-950 text-white dark:bg-white/15" };
  }
  if (normalized === "confirmed") {
    return { label: "Siap Mulai", className: "bg-blue-600 text-white" };
  }
  if (normalized === "cancelled") {
    return { label: "Dibatalkan", className: "bg-red-500 text-white" };
  }
  if (normalized === "no_show") {
    return { label: "Tidak Hadir", className: "bg-slate-500 text-white" };
  }
  return { label: "Menunggu", className: "bg-amber-500 text-white" };
}

function adminPaymentStatusMeta(status?: string, balanceDue?: number, hasDepositOverride?: boolean) {
  const normalized = String(status || "").toLowerCase();
  const remaining = Number(balanceDue || 0);
  if (normalized === "settled" || (normalized === "paid" && remaining === 0)) {
    return { label: "Lunas", className: "bg-emerald-500 text-white" };
  }
  if (normalized === "partial_paid" || normalized === "paid") {
    return { label: "DP Masuk", className: "bg-blue-600 text-white" };
  }
  if (normalized === "awaiting_verification") {
    return { label: "Menunggu Verifikasi", className: "bg-amber-500 text-white" };
  }
  if (normalized === "expired") {
    return { label: "Kadaluarsa", className: "bg-red-500 text-white" };
  }
  if (normalized === "refunded") {
    return { label: "Dana Dikembalikan", className: "bg-slate-500 text-white" };
  }
  if (normalized === "failed" || normalized === "denied" || normalized === "cancelled") {
    return {
      label: normalized === "cancelled" ? "Pembayaran Dibatalkan" : "Gagal",
      className: "bg-red-500 text-white",
    };
  }
  if (hasDepositOverride) {
    return { label: "Tanpa DP", className: "bg-amber-500 text-white" };
  }
  return {
    label: "Menunggu Pembayaran",
    className: "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200",
  };
}

type AdminControlCardProps = {
  title: string;
  description: string;
  icon: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  tone?: "neutral" | "primary" | "success" | "dark" | "danger";
  variant?: "tile" | "row";
  eyebrow?: string;
};

/**
 * Ikon + warna event timeline, di-infer dari judul. Urutan & kata kunci SAMA
 * dengan _bookingEntry di mobile (booking_detail.dart) — jaga paritas.
 */
function timelineMeta(title: string): { icon: LucideIcon; className: string } {
  const t = title.toLowerCase();
  const has = (...k: string[]) => k.some((x) => t.includes(x));
  if (has("batal", "cancel", "tolak")) return { icon: Ban, className: "bg-rose-50 text-rose-600 dark:bg-rose-500/15" };
  if (has("diganti")) return { icon: Repeat, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("dikurangi", "dihapus")) return { icon: MinusCircle, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15" };
  if (has("ditambah", "tambahan", "add-on", "menu")) return { icon: PlusCircle, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("perpanj")) return { icon: TimerReset, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("lunas", "bayar", "pembayaran")) return { icon: Wallet, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("mulai")) return { icon: Play, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("selesai", "akhir")) return { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("konfirmasi")) return { icon: BadgeCheck, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("dp", "deposit")) return { icon: Banknote, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15" };
  return { icon: History, className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300" };
}

function AdminControlCard({
  title,
  description,
  icon: Icon,
  onClick,
  disabled,
  className,
  tone = "neutral",
  variant = "tile",
  eyebrow,
}: AdminControlCardProps) {
  const toneClass =
    tone === "primary"
      ? "border-blue-200 bg-blue-50 text-slate-950 hover:border-blue-300 hover:bg-blue-100 hover:shadow-md dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-white dark:hover:bg-blue-500/15"
      : tone === "success"
        ? "border-emerald-600 bg-emerald-600 text-white hover:border-emerald-700 hover:bg-emerald-700 hover:shadow-md dark:border-emerald-400/20"
        : tone === "dark"
          ? // Aksi utama = warna brand Bookinaja (bukan hitam).
            "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white hover:border-[var(--bookinaja-700)] hover:bg-[var(--bookinaja-700)] hover:shadow-md dark:border-[var(--bookinaja-500)]/30"
          : tone === "danger"
            ? "border-rose-200 bg-white text-rose-700 hover:border-rose-300 hover:bg-rose-50 hover:shadow-md dark:border-rose-500/25 dark:bg-[#111827] dark:text-rose-300 dark:hover:bg-rose-500/10"
            : "border-slate-200 bg-white text-slate-950 hover:border-blue-200 hover:bg-blue-50/40 hover:shadow-md dark:border-white/10 dark:bg-[#111827] dark:text-white dark:hover:bg-[#172033]";

  const iconToneClass =
    tone === "success"
      ? "bg-white/16 text-white ring-1 ring-white/15"
      : tone === "dark"
        ? "bg-white/10 text-white ring-1 ring-white/10"
        : tone === "primary"
          ? "bg-blue-600 text-white ring-1 ring-blue-500/20"
          : tone === "danger"
            ? "bg-rose-100 text-rose-600 ring-1 ring-rose-200 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/20"
            : "bg-slate-100 text-slate-700 ring-1 ring-slate-200 dark:bg-white/10 dark:text-white dark:ring-white/10";

  const descriptionClass =
    tone === "success" || tone === "dark"
      ? "text-white/78"
      : tone === "danger"
        ? "text-rose-500/80 dark:text-rose-300/70"
        : "text-slate-500 dark:text-slate-400";

  return (
    <Button
      type="button"
      variant="ghost"
      onClick={onClick}
      disabled={disabled}
      className={cn(
        "group h-auto w-full rounded-xl border px-0 py-0 text-left shadow-sm transition-colors duration-150",
        variant === "tile"
          ? "min-h-[76px] w-full flex-col items-stretch justify-start"
          : "min-h-0 items-stretch justify-start",
        "disabled:cursor-not-allowed disabled:opacity-55",
        toneClass,
        className,
      )}
    >
      <div
        className={cn(
          "flex h-full p-4",
          variant === "tile"
            ? "min-w-0 items-center gap-3"
            : "items-center gap-3",
        )}
      >
        <div
          className={cn(
            "flex items-start gap-3",
            "shrink-0",
          )}
        >
          <span
            className={cn(
              "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg",
              iconToneClass,
            )}
          >
            <Icon className="h-4.5 w-4.5" />
          </span>
        </div>
        <div className="min-w-0 flex-1 overflow-hidden">
          {eyebrow ? (
            <div
              className={cn(
                "text-[10px] font-semibold uppercase tracking-[0.16em]",
                tone === "success" || tone === "dark"
                  ? "text-white/65"
                  : "text-slate-400 dark:text-slate-500",
              )}
            >
              {eyebrow}
            </div>
          ) : null}
          <div
            className={cn(
              "break-words font-semibold leading-tight",
              variant === "tile" ? "text-sm" : "text-base",
            )}
          >
            {title}
          </div>
          <p
            className={cn(
              "mt-1 break-words text-xs leading-5",
              variant === "tile" ? "line-clamp-1" : "line-clamp-2",
              descriptionClass,
            )}
          >
            {description}
          </p>
        </div>
      </div>
    </Button>
  );
}

/**
 * Tampilan detail booking admin — SATU sumber untuk halaman
 * /admin/bookings/[id] dan sheet booking di POS (embedded), agar di HP
 * tampilannya sama.
 */
export function BookingDetailView({
  bookingId,
  embedded = false,
  onClose,
  onChanged,
}: {
  bookingId: string;
  /** Dipakai di dalam sheet POS: tombol kembali = tutup sheet. */
  embedded?: boolean;
  onClose?: () => void;
  /** Dipanggil setelah aksi yang mengubah booking (utk segarkan daftar POS). */
  onChanged?: () => void;
}) {
  const params = { id: bookingId };
  const router = useRouter();
  const onChangedRef = useRef(onChanged);
  useEffect(() => {
    onChangedRef.current = onChanged;
  }, [onChanged]);
  const backToList = () => (embedded && onClose ? onClose() : router.push("/admin/bookings"));
  const { user: adminUser } = useAdminSession();
  const [booking, setBooking] = useState<BookingDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [updating, setUpdating] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [attemptNotes, setAttemptNotes] = useState<Record<string, string>>({});
  const [processingAttemptId, setProcessingAttemptId] = useState<string | null>(null);
  const [fnbCatalog, setFnbCatalog] = useState<FnbCatalogItem[]>([]);
  const [now, setNow] = useState(() => new Date());
  const [showAllEvents, setShowAllEvents] = useState(false);
  const hasLoadedRef = useRef(false);
  const refreshTimerRef = useRef<number | null>(null);
  const lastRealtimeToastRef = useRef("");

  const fetchDetail = useCallback(async (mode: "initial" | "background" = "initial") => {
    const background = mode === "background" && hasLoadedRef.current;
    try {
      if (background) {
        setRefreshing(true);
      }
      const res = await api.get(`/bookings/${params.id}`);
      setBooking(res.data);
      // Muat ulang setelah aksi → beri tahu induk (POS) agar daftarnya ikut segar.
      if (hasLoadedRef.current) onChangedRef.current?.();
      hasLoadedRef.current = true;
    } catch {
      if (!background) {
        toast.error("Gagal memuat detail reservasi");
      }
    } finally {
      if (background) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, [params.id]);

  useEffect(() => {
    void fetchDetail("initial");
    return () => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
        refreshTimerRef.current = null;
      }
    };
  }, [fetchDetail]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  const scheduleDetailRefresh = useCallback(
    (delay = 300) => {
      if (refreshTimerRef.current !== null) {
        window.clearTimeout(refreshTimerRef.current);
      }
      refreshTimerRef.current = window.setTimeout(() => {
        refreshTimerRef.current = null;
        void fetchDetail("background");
      }, delay);
    },
    [fetchDetail],
  );

  const tenantId = adminUser?.tenant_id || "";

  const { connected: realtimeConnected, status: realtimeStatus } = useRealtime({
    enabled: Boolean(tenantId && params.id),
    channels:
      tenantId && params.id
        ? [tenantBookingChannel(tenantId, String(params.id))]
        : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setBooking((current) => patchBookingDetailFromEvent(current, event));

      const eventKey = `${event.type}:${event.entity_id || ""}:${event.occurred_at || ""}`;
      if (lastRealtimeToastRef.current !== eventKey) {
        lastRealtimeToastRef.current = eventKey;
        if (event.type === "payment.awaiting_verification") {
          toast.message("Ada pembayaran manual menunggu verifikasi");
        } else if (event.type === "payment.dp.paid") {
          toast.success("DP booking sudah diterima");
        } else if (
          event.type === "payment.settlement.paid" ||
          event.type === "payment.cash.settled"
        ) {
          toast.success("Pelunasan booking berhasil");
        } else if (event.type === "payment.manual.rejected") {
          toast.error("Pembayaran manual ditolak");
        } else if (event.type === "session.activated") {
          toast.success("Sesi berhasil dimulai");
        } else if (event.type === "session.completed") {
          toast.message("Sesi sudah selesai");
        } else if (event.type === "order.fnb.added") {
          toast.message("Pesanan Menu bertambah");
        } else if (event.type === "order.addon.added") {
          toast.message("Add-on berhasil ditambahkan");
        }
      }
      scheduleDetailRefresh(150);
    },
    onReconnect: () => {
      scheduleDetailRefresh(150);
    },
  });


  const groupedOptions = useMemo(() => {
    if (!booking?.options) return [];
    const groups = booking.options.reduce<Record<string, BookingOption>>((acc, item) => {
      // Paket awal & tambahan setelah sesi dipisah agar "Ganti"/"−" tepat sasaran.
      const key = `${String(item.item_name || "").trim().toLowerCase()}::${item.item_type || ""}::${
        item.post_session ? "p" : ""
      }::${Number(item.base_quantity || 0) > 0 ? "b" : ""}`;
      if (!acc[key]) {
        acc[key] = {
          ...item,
          ids: item.id ? [item.id] : [],
          quantity: Number(item.quantity || 0),
          totalPrice: Number(item.price_at_booking || 0),
        };
      } else {
        acc[key] = {
          ...acc[key],
          ids: [...(acc[key].ids || []), ...(item.id ? [item.id] : [])],
          post_session: acc[key].post_session || item.post_session,
          base_quantity: Number(acc[key].base_quantity || 0) + Number(item.base_quantity || 0),
          quantity: Number(acc[key].quantity || 0) + Number(item.quantity || 0),
          totalPrice: Number(acc[key].totalPrice || 0) + Number(item.price_at_booking || 0),
        };
      }
      return acc;
    }, {});

    return Object.values(groups).map((item) => ({
      ...item,
      displayUnitPrice:
        item.unit_price || Number(item.totalPrice || 0) / Math.max(item.quantity || 1, 1),
    }));
  }, [booking?.options]);

  const groupedOrders = useMemo(() => {
    if (!booking?.orders) return [];
    const groups = booking.orders.reduce<Record<string, BookingOrder>>((acc, item) => {
      const key = String(item.item_name || "").trim().toLowerCase();
      if (!acc[key]) {
        acc[key] = {
          ...item,
          ids: item.id ? [item.id] : [],
          quantity: Number(item.quantity || 0),
          subtotal: Number(item.subtotal || 0),
        };
      }
      else {
        acc[key] = {
          ...acc[key],
          ids: [...(acc[key].ids || []), ...(item.id ? [item.id] : [])],
          quantity: Number(acc[key].quantity || 0) + Number(item.quantity || 0),
          subtotal: Number(acc[key].subtotal || 0) + Number(item.subtotal || 0),
        };
      }
      return acc;
    }, {});
    return Object.values(groups);
  }, [booking?.orders]);

  const mainOptions = useMemo(
    () => groupedOptions.filter((item) => item.item_type === "main_option"),
    [groupedOptions],
  );

  const enableFnb = booking?.controller_features?.enable_fnb !== false;
  const enableAddons = booking?.controller_features?.enable_addons !== false;

  const addonOptions = useMemo(
    () => groupedOptions.filter((item) => item.item_type !== "main_option"),
    [groupedOptions],
  );
  const hasAddonSnapshot = addonOptions.length > 0;
  const hasFnbSnapshot = groupedOrders.length > 0;
  const controllerAddonItems = useMemo(
    () =>
      (booking?.resource_addons || []).map((item) => ({
        id: item.id,
        name: String(item.name || "Add-on"),
        price: Number(item.price || item.unit_price || 0),
      })),
    [booking?.resource_addons],
  );
  const visibleItemCount =
    mainOptions.length +
    ((enableAddons || hasAddonSnapshot) ? addonOptions.length : 0) +
    ((enableFnb || hasFnbSnapshot) ? groupedOrders.length : 0);

  // Batal booking: konfirmasi + alasan; bila sudah ada uang masuk admin pilih
  // dana dikembalikan (Perlu refund) atau hangus (jadi pendapatan).
  const [cancelDialogOpen, setCancelDialogOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelRefund, setCancelRefund] = useState<"full" | "forfeit">("full");
  const handleCancelBooking = async () => {
    setUpdating(true);
    try {
      const paid = Number(booking?.paid_amount || 0);
      await api.put(`/bookings/${params.id}/status`, {
        status: "cancelled",
        reason: cancelReason.trim(),
        ...(paid > 0 ? { refund: cancelRefund } : {}),
      });
      toast.success("Booking dibatalkan");
      setCancelDialogOpen(false);
      fetchDetail();
    } catch {
      toast.error("Gagal membatalkan booking");
    } finally {
      setUpdating(false);
    }
  };

  const handleUpdateStatus = async (newStatus: string) => {
    setUpdating(true);
    try {
      await api.put(`/bookings/${params.id}/status`, { status: newStatus });
      toast.success(`STATUS UPDATED: ${newStatus.toUpperCase()}`);
      fetchDetail();
    } catch {
      toast.error("Gagal memperbarui status");
    } finally {
      setUpdating(false);
    }
  };

  // Akhiri sesi lalu buka sheet pelunasan setelah data terbaru termuat.
  const [settleAfterComplete, setSettleAfterComplete] = useState(false);
  const handleCompleteAndSettle = async () => {
    setSettleAfterComplete(true);
    await handleUpdateStatus("completed");
  };

  const handleMarkRefunded = async () => {
    if (!window.confirm("Pastikan dana sudah dikembalikan ke pelanggan. Tandai refund selesai?")) return;
    setUpdating(true);
    try {
      await api.post(`/bookings/${params.id}/refunded`, {});
      toast.success("Refund ditandai selesai");
      fetchDetail();
    } catch {
      toast.error("Gagal menandai refund");
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteBooking = async () => {
    const confirmed = window.confirm(
      "Hapus booking ini permanen? Aksi ini hanya untuk koreksi data dan tidak bisa dibatalkan.",
    );
    if (!confirmed) return;

    setUpdating(true);
    try {
      await api.delete(`/bookings/${params.id}`);
      toast.success("Booking dihapus");
      onChanged?.();
      if (embedded && onClose) onClose();
      else router.replace("/admin/bookings");
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Gagal menghapus booking");
    } finally {
      setUpdating(false);
    }
  };

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);
  const pendingManualAttempts =
    (booking?.payment_attempts || []).filter(
      (item) => item.status === "submitted" || item.status === "awaiting_verification",
    );
  const [recordDepositDialogOpen, setRecordDepositDialogOpen] = useState(false);
  const [overrideDepositDialogOpen, setOverrideDepositDialogOpen] = useState(false);
  const [recordDepositNotes, setRecordDepositNotes] = useState("DP diterima langsung oleh admin.");
  const [overrideDepositReason, setOverrideDepositReason] = useState(
    "Booking dijalankan tanpa DP.",
  );
  const [rescheduleDialogOpen, setRescheduleDialogOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  // Pratinjau bukti bayar in-place (modal + zoom), paritas mobile — tak buka tab baru.
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [proofZoom, setProofZoom] = useState(false);
  const [depositCash, setDepositCash] = useState("");
  // Nominal DP yg benar-benar diterima (boleh beda dari DP booking).
  const [depositAmountInput, setDepositAmountInput] = useState("");
  const [depositAmountEditing, setDepositAmountEditing] = useState(false);
  const [settleSheetOpen, setSettleSheetOpen] = useState(false);
  const [settleMethod, setSettleMethod] = useState("");
  const [settleCash, setSettleCash] = useState("");
  const hasPendingManualVerification = pendingManualAttempts.length > 0;
  // Sisa tagihan NYATA = total − dibayar. booking.balance_due = total − max(dibayar, DP),
  // jadi booking Tanpa DP / belum bayar tampil kurang (mis. Rp250rb padahal Rp500rb).
  const realDue =
    booking?.payment_status === "settled"
      ? 0
      : Math.max(Number(booking?.grand_total || 0) - Number(booking?.paid_amount || 0), 0);
  const isPaymentSettled =
    booking?.payment_status === "settled" ||
    (booking?.payment_status === "paid" && realDue === 0);
  const status = String(booking?.status || "").toLowerCase();
  const paymentStatus = String(booking?.payment_status || "").toLowerCase();
  const hasDepositOverride = Boolean(booking?.deposit_override_active);
  const sessionStatusMeta = adminSessionStatusMeta(status);
  const paymentStatusMeta = adminPaymentStatusMeta(paymentStatus, realDue, hasDepositOverride);
  const isFinalBooking = status === "completed" || status === "cancelled";
  const internalNote = String(booking?.internal_note || "").trim();
  const pricingRuleDiscount = Number(booking?.pricing_rule_discount || 0);
  const pricingRuleNames = (Array.isArray(booking?.pricing_rule_snapshot)
    ? booking.pricing_rule_snapshot
    : [])
    .map((rule) => String(rule?.name || "").trim())
    .filter(Boolean)
    .join(" • ");
  // Riwayat pembayaran — attempt final (diverifikasi / ditolak), paritas mobile.
  const historyPaymentAttempts = (booking?.payment_attempts || []).filter((item) =>
    ["verified", "approved", "settled", "paid", "rejected", "failed"].includes(
      String(item.status || "").toLowerCase(),
    ),
  );
  // Metode pelunasan (sheet) — paritas sheet bayar mobile.
  const settleMethods = (booking?.payment_methods || []).filter(
    (item) => item.is_active !== false,
  );
  const selectedSettleDetail =
    settleMethods.find((item) => item.code === settleMethod) || null;
  const countdownData = useMemo(() => {
    if (!booking) return null;
    const start = parseISO(booking.start_time);
    const end = parseISO(booking.end_time);

    if (["active", "ongoing"].includes(status)) {
      const diff = differenceInSeconds(end, now);
      return {
        label: "Sisa waktu sesi",
        value: [
          String(Math.max(0, Math.floor(diff / 3600))).padStart(2, "0"),
          String(Math.max(0, Math.floor((diff % 3600) / 60))).padStart(2, "0"),
          String(Math.max(0, diff % 60)).padStart(2, "0"),
        ].join(":"),
        tone:
          diff < 300
            ? "border-amber-200 bg-amber-50 text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100"
            : "border-slate-950 bg-slate-950 text-white dark:border-white/10 dark:bg-[#06081a]",
      };
    }

    if (now < start && !["completed", "cancelled", "active", "ongoing"].includes(status)) {
      const diff = differenceInSeconds(start, now);
      return {
        label: "Waktu tunggu",
        value: [
          String(Math.max(0, Math.floor(diff / 3600))).padStart(2, "0"),
          String(Math.max(0, Math.floor((diff % 3600) / 60))).padStart(2, "0"),
          String(Math.max(0, diff % 60)).padStart(2, "0"),
        ].join(":"),
        tone:
          "border-blue-100 bg-blue-50 text-blue-900 dark:border-blue-500/20 dark:bg-blue-500/10 dark:text-blue-100",
      };
    }

    return null;
  }, [booking, now, status]);
  const hasPaidDp = paymentStatus === "partial_paid" || paymentStatus === "paid" || paymentStatus === "settled" || Number(booking?.deposit_amount || 0) === 0;
  // Gating dari server (allowed_actions); fallback aturan lokal bila server lama.
  const allowed = booking?.allowed_actions;
  const allow = (key: string, fallback: boolean) => allowed?.[key] ?? fallback;
  const canConfirm = allow("confirm", status === "pending" && paymentStatus !== "awaiting_verification");
  const canStart = allow("start", (status === "pending" || status === "confirmed") && (hasPaidDp || hasDepositOverride));
  const canComplete = allow("complete", status === "active");
  const canSettle = allow("settle",
    status === "completed" &&
    !isPaymentSettled &&
    !hasPendingManualVerification &&
    paymentStatus !== "awaiting_verification" &&
    realDue > 0);
  // Sesi aktif + masih ada sisa → "Akhiri & Lunasi" (pelunasan baru sah setelah selesai).
  const canCompleteAndSettle = allow("complete_and_settle",
    status === "active" &&
    !isPaymentSettled &&
    !hasPendingManualVerification &&
    paymentStatus !== "awaiting_verification" &&
    realDue > 0);
  const canConfirmBooking = hasPermission(adminUser, "bookings.confirm");
  const canStartSession = hasPermission(adminUser, "sessions.start");
  const canCompleteSession = hasPermission(adminUser, "sessions.complete");
  const canCancelBooking = hasPermission(adminUser, "bookings.cancel");
  const canDeleteBooking = hasPermission(adminUser, "bookings.delete");
  const canCancel = allow("cancel", status === "pending" || status === "confirmed") && canCancelBooking;
  const canUpdateBooking = hasPermission(adminUser, "bookings.update");
  const canReschedule = allow("reschedule", status === "pending" || status === "confirmed") && canUpdateBooking;
  const canEditNote = canUpdateBooking;
  // No-show hanya CONFIRMED yang jam mulainya lewat (sesi aktif = sudah datang).
  const canMarkNoShow =
    allow("no_show",
      status === "confirmed" &&
      Boolean(booking?.start_time) &&
      parseISO(booking?.start_time || "") < now) &&
    canCancelBooking;
  const canSettleCash = hasPermission(adminUser, "pos.cash.settle");
  const canExtendSession = hasPermission(adminUser, "sessions.extend");
  const canManageLiveOrders = hasPermission(adminUser, "pos.order.add");
  const needDeposit =
    (status === "pending" || status === "confirmed") &&
    Number(booking?.deposit_amount || 0) > 0 &&
    !hasPaidDp &&
    !hasPendingManualVerification &&
    !hasDepositOverride;
  const canRecordDeposit = canSettleCash && allow("record_deposit", needDeposit);
  const canOverrideDeposit = canStartSession && allow("override_deposit", needDeposit);
  const hasPromo =
    Number(booking?.discount_amount || 0) > 0 &&
    String(booking?.promo_code || "").trim() !== "";
  const hasAdminControls =
    canConfirm ||
    canRecordDeposit ||
    canOverrideDeposit ||
    status === "active" ||
    status === "pending" ||
    status === "confirmed" ||
    canComplete ||
    canSettle ||
    canCancel ||
    canDeleteBooking ||
    canReschedule ||
    canEditNote ||
    canMarkNoShow;
  const showLiveController = status === "active" && Boolean(booking?.id);
  const canAddFnb = showLiveController && enableFnb && canManageLiveOrders;
  const canAddAddon = showLiveController && enableAddons && canManageLiveOrders;
  // Rincian bisa ditambah/dikurangi selama belum lunas (sesi berjalan/selesai).
  const canEditItems = allow("edit_items", false) && canManageLiveOrders;
  const mainUnitCount = mainOptions.reduce((n, o) => n + Number(o.quantity || 0), 0);
  const lastId = (ids?: string[]) => (ids && ids.length ? ids[ids.length - 1] : undefined);
  const extendRules: PackageRule[] =
    (booking as { resource_extend_options?: PackageRule[] } | null)?.resource_extend_options || [];
  const bookingTz = (booking as { timezone?: string } | null)?.timezone;

  useEffect(() => {
    if (!(showLiveController || canEditItems) || !enableFnb || !canManageLiveOrders) {
      setFnbCatalog([]);
      return;
    }
    let cancelled = false;
    api
      .get("/fnb")
      .then((res) => {
        if (cancelled) return;
        const items = Array.isArray(res.data) ? res.data : [];
        setFnbCatalog(items.filter((item) => item?.is_available !== false));
      })
      .catch(() => {
        if (cancelled) return;
        setFnbCatalog([]);
      });
    return () => {
      cancelled = true;
    };
  }, [showLiveController, canEditItems, enableFnb, canManageLiveOrders]);

  const handleExtendSession = useCallback(
    async (count: number, itemId?: string) => {
      await api.post(`/bookings/${params.id}/extend`, {
        additional_duration: count,
        ...(itemId ? { resource_item_id: itemId } : {}),
      });
      toast.success("Sesi diperpanjang");
      await fetchDetail("background");
    },
    [fetchDetail, params.id],
  );

  const handleAddFnb = useCallback(
    async (cartItems: FnbCatalogItem[]) => {
      for (const item of cartItems) {
        await api.post(`/bookings/pos/order/${params.id}`, {
          fnb_item_id: item.id,
          quantity: item.quantity,
        });
      }
      toast.success("Pesanan Menu ditambahkan");
      await fetchDetail("background");
    },
    [fetchDetail, params.id],
  );

  const handleAddons = useCallback(
    async (cartItems: ResourceAddon[]) => {
      for (const item of cartItems) {
        for (let i = 0; i < Number(item.quantity || 0); i += 1) {
          await api.post(`/bookings/${params.id}/addons`, {
            item_id: item.id,
          });
        }
      }
      toast.success("Add-on ditambahkan");
      await fetchDetail("background");
    },
    [fetchDetail, params.id],
  );

  type AdminActionItem = {
    key: string;
    title: string;
    description: string;
    icon: LucideIcon;
    onClick?: () => void;
    disabled?: boolean;
    tone?: "neutral" | "primary" | "success" | "dark" | "danger";
    menuItems?: Array<{
      key: string;
      label: string;
      icon: LucideIcon;
      onClick: () => void;
      disabled?: boolean;
      className?: string;
    }>;
  };

  const adminActions: AdminActionItem[] = [];

  if (canConfirm) {
    adminActions.push({
      key: "confirm",
      // DP masih ditunggu → kunci slot dari auto-batal, DP tetap ditagih.
      title: needDeposit ? "Kunci slot (DP menyusul)" : "Konfirmasi booking",
      description: needDeposit
        ? "Slot aman dari auto-batal; DP tetap ditagih sebelum sesi dimulai."
        : "Masukkan ke operasional.",
      icon: ShieldCheck,
      onClick: () => handleUpdateStatus("confirmed"),
      disabled: updating || !canConfirmBooking,
      tone: needDeposit ? "neutral" : "primary",
    });
  }
  if (canRecordDeposit) {
    adminActions.push({
      key: "deposit",
      title: "Catat DP masuk",
      description: "DP diterima offline.",
      icon: Receipt,
      onClick: () => setRecordDepositDialogOpen(true),
      disabled: updating || !canSettleCash,
      tone: "primary",
    });
  }
  if (canOverrideDeposit) {
    adminActions.push({
      key: "override",
      title: "Jalankan tanpa DP",
      description: "Mulai tanpa DP.",
      icon: Clock,
      onClick: () => setOverrideDepositDialogOpen(true),
      disabled: updating || !canStartSession,
      tone: "neutral",
    });
  }
  if ((status === "pending" || status === "confirmed") && canStartSession) {
    adminActions.push({
      key: "start",
      title: "Mulai sesi",
      description: canStart ? "Aktifkan sesi sekarang." : "Perlu DP atau override.",
      icon: Zap,
      onClick: () => handleUpdateStatus("active"),
      disabled: updating || !canStart || !canStartSession,
      tone: "success",
    });
  }
  if (canComplete && !showLiveController) {
    adminActions.push({
      key: "complete",
      title: "Akhiri sesi",
      description: "Tutup dan hitung billing.",
      icon: CheckCircle2,
      onClick: () => handleUpdateStatus("completed"),
      disabled: updating || !canCompleteSession,
      tone: "dark",
    });
  }
  if (canSettle && booking?.id) {
    adminActions.push({
      key: "settle",
      title: "Pelunasan",
      description: "Selesaikan tagihan.",
      icon: CreditCard,
      onClick: () => openSettleSheet(),
      disabled: updating || !canSettleCash,
      tone: "dark",
    });
  }
  // Aksi koreksi — ditampilkan langsung (paritas mobile), bukan dibungkus menu.
  // Catatan internal tak jadi aksi (sudah ada kartu "Catatan internal" sendiri).
  // Hapus permanen dipindah ke menu titik-3 header (khusus booking final).
  if (canReschedule) {
    adminActions.push({
      key: "reschedule",
      title: "Jadwalkan ulang",
      description: "Pindahkan jam atau tanggal booking.",
      icon: Calendar,
      onClick: () => openRescheduleDialog(),
      disabled: updating,
    });
  }
  if (canMarkNoShow) {
    adminActions.push({
      key: "no-show",
      title: "Tandai tidak hadir",
      description: "Customer tidak datang di jadwal.",
      icon: Clock,
      onClick: () => handleMarkNoShow(),
      disabled: updating,
      tone: "danger",
    });
  }
  if (canCancel) {
    adminActions.push({
      key: "cancel",
      title: "Batalkan booking",
      description: "Lepas slot & batalkan reservasi.",
      icon: Ban,
      onClick: () => {
        setCancelReason("");
        setCancelRefund("full");
        setCancelDialogOpen(true);
      },
      disabled: updating,
      tone: "danger",
    });
  }

  const primaryActionKey = showLiveController
    ? null
    : canSettle
      ? "settle"
      : canComplete
        ? "complete"
        : canRecordDeposit
          ? "deposit"
          : canConfirm
            ? "confirm"
            : canStart
              ? "start"
              : canOverrideDeposit
                ? "override"
                : null;

  const primaryAction = primaryActionKey
    ? adminActions.find((action) => action.key === primaryActionKey) || null
    : null;
  const secondaryActions = adminActions.filter(
    (action) => action.key !== primaryAction?.key,
  );

  const allEvents = booking?.events || [];
  const EVENTS_PREVIEW = 6;
  const hiddenEventCount = Math.max(allEvents.length - EVENTS_PREVIEW, 0);
  const visibleEvents = showAllEvents ? allEvents : allEvents.slice(-EVENTS_PREVIEW);

  const timelineSection = (
    <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/15 dark:bg-[#0f0f17]">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-400 dark:text-slate-500">
            Jejak aktivitas
          </p>
          <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
            Timeline
          </h2>
        </div>
        <Badge variant="outline" className="w-fit rounded-full">
          {booking?.events?.length || 0} event
        </Badge>
      </div>
      {(booking?.events || []).length === 0 ? (
        <div className="mt-4 rounded-xl border border-dashed border-slate-200 p-4 text-sm text-slate-500 dark:border-white/10">
          Timeline belum tersedia untuk booking lama.
        </div>
      ) : (
        <>
          {!showAllEvents && hiddenEventCount > 0 ? (
            <button
              type="button"
              onClick={() => setShowAllEvents(true)}
              className="mt-4 text-xs font-semibold text-[var(--bookinaja-600)] hover:underline"
            >
              Lihat {hiddenEventCount} kejadian sebelumnya
            </button>
          ) : null}
          {/* Timeline vertikal: titik + garis, urut kronologis (terbaru di bawah). */}
          <ol className="mt-4">
            {visibleEvents.map((event, idx) => {
              const last = idx === visibleEvents.length - 1;
              return (
                <li key={event.id} className="relative flex gap-3 pb-4 last:pb-0">
                  {!last ? (
                    <span className="absolute left-4 top-8 h-full w-px bg-slate-200 dark:bg-white/10" aria-hidden />
                  ) : null}
                  {(() => {
                    const meta = timelineMeta(event.title || event.event_type || "");
                    const Icon = meta.icon;
                    return (
                      <span
                        className={cn(
                          "relative z-[1] flex h-8 w-8 shrink-0 items-center justify-center rounded-full ring-4 ring-white dark:ring-[#0f0f17]",
                          meta.className,
                        )}
                        aria-hidden
                      >
                        <Icon className="h-4 w-4" />
                      </span>
                    );
                  })()}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                      <p className="text-sm font-semibold text-slate-950 dark:text-white">
                        {event.title || event.event_type}
                      </p>
                      <p className="text-[11px] text-slate-400">
                        {event.created_at
                          ? format(new Date(event.created_at), "dd MMM yyyy, HH:mm", { locale: localeID })
                          : "-"}
                      </p>
                    </div>
                    {event.description ? (
                      <p className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-slate-300">{event.description}</p>
                    ) : null}
                    <p className="mt-0.5 text-[11px] text-slate-400">{actorLabel(event)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        </>
      )}
    </Card>
  );

  const pendingTransactionsSection = pendingManualAttempts.length > 0 ? (
    <Card className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 shadow-sm dark:border-amber-500/20 dark:bg-amber-950/20 xl:p-5">
      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-amber-700 dark:text-amber-200">
            Pending Verifikasi
          </p>
          <p className="mt-1 text-sm text-amber-800 dark:text-amber-100">
            {pendingManualAttempts.length} transaksi butuh keputusan admin.
          </p>
        </div>
        <Badge className="border-none bg-amber-500 text-white">
          {pendingManualAttempts.length}
        </Badge>
      </div>

      <div className="mt-4 space-y-3">
        {pendingManualAttempts.map((attempt) => (
          <div
            key={attempt.id}
            className="rounded-lg border border-amber-200 bg-white p-3 dark:border-amber-500/20 dark:bg-[#0f0f17]"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-sm font-semibold text-slate-950 dark:text-white">
                    {attempt.method_label}
                  </p>
                  <Badge
                    className={cn(
                      "border-none",
                      attempt.payment_scope === "settlement"
                        ? "bg-blue-600 text-white"
                        : "bg-slate-950 text-white",
                    )}
                  >
                    {attempt.payment_scope === "settlement" ? "Pelunasan" : "DP"}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Rp {formatIDR(Number(attempt.amount || 0))} ·{" "}
                  {attempt.submitted_at
                    ? format(new Date(attempt.submitted_at), "dd MMM, HH:mm", {
                        locale: localeID,
                      })
                    : "-"}
                </p>
              </div>
              <Badge className="border-none bg-amber-500 text-white">
                Review
              </Badge>
            </div>

            {attempt.proof_url ? (
              <button
                type="button"
                onClick={() => {
                  setProofZoom(false);
                  setProofPreview(attempt.proof_url!);
                }}
                className="group mt-3 block w-full overflow-hidden rounded-xl border border-slate-200 bg-slate-50 text-left dark:border-white/10 dark:bg-white/5"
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
            ) : (
              <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs text-slate-500 dark:border-white/10 dark:bg-white/5">
                <ImageIcon className="h-3.5 w-3.5" />
                Tanpa bukti bayar
              </div>
            )}

            {attempt.payer_note ? (
              <div className="mt-3 rounded-xl bg-slate-50 px-3 py-2 text-xs text-slate-600 dark:bg-white/5 dark:text-slate-300">
                {attempt.payer_note}
              </div>
            ) : null}

            {String(attempt.method_code || "").toLowerCase() === "bookinaja_qris_static" ? (
              <div className="mt-3 rounded-xl border border-[var(--bookinaja-200)] bg-[var(--bookinaja-50)] px-3 py-2.5 text-xs leading-5 text-[var(--bookinaja-700)] dark:border-[rgba(74,141,255,0.28)] dark:bg-[rgba(74,141,255,0.1)] dark:text-[var(--bookinaja-200)]">
                Diverifikasi oleh tim Bookinaja — verifikasi manual tidak tersedia.
              </div>
            ) : (
              <div className="mt-3 flex gap-2">
                <Button
                  onClick={() => handleVerifyManualAttempt(attempt.id, true)}
                  disabled={processingAttemptId === attempt.id}
                  className="h-9 flex-1 rounded-xl bg-emerald-600 text-white hover:bg-emerald-700"
                >
                  {processingAttemptId === attempt.id ? "Memproses..." : "Verifikasi"}
                </Button>
                <Button
                  onClick={() => handleVerifyManualAttempt(attempt.id, false)}
                  disabled={processingAttemptId === attempt.id}
                  variant="outline"
                  className="h-9 flex-1 rounded-xl border-red-200 text-red-600 hover:bg-red-50"
                >
                  Tolak
                </Button>
              </div>
            )}
          </div>
        ))}
      </div>
    </Card>
  ) : null;

  const handleVerifyManualAttempt = async (attemptID: string, approve: boolean) => {
    try {
      setProcessingAttemptId(attemptID);
      await api.post(`/bookings/payment-attempts/${attemptID}/${approve ? "verify" : "reject"}`, {
        notes: String(attemptNotes[attemptID] || "").trim(),
      });
      toast.success(approve ? "Pembayaran manual diverifikasi" : "Pembayaran manual ditolak");
      setAttemptNotes((current) => ({ ...current, [attemptID]: "" }));
      fetchDetail();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memproses verifikasi");
    } finally {
      setProcessingAttemptId(null);
    }
  };

  // Prefill nominal DP asli setiap dialog dibuka (dialog dibuka lewat state,
  // bukan onOpenChange) — override hanya lewat ikon pensil.
  useEffect(() => {
    if (!recordDepositDialogOpen) return;
    setDepositAmountInput(formatIDR(Number(booking?.deposit_amount || 0)));
    setDepositAmountEditing(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recordDepositDialogOpen]);

  const handleRecordDeposit = async () => {
    setUpdating(true);
    try {
      const dpDefault = Number(booking?.deposit_amount || 0);
      const dpAmount = parseThousands(depositAmountInput) || dpDefault;
      if (dpAmount <= 0) {
        toast.error("Nominal DP wajib diisi");
        return;
      }
      if (Number(booking?.grand_total || 0) > 0 && dpAmount > Number(booking?.grand_total || 0)) {
        toast.error("Nominal DP melebihi total booking");
        return;
      }
      await api.post(`/bookings/${params.id}/record-deposit`, {
        notes: String(recordDepositNotes || "").trim(),
        ...(dpAmount !== dpDefault ? { amount: dpAmount } : {}),
      });
      toast.success("DP berhasil dicatat");
      setRecordDepositDialogOpen(false);
      fetchDetail();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal mencatat DP");
    } finally {
      setUpdating(false);
    }
  };

  useEffect(() => {
    if (!settleAfterComplete || status !== "completed") return;
    setSettleAfterComplete(false);
    if (canSettle && canSettleCash) openSettleSheet();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settleAfterComplete, status, canSettle, canSettleCash]);

  const openSettleSheet = () => {
    setSettleMethod(
      (settleMethods.find((item) => item.code === "cash") || settleMethods[0])?.code || "",
    );
    setSettleCash("");
    setSettleSheetOpen(true);
  };

  // Pelunasan via sheet — paritas sheet bayar mobile. Cash → settle-cash;
  // manual (transfer/QRIS) → manual-payment (scope settlement) lalu verifikasi
  // di section "Perlu verifikasi"; gateway (auto) → halaman /payment (Snap).
  const handleSettlePayment = async () => {
    if (!booking || !selectedSettleDetail) return;
    if (selectedSettleDetail.verification_type === "auto") {
      router.push(`/admin/bookings/${booking.id}/payment`);
      return;
    }
    setUpdating(true);
    try {
      if (selectedSettleDetail.code === "cash") {
        await api.post(`/bookings/${booking.id}/settle-cash`);
        toast.success("Pelunasan cash berhasil");
      } else {
        const res = await api.post(`/bookings/${booking.id}/manual-payment`, {
          booking_id: booking.id,
          scope: "settlement",
          method: selectedSettleDetail.code,
        });
        toast.success(`Transaksi manual dibuat (${res.data?.reference || ""})`);
      }
      setSettleSheetOpen(false);
      setSettleCash("");
      fetchDetail();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memproses pelunasan");
    } finally {
      setUpdating(false);
    }
  };

  const handleOverrideDeposit = async () => {
    setUpdating(true);
    try {
      await api.post(`/bookings/${params.id}/override-deposit`, {
        reason: String(overrideDepositReason || "").trim(),
      });
      toast.success("Override DP aktif");
      setOverrideDepositDialogOpen(false);
      fetchDetail();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal mengaktifkan override DP");
    } finally {
      setUpdating(false);
    }
  };

  const handleReschedule = async () => {
    if (!booking || !rescheduleDate || !rescheduleTime) return;
    const newStart = new Date(`${rescheduleDate}T${rescheduleTime}:00`);
    if (Number.isNaN(newStart.getTime())) {
      toast.error("Tanggal/jam tidak valid");
      return;
    }
    const durationMs = parseISO(booking.end_time).getTime() - parseISO(booking.start_time).getTime();
    const newEnd = new Date(newStart.getTime() + Math.max(durationMs, 0));

    setUpdating(true);
    try {
      await api.put(`/bookings/${params.id}/reschedule`, {
        start_time: newStart.toISOString(),
        end_time: newEnd.toISOString(),
        reason: String(rescheduleReason || "").trim(),
      });
      toast.success("Jadwal berhasil dipindah");
      setRescheduleDialogOpen(false);
      fetchDetail();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memindah jadwal");
    } finally {
      setUpdating(false);
    }
  };

  const handleUpdateNote = async () => {
    setUpdating(true);
    try {
      await api.put(`/bookings/${params.id}/note`, { note: String(noteText || "").trim() });
      toast.success("Catatan tersimpan");
      setNoteDialogOpen(false);
      fetchDetail();
    } catch {
      toast.error("Gagal menyimpan catatan");
    } finally {
      setUpdating(false);
    }
  };

  const handleMarkNoShow = () => {
    const confirmed = window.confirm(
      "Tandai booking ini sebagai tidak hadir (no-show)? Pembayaran yang sudah masuk tidak berubah.",
    );
    if (!confirmed) return;
    void handleUpdateStatus("no_show");
  };

  const openRescheduleDialog = () => {
    if (booking?.start_time) {
      const start = parseISO(booking.start_time);
      setRescheduleDate(format(start, "yyyy-MM-dd"));
      setRescheduleTime(format(start, "HH:mm"));
    }
    setRescheduleReason("");
    setRescheduleDialogOpen(true);
  };

  const openNoteDialog = () => {
    setNoteText(String(booking?.internal_note || ""));
    setNoteDialogOpen(true);
  };

  if (loading) return <BookingDetailSkeleton />;

  if (!booking)
    return (
      <div className="h-[80vh] flex flex-col items-center justify-center gap-4">
        <h1 className="text-xl font-black italic uppercase text-slate-400">
          Booking tidak ditemukan
        </h1>
        <Button
          onClick={backToList}
          className="rounded-xl h-12 px-6"
        >
          Kembali ke daftar
        </Button>
      </div>
    );

  // Data nota untuk dibagikan via WhatsApp (teks/gambar, pilih kontak sendiri).
  const receiptData: ReceiptBooking = {
    id: booking.id,
    receipt_kind: "booking",
    customer_name: booking.customer_name,
    resource_name: booking.resource_name,
    start_time: booking.start_time,
    end_time: booking.end_time,
    grand_total: booking.grand_total,
    paid_amount: booking.paid_amount,
    balance_due: realDue,
    payment_status: booking.payment_status,
    options: booking.options,
    orders: booking.orders,
    // Aturan harga (happy hour/BOGO) & potongan promo → baris penyesuaian di nota,
    // subtotal = total − aturan + potongan (sama dengan Rincian di detail).
    ...(Number(booking.discount_amount || 0) > 0 || pricingRuleDiscount !== 0
      ? {
          items_subtotal:
            Number(booking.grand_total || 0) +
            Number(booking.discount_amount || 0) -
            pricingRuleDiscount,
          rule_adjust: pricingRuleDiscount,
          rule_label: pricingRuleNames || "Aturan harga",
          discount_amount: Number(booking.discount_amount || 0),
          discount_label: booking.promo_code ? `Promo ${booking.promo_code}` : "Diskon",
        }
      : {}),
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-3 px-3 pb-24 pt-3 font-plus-jakarta md:px-4 animate-in fade-in duration-500">
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-3">
          <Button
            variant="ghost"
            onClick={backToList}
            className="h-auto justify-start px-0 text-[10px] font-black uppercase tracking-[0.24em] text-slate-400"
          >
            <ArrowLeft className="mr-2 h-3.5 w-3.5" />
            {embedded ? "Tutup" : "Kembali ke daftar"}
          </Button>
          <div className="flex items-center gap-2">
            <RealtimePill connected={realtimeConnected} status={realtimeStatus} />
            {booking.customer_link ? (
              <Button
                variant="outline"
                size="sm"
                className="h-8 rounded-full px-3 text-xs"
                title="Link login otomatis ke detail booking ini — kirim manual ke pelanggan"
                onClick={async () => {
                  const link = booking.customer_link || "";
                  try {
                    await navigator.clipboard.writeText(link);
                    toast.success("Link pelanggan disalin", { description: "Tempel di chat WhatsApp ke pelanggan." });
                  } catch {
                    window.prompt("Salin link ini:", link);
                  }
                }}
              >
                <Link2 className="mr-1.5 h-3.5 w-3.5" />
                Salin link
              </Button>
            ) : null}
            <ReceiptShareButton
              booking={receiptData}
              subject="Nota booking"
              filenameBase={`nota-${booking.id.slice(0, 8)}`}
              label="Kirim via WA"
              className="h-8 rounded-full px-3 text-xs"
            />
            {canDeleteBooking ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="ghost"
                    className="h-8 w-8 rounded-full p-0 text-slate-400 hover:text-slate-700 dark:hover:text-white"
                  >
                    <MoreVertical className="h-4 w-4" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-52 rounded-2xl p-2 dark:bg-[#0f0f17]">
                  <DropdownMenuItem
                    onClick={handleDeleteBooking}
                    disabled={updating}
                    className="rounded-xl text-rose-600 focus:text-rose-600"
                  >
                    <Trash2 className="mr-2 h-4 w-4" /> Hapus permanen
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}
          </div>
        </div>

        {/* Hero gradient biru brand — paritas DetailHero mobile: chip status,
            nama pelanggan, unit·telp, tile Tanggal/Jam, footer countdown. */}
        <div className="rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-4 shadow-[0_10px_24px_-12px_rgba(13,21,38,0.6)]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge className={cn("border-none", sessionStatusMeta.className)}>
              Sesi: {sessionStatusMeta.label}
            </Badge>
            <Badge className={cn("border-none", paymentStatusMeta.className)}>
              Bayar: {paymentStatusMeta.label}
            </Badge>
            {hasDepositOverride ? (
              <Badge className="border-none bg-amber-500 text-white">Tanpa DP</Badge>
            ) : null}
            {refreshing ? (
              <Badge className="border-none bg-white/20 text-white">Refresh</Badge>
            ) : null}
          </div>
          <h1 className="mt-3 truncate text-xl font-extrabold tracking-tight text-white">
            {booking.customer_name || "Customer"}
          </h1>
          <p className="mt-0.5 truncate text-xs font-medium text-white/70">
            {booking.resource_name || "Unit"}
            {booking.customer_phone ? ` · ${booking.customer_phone}` : ""}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-white/10 px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/60">
                Tanggal
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-white">
                <Calendar className="h-3.5 w-3.5" />
                {formatShortDate(booking.start_time)}
              </div>
            </div>
            <div className="rounded-xl bg-white/10 px-3 py-2">
              <div className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/60">
                Jam
              </div>
              <div className="mt-0.5 flex items-center gap-1.5 text-sm font-semibold text-white">
                <Clock className="h-3.5 w-3.5" />
                {formatShortTime(booking.start_time)} - {formatShortTime(booking.end_time)}
              </div>
            </div>
          </div>
          {countdownData ? (
            <div className="mt-2 flex items-center justify-between gap-3 rounded-xl bg-white/15 px-3 py-2">
              <span className="text-[10px] font-semibold uppercase tracking-[0.12em] text-white/70">
                {countdownData.label}
              </span>
              <span className="font-mono text-sm font-bold text-white">
                {countdownData.value}
              </span>
            </div>
          ) : null}
        </div>

        {/* Status final (selesai / dibatalkan) */}
        {isFinalBooking ? (
          <div
            className={cn(
              "rounded-2xl border px-4 py-3 text-sm",
              status === "completed"
                ? "border-slate-200 bg-slate-50 text-slate-800 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-100"
                : "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-500/20 dark:bg-rose-950/20 dark:text-rose-100",
            )}
          >
            <div className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="h-4 w-4" />
              {status === "completed" ? "Booking selesai" : "Booking dibatalkan"}
            </div>
            {/* Sisa = total - dibayar (balance_due DB = total - DP, bukan utang riil). */}
            {status === "completed" &&
            Math.max(Number(booking.grand_total || 0) - Number(booking.paid_amount || 0), 0) > 0 ? (
              <p className="mt-1 text-xs">
                Masih ada sisa tagihan Rp
                {formatIDR(Math.max(Number(booking.grand_total || 0) - Number(booking.paid_amount || 0), 0))} — lunasi
                di bawah.
              </p>
            ) : null}
            {status === "completed" ? (
              <GoogleReviewRequest
                placeId={booking.tenant_google_place_id}
                customerName={booking.customer_name}
                customerPhone={booking.customer_phone}
                tenantName={booking.tenant_name}
              />
            ) : null}
          </div>
        ) : null}

        {/* Override DP banner */}
        {hasDepositOverride ? (
          <div className="rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-950/20 dark:text-amber-100">
            <p className="font-semibold">Sesi boleh dimulai tanpa DP.</p>
            <p className="mt-1 text-xs leading-5 text-amber-800/90 dark:text-amber-100/80">
              {booking?.deposit_override_reason || "Override aktif sampai DP benar-benar dicatat."}
              {booking?.deposit_override_by ? ` Disetujui oleh ${booking.deposit_override_by}.` : ""}
            </p>
          </div>
        ) : null}

        {(pendingTransactionsSection || hasAdminControls) && (
          <div className="space-y-3">
          {pendingTransactionsSection}

          {hasAdminControls && (
            <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17] xl:flex-1 xl:p-5">
              <div className="mb-4 flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                    Kontrol Admin
                  </p>
                  <p className="mt-2 text-sm text-slate-500 dark:text-slate-400">
                    {showLiveController ? "Sesi aktif." : "Aksi utama sesuai status."}
                  </p>
                </div>
                <Badge
                  className={cn(
                    "w-fit rounded-full border-none px-3 py-1.5 text-sm font-semibold shadow-sm",
                    sessionStatusMeta.className,
                  )}
                >
                  {sessionStatusMeta.label}
                </Badge>
              </div>

              {showLiveController ? (
                <div className="mb-4">
                  {countdownData ? (
                    <div
                      className={cn(
                        "mb-3 rounded-xl border px-4 py-4",
                        countdownData.tone,
                      )}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] opacity-75">
                            {countdownData.label}
                          </p>
                          <p className="mt-2 text-3xl font-semibold tracking-tight">
                            {countdownData.value}
                          </p>
                        </div>
                        <Badge
                          className={cn(
                            "border-none",
                            ["active", "ongoing"].includes(status)
                              ? "bg-emerald-500 text-white"
                              : "bg-blue-600 text-white",
                          )}
                        >
                          {["active", "ongoing"].includes(status) ? "Sesi berjalan" : "Belum mulai"}
                        </Badge>
                      </div>
                    </div>
                  ) : null}
                  <BookingLiveController
                    active
                    booking={{
                      unit_duration: booking.unit_duration,
                      unit_price: booking.unit_price,
                      end_time: booking.end_time,
                      timezone: (booking as { timezone?: string }).timezone,
                    }}
                    menuItems={enableFnb ? fnbCatalog : []}
                    addonItems={enableAddons ? controllerAddonItems : []}
                    enableFnb={enableFnb}
                    enableAddons={enableAddons}
                    canExtend={canExtendSession}
                    canOrderFnb={canAddFnb}
                    canOrderAddon={canAddAddon}
                    canComplete={canCompleteSession}
                    onExtend={handleExtendSession}
                    extendPackages={
                      (booking as { resource_extend_options?: ExtendPackage[] }).resource_extend_options || []
                    }
                    currentPackageId={
                      (booking as { current_extend_item_id?: string | null }).current_extend_item_id ?? null
                    }
                    onOrderFnb={handleAddFnb}
                    onOrderAddon={handleAddons}
                    completeLabel={canCompleteAndSettle && canSettleCash ? "Akhiri & Lunasi" : "Akhiri sesi"}
                    onComplete={() =>
                      canCompleteAndSettle && canSettleCash
                        ? handleCompleteAndSettle()
                        : handleUpdateStatus("completed")
                    }
                  />
                </div>
              ) : null}

              {booking?.needs_refund ? (
                <div className="mb-4 rounded-xl border border-rose-200 bg-rose-50 p-3 dark:border-rose-500/30 dark:bg-rose-500/10">
                  <div className="text-sm font-bold text-rose-700 dark:text-rose-300">
                    Perlu refund · Rp{formatIDR(Number(booking.paid_amount || 0))}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                    {booking.needs_refund_reason
                      ? `${booking.needs_refund_reason} Kembalikan dana ke pelanggan secara manual.`
                      : "Pelanggan sudah membayar tapi booking tidak berlaku. Kembalikan dana ke pelanggan secara manual."}
                  </p>
                  {canSettleCash ? (
                    <Button
                      size="sm"
                      variant="outline"
                      className="mt-2 rounded-lg border-rose-300 text-rose-700 hover:bg-rose-100 dark:border-rose-500/40 dark:text-rose-300"
                      disabled={updating}
                      onClick={handleMarkRefunded}
                    >
                      Tandai sudah direfund
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {primaryAction ? (
                <div className="mb-4">
                  {primaryAction.menuItems ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <AdminControlCard
                          title={primaryAction.title}
                          description={primaryAction.description}
                          icon={primaryAction.icon}
                          disabled={primaryAction.disabled}
                          tone={primaryAction.tone}
                          variant="row"
                          eyebrow="Langkah utama"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-56 rounded-2xl p-2 dark:bg-[#0f0f17]">
                        {primaryAction.menuItems.map((item) => (
                          <DropdownMenuItem
                            key={item.key}
                            onClick={item.onClick}
                            className={cn("rounded-xl", item.className)}
                            disabled={item.disabled}
                          >
                            <item.icon size={14} className="mr-2" /> {item.label}
                          </DropdownMenuItem>
                        ))}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : (
                    <AdminControlCard
                      title={primaryAction.title}
                      description={primaryAction.description}
                      icon={primaryAction.icon}
                      onClick={primaryAction.onClick}
                      disabled={primaryAction.disabled}
                      tone={primaryAction.tone}
                      variant="row"
                      eyebrow="Langkah utama"
                    />
                  )}
                </div>
              ) : null}

              {secondaryActions.length > 0 ? (
                <div className="space-y-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                    Aksi lain
                  </p>
                  <div className="grid grid-cols-1 gap-3">
                    {secondaryActions.map((action) =>
                      action.menuItems ? (
                        <DropdownMenu key={action.key}>
                          <DropdownMenuTrigger asChild>
                            <AdminControlCard
                              title={action.title}
                              description={action.description}
                              icon={action.icon}
                              disabled={action.disabled}
                              tone={action.tone}
                            />
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-56 rounded-2xl p-2 dark:bg-[#0f0f17]">
                            {action.menuItems.map((item) => (
                              <DropdownMenuItem
                                key={item.key}
                                onClick={item.onClick}
                                className={cn("rounded-xl", item.className)}
                                disabled={item.disabled}
                              >
                                <item.icon size={14} className="mr-2" /> {item.label}
                              </DropdownMenuItem>
                            ))}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      ) : (
                        <AdminControlCard
                          key={action.key}
                          title={action.title}
                          description={action.description}
                          icon={action.icon}
                          onClick={action.onClick}
                          disabled={action.disabled}
                          tone={action.tone}
                        />
                      ),
                    )}
                  </div>
                </div>
              ) : null}
              {Number(booking?.deposit_amount || 0) > 0 && !hasPaidDp && (status === "pending" || status === "confirmed") && !hasDepositOverride ? (
                <div className="mt-4 rounded-xl border border-blue-100 bg-blue-50/70 px-4 py-3 text-sm text-slate-700">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-700">DP Booking</p>
                  <p className="mt-1 font-semibold text-slate-950">Rp{formatIDR(Number(booking?.deposit_amount || 0))}</p>
                  <p className="mt-1 text-xs leading-5 text-slate-600">
                    DP dipakai sebagai syarat muka sebelum sesi mulai.
                  </p>
                  {status === "pending" &&
                  booking?.hold_until &&
                  parseISO(booking.hold_until) > now &&
                  paymentStatus !== "awaiting_verification" ? (
                    <p className="mt-2 flex items-start gap-1.5 text-xs font-semibold text-amber-700">
                      <Clock className="mt-0.5 size-3.5 shrink-0" />
                      Auto-batal bila belum dibayar sampai{" "}
                      {format(parseISO(booking.hold_until), "HH:mm")} — lewat itu
                      slot kembali kosong.
                    </p>
                  ) : null}
                </div>
              ) : null}
              {hasDepositOverride ? (
                <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700">Tanpa DP aktif</p>
                  <p className="mt-1 text-xs leading-5">
                    Booking ini jalan tanpa DP. Pelunasan nanti memakai total penuh.
                  </p>
                </div>
              ) : null}
            </Card>
          )}
        </div>
        )}
      </div>

      {/* 2. KONTEN (satu-scroll ala mobile) */}
      <div className="space-y-3">
        {/* Ringkasan pembayaran (Total / Dibayar / Belum dibayar|Lunas) */}
        <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm font-semibold text-slate-950 dark:text-white">
              Ringkasan pembayaran
            </p>
            <Badge className="rounded-full border-none bg-[var(--bookinaja-600)] px-3 py-1 text-[10px] font-semibold uppercase text-white">
              {booking.payment_status || "pending"}
            </Badge>
          </div>
          <div className="mt-3 grid grid-cols-3 gap-2">
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Total</div>
              <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                Rp{formatIDR(booking.grand_total || 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Dibayar</div>
              <p className="mt-1 text-sm font-semibold text-emerald-600 dark:text-emerald-400">
                Rp{formatIDR(booking.paid_amount || 0)}
              </p>
            </div>
            <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
              <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                {realDue > 0 ? "Belum dibayar" : "Status"}
              </div>
              <p
                className={cn(
                  "mt-1 text-sm font-semibold",
                  realDue > 0
                    ? "text-rose-600 dark:text-rose-400"
                    : "text-emerald-600 dark:text-emerald-400",
                )}
              >
                {realDue > 0
                  ? `Rp${formatIDR(realDue)}`
                  : "Lunas"}
              </p>
            </div>
          </div>
          {!isPaymentSettled ? (
            <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-[11px] font-medium leading-relaxed text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
              Booking belum lunas. Gunakan aksi pembayaran di atas untuk mencatat pelunasan via Midtrans, transfer, atau tunai.
            </div>
          ) : null}
        </Card>

        {/* Jawaban pertanyaan booking (mis. Jenis Pemotretan). */}
        <BookingAnswersCard
          bookingId={booking.id}
          resourceId={booking.resource_id}
          answers={booking.form_answers}
          canEdit={hasPermission(adminUser, "bookings.update")}
          onChanged={() => fetchDetail("background")}
        />

        {/* Catatan internal — paritas _notesCard mobile (komunikasi antar-shift). */}
        <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-semibold text-slate-950 dark:text-white">
              Catatan internal
            </p>
            {canEditNote ? (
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
        </Card>

        {/* Riwayat pembayaran — attempt final (terverifikasi / ditolak). */}
        {historyPaymentAttempts.length > 0 ? (
          <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
            <p className="text-sm font-semibold text-slate-950 dark:text-white">
              Riwayat pembayaran
            </p>
            <div className="mt-3 divide-y divide-slate-100 dark:divide-white/5">
              {historyPaymentAttempts.map((attempt) => {
                const rejected = ["rejected", "failed"].includes(
                  String(attempt.status || "").toLowerCase(),
                );
                const when = attempt.verified_at || attempt.submitted_at;
                const note = [
                  attempt.payer_note,
                  attempt.admin_note ? `Catatan: ${attempt.admin_note}` : "",
                ]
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
                        {when
                          ? format(new Date(when), "dd MMM, HH:mm", { locale: localeID })
                          : ""}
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
          </Card>
        ) : null}

          <Card className="order-2 space-y-5 rounded-xl border border-slate-200 bg-white p-4 shadow-sm md:space-y-6 md:p-6 dark:border-white/10 dark:bg-[#0f0f17] xl:col-span-8 xl:order-1">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-[0.22em] text-slate-400 dark:text-slate-500">
                  Rincian pesanan
                </p>
              </div>
              <Badge variant="secondary" className="rounded-full px-3">
                {visibleItemCount} item
              </Badge>
            </div>

            {canEditItems ? (
              <BookingItemAdder
                bookingId={booking.id}
                sessionActive={status === "active"}
                packages={extendRules.map((p) => ({
                  id: p.id,
                  name: p.name,
                  price: Number(p.price || 0),
                  // Sambungan [jam selesai, +durasi] wajib lolos aturan jam/hari paket.
                  disabledReason: packageRuleReason(p, booking.end_time, 1, bookingTz),
                }))}
                addons={enableAddons ? controllerAddonItems : []}
                menu={enableFnb ? fnbCatalog.map((m) => ({ id: m.id, name: m.name, price: Number(m.price ?? m.unit_price ?? 0) })) : []}
                onChanged={() => fetchDetail("background")}
              />
            ) : null}

            <div className="space-y-5">
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-slate-950 dark:text-white">
                  <Package className="h-4 w-4 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]" />
                  <p className="text-sm font-semibold">Layanan utama</p>
                </div>
                {mainOptions.length > 0 ? (
                  <div className="space-y-3">
                    {mainOptions.map((opt) => (
                      <div
                        key={opt.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-base font-semibold leading-tight text-slate-950 dark:text-white">
                              {opt.item_name}
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {opt.quantity} unit | Rp {formatIDR(opt.displayUnitPrice)}
                            </p>
                          </div>
                          <div className="flex items-center">
                            <p className="text-base font-semibold text-slate-950 dark:text-white">
                              Rp {formatIDR(Number(opt.totalPrice || 0))}
                            </p>
                            {canEditItems && Number(opt.base_quantity || 0) > 0 && !opt.post_session ? (
                              <SwapPackageButton
                                bookingId={booking.id}
                                optionId={lastId(opt.ids)}
                                currentItemId={opt.resource_item_id}
                                currentName={opt.item_name}
                                units={Number(opt.quantity || 1)}
                                startIso={booking.start_time}
                                tz={bookingTz}
                                sessionActive={status === "active"}
                                packages={extendRules}
                                onChanged={() => fetchDetail("background")}
                              />
                            ) : null}
                            {canEditItems &&
                            mainUnitCount > 1 &&
                            Number(opt.quantity || 0) > Number(opt.base_quantity || 0) ? (
                              <ReduceItemButton
                                bookingId={booking.id}
                                kind="option"
                                itemId={lastId(opt.ids)}
                                name={opt.item_name}
                                unitPrice={Number(opt.displayUnitPrice || 0)}
                                onChanged={() => fetchDetail("background")}
                              />
                            ) : null}
                          </div>
                        </div>
                        {opt.post_session ? (
                          <p className="mt-1 text-[11px] font-medium text-amber-600">Ada tambahan setelah sesi</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="rounded-lg border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                    Belum ada layanan utama.
                  </div>
                )}
              </div>

              {enableAddons || hasAddonSnapshot ? (
              <div className="border-t border-slate-100 pt-5 dark:border-white/10">
                <div className="flex items-center gap-2 text-slate-950 dark:text-white">
                  <Layers className="h-4 w-4 text-emerald-500" />
                  <p className="text-sm font-semibold">Add-on</p>
                </div>
                {addonOptions.length > 0 ? (
                  <div className="mt-3 space-y-3">
                    {addonOptions.map((opt) => (
                      <div
                        key={opt.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-base font-semibold leading-tight text-slate-950 dark:text-white">
                              {opt.item_name}
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {opt.quantity} unit | Rp {formatIDR(opt.displayUnitPrice)}
                            </p>
                          </div>
                          <div className="flex items-center">
                            <p className="text-base font-semibold text-slate-950 dark:text-white">
                              Rp {formatIDR(Number(opt.totalPrice || 0))}
                            </p>
                            {canEditItems ? (
                              <ReduceItemButton
                                bookingId={booking.id}
                                kind="option"
                                itemId={lastId(opt.ids)}
                                name={opt.item_name}
                                unitPrice={Number(opt.displayUnitPrice || 0)}
                                onChanged={() => fetchDetail("background")}
                              />
                            ) : null}
                          </div>
                        </div>
                        {opt.post_session ? (
                          <p className="mt-1 text-[11px] font-medium text-amber-600">Ditambah setelah sesi</p>
                        ) : null}
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 rounded-lg border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                    Belum ada add-on.
                  </div>
                )}
              </div>
              ) : null}

              {enableFnb || hasFnbSnapshot ? (
              <div className="border-t border-slate-100 pt-5 dark:border-white/10">
                <div className="flex items-center gap-2 text-slate-950 dark:text-white">
                  <Utensils className="h-4 w-4 text-orange-500" />
                  <p className="text-sm font-semibold">Pesanan Menu</p>
                </div>
                {groupedOrders.length > 0 ? (
                  <div className="mt-3 space-y-3">
                    {groupedOrders.map((order) => (
                      <div
                        key={order.fnb_item_id || order.id}
                        className="rounded-lg border border-slate-200 bg-slate-50/70 px-4 py-3 dark:border-white/10 dark:bg-white/[0.03]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-base font-semibold leading-tight text-slate-950 dark:text-white">
                              {order.item_name}
                            </p>
                            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                              {order.quantity} unit | Rp {formatIDR(Number(order.price_at_purchase || 0))}
                            </p>
                          </div>
                          <div className="flex items-center">
                            <p className="text-base font-semibold text-slate-950 dark:text-white">
                              Rp {formatIDR(Number(order.subtotal || 0))}
                            </p>
                            {canEditItems ? (
                              <ReduceItemButton
                                bookingId={booking.id}
                                kind="order"
                                itemId={lastId(order.ids)}
                                name={order.item_name}
                                unitPrice={Number(order.price_at_purchase || 0)}
                                onChanged={() => fetchDetail("background")}
                              />
                            ) : null}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="mt-3 rounded-lg border border-dashed border-slate-200 px-4 py-5 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                    Belum ada pesanan F&amp;B.
                  </div>
                )}
              </div>
              ) : null}

              {hasPromo ? (
                <div className="border-t border-slate-100 pt-5 dark:border-white/10">
                  <div className="flex items-center gap-2 text-slate-950 dark:text-white">
                    <CreditCard className="h-4 w-4 text-emerald-500" />
                    <p className="text-sm font-semibold">Promo</p>
                  </div>
                  <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50/70 p-4 dark:border-emerald-500/20 dark:bg-emerald-500/10">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-black uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-200">
                          {booking.promo_code}
                        </div>
                        <div className="mt-1 text-sm text-emerald-800 dark:text-emerald-100">
                          Potongan ini sudah masuk ke total booking.
                        </div>
                      </div>
                      <Badge className="bg-emerald-600 text-white">
                        -Rp {formatIDR(Number(booking.discount_amount || 0))}
                      </Badge>
                    </div>
                    <div className="mt-4 grid gap-2 sm:grid-cols-3">
                      <div className="rounded-xl border border-emerald-200/80 bg-white/80 px-3 py-2 dark:border-emerald-500/20 dark:bg-black/10">
                        <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700/80 dark:text-emerald-200/80">
                          Sebelum promo
                        </div>
                        <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          Rp {formatIDR(Number(booking.original_grand_total || 0))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-200/80 bg-white/80 px-3 py-2 dark:border-emerald-500/20 dark:bg-black/10">
                        <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700/80 dark:text-emerald-200/80">
                          Diskon
                        </div>
                        <div className="mt-1 text-sm font-semibold text-emerald-700 dark:text-emerald-200">
                          -Rp {formatIDR(Number(booking.discount_amount || 0))}
                        </div>
                      </div>
                      <div className="rounded-xl border border-emerald-200/80 bg-white/80 px-3 py-2 dark:border-emerald-500/20 dark:bg-black/10">
                        <div className="text-[10px] font-black uppercase tracking-[0.18em] text-emerald-700/80 dark:text-emerald-200/80">
                          Setelah promo
                        </div>
                        <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                          Rp {formatIDR(Number(booking.grand_total || 0))}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          </Card>

          {/* Aturan harga fleksibel (happy hour / peak) — snapshot booking. */}
          {pricingRuleDiscount !== 0 && pricingRuleNames ? (
            <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                Aturan harga
              </p>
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
            </Card>
          ) : null}

          <div>
            {timelineSection}
          </div>
          {/* Sheet catat pembayaran (DP) — paritas _ManualPaySheet mobile:
              total tagihan, metode (tunai), uang diterima + kembalian, catatan. */}
          <Dialog
            open={recordDepositDialogOpen}
            onOpenChange={(open) => {
              setRecordDepositDialogOpen(open);
              if (!open) setDepositCash("");
            }}
          >
            <DialogContent
              className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left dark:border-white/10">
                <DialogTitle>Catat DP</DialogTitle>
                <DialogDescription>
                  Catat DP yang sudah benar-benar diterima. Setelah dicatat, booking tidak lagi menunggu DP.
                </DialogDescription>
              </DialogHeader>
              {(() => {
                const defaultDp = Number(booking?.deposit_amount || 0);
                const amount = parseThousands(depositAmountInput) || defaultDp;
                const received = parseThousands(depositCash);
                const change = received - amount;
                const cashShort = received > 0 && change < 0;
                return (
                  <>
                    <div className="space-y-4 px-6 py-5">
                      {/* Total tagihan */}
                      <div className="rounded-2xl bg-[var(--bookinaja-50)] px-4 py-4 dark:bg-[var(--bookinaja-500)]/10">
                        <label
                          htmlFor="dp-amount"
                          className="text-xs font-semibold text-slate-600 dark:text-slate-300"
                        >
                          Nominal DP diterima
                        </label>
                        <div className="mt-1 flex items-center gap-1">
                          <span className="text-2xl font-extrabold text-slate-950 dark:text-white">Rp</span>
                          {depositAmountEditing ? (
                          <input
                            id="dp-amount"
                            autoFocus
                            inputMode="numeric"
                            value={depositAmountInput}
                            onChange={(event) =>
                              setDepositAmountInput(
                                parseThousands(event.target.value) > 0
                                  ? formatIDR(parseThousands(event.target.value))
                                  : "",
                              )
                            }
                            className="min-w-0 flex-1 border-b border-dashed border-[var(--bookinaja-300)] bg-transparent text-2xl font-extrabold text-slate-950 outline-none focus:border-[var(--bookinaja-600)] dark:text-white"
                          />
                          ) : (
                            <span className="min-w-0 flex-1 text-2xl font-extrabold text-slate-950 dark:text-white">
                              {formatIDR(amount)}
                            </span>
                          )}
                          {!depositAmountEditing ? (
                            <button
                              type="button"
                              aria-label="Ubah nominal DP"
                              onClick={() => setDepositAmountEditing(true)}
                              className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[var(--bookinaja-600)] hover:bg-white/70 dark:hover:bg-white/10"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                          ) : null}
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {amount !== defaultDp
                            ? `DP booking Rp${formatIDR(defaultDp)} → disesuaikan jadi Rp${formatIDR(amount)}.`
                            : "Sesuai DP booking. Ubah bila uang yang diterima berbeda."}
                        </p>
                      </div>

                      {/* Metode pembayaran (tunai — sesuai handler record-deposit) */}
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                          Metode pembayaran
                        </p>
                        <div className="mt-2 flex items-center gap-3 rounded-2xl border border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] px-4 py-3 dark:bg-white/5">
                          <Receipt className="h-5 w-5 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" />
                          <p className="flex-1 text-sm font-semibold text-[var(--bookinaja-700)] dark:text-white">
                            Tunai (cash)
                          </p>
                          <CheckCircle2 className="h-5 w-5 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" />
                        </div>
                      </div>

                      {/* Uang diterima + kembalian (opsional, display-only) */}
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-900 dark:text-white">
                          Uang diterima (opsional)
                        </label>
                        <div className="relative">
                          <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                            Rp
                          </span>
                          <input
                            inputMode="numeric"
                            value={depositCash}
                            onChange={(event) =>
                              setDepositCash(
                                parseThousands(event.target.value) > 0
                                  ? formatIDR(parseThousands(event.target.value))
                                  : "",
                              )
                            }
                            placeholder="Ketik jumlah uang"
                            className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 text-base font-semibold text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
                          />
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {quickCashAmounts(amount).map((value) => {
                            const on = received === value;
                            return (
                              <button
                                key={value}
                                type="button"
                                onClick={() =>
                                  setDepositCash(on ? "" : formatIDR(value))
                                }
                                className={cn(
                                  "rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition",
                                  on
                                    ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                                    : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300",
                                )}
                              >
                                Rp{formatIDR(value)}
                              </button>
                            );
                          })}
                        </div>
                        {received > 0 ? (
                          <div
                            className={cn(
                              "flex items-center justify-between rounded-2xl border px-4 py-3",
                              change >= 0
                                ? "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                                : "border-rose-300 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-950/20",
                            )}
                          >
                            <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                              {change >= 0 ? "Kembalian" : "Uang kurang"}
                            </span>
                            <span
                              className={cn(
                                "text-lg font-bold",
                                change >= 0
                                  ? "text-slate-950 dark:text-white"
                                  : "text-rose-600 dark:text-rose-400",
                              )}
                            >
                              Rp{formatIDR(Math.abs(change))}
                            </span>
                          </div>
                        ) : null}
                      </div>

                      {/* Catatan admin */}
                      <div className="space-y-2">
                        <label className="text-sm font-semibold text-slate-900 dark:text-white">
                          Catatan admin (opsional)
                        </label>
                        <textarea
                          value={recordDepositNotes}
                          onChange={(event) => setRecordDepositNotes(event.target.value)}
                          className="min-h-[80px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
                          placeholder="Contoh: DP diterima tunai oleh admin shift pagi."
                        />
                      </div>
                    </div>
                    <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-white/10">
                      <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setRecordDepositDialogOpen(false)} disabled={updating}>
                        Batal
                      </Button>
                      <Button
                        type="button"
                        className="rounded-2xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                        onClick={() => void handleRecordDeposit()}
                        disabled={updating || cashShort}
                      >
                        {updating ? "Memproses..." : "Catat pembayaran"}
                      </Button>
                    </div>
                  </>
                );
              })()}
            </DialogContent>
          </Dialog>
          <Dialog open={cancelDialogOpen} onOpenChange={setCancelDialogOpen}>
            <DialogContent
              className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left dark:border-white/10">
                <DialogTitle>Batalkan booking</DialogTitle>
                <DialogDescription>Slot dilepas dan booking tidak bisa diaktifkan lagi.</DialogDescription>
              </DialogHeader>
              <div className="space-y-4 px-6 py-5">
                {Number(booking?.paid_amount || 0) > 0 ? (
                  <div className="space-y-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Pelanggan sudah bayar Rp{formatIDR(Number(booking?.paid_amount || 0))}
                    </p>
                    {(
                      [
                        ["full", "Kembalikan dana", "Masuk \"Perlu refund\" sampai ditandai sudah direfund."],
                        ["forfeit", "Hangus", "Uang tetap jadi pendapatan bisnis (mis. batal mendadak)."],
                      ] as const
                    ).map(([value, label, hint]) => (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setCancelRefund(value)}
                        className={cn(
                          "flex w-full items-start gap-3 rounded-2xl border px-4 py-3 text-left transition",
                          cancelRefund === value
                            ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:bg-white/5"
                            : "border-slate-200 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5",
                        )}
                      >
                        <span
                          className={cn(
                            "mt-0.5 h-4 w-4 shrink-0 rounded-full border-2",
                            cancelRefund === value ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)]" : "border-slate-300",
                          )}
                        />
                        <span>
                          <span className="block text-sm font-semibold text-slate-900 dark:text-white">{label}</span>
                          <span className="block text-xs text-slate-500 dark:text-slate-400">{hint}</span>
                        </span>
                      </button>
                    ))}
                  </div>
                ) : null}
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900 dark:text-white">Alasan (opsional)</label>
                  <textarea
                    value={cancelReason}
                    onChange={(event) => setCancelReason(event.target.value)}
                    className="min-h-[80px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
                    placeholder="Contoh: Pelanggan minta batal."
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-white/10">
                <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setCancelDialogOpen(false)} disabled={updating}>
                  Kembali
                </Button>
                <Button type="button" className="rounded-2xl bg-rose-600 text-white hover:bg-rose-700" onClick={() => void handleCancelBooking()} disabled={updating}>
                  {updating ? "Memproses..." : "Batalkan booking"}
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
                  <span className="font-semibold text-slate-900">Rp{formatIDR(Number(booking?.deposit_amount || 0))}</span>{" "}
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
                <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setOverrideDepositDialogOpen(false)} disabled={updating}>
                  Batal
                </Button>
                <Button type="button" className="rounded-2xl bg-amber-500 text-white hover:bg-amber-600" onClick={() => void handleOverrideDeposit()} disabled={updating || !String(overrideDepositReason || "").trim()}>
                  {updating ? "Memproses..." : "Aktifkan tanpa DP"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={rescheduleDialogOpen} onOpenChange={setRescheduleDialogOpen}>
            <DialogContent
              className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left">
                <DialogTitle>Jadwalkan ulang</DialogTitle>
                <DialogDescription>
                  Pindah jam/tanggal booking. Durasi sesi dipertahankan sama seperti sekarang. Histori pembayaran tidak berubah.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 px-6 py-5">
                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Tanggal baru</label>
                    <input
                      type="date"
                      value={rescheduleDate}
                      onChange={(event) => setRescheduleDate(event.target.value)}
                      className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                  <div className="space-y-2">
                    <label className="text-sm font-semibold text-slate-900">Jam mulai baru</label>
                    <TimePickerField
                      value={rescheduleTime}
                      onChange={(v) => setRescheduleTime(v)}
                      className="w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    />
                  </div>
                </div>
                <div className="space-y-2">
                  <label className="text-sm font-semibold text-slate-900">Alasan (opsional)</label>
                  <textarea
                    value={rescheduleReason}
                    onChange={(event) => setRescheduleReason(event.target.value)}
                    className="min-h-[80px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                    placeholder="Contoh: Customer minta geser jam"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
                <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setRescheduleDialogOpen(false)} disabled={updating}>
                  Batal
                </Button>
                <Button type="button" className="rounded-2xl bg-blue-600 text-white hover:bg-blue-700" onClick={() => void handleReschedule()} disabled={updating || !rescheduleDate || !rescheduleTime}>
                  {updating ? "Memproses..." : "Pindahkan jadwal"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>
          <Dialog open={noteDialogOpen} onOpenChange={setNoteDialogOpen}>
            <DialogContent
              className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left">
                <DialogTitle>Catatan internal</DialogTitle>
                <DialogDescription>
                  Catatan bebas untuk komunikasi antar-shift. Tidak terlihat oleh customer.
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-4 px-6 py-5">
                <textarea
                  value={noteText}
                  onChange={(event) => setNoteText(event.target.value)}
                  className="min-h-[120px] w-full rounded-2xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100"
                  placeholder="Contoh: Customer bawa anak kecil, titip kursi tambahan."
                />
              </div>
              <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4">
                <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setNoteDialogOpen(false)} disabled={updating}>
                  Batal
                </Button>
                <Button type="button" className="rounded-2xl bg-blue-600 text-white hover:bg-blue-700" onClick={() => void handleUpdateNote()} disabled={updating}>
                  {updating ? "Memproses..." : "Simpan"}
                </Button>
              </div>
            </DialogContent>
          </Dialog>

          {/* Lightbox bukti bayar — tampil in-place + zoom (paritas InteractiveViewer
              mobile), tanpa pindah halaman/tab. */}
          <Dialog
            open={Boolean(proofPreview)}
            onOpenChange={(open) => {
              if (!open) {
                setProofPreview(null);
                setProofZoom(false);
              }
            }}
          >
            <DialogContent className="max-w-3xl overflow-hidden rounded-3xl p-0">
              <DialogHeader className="border-b border-slate-200 px-6 py-4 text-left dark:border-white/10">
                <DialogTitle>Bukti pembayaran</DialogTitle>
                <DialogDescription>Ketuk gambar untuk {proofZoom ? "perkecil" : "perbesar"}.</DialogDescription>
              </DialogHeader>
              <div className="max-h-[75vh] overflow-auto bg-slate-900/95 p-3">
                {proofPreview ? (
                  <img
                    src={proofPreview}
                    alt="Bukti pembayaran"
                    onClick={() => setProofZoom((z) => !z)}
                    className={cn(
                      "mx-auto rounded-lg",
                      proofZoom
                        ? "max-w-none cursor-zoom-out"
                        : "max-h-[68vh] w-auto max-w-full cursor-zoom-in object-contain",
                    )}
                  />
                ) : null}
              </div>
              <div className="flex justify-end border-t border-slate-200 px-6 py-3 dark:border-white/10">
                <a
                  href={proofPreview ?? "#"}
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

          {/* Sheet Pelunasan — paritas sheet bayar mobile: Total tagihan, metode
              (Tunai dulu), uang diterima + kembalian (cash), detail metode, CTA. */}
          <Dialog
            open={settleSheetOpen}
            onOpenChange={(open) => {
              setSettleSheetOpen(open);
              if (!open) setSettleCash("");
            }}
          >
            <DialogContent
              className="overflow-hidden rounded-3xl p-0 sm:max-w-lg"
              onOpenAutoFocus={(event) => event.preventDefault()}
            >
              <DialogHeader className="border-b border-slate-200 px-6 py-5 text-left dark:border-white/10">
                <DialogTitle>Lunasi pembayaran</DialogTitle>
                <DialogDescription>
                  Pilih metode untuk menyelesaikan sisa tagihan booking.
                </DialogDescription>
              </DialogHeader>
              {(() => {
                const amount = realDue;
                const isCash = selectedSettleDetail?.code === "cash";
                const isAuto = selectedSettleDetail?.verification_type === "auto";
                const received = parseThousands(settleCash);
                const change = received - amount;
                const cashShort = isCash && received > 0 && change < 0;
                // Urutkan: Tunai dulu, lalu metode lain (paritas mobile).
                const orderedMethods = [...settleMethods].sort((a, b) =>
                  a.code === "cash" ? -1 : b.code === "cash" ? 1 : 0,
                );
                return (
                  <>
                    <div className="space-y-4 px-6 py-5">
                      {/* Total tagihan */}
                      <div className="rounded-2xl bg-[var(--bookinaja-50)] px-4 py-4 dark:bg-[var(--bookinaja-500)]/10">
                        <p className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                          Sisa tagihan
                        </p>
                        <p className="mt-0.5 text-2xl font-extrabold text-slate-950 dark:text-white">
                          Rp{formatIDR(amount)}
                        </p>
                      </div>

                      {/* Metode pembayaran */}
                      <div className="space-y-2">
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                          Metode pembayaran
                        </p>
                        {orderedMethods.length === 0 ? (
                          <div className="rounded-2xl border border-dashed border-slate-200 px-4 py-4 text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                            Belum ada metode pembayaran aktif untuk tenant ini.
                          </div>
                        ) : (
                          orderedMethods.map((method) => {
                            const Icon = paymentMethodIcon(method.code);
                            const on = settleMethod === method.code;
                            const auto = method.verification_type === "auto";
                            return (
                              <button
                                key={method.code}
                                type="button"
                                onClick={() => setSettleMethod(method.code)}
                                className={cn(
                                  "flex w-full items-center gap-3 rounded-2xl border px-4 py-3 text-left transition",
                                  on
                                    ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:bg-white/5"
                                    : "border-slate-200 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5",
                                )}
                              >
                                <Icon
                                  className={cn(
                                    "h-5 w-5 shrink-0",
                                    on
                                      ? "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]"
                                      : "text-slate-400",
                                  )}
                                />
                                <div className="min-w-0 flex-1">
                                  <p
                                    className={cn(
                                      "truncate text-sm font-semibold",
                                      on
                                        ? "text-[var(--bookinaja-700)] dark:text-white"
                                        : "text-slate-900 dark:text-white",
                                    )}
                                  >
                                    {method.code === "cash" ? "Tunai (cash)" : method.display_name}
                                  </p>
                                  <p className="truncate text-[11px] text-slate-400">
                                    {method.code === "cash"
                                      ? "Bayar langsung di tempat"
                                      : auto
                                        ? "Gateway online · otomatis"
                                        : "Bukti · menunggu verifikasi"}
                                  </p>
                                </div>
                                {on ? (
                                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" />
                                ) : null}
                              </button>
                            );
                          })
                        )}
                      </div>

                      {/* Tunai: uang diterima + kembalian (display-only) */}
                      {isCash ? (
                        <div className="space-y-2">
                          <label className="text-sm font-semibold text-slate-900 dark:text-white">
                            Uang diterima (opsional)
                          </label>
                          <div className="relative">
                            <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-400">
                              Rp
                            </span>
                            <input
                              inputMode="numeric"
                              value={settleCash}
                              onChange={(event) =>
                                setSettleCash(
                                  parseThousands(event.target.value) > 0
                                    ? formatIDR(parseThousands(event.target.value))
                                    : "",
                                )
                              }
                              placeholder="Ketik jumlah uang"
                              className="h-12 w-full rounded-2xl border border-slate-200 bg-white pl-10 pr-4 text-base font-semibold text-slate-900 outline-none transition focus:border-blue-400 focus:ring-2 focus:ring-blue-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
                            />
                          </div>
                          <div className="flex flex-wrap gap-2">
                            {quickCashAmounts(amount).map((value) => {
                              const on = received === value;
                              return (
                                <button
                                  key={value}
                                  type="button"
                                  onClick={() => setSettleCash(on ? "" : formatIDR(value))}
                                  className={cn(
                                    "rounded-xl border px-3.5 py-1.5 text-xs font-semibold transition",
                                    on
                                      ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                                      : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300",
                                  )}
                                >
                                  Rp{formatIDR(value)}
                                </button>
                              );
                            })}
                          </div>
                          {received > 0 ? (
                            <div
                              className={cn(
                                "flex items-center justify-between rounded-2xl border px-4 py-3",
                                change >= 0
                                  ? "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                                  : "border-rose-300 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-950/20",
                              )}
                            >
                              <span className="text-sm font-semibold text-slate-600 dark:text-slate-300">
                                {change >= 0 ? "Kembalian" : "Uang kurang"}
                              </span>
                              <span
                                className={cn(
                                  "text-lg font-bold",
                                  change >= 0
                                    ? "text-slate-950 dark:text-white"
                                    : "text-rose-600 dark:text-rose-400",
                                )}
                              >
                                Rp{formatIDR(Math.abs(change))}
                              </span>
                            </div>
                          ) : null}
                        </div>
                      ) : null}

                      {/* Detail metode non-tunai (bank / QRIS / instruksi) */}
                      {selectedSettleDetail && !isCash ? (
                        <div className="space-y-3">
                          {selectedSettleDetail.code === "bank_transfer" ? (
                            <div className="grid gap-2 sm:grid-cols-3">
                              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                                <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Bank</p>
                                <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                                  {selectedSettleDetail.metadata?.bank_name || "-"}
                                </p>
                              </div>
                              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                                <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">No. Rekening</p>
                                <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                                  {selectedSettleDetail.metadata?.account_number || "-"}
                                </p>
                              </div>
                              <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
                                <p className="text-[10px] uppercase tracking-[0.16em] text-slate-400">Atas Nama</p>
                                <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                                  {selectedSettleDetail.metadata?.account_name || "-"}
                                </p>
                              </div>
                            </div>
                          ) : null}
                          {selectedSettleDetail.code === "qris_static" &&
                          selectedSettleDetail.metadata?.qr_image_url ? (
                            <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-white/5">
                              {/* eslint-disable-next-line @next/next/no-img-element */}
                              <img
                                src={selectedSettleDetail.metadata.qr_image_url}
                                alt="QRIS statis"
                                className="mx-auto aspect-square w-48 object-contain"
                              />
                            </div>
                          ) : null}
                          <div className="rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-5 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
                            {isAuto
                              ? "Pembayaran online lewat gateway. Lanjut ke halaman pembayaran untuk menyelesaikan."
                              : selectedSettleDetail.instructions ||
                                "Transaksi manual akan dibuat lalu menunggu verifikasi admin."}
                          </div>
                        </div>
                      ) : null}
                    </div>
                    <div className="flex justify-end gap-3 border-t border-slate-200 px-6 py-4 dark:border-white/10">
                      <Button type="button" variant="outline" className="rounded-2xl" onClick={() => setSettleSheetOpen(false)} disabled={updating}>
                        Batal
                      </Button>
                      <Button
                        type="button"
                        className="rounded-2xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                        onClick={() => void handleSettlePayment()}
                        disabled={updating || cashShort || !selectedSettleDetail}
                      >
                        {updating
                          ? "Memproses..."
                          : isAuto
                            ? "Lanjut ke gateway"
                            : isCash
                              ? "Lunasi pembayaran"
                              : "Buat transaksi manual"}
                      </Button>
                    </div>
                  </>
                );
              })()}
            </DialogContent>
          </Dialog>
      </div>
    </div>
  );
}
