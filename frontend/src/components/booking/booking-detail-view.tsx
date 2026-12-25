"use client";

import { confirmAction } from "@/components/ui/confirm-dialog";
import { bookingEndLabel } from "@/lib/price-units";
import { optionLabelsFromMetadata } from "@/lib/menu-options";
import { ProofAttach } from "@/components/booking/proof-attach";
import { type BookingFormAnswer } from "@/components/booking/booking-questions";
import { BookingAnswersCard } from "@/components/booking/booking-answers-editor";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { differenceInSeconds, format, parseISO } from "date-fns";
import { id as localeID } from "date-fns/locale";
import {
  Lock,
  Hourglass,
  ArrowLeft,
  Ban,
  Calendar,
  CheckCircle2,
  Clock,
  Receipt,
  CreditCard,
  ShieldCheck,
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
  Minus,
  MinusCircle,
  PlusCircle,
  TimerReset,
  Play,
  BadgeCheck,
  Banknote,
  History,
  XCircle,
  Gift,
  X,
  MessageSquareText,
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
import { NoteDialog } from "@/components/booking/note-dialog";
import { BookingRefundDialog, type BookingRefundMethod } from "@/components/booking/booking-refund-dialog";
import { QrisClaimPanel } from "@/components/pos/qris-claim-panel";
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
  choice_ids?: string[];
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
  // Aksi sah dari server - sumber tunggal gating web + mobile.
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
  cancellation_reason?: string | null;
  resource_name?: string;
  start_time: string;
  end_time: string;
  unit_price?: number;
  unit_duration?: number;
  promo_code?: string;
  customer_id?: string;
  loyalty_points_used?: number;
  loyalty_reward_value?: number;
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
  customer_note?: string | null;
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

// Parsing & saran nominal uang tunai - paritas _ManualPaySheet mobile.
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

// Ikon per metode bayar - paritas _methodIcon mobile.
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

type ActionSheetItem = {
  key: string;
  label: string;
  icon: LucideIcon;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void | Promise<void>;
};

/** Sheet aksi bergrup: aksi aman di kartu atas, berisiko (merah) di kartu
 *  terpisah. Di layar sempit menempel di bawah (paritas bottom sheet mobile). */
function ActionSheet({
  open,
  onClose,
  title,
  items,
}: {
  open: boolean;
  onClose: () => void;
  title?: string;
  items: ActionSheetItem[];
}) {
  const groups = [items.filter((i) => !i.danger), items.filter((i) => i.danger)].filter((g) => g.length > 0);
  return (
    <Dialog open={open} onOpenChange={(v) => !v && onClose()}>
      <DialogContent
        showCloseButton={false}
        className="gap-2.5 rounded-2xl border-none bg-slate-100 p-3 sm:max-w-sm max-sm:top-auto max-sm:bottom-0 max-sm:translate-y-0 max-sm:rounded-b-none dark:bg-[#0b0b12]"
      >
        <DialogHeader className={title ? "px-1 pt-1 text-left" : "sr-only"}>
          <DialogTitle className="text-base">{title || "Aksi"}</DialogTitle>
          <DialogDescription className="sr-only">Pilih aksi</DialogDescription>
        </DialogHeader>
        {groups.map((g, gi) => (
          <div key={gi} className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white dark:divide-white/5 dark:bg-[#0f0f17]">
            {g.map((it) => (
              <button
                key={it.key}
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  onClose();
                  void it.onClick();
                }}
                className={cn(
                  "flex w-full items-center gap-4 px-4 py-3.5 text-left text-[15px] transition hover:bg-slate-50 disabled:opacity-50 dark:hover:bg-white/5",
                  it.danger ? "text-rose-600 dark:text-rose-400" : "text-slate-900 dark:text-white",
                )}
              >
                <it.icon className={cn("h-5 w-5 shrink-0", it.danger ? "" : "text-slate-500")} />
                {it.label}
              </button>
            ))}
          </div>
        ))}
      </DialogContent>
    </Dialog>
  );
}

/**
 * Ikon + warna event timeline, di-infer dari judul. Urutan & kata kunci SAMA
 * dengan _bookingEntry di mobile (booking_detail.dart) - jaga paritas.
 */
function timelineMeta(title: string): { icon: LucideIcon; className: string } {
  const t = title.toLowerCase();
  const has = (...k: string[]) => k.some((x) => t.includes(x));
  if (has("batal", "cancel", "tolak")) return { icon: Ban, className: "bg-rose-50 text-rose-600 dark:bg-rose-500/15" };
  if (has("diganti")) return { icon: Repeat, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("dikurangi", "dihapus")) return { icon: MinusCircle, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15" };
  if (has("ditambah", "tambahan", "add-on", "menu")) return { icon: PlusCircle, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("perpanj")) return { icon: TimerReset, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("diverifikasi")) return { icon: BadgeCheck, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("bukti")) return { icon: Banknote, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15" };
  if (has("lunas", "bayar", "pembayaran")) return { icon: Wallet, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("mulai")) return { icon: Play, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("selesai", "akhir")) return { icon: CheckCircle2, className: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15" };
  if (has("konfirmasi")) return { icon: BadgeCheck, className: "bg-blue-50 text-blue-600 dark:bg-blue-500/15" };
  if (has("dp", "deposit")) return { icon: Banknote, className: "bg-amber-50 text-amber-600 dark:bg-amber-500/15" };
  return { icon: History, className: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300" };
}

function isMainItemType(t?: string) {
  return ["main_option", "console_option", "main"].includes(String(t || "").toLowerCase());
}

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
      // Opsi beda (Gelas vs Cup) = baris terpisah.
      const opts = optionLabelsFromMetadata((item as { metadata?: unknown }).metadata);
      const key = `${String(item.item_name || "").trim().toLowerCase()}|${opts.join(",")}`;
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

  // Rincian satu daftar seperti struk (paritas mobile orderedLines):
  // paket utama → add-on → F&B → biaya lain → tambahan setelah sesi.
  const orderedLines = useMemo(() => {
    type Opt = (typeof groupedOptions)[number];
    type Ord = (typeof groupedOrders)[number];
    const pre = groupedOptions.filter((o) => !o.post_session);
    const isAddon = (o: Opt) => ["add_on", "addon"].includes(String(o.item_type || "").toLowerCase());
    const isCustom = (o: Opt) => !isMainItemType(o.item_type) && !isAddon(o);
    const opt = (o: Opt) => ({ kind: "option" as const, opt: o });
    const ord = (o: Ord) => ({ kind: "order" as const, order: o });
    return [
      ...pre.filter((o) => isMainItemType(o.item_type)).map(opt),
      ...pre.filter(isAddon).map(opt),
      ...groupedOrders.map(ord),
      ...pre.filter(isCustom).map(opt),
      ...groupedOptions.filter((o) => o.post_session).map(opt),
    ];
  }, [groupedOptions, groupedOrders]);
  const controllerAddonItems = useMemo(
    () =>
      (booking?.resource_addons || []).map((item) => ({
        id: item.id,
        name: String(item.name || "Add-on"),
        price: Number(item.price || item.unit_price || 0),
      })),
    [booking?.resource_addons],
  );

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

  const [refundOpen, setRefundOpen] = useState(false);
  const [qrisClaimOpen, setQrisClaimOpen] = useState(false);
  const handleMarkRefunded = async (method: BookingRefundMethod, note: string) => {
    setUpdating(true);
    try {
      await api.post(`/bookings/${params.id}/refunded`, { method, note });
      toast.success("Refund ditandai selesai");
      setRefundOpen(false);
      fetchDetail();
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Gagal menandai refund");
    } finally {
      setUpdating(false);
    }
  };

  const handleDeleteBooking = async () => {
    const confirmed = await confirmAction({
      title: "Hapus booking ini?",
      description: "Hanya untuk koreksi data. Booking dihapus permanen dan tidak bisa dikembalikan.",
      confirmLabel: "Hapus",
      destructive: true,
    });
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
  // Metode DP (paritas _ManualPaySheet mobile): Tunai → record-deposit; metode
  // manual lain (transfer/QRIS/EDC/e-wallet) → manual-payment scope deposit,
  // langsung tercatat karena dicatat admin. Gateway (auto) tak ditawarkan.
  const [depositMethod, setDepositMethod] = useState("cash");
  const [depositProof, setDepositProof] = useState("");
  const [overrideDepositReason, setOverrideDepositReason] = useState(
    "Booking dijalankan tanpa DP.",
  );
  const [rescheduleDialogOpen, setRescheduleDialogOpen] = useState(false);
  const [rescheduleDate, setRescheduleDate] = useState("");
  const [rescheduleTime, setRescheduleTime] = useState("");
  const [rescheduleReason, setRescheduleReason] = useState("");
  const [noteDialogOpen, setNoteDialogOpen] = useState(false);
  // Pratinjau bukti bayar in-place (modal + zoom), paritas mobile - tak buka tab baru.
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const [menuSheetOpen, setMenuSheetOpen] = useState(false);
  // Sheet aksi per baris item (ganti paket / kurangi) + dialog terkontrolnya.
  const [itemSheet, setItemSheet] = useState<{ key: string; canSwap: boolean; canReduce: boolean; name: string; qty: number } | null>(null);
  const [itemDialog, setItemDialog] = useState<{ key: string; kind: "swap" | "reduce" } | null>(null);
  // Detail satu riwayat bayar (paritas _historyDetail sheet mobile).
  const [historyDetail, setHistoryDetail] = useState<BookingPaymentAttempt | null>(null);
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
  // Riwayat pembayaran - attempt final (diverifikasi / ditolak), paritas mobile.
  const historyPaymentAttempts = (booking?.payment_attempts || []).filter((item) =>
    ["verified", "approved", "settled", "paid", "rejected", "failed"].includes(
      String(item.status || "").toLowerCase(),
    ),
  );
  // Metode pelunasan (sheet) - paritas sheet bayar mobile.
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
  const hasPromo = Number(booking?.discount_amount || 0) > 0;
  const promoCode = String(booking?.promo_code || "").trim();
  const discountRowLabel = promoCode
    ? `Promo ${promoCode}`
    : Number((booking as { loyalty_points_used?: number } | null)?.loyalty_points_used || 0) > 0
      ? `Tukar ${(booking as { loyalty_points_used?: number }).loyalty_points_used} poin`
      : Number((booking as { loyalty_reward_value?: number } | null)?.loyalty_reward_value || 0) > 0
        ? "Hadiah stempel"
        : "Diskon";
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
          ...(item.choice_ids?.length ? { choice_ids: item.choice_ids } : {}),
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
  // QRIS Bookinaja Pay sudah dibayar pelanggan tapi tak terdeteksi (HP server
  // offline) → staf klaim + bukti; server memvalidasi QR ≤ 24 jam.
  const claimableQris = (booking?.payment_attempts || []).find(
    (a) => a.method_code === "bookinaja_qris" && (a.status === "pending" || a.status === "expired"),
  );
  if (claimableQris && booking?.id) {
    adminActions.push({
      key: "qris-claim",
      title: "QRIS sudah dibayar, belum terdeteksi",
      description: "Catat dengan bukti bayar pelanggan.",
      icon: QrCode,
      onClick: () => setQrisClaimOpen(true),
      disabled: updating,
    });
  }
  // Aksi koreksi - ditampilkan langsung (paritas mobile), bukan dibungkus menu.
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
          : canStart
            ? "start"
            : canConfirm
              ? "confirm"
              : canOverrideDeposit
                ? "override"
                : null;

  const primaryAction = primaryActionKey
    ? adminActions.find((action) => action.key === primaryActionKey) || null
    : null;
  // Peta aksi (= mobile): 1 tombol utama → maks 1-2 link alternatif di
  // bawahnya → sisanya (admin/berisiko) di menu ⋯ header. "Mulai sesi" yang
  // belum bisa (perlu DP) tak ditampilkan sebagai kartu mati.
  const ALT_KEYS = new Set(["override", ...(needDeposit ? ["confirm"] : [])]);
  const altActions = adminActions.filter(
    (a) => a.key !== primaryAction?.key && ALT_KEYS.has(a.key) && !a.disabled,
  );
  const menuActions = adminActions.filter(
    (a) =>
      a.key !== primaryAction?.key &&
      !ALT_KEYS.has(a.key) &&
      ["confirm", "reschedule", "no-show", "cancel"].includes(a.key),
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
                Diverifikasi oleh tim Bookinaja, verifikasi manual tidak tersedia.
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
  // bukan onOpenChange) - override hanya lewat ikon pensil.
  useEffect(() => {
    if (!recordDepositDialogOpen) return;
    setDepositAmountInput(formatIDR(Number(booking?.deposit_amount || 0)));
    setDepositAmountEditing(false);
    setDepositMethod("cash");
    setDepositProof("");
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
      if (depositMethod === "cash") {
        await api.post(`/bookings/${params.id}/record-deposit`, {
          notes: String(recordDepositNotes || "").trim(),
          ...(dpAmount !== dpDefault ? { amount: dpAmount } : {}),
        });
      } else {
        await api.post(`/bookings/${params.id}/manual-payment`, {
          booking_id: params.id,
          scope: "deposit",
          method: depositMethod,
          note: String(recordDepositNotes || "").trim(),
          ...(depositProof ? { proof_url: depositProof } : {}),
          ...(dpAmount !== dpDefault ? { amount: dpAmount } : {}),
        });
      }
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

  // Pelunasan via sheet - paritas sheet bayar mobile. Cash → settle-cash;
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

  const handleUpdateNote = async (note: string) => {
    setUpdating(true);
    try {
      await api.put(`/bookings/${params.id}/note`, { note });
      toast.success(note ? "Catatan disimpan" : "Catatan dihapus");
      setNoteDialogOpen(false);
      fetchDetail();
    } catch {
      toast.error("Gagal menyimpan catatan");
    } finally {
      setUpdating(false);
    }
  };

  const handleMarkNoShow = async () => {
    const confirmed = await confirmAction({
      title: "Tandai tidak hadir?",
      description: "Pembayaran yang sudah masuk tidak berubah.",
      confirmLabel: "Tandai tidak hadir",
    });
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
  // Nama promo dari snapshot (paritas mobile: kosong → kode promo).
  const snap = (booking as { promo_snapshot?: { name?: string } | null }).promo_snapshot;
  const promoName = String(snap?.name || "").trim();
  const loyaltyUsed = Number((booking as { loyalty_points_used?: number }).loyalty_points_used || 0);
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
    // Opsi menu (Gelas/Cup …) dari snapshot metadata → "+ Cup (+2.750)" di nota.
    orders: (booking.orders || []).map((o) => ({
      ...o,
      options: optionLabelsFromMetadata((o as { metadata?: unknown }).metadata),
    })),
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
          discount_label: promoName || booking.promo_code ? `Promo ${promoName || booking.promo_code}` : loyaltyUsed > 0 ? `Tukar ${loyaltyUsed} poin` : Number((booking as { loyalty_reward_value?: number }).loyalty_reward_value || 0) > 0 ? "Hadiah stempel" : "Diskon",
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
            <ReceiptShareButton
              booking={receiptData}
              subject="Nota booking"
              filenameBase={`nota-${booking.id.slice(0, 8)}`}
              label="Kirim via WA"
              className="h-8 rounded-full px-3 text-xs"
            />
            {booking.customer_link || menuActions.length > 0 || canDeleteBooking ? (
              <Button
                variant="ghost"
                aria-label="Aksi lain"
                onClick={() => setMenuSheetOpen(true)}
                className="h-8 w-8 rounded-full p-0 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <MoreVertical className="h-4 w-4" />
              </Button>
            ) : null}
            {/* Menu ⋯ → sheet aksi bergrup (paritas bottom sheet mobile). */}
            <ActionSheet
              open={menuSheetOpen}
              onClose={() => setMenuSheetOpen(false)}
              items={[
                ...(booking.customer_link && status !== "completed" && status !== "cancelled" && status !== "no_show"
                  ? [{
                      key: "link",
                      label: "Salin link pelanggan",
                      icon: Link2,
                      onClick: async () => {
                        const link = booking.customer_link || "";
                        try {
                          await navigator.clipboard.writeText(link);
                          toast.success("Link pelanggan disalin", { description: "Tempel di chat WhatsApp ke pelanggan." });
                        } catch {
                          toast.message("Gagal menyalin otomatis. Salin link ini:", { description: link, duration: 20000 });
                        }
                      },
                    }]
                  : []),
                ...menuActions.map((a) => ({
                  key: a.key,
                  label: a.title,
                  icon: a.icon,
                  danger: a.tone === "danger",
                  disabled: a.disabled,
                  onClick: () => a.onClick?.(),
                })),
                ...(canDeleteBooking && (status === "completed" || status === "cancelled")
                  ? [{ key: "delete", label: "Hapus dari laporan", icon: Trash2, danger: true, disabled: updating, onClick: () => handleDeleteBooking() }]
                  : []),
              ]}
            />
          </div>
        </div>

        {/* Hero gradient biru brand - paritas DetailHero mobile: chip status,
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
                {formatShortTime(booking.start_time)} - {bookingEndLabel(booking.start_time, booking.end_time)}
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
              {status === "completed" ? (
                <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" />
              ) : (
                <XCircle className="h-4 w-4 text-rose-600 dark:text-rose-400" />
              )}
              {status === "completed" ? "Booking selesai" : "Booking dibatalkan"}
            </div>
            {/* Paritas booking_detail.dart: alasan batal tampil di kartu final. */}
            {status !== "completed" && booking.cancellation_reason?.trim() ? (
              <p className="mt-1 text-xs">Alasan: {booking.cancellation_reason.trim()}</p>
            ) : null}
            {/* Sisa = total - dibayar (balance_due DB = total - DP, bukan utang riil). */}
            {status === "completed" &&
            Math.max(Number(booking.grand_total || 0) - Number(booking.paid_amount || 0), 0) > 0 ? (
              <p className="mt-1 text-xs font-medium text-amber-600 dark:text-amber-400">
                Masih ada sisa tagihan Rp
                {formatIDR(Math.max(Number(booking.grand_total || 0) - Number(booking.paid_amount || 0), 0))}, lunasi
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
                      onClick={() => setRefundOpen(true)}
                    >
                      Tandai sudah direfund
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {/* Banner DP (paritas _waitingDpBanner mobile) - di atas tombol utama. */}
              {Number(booking?.deposit_amount || 0) > 0 && !hasPaidDp && (status === "pending" || status === "confirmed") && !hasDepositOverride ? (
                <div className="mb-3 flex gap-2.5 rounded-xl bg-amber-50 px-3.5 py-3 text-sm dark:bg-amber-500/10">
                  {status === "confirmed" ? (
                    <Lock className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  ) : (
                    <Hourglass className="mt-0.5 size-4 shrink-0 text-amber-600" />
                  )}
                  <div className="min-w-0">
                    <p className="font-bold text-slate-950 dark:text-white">
                      {status === "confirmed"
                        ? "Slot sudah dikunci"
                        : `Menunggu DP · Rp${formatIDR(Number(booking?.deposit_amount || 0))}`}
                    </p>
                    <p className="mt-0.5 text-xs leading-5 text-slate-600 dark:text-slate-300">
                      {status === "confirmed"
                        ? `DP Rp${formatIDR(Number(booking?.deposit_amount || 0))} belum dibayar. Sesi bisa dimulai setelah DP masuk.`
                        : "Customer bisa bayar & unggah bukti DP sendiri, atau catat pembayaran manual di bawah. Sesi belum bisa dimulai sampai DP masuk (atau di-override)."}
                    </p>
                    {status === "pending" &&
                    booking?.hold_until &&
                    parseISO(booking.hold_until) > now &&
                    paymentStatus !== "awaiting_verification" ? (
                      <p className="mt-1.5 flex items-start gap-1.5 text-xs font-semibold text-amber-700 dark:text-amber-300">
                        <Clock className="mt-0.5 size-3.5 shrink-0" />
                        Auto-batal bila belum dibayar sampai {format(parseISO(booking.hold_until), "HH:mm")}: lewat itu slot kembali kosong.
                      </p>
                    ) : null}
                  </div>
                </div>
              ) : null}
              {/* Tombol utama: satu tombol penuh berlabel aksi + nominal (paritas mobile). */}
              {primaryAction ? (() => {
                const label =
                  primaryAction.key === "deposit"
                    ? `Bayar DP · Rp${formatIDR(Number(booking?.deposit_amount || 0))}`
                    : primaryAction.key === "settle"
                      ? `Lunasi · Rp${formatIDR(realDue)}`
                      : primaryAction.title;
                const color =
                  primaryAction.key === "start"
                    ? "bg-emerald-600 hover:bg-emerald-700"
                    : "bg-[var(--bookinaja-600)] hover:bg-[var(--bookinaja-700)]";
                const btn = (
                  <Button
                    type="button"
                    onClick={primaryAction.menuItems ? undefined : primaryAction.onClick}
                    disabled={primaryAction.disabled}
                    className={cn("h-12 w-full rounded-xl text-base font-semibold text-white", color)}
                  >
                    {label}
                  </Button>
                );
                return (
                  <div className="mb-2">
                    {primaryAction.menuItems ? (
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>{btn}</DropdownMenuTrigger>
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
                      btn
                    )}
                  </div>
                );
              })() : null}

              {altActions.length > 0 ? (
                <div className="mb-4 grid auto-cols-fr grid-flow-col gap-2">
                  {altActions.map((a) => (
                    <Button
                      key={a.key}
                      type="button"
                      variant="outline"
                      onClick={a.onClick}
                      disabled={updating}
                      className="h-11 rounded-xl font-semibold"
                    >
                      {a.key === "confirm" ? "Kunci slot, DP menyusul" : "Mulai tanpa DP"}
                    </Button>
                  ))}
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
        {/* Tambah item - grid satu tap, di atas kartu Tagihan (paritas mobile). */}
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
                menu={enableFnb ? fnbCatalog.map((m) => ({ id: m.id, name: m.name, price: Number(m.price ?? m.unit_price ?? 0), raw: m as unknown as Record<string, unknown> })) : []}
                onChanged={() => fetchDetail("background")}
              />
        ) : null}

        {/* Tagihan - satu kartu gaya struk: item → promo → Total → Dibayar → Sisa. */}
        <div>
          <p className="mb-2 mt-1 px-0.5 text-sm font-semibold text-slate-950 dark:text-white">Tagihan</p>
          <Card className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
            {orderedLines.length === 0 ? (
              <p className="py-1 text-sm text-slate-400">Belum ada item.</p>
            ) : (
              <div className="divide-y divide-transparent">
                {orderedLines.map((line) => {
                  const isOpt = line.kind === "option";
                  const name = isOpt ? line.opt.item_name : line.order.item_name;
                  const qty = Number(isOpt ? line.opt.quantity : line.order.quantity) || 0;
                  const unit = isOpt ? Number(line.opt.displayUnitPrice || 0) : Number(line.order.price_at_purchase || 0);
                  const total = isOpt ? Number(line.opt.totalPrice || 0) : Number(line.order.subtotal || 0);
                  const main = isOpt && isMainItemType(line.opt.item_type);
                  const canSwap = isOpt && main && canEditItems && Number(line.opt.base_quantity || 0) > 0 && !line.opt.post_session;
                  const canReduce =
                    canEditItems &&
                    (!isOpt || !main || (mainUnitCount > 1 && Number(line.opt.quantity || 0) > Number(line.opt.base_quantity || 0)));
                  const sub = [
                    qty > 1 || main ? `${qty} × Rp${formatIDR(unit)}` : "",
                    isOpt && line.opt.post_session ? "setelah sesi" : "",
                  ]
                    .filter(Boolean)
                    .join(" · ");
                  const rowKey = isOpt ? `o-${line.opt.id}` : `f-${line.order.ids?.[0] || line.order.id || line.order.fnb_item_id}`;
                  const optLabels = isOpt ? [] : optionLabelsFromMetadata((line.order as { metadata?: unknown }).metadata);
                  const tappable = canSwap || canReduce;
                  return (
                    <div key={rowKey}>
                      <div
                        role={tappable ? "button" : undefined}
                        tabIndex={tappable ? 0 : undefined}
                        onClick={tappable ? () => setItemSheet({ key: rowKey, canSwap, canReduce, name: name || "", qty }) : undefined}
                        onKeyDown={tappable ? (e) => e.key === "Enter" && setItemSheet({ key: rowKey, canSwap, canReduce, name: name || "", qty }) : undefined}
                        className={cn(
                          "-mx-2 flex items-start gap-3 rounded-lg px-2 py-1.5",
                          tappable && "cursor-pointer transition hover:bg-slate-50 dark:hover:bg-white/5",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-sm text-slate-900 dark:text-white">{name}</p>
                          {optLabels.length ? <p className="mt-0.5 text-xs text-slate-500">{optLabels.join(", ")}</p> : null}
                          {sub ? <p className="mt-0.5 text-xs text-slate-400">{sub}</p> : null}
                        </div>
                        <p className="shrink-0 text-sm font-semibold text-slate-900 dark:text-white">Rp{formatIDR(total)}</p>
                      </div>
                      {/* Dialog terkontrol utk baris yg dipilih (dibuka dari sheet aksi). */}
                      {itemDialog?.key === rowKey && itemDialog.kind === "swap" && isOpt ? (
                        <SwapPackageButton
                          open
                          onOpenChange={(v) => !v && setItemDialog(null)}
                          bookingId={booking.id}
                          optionId={lastId(line.opt.ids)}
                          currentItemId={line.opt.resource_item_id}
                          currentName={line.opt.item_name}
                          units={Number(line.opt.quantity || 1)}
                          startIso={booking.start_time}
                          tz={bookingTz}
                          sessionActive={status === "active"}
                          packages={extendRules}
                          onChanged={() => fetchDetail("background")}
                        />
                      ) : null}
                      {itemDialog?.key === rowKey && itemDialog.kind === "reduce" ? (
                        <ReduceItemButton
                          open
                          onOpenChange={(v) => !v && setItemDialog(null)}
                          bookingId={booking.id}
                          kind={isOpt ? "option" : "order"}
                          itemId={lastId(isOpt ? line.opt.ids : line.order.ids)}
                          name={name}
                          unitPrice={unit}
                          onChanged={() => fetchDetail("background")}
                        />
                      ) : null}
                    </div>
                  );
                })}
              </div>
            )}
            {hasPromo && !(canManageLiveOrders && Number(booking.loyalty_reward_value || 0) > 0 && !["completed", "cancelled", "canceled", "expired", "rejected", "no_show"].includes(String(booking.status || "").toLowerCase())) ? (
              <div className="flex items-center gap-3 py-1.5 text-sm">
                <p className="min-w-0 flex-1 truncate text-slate-500 dark:text-slate-400">{discountRowLabel}</p>
                <p className="shrink-0 text-emerald-600 dark:text-emerald-400">− Rp{formatIDR(Number(booking.discount_amount || 0))}</p>
              </div>
            ) : null}
            {canManageLiveOrders ? (
              <BookingRewardControl booking={booking} onChanged={() => fetchDetail("background")} />
            ) : null}
            <div className="my-2 border-t border-slate-100 dark:border-white/10" />
            <div className="flex items-center justify-between py-1 text-sm">
              <span className="font-semibold text-slate-900 dark:text-white">Total</span>
              <span className="font-semibold text-slate-900 dark:text-white">Rp{formatIDR(Number(booking.grand_total || 0))}</span>
            </div>
            <div className="flex items-center justify-between py-1 text-sm text-slate-500 dark:text-slate-400">
              <span>Dibayar</span>
              <span>− Rp{formatIDR(Math.min(Number(booking.paid_amount || 0), Number(booking.grand_total || 0)))}</span>
            </div>
            <div
              className={cn(
                "mt-2.5 flex items-center justify-between rounded-xl px-3 py-2.5",
                isPaymentSettled ? "bg-emerald-50 dark:bg-emerald-500/10" : "bg-amber-50 dark:bg-amber-500/10",
              )}
            >
              <span className="text-sm font-semibold text-slate-900 dark:text-white">Sisa</span>
              <span
                className={cn(
                  "text-lg font-bold",
                  isPaymentSettled ? "text-emerald-600 dark:text-emerald-400" : "text-amber-600 dark:text-amber-400",
                )}
              >
                {isPaymentSettled ? "Lunas" : `Rp${formatIDR(realDue)}`}
              </span>
            </div>
          </Card>
          <ActionSheet
            open={itemSheet !== null}
            onClose={() => setItemSheet(null)}
            title={itemSheet?.name}
            items={[
              ...(itemSheet?.canSwap
                ? [{ key: "swap", label: "Ganti paket", icon: Repeat, onClick: () => setItemDialog({ key: itemSheet.key, kind: "swap" }) }]
                : []),
              ...(itemSheet?.canReduce
                ? [{ key: "reduce", label: itemSheet.qty > 1 ? "Kurangi 1" : "Hapus item", icon: Minus, danger: true, onClick: () => setItemDialog({ key: itemSheet.key, kind: "reduce" }) }]
                : []),
            ]}
          />
        </div>

        {/* Pesan/request khusus dari customer saat booking. */}
        {String(booking.customer_note || "").trim() ? (
          <div className="flex gap-3 rounded-xl border border-amber-300/60 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
            <MessageSquareText className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <div className="min-w-0">
              <div className="text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-400">
                Pesan pelanggan
              </div>
              <p className="mt-1 whitespace-pre-line break-words text-sm text-slate-800 dark:text-slate-100">
                {String(booking.customer_note).trim()}
              </p>
            </div>
          </div>
        ) : null}

        {/* Jawaban pertanyaan booking (mis. Jenis Pemotretan). */}
        <BookingAnswersCard
          bookingId={booking.id}
          resourceId={booking.resource_id}
          answers={booking.form_answers}
          canEdit={hasPermission(adminUser, "bookings.update")}
          onChanged={() => fetchDetail("background")}
        />

        {/* Catatan internal - paritas _notesCard mobile (komunikasi antar-shift). */}
        <Card
          onClick={canEditNote ? openNoteDialog : undefined}
          className={cn(
            "rounded-xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]",
            canEditNote && "cursor-pointer transition hover:border-slate-300 dark:hover:border-white/20",
          )}
        >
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

        {/* Riwayat pembayaran - attempt final (terverifikasi / ditolak). */}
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
                const detail = [
                  attempt.reference_code ? `Ref ${attempt.reference_code}` : "",
                  note,
                ]
                  .filter(Boolean)
                  .join(" · ");
                return (
                  <button
                    type="button"
                    key={attempt.id}
                    onClick={() => (attempt.proof_url ? setProofPreview(attempt.proof_url) : setHistoryDetail(attempt))}
                    className="flex w-full items-center gap-3 py-2.5 text-left transition hover:opacity-80"
                    title={detail || undefined}
                  >
                    {/* Ada bukti → thumbnail langsung di baris, klik buka gambar. */}
                    {attempt.proof_url ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={attempt.proof_url}
                        alt="Bukti pembayaran"
                        className="h-10 w-10 shrink-0 rounded-lg border border-slate-200 object-cover dark:border-white/10"
                      />
                    ) : (
                      <span
                        className={cn(
                          "flex h-10 w-10 shrink-0 items-center justify-center rounded-lg",
                          rejected ? "bg-rose-50 text-rose-600 dark:bg-rose-500/10" : "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10",
                        )}
                      >
                        {rejected ? <XCircle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
                      </span>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
                        {attempt.method_label}
                      </p>
                      <p className="mt-0.5 text-xs text-slate-400">
                        {[
                          when ? format(new Date(when), "dd MMM, HH:mm", { locale: localeID }) : "",
                          rejected ? "Ditolak" : "Terverifikasi",
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </p>
                    </div>
                    <p
                      className={cn(
                        "shrink-0 text-sm font-semibold",
                        rejected ? "text-rose-600 line-through dark:text-rose-400" : "text-slate-900 dark:text-white",
                      )}
                    >
                      Rp{formatIDR(Number(attempt.amount || 0))}
                    </p>
                  </button>
                );
              })}
            </div>
          </Card>
        ) : null}

          {/* Aturan harga fleksibel (happy hour / peak) - snapshot booking. */}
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
          {/* Sheet catat pembayaran (DP) - paritas _ManualPaySheet mobile:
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
                const isCashDp = depositMethod === "cash";
                const received = isCashDp ? parseThousands(depositCash) : 0;
                // Tunai selalu ada; metode non-tunai = metode aktif berverifikasi manual.
                const dpMethods = [
                  { code: "cash", display_name: "Tunai (cash)" },
                  ...settleMethods.filter((m) => m.code !== "cash" && m.verification_type !== "auto"),
                ];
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

                      {/* Metode pembayaran - paritas sheet catat DP mobile */}
                      <div>
                        <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-slate-400">
                          Metode pembayaran
                        </p>
                        <div className="mt-2 space-y-2">
                          {dpMethods.map((method) => {
                            const on = depositMethod === method.code;
                            const Icon = paymentMethodIcon(method.code);
                            return (
                              <button
                                key={method.code}
                                type="button"
                                onClick={() => setDepositMethod(method.code)}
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
                                    on ? "text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" : "text-slate-400",
                                  )}
                                />
                                <p
                                  className={cn(
                                    "min-w-0 flex-1 truncate text-sm font-semibold",
                                    on ? "text-[var(--bookinaja-700)] dark:text-white" : "text-slate-900 dark:text-white",
                                  )}
                                >
                                  {method.display_name}
                                </p>
                                {on ? (
                                  <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" />
                                ) : null}
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {/* Uang diterima + kembalian (opsional, display-only) - tunai saja */}
                      {isCashDp ? (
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

                      ) : (
                        <ProofAttach bookingId={String(params.id)} value={depositProof} onChange={setDepositProof} />
                      )}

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
          <Dialog open={qrisClaimOpen} onOpenChange={setQrisClaimOpen}>
            <DialogContent className="sm:max-w-md">
              {qrisClaimOpen && booking?.id ? (
                <QrisClaimPanel
                  claimEndpoint={`/bookings/${booking.id}/qris-claim`}
                  payAmount={Number(claimableQris?.amount || 0)}
                  onClose={() => setQrisClaimOpen(false)}
                  onClaimed={() => {
                    setQrisClaimOpen(false);
                    void fetchDetail("background");
                  }}
                />
              ) : null}
            </DialogContent>
          </Dialog>
          <BookingRefundDialog
            open={refundOpen}
            onOpenChange={setRefundOpen}
            paidAmount={Number(booking?.paid_amount || 0)}
            saving={updating}
            onSubmit={handleMarkRefunded}
          />
          <NoteDialog
            open={noteDialogOpen}
            onOpenChange={setNoteDialogOpen}
            initial={String(booking?.internal_note || "")}
            saving={updating}
            onSave={handleUpdateNote}
          />

          {/* Lightbox bukti bayar - tampil in-place + zoom (paritas InteractiveViewer
              mobile), tanpa pindah halaman/tab. */}
          <Dialog open={!!historyDetail} onOpenChange={(open) => !open && setHistoryDetail(null)}>
            <DialogContent className="rounded-2xl sm:max-w-sm">
              {historyDetail ? (
                <>
                  <DialogHeader className="text-left">
                    <DialogTitle>
                      {historyDetail.method_label}
                      {historyDetail.payment_scope === "settlement" ? " · Pelunasan" : " · DP"}
                    </DialogTitle>
                    <DialogDescription className="text-xl font-bold text-slate-950 dark:text-white">
                      Rp{formatIDR(Number(historyDetail.amount || 0))}
                    </DialogDescription>
                  </DialogHeader>
                  <dl className="space-y-2.5 text-sm">
                    {[
                      ["Status", ["rejected", "failed"].includes(String(historyDetail.status || "").toLowerCase()) ? "Ditolak" : "Terverifikasi"],
                      ["Waktu", historyDetail.verified_at || historyDetail.submitted_at
                        ? format(new Date((historyDetail.verified_at || historyDetail.submitted_at)!), "dd MMM yyyy, HH:mm", { locale: localeID })
                        : ""],
                      ["Ref", historyDetail.reference_code],
                      ["Catatan", historyDetail.payer_note || ""],
                      ["Catatan admin", historyDetail.admin_note || ""],
                    ]
                      .filter(([, v]) => v)
                      .map(([k, v]) => (
                        <div key={k} className="flex gap-3">
                          <dt className="w-24 shrink-0 text-slate-500">{k}</dt>
                          <dd className="min-w-0 break-all font-medium text-slate-900 dark:text-white">{v}</dd>
                        </div>
                      ))}
                  </dl>
                  {historyDetail.proof_url ? (
                    <Button
                      variant="outline"
                      className="mt-1 h-10 w-full rounded-xl"
                      onClick={() => {
                        setProofPreview(historyDetail.proof_url!);
                        setHistoryDetail(null);
                      }}
                    >
                      Lihat bukti
                    </Button>
                  ) : null}
                </>
              ) : null}
            </DialogContent>
          </Dialog>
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

          {/* Sheet Pelunasan - paritas sheet bayar mobile: Total tagihan, metode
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

// Pasang / lepas hadiah stempel pada booking yang belum selesai - hadiah tak
// harus dipilih saat create, dan bisa dipindah ke booking lain tanpa membatalkan.
function BookingRewardControl({ booking, onChanged }: { booking: BookingDetail; onChanged: () => void }) {
  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);
  const status = String(booking.status || "").toLowerCase();
  const open = !["completed", "cancelled", "canceled", "expired", "rejected", "no_show"].includes(status);
  const rewardValue = Number(booking.loyalty_reward_value || 0);
  const attached = rewardValue > 0;
  const customerId = String(booking.customer_id || "");
  const canAttach = open && !attached && Number(booking.discount_amount || 0) <= 0 && !!customerId && Number(booking.grand_total || 0) > 0;
  const [info, setInfo] = useState<{ ready: boolean; value: number; label: string }>({ ready: false, value: 0, label: "" });
  const [confirm, setConfirm] = useState<"attach" | "detach" | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!canAttach) {
      setInfo((p) => (p.ready ? { ...p, ready: false } : p));
      return;
    }
    let alive = true;
    api
      .get("/admin/loyalty/points", { params: { customer_id: customerId } })
      .then((res) => {
        if (!alive) return;
        const d = res.data || {};
        const v = Number(d.reward_value || 0);
        setInfo({ ready: d.reward_available === true && v > 0, value: v, label: String(d.reward_label || "") });
      })
      .catch(() => alive && setInfo({ ready: false, value: 0, label: "" }));
    return () => {
      alive = false;
    };
  }, [canAttach, customerId, booking.discount_amount]);

  const run = async () => {
    const attach = confirm === "attach";
    setBusy(true);
    try {
      if (attach) await api.post(`/bookings/${booking.id}/loyalty-reward`, {});
      else await api.delete(`/bookings/${booking.id}/loyalty-reward`);
      toast.success(attach ? "Hadiah stempel dipakai" : "Hadiah dilepas, bisa dipakai di booking lain");
      setConfirm(null);
      onChanged();
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal memproses hadiah");
    } finally {
      setBusy(false);
    }
  };

  if (!(attached && open) && !(info.ready && canAttach)) return null;
  return (
    <>
      <div className="my-1.5 flex items-center gap-3 rounded-xl border border-emerald-500/25 bg-emerald-50 py-2.5 pl-3 pr-2 dark:bg-emerald-500/10">
        <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-white text-emerald-600 dark:bg-white/10">
          <Gift className="h-4 w-4" />
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold text-slate-900 dark:text-white">
            {attached && open ? "Hadiah stempel" : "Hadiah stempel tersedia"}
          </p>
          <p className="truncate text-xs text-slate-600 dark:text-slate-300">
            {attached && open
              ? "Stempel dipotong saat booking selesai & lunas"
              : `${info.label ? `${info.label} · ` : ""}potong s/d Rp${formatIDR(info.value)}`}
          </p>
        </div>
        {attached && open ? (
          <>
            <span className="shrink-0 text-sm font-semibold text-emerald-600 dark:text-emerald-400">− Rp{formatIDR(rewardValue)}</span>
            <button
              type="button"
              title="Lepas hadiah"
              aria-label="Lepas hadiah"
              onClick={() => setConfirm("detach")}
              className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-slate-400 hover:bg-white hover:text-slate-700 dark:hover:bg-white/10 dark:hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </>
        ) : (
          <Button type="button" size="sm" onClick={() => setConfirm("attach")} className="h-8 shrink-0 bg-emerald-600 px-4 text-white hover:bg-emerald-700">
            Pakai
          </Button>
        )}
      </div>
      <Dialog open={confirm !== null} onOpenChange={(o) => !o && !busy && setConfirm(null)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>{confirm === "attach" ? "Pakai hadiah stempel?" : "Lepas hadiah stempel?"}</DialogTitle>
            <DialogDescription>
              {confirm === "attach"
                ? `${info.label ? `${info.label} · ` : ""}potongan maks Rp${formatIDR(info.value)} dipasang ke booking ini. Stempel baru dipotong saat booking selesai & lunas; hadiah bisa dilepas lagi sebelum itu.`
                : `Potongan Rp${formatIDR(rewardValue)} dihapus dari tagihan dan hadiah kembali bisa dipakai di booking lain.`}
            </DialogDescription>
          </DialogHeader>
          <div className="mt-2 flex gap-2">
            <Button variant="outline" className="flex-1" disabled={busy} onClick={() => setConfirm(null)}>
              Batal
            </Button>
            <Button className="flex-1" disabled={busy} onClick={run}>
              {confirm === "attach" ? "Pakai hadiah" : "Lepas hadiah"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
