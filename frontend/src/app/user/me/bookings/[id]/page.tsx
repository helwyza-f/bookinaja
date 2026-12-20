/* eslint-disable @typescript-eslint/no-explicit-any, react-hooks/exhaustive-deps */
"use client";

import { bookingEndLabel, unitWordFromMinutes } from "@/lib/price-units";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  ArrowLeft,
  Ban,
  MessageSquareText,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Clock3,
  Copy,
  CreditCard,
  Lock,
  Play,
  ReceiptText,
  RotateCcw,
  Star,
  Timer,
  Wallet,
  Zap,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import api from "@/lib/api";
import { PaymentPanel } from "@/components/customer/customer-payment-panel";
import { cn, googleReviewUrl } from "@/lib/utils";
import { format, differenceInSeconds, differenceInMinutes, parseISO } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { setCookie } from "cookies-next";
import { toast } from "sonner";
import { Skeleton } from "@/components/ui/skeleton";
import { clearTenantSession, isTenantAuthError } from "@/lib/tenant-session";
import { BookingLiveController, type BookingLiveHandle } from "@/components/customer/booking-live-controller";
import { ReviewDialog } from "@/components/customer/review-dialog";
import { RescheduleDialog } from "@/components/customer/reschedule-dialog";
import { AddToCalendar } from "@/components/customer/add-to-calendar";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { customerBookingChannel } from "@/lib/realtime/channels";
import {
  BOOKING_EVENT_PREFIXES,
  matchesRealtimePrefix,
} from "@/lib/realtime/event-types";
import { MadeWithBookinaja } from "@/components/tenant/public/made-with-bookinaja";

export default function CustomerBookingDetail() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const [booking, setBooking] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [copied, setCopied] = useState(false);
  const [now, setNow] = useState(new Date());
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const [liveNotice, setLiveNotice] = useState<string | null>(null);
  const [menuItems, setMenuItems] = useState<any[]>([]);
  const [activating, setActivating] = useState(false);
  const [customerId, setCustomerId] = useState("");
  const [, setRefreshing] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  // Pesan untuk bisnis (bisa diubah selama booking belum selesai/batal).
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteDraft, setNoteDraft] = useState("");
  const [savingNote, setSavingNote] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelling, setCancelling] = useState(false);
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [endSessionOpen, setEndSessionOpen] = useState(false);
  const [endingSession, setEndingSession] = useState(false);
  const liveRef = useRef<BookingLiveHandle>(null);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [existingReview, setExistingReview] = useState<{ rating: number; comment: string } | null>(null);
  // Metode bayar disembunyikan sampai user menekan CTA (mirror mobile:
  // ringkasan + "Lanjutkan pembayaran" → langkah pilih metode).
  const [showPay, setShowPay] = useState(false);
  // Pratinjau bukti pembayaran (lightbox) - paritas mobile "ketuk bukti".
  const [proofPreview, setProofPreview] = useState<string | null>(null);
  const lastRealtimeToastRef = useRef("");
  const hasLoadedRef = useRef(false);
  const detailRefreshTimerRef = useRef<number | null>(null);
  const liveRefreshTimerRef = useRef<number | null>(null);

  const resolveCustomerId = (payload: any) => {
    return String(payload?.customer?.id || payload?.customer_id || payload?.id || "");
  };

  useEffect(() => {
    const notice = String(searchParams.get("notice") || "").trim();
    if (!notice) return;
    if (notice === "settlement_locked") {
      setPaymentNotice("Pelunasan baru tersedia setelah sesi selesai. Akhiri sesi dulu lalu lanjut ke halaman pelunasan.");
      return;
    }
    if (notice === "no_balance_due") {
      setPaymentNotice("Booking ini sudah tidak memiliki sisa tagihan untuk dilunasi.");
      return;
    }
    if (notice === "deposit_not_required") {
      setPaymentNotice("Booking ini tidak membutuhkan DP. Kamu bisa langsung pantau sesi dari halaman ini.");
      return;
    }
    if (notice === "deposit_unavailable") {
      setPaymentNotice("Halaman DP hanya tersedia sebelum pembayaran DP tercatat.");
      return;
    }
    if (notice === "deposit_methods_unavailable") {
      setPaymentNotice("Tenant belum menyiapkan metode pembayaran untuk DP.");
      return;
    }
    if (notice === "settlement_methods_unavailable") {
      setPaymentNotice("Tenant belum menyiapkan metode pembayaran untuk pelunasan.");
    }
  }, [searchParams]);

  const fetchDetail = useCallback(async (mode: "initial" | "background" = "initial") => {
    const background = mode === "background" && hasLoadedRef.current;
    try {
      if (background) setRefreshing(true);
      const res = await api.get(`/user/me/bookings/${params.id}`);
      setBooking(res.data);
      hasLoadedRef.current = true;
      return res.data;
    } catch (err) {
      if (isTenantAuthError(err)) {
        clearTenantSession({ keepTenantSlug: true });
        router.replace("/user/login");
        return;
      }
      if (!background) {
        toast.error("Gagal memuat tiket booking");
        router.replace("/user/me");
      }
    } finally {
      if (background) {
        setRefreshing(false);
      } else {
        setLoading(false);
      }
    }
  }, [params.id, router]);

  const fetchMenuItems = useCallback(async (slug?: string) => {
    const enableFnb = booking?.controller_features?.enable_fnb !== false;
    if (!enableFnb) {
      setMenuItems([]);
      return;
    }
    try {
      const menuRes = await api.get("/customer/fnb", {
        params: { booking_id: params.id, ...(slug ? { slug } : {}) },
      });
      const items = Array.isArray(menuRes.data) ? menuRes.data : [];
      if (items.length > 0 || !slug) {
        setMenuItems(items);
        return;
      }

      const fallbackRes = await api.get("/public/fnb", { params: { slug } });
      setMenuItems(Array.isArray(fallbackRes.data) ? fallbackRes.data : []);
    } catch {
      if (!slug) {
        setMenuItems([]);
        return;
      }
      try {
        const fallbackRes = await api.get("/public/fnb", { params: { slug } });
        setMenuItems(Array.isArray(fallbackRes.data) ? fallbackRes.data : []);
      } catch {
        setMenuItems([]);
      }
    }
  }, [booking?.controller_features?.enable_fnb, params.id]);

  const fetchLiveContext = useCallback(async () => {
    const status = String(booking?.status || "").toLowerCase();
    if (status !== "active" && status !== "ongoing") {
      setLiveNotice(null);
      return;
    }
    try {
      const res = await api.get(`/user/me/bookings/${params.id}/context`);
      if (res.data?.booking) {
        setBooking((prev: any) => ({
          ...(prev || {}),
          ...res.data.booking,
        }));
      }
      setLiveNotice(null);
    } catch (err: any) {
      const message = String(err?.response?.data?.error || "");
      if (message) setLiveNotice(message);
    }
  }, [booking?.status, params.id]);

  const scheduleDetailRefresh = useCallback(
    (delay = 300) => {
      if (detailRefreshTimerRef.current !== null) {
        window.clearTimeout(detailRefreshTimerRef.current);
      }
      detailRefreshTimerRef.current = window.setTimeout(() => {
        detailRefreshTimerRef.current = null;
        void fetchDetail("background");
      }, delay);
    },
    [fetchDetail],
  );

  const scheduleLiveContextRefresh = useCallback(
    (delay = 450) => {
      if (liveRefreshTimerRef.current !== null) {
        window.clearTimeout(liveRefreshTimerRef.current);
      }
      liveRefreshTimerRef.current = window.setTimeout(() => {
        liveRefreshTimerRef.current = null;
        void fetchLiveContext();
      }, delay);
    },
    [fetchLiveContext],
  );

  useEffect(() => {
    if (!params.id) return;
    let cancelled = false;
    const token =
      typeof window !== "undefined"
        ? new URLSearchParams(window.location.search).get("token") ||
          new URLSearchParams(window.location.search).get("code")
        : null;

    const bootstrap = async () => {
      if (token) {
        try {
          const res = await api.post("/public/bookings/exchange", { code: token });
          if (cancelled) return;

          if (!res.data?.customer_token) {
            throw new Error("Akses booking tidak valid");
          }

          setCookie("customer_auth", res.data.customer_token);
          window.history.replaceState(null, "", window.location.pathname);
        } catch (error: unknown) {
          if (cancelled) return;
          const message =
            (error as { response?: { data?: { error?: string } } })?.response?.data?.error ||
            "Gagal memverifikasi akses booking";
          toast.error(message);
          router.replace("/user/login");
          return;
        }
      }

      if (cancelled) return;

      const detail = await fetchDetail("initial");
      try {
        const meRes = await api.get("/me");
        if (!cancelled) setCustomerId(resolveCustomerId(meRes.data));
      } catch {
        if (!cancelled) setCustomerId("");
      }

      const currentSlug = detail?.tenant_slug;
      await fetchMenuItems(currentSlug || booking?.tenant_slug);
      await fetchLiveContext();

      if (cancelled) return;

      const clock = setInterval(() => setNow(new Date()), 1000);
      return () => clearInterval(clock);
    };

    let cleanup: (() => void) | void;
    void bootstrap().then((result) => {
      cleanup = result;
    });

    return () => {
      cancelled = true;
      if (detailRefreshTimerRef.current !== null) {
        window.clearTimeout(detailRefreshTimerRef.current);
        detailRefreshTimerRef.current = null;
      }
      if (liveRefreshTimerRef.current !== null) {
        window.clearTimeout(liveRefreshTimerRef.current);
        liveRefreshTimerRef.current = null;
      }
      if (cleanup) cleanup();
    };
  }, [fetchDetail, fetchLiveContext, fetchMenuItems, params.id]);

  useRealtime({
    enabled: Boolean(customerId && params.id),
    channels:
      customerId && params.id
        ? [customerBookingChannel(customerId, String(params.id))]
        : [],
    onEvent: (event) => {
      if (!matchesRealtimePrefix(event.type, BOOKING_EVENT_PREFIXES)) return;
      setBooking((prev: any) =>
        prev
          ? {
              ...prev,
              status: event.summary?.status ?? prev.status,
              payment_status: event.summary?.payment_status ?? prev.payment_status,
              grand_total: event.summary?.grand_total ?? prev.grand_total,
              balance_due: event.summary?.balance_due ?? prev.balance_due,
            }
          : prev,
      );
      const eventKey = `${event.type}:${event.entity_id || ""}:${event.occurred_at || ""}`;
      if (lastRealtimeToastRef.current !== eventKey) {
        lastRealtimeToastRef.current = eventKey;
        if (event.type === "payment.dp.paid") {
          toast.success("DP sudah diterima");
        } else if (event.type === "payment.awaiting_verification") {
          toast.message("Pembayaran menunggu verifikasi admin");
        } else if (event.type === "payment.manual.rejected") {
          toast.error("Pembayaran manual ditolak admin");
        } else if (
          event.type === "payment.settlement.paid" ||
          event.type === "payment.cash.settled"
        ) {
          toast.success("Pembayaran booking sudah lunas");
        } else if (event.type === "session.activated") {
          toast.success("Sesi berhasil dimulai");
        } else if (event.type === "session.completed") {
          toast.message("Sesi sudah selesai");
        } else if (event.type === "order.fnb.added") {
          toast.message("Pesanan Menu berhasil masuk");
        } else if (event.type === "order.addon.added") {
          toast.message("Add-on berhasil ditambahkan");
        }
      }
      scheduleDetailRefresh();
      scheduleLiveContextRefresh();
    },
    onReconnect: () => {
      scheduleDetailRefresh(150);
      scheduleLiveContextRefresh(250);
    },
  });

  const isActiveStatus = useMemo(
    () => booking?.status === "active" || booking?.status === "ongoing",
    [booking],
  );

  const depositAmount = Number(booking?.deposit_amount || 0);
  const paidAmount = Number(booking?.paid_amount || 0);
  const paymentStatus = String(booking?.payment_status || "").toLowerCase();
  // Sisa NYATA = total − dibayar (sama dgn admin & nominal yang ditagih server).
  // balance_due backend = total − max(dibayar, DP) → booking Tanpa DP tampil setengah.
  const balanceDue =
    paymentStatus === "settled" ? 0 : Math.max(Number(booking?.grand_total || 0) - paidAmount, 0);
  const sessionStatus = String(booking?.status || "").toLowerCase();

  // Muat ulasan yg sudah ada (jika booking selesai) → tombol jadi "Ubah ulasan".
  useEffect(() => {
    if (sessionStatus !== "completed") return;
    let cancelled = false;
    api
      .get(`/user/me/bookings/${params.id}/review`)
      .then((res) => {
        const r = res.data?.review || res.data;
        if (!cancelled && r && typeof r.rating === "number") {
          setExistingReview({ rating: r.rating, comment: r.comment || "" });
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [sessionStatus, params.id]);

  const paymentAttempts = useMemo(
    () => booking?.payment_attempts || [],
    [booking?.payment_attempts],
  );
  const pendingManualDpAttempt = useMemo(
    () =>
      paymentAttempts.find(
        (item: any) =>
          item?.payment_scope === "deposit" &&
          (item?.status === "submitted" || item?.status === "awaiting_verification"),
      ),
    [paymentAttempts],
  );
  const pendingManualSettlementAttempt = useMemo(
    () =>
      paymentAttempts.find(
        (item: any) =>
          item?.payment_scope === "settlement" &&
          (item?.status === "submitted" || item?.status === "awaiting_verification"),
      ),
    [paymentAttempts],
  );
  const hasPromo = useMemo(
    () =>
      Number(booking?.discount_amount || 0) > 0 &&
      String(booking?.promo_code || "").trim() !== "",
    [booking?.discount_amount, booking?.promo_code],
  );

  const paymentLabel = useMemo(() => {
    if (paymentStatus === "settled") return "Lunas";
    if (paymentStatus === "awaiting_verification") return "Menunggu Verifikasi";
    if (paymentStatus === "partial_paid") return balanceDue > 0 ? "Menunggu pelunasan" : "DP masuk";
    if (paymentStatus === "paid") return balanceDue > 0 ? "Menunggu pelunasan" : "Lunas";
    // Admin "jalankan tanpa DP" → tagihan dibayar di lokasi (paritas mobile).
    if (paymentStatus === "pending" && booking?.deposit_override_active) return "Bayar di tempat";
    if (paymentStatus === "pending") return "Menunggu Pembayaran";
    if (paymentStatus === "expired") return "Kadaluarsa";
    if (paymentStatus === "refunded") return "Dana dikembalikan";
    if (paymentStatus === "failed") return "Gagal";
    return "Menunggu Pembayaran";
  }, [paymentStatus, balanceDue, booking?.deposit_override_active]);

  const sessionLabel = useMemo(() => {
    if (sessionStatus === "active" || sessionStatus === "ongoing") return "Berjalan";
    if (sessionStatus === "completed") return "Selesai";
    if (sessionStatus === "confirmed") return "Siap mulai";
    if (sessionStatus === "cancelled") return "Dibatalkan";
    return "Menunggu";
  }, [sessionStatus]);

  const paymentStateTone =
    paymentStatus === "settled" || (paymentStatus === "paid" && balanceDue === 0)
      ? "bg-emerald-500 text-white"
      : paymentStatus === "partial_paid" || paymentStatus === "paid"
        ? "bg-blue-600 text-white"
        : paymentStatus === "awaiting_verification"
          ? "bg-amber-500 text-white"
          : paymentStatus === "expired" || paymentStatus === "failed"
            ? "bg-red-500 text-white"
            : "bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-200";

  const countdownData = useMemo(() => {
    if (!booking) return null;
    const start = parseISO(booking.start_time);
    const end = parseISO(booking.end_time);

    if (isActiveStatus) {
      const diff = differenceInSeconds(end, now);
      return {
        type: "LIVE",
        label: "Sisa waktu sesi",
        h: String(Math.max(0, Math.floor(diff / 3600))).padStart(2, "0"),
        m: String(Math.max(0, Math.floor((diff % 3600) / 60))).padStart(2, "0"),
        s: String(Math.max(0, diff % 60)).padStart(2, "0"),
        isCritical: diff < 300,
      };
    }

    if (
      now < start &&
      !["completed", "cancelled", "active", "ongoing"].includes(String(booking.status))
    ) {
      const diff = differenceInSeconds(start, now);
      return {
        type: "WAITING",
        label: "Mulai dalam",
        h: String(Math.floor(diff / 3600)).padStart(2, "0"),
        m: String(Math.floor((diff % 3600) / 60)).padStart(2, "0"),
        s: String(diff % 60).padStart(2, "0"),
      };
    }
    return null;
  }, [booking, now, isActiveStatus]);

  const groupedOptions = useMemo(() => {
    if (!booking?.options) return [];
    const groups = booking.options.reduce((acc: any, item: any) => {
      const key = `${String(item.item_name || "").trim().toLowerCase()}::${item.item_type || ""}`;
      if (!acc[key]) {
        acc[key] = {
          ...item,
          quantity: Number(item.quantity || 0),
          totalPrice: Number(item.price_at_booking || 0),
        };
      } else {
        acc[key].quantity += Number(item.quantity || 0);
        acc[key].totalPrice += Number(item.price_at_booking || 0);
      }
      return acc;
    }, {});

    return Object.values(groups).map((item: any) => ({
      ...item,
      unitPrice:
        Number(item.unit_price || 0) ||
        Number(item.totalPrice || 0) / Math.max(Number(item.quantity || 1), 1),
    }));
  }, [booking?.options]);

  const groupedMainOptions = useMemo(
    () =>
      // Semua selain add-on: paket, tambah durasi, & biaya lain dari admin
      // (item_type "custom") - sama dengan Rincian di detail admin.
      groupedOptions.filter(
        (item: any) => !["add_on", "addon"].includes(String(item.item_type || "").toLowerCase()),
      ),
    [groupedOptions],
  );

  const groupedAddonOptions = useMemo(
    () =>
      groupedOptions.filter(
        (item: any) => ["add_on", "addon"].includes(String(item.item_type || "").toLowerCase()),
      ),
    [groupedOptions],
  );

  const groupedOrders = useMemo(() => {
    if (!booking?.orders) return [];
    const groups = booking.orders.reduce((acc: any, item: any) => {
      const key = String(item.item_name || "").trim().toLowerCase();
      if (!acc[key]) {
        acc[key] = {
          ...item,
          quantity: Number(item.quantity || 0),
          subtotal: Number(item.subtotal || 0),
        };
      } else {
        acc[key].quantity += Number(item.quantity || 0);
        acc[key].subtotal += Number(item.subtotal || 0);
      }
      return acc;
    }, {});
    return Object.values(groups);
  }, [booking?.orders]);
  const enableFnb = booking?.controller_features?.enable_fnb !== false;
  const enableAddons = booking?.controller_features?.enable_addons !== false;
  const orderedLines = useMemo(() => {
    const t = (o: any) => String(o.item_type || "").toLowerCase();
    const isMain = (o: any) => ["main_option", "console_option", "main"].includes(t(o));
    const isAddon = (o: any) => t(o) === "add_on" || t(o) === "addon";
    const pre = groupedOptions.filter((o: any) => !o.post_session);
    const opt = (o: any) => ({ kind: "option", item: o, main: isMain(o) });
    return [
      ...pre.filter(isMain).map(opt),
      ...pre.filter(isAddon).map(opt),
      ...groupedOrders.map((o: any) => ({ kind: "order", item: o, main: false })),
      ...pre.filter((o: any) => !isMain(o) && !isAddon(o)).map(opt),
      ...groupedOptions.filter((o: any) => o.post_session).map(opt),
    ];
  }, [groupedOptions, groupedOrders]);
  const hasAddonSnapshot = groupedAddonOptions.length > 0;
  const hasFnbSnapshot = groupedOrders.length > 0;

  const copyMagicLink = () => {
    const url = window.location.href;
    if (navigator.clipboard) {
      navigator.clipboard.writeText(url);
      setCopied(true);
      toast.success("Tautan booking disalin");
      setTimeout(() => setCopied(false), 2000);
    }
  };

  const getUnitLabel = (duration: number) => {
    const w = unitWordFromMinutes(duration);
    return w.charAt(0).toUpperCase() + w.slice(1);
  };

  const handleActivateSession = async () => {
    setActivating(true);
    try {
      await api.post(`/user/me/bookings/${params.id}/activate`);
      // Sukses cukup lewat toast (paritas mobile) - tak perlu banner persist yg
      // memperpanjang halaman; countdown LIVE di hero sudah jadi penanda aktif.
      toast.success("Sesi berhasil diaktifkan");
      await fetchDetail();
      await fetchLiveContext();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Gagal mengaktifkan sesi");
    } finally {
      setActivating(false);
    }
  };

  const handleAddFnb = async (cartItems: any[]) => {
    for (const item of cartItems) {
      await api.post(`/user/me/bookings/${params.id}/orders`, {
        fnb_item_id: item.id,
        quantity: item.quantity,
        ...(item.choice_ids?.length ? { choice_ids: item.choice_ids } : {}),
      });
    }
    toast.success("Pesanan Menu ditambahkan");
    await fetchDetail();
  };

  const handleAddons = async (cartItems: any[]) => {
    for (const item of cartItems) {
      for (let i = 0; i < item.quantity; i++) {
        await api.post(`/user/me/bookings/${params.id}/addons`, {
          item_id: item.id,
        });
      }
    }
    toast.success("Add-on ditambahkan");
    await fetchDetail();
  };

  const handleExtend = async (count: number) => {
    await api.post(`/user/me/bookings/${params.id}/extend`, {
      additional_duration: count,
    });
    toast.success("Sesi diperpanjang");
    await fetchDetail();
  };

  const handleCompleteSession = async () => {
    try {
      await api.post(`/user/me/bookings/${params.id}/complete`);
      setPaymentNotice("Sesi telah diakhiri. Cek pelunasan di bagian pembayaran.");
      toast.success("Sesi berhasil diakhiri");
      await fetchDetail();
      await fetchLiveContext();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Gagal mengakhiri sesi");
    }
  };

  const handleCancelBooking = async () => {
    if (booking?.cancel_require_reason && !cancelReason.trim()) {
      toast.error("Alasan pembatalan wajib diisi");
      return;
    }
    setCancelling(true);
    try {
      await api.post(`/user/me/bookings/${params.id}/cancel`, {
        reason: cancelReason.trim(),
      });
      toast.success("Booking dibatalkan");
      setCancelOpen(false);
      setCancelReason("");
      await fetchDetail();
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Gagal membatalkan booking");
    } finally {
      setCancelling(false);
    }
  };

  if (loading) return <TicketSkeleton />;
  if (!booking) return null;

  const hasPaidDp =
    paymentStatus === "partial_paid" ||
    paymentStatus === "paid" ||
    paymentStatus === "settled" ||
    depositAmount === 0;
  const isTimeReached = now >= new Date(booking?.start_time || "");
  const bookingReference = String(booking?.id || "").slice(0, 8).toUpperCase();
  // Aktivasi hanya relevan setelah bayar - sebelum itu screen fokus pembayaran
  // (mirror mobile: tanpa kartu aktivasi "Tertahan").
  const shouldShowActivation =
    hasPaidDp && !isActiveStatus && sessionStatus !== "completed" && sessionStatus !== "cancelled";

  const isFullMode = String(booking?.payment_mode || "").toLowerCase() === "full";
  const depositLabel = isFullMode ? "Bayar Penuh" : "Bayar DP";
  const depositText = isFullMode ? "Pembayaran" : "DP";
  
  const paymentGuidance =
    depositAmount > 0
      ? paymentStatus === "awaiting_verification"
        ? `${depositText} menunggu verifikasi. Ref ${pendingManualDpAttempt?.reference_code || "-"}.`
        : paymentStatus === "pending" && booking?.deposit_override_active
          ? `Admin mengizinkan booking ini tanpa ${depositText}. Bayar Rp ${Math.max(Number(booking?.grand_total || 0) - paidAmount, 0).toLocaleString("id-ID")} langsung di tempat saat datang.`
          : paymentStatus === "pending" && sessionStatus === "confirmed"
            ? `Booking sudah dikonfirmasi admin. Bayar ${depositText} Rp ${depositAmount.toLocaleString("id-ID")} untuk mengamankan jadwalmu.`
            : paymentStatus === "pending"
              ? `${depositText} Rp ${depositAmount.toLocaleString("id-ID")} belum dibayar.`
          : `${depositText} sudah masuk.`
      : `Tanpa ${depositText}.`;

  // Surface pembayaran inline (mirror mobile): DP saat menunggu, pelunasan saat
  // sesi selesai. Bila tak ada, panel tak muncul (fokus ke sesi).
  const paySurface =
    // DP di-override admin → tak ada pembayaran di muka (bayar di tempat).
    paymentStatus === "pending" && depositAmount > 0 && !booking?.deposit_override_active
      ? {
          scope: "deposit" as const,
          amount: depositAmount,
          methods: (booking?.payment_methods || []).filter(
            (m: { code?: string }) => String(m.code || "").toLowerCase() !== "cash",
          ),
        }
      : sessionStatus === "completed" && balanceDue > 0
        ? {
            scope: "settlement" as const,
            amount: balanceDue,
            methods: booking?.payment_methods || [],
          }
        : null;

  return (
    <div className="mx-auto max-w-3xl space-y-3">
      <div className="flex items-center justify-between gap-2">
        <Button
          variant="ghost"
          className="h-10 rounded-xl px-3"
          onClick={() => router.push("/user/me/active")}
        >
          <ArrowLeft className="mr-2 h-4 w-4" />
          Aktivitas
        </Button>
        <Button
          variant="outline"
          size="icon"
          className="h-10 w-10 rounded-2xl"
          onClick={copyMagicLink}
        >
          {copied ? (
            <CheckCircle2 className="h-4 w-4 text-emerald-500" />
          ) : (
            <Copy className="h-4 w-4" />
          )}
        </Button>
      </div>

      <div className="space-y-4">
        {/* Hero gelap ala mobile: chip status di atas, tanggal/jam translucent. */}
        <div className="rounded-2xl bg-gradient-to-br from-[#1e50c8] to-[#17347f] p-4 text-white shadow-sm">
          <div className="flex flex-wrap gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
              <span className={cn("h-1.5 w-1.5 rounded-full", isActiveStatus ? "bg-emerald-300" : "bg-amber-300")} />
              {sessionLabel}
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-1 text-[11px] font-semibold">
              <span className={cn("h-1.5 w-1.5 rounded-full", hasPaidDp && balanceDue <= 0 ? "bg-emerald-300" : "bg-amber-300")} />
              {paymentLabel}
            </span>
          </div>
          <h1 className="mt-3 line-clamp-2 text-xl font-semibold tracking-tight">
            {booking.resource_name}
          </h1>
          <p className="mt-1 truncate text-[13px] text-white/70">
            {booking.tenant_name || "Bookinaja"} · Ref {bookingReference}
          </p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-2xl bg-white/12 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-white/70">
                <CalendarDays className="h-3.5 w-3.5" /> Tanggal
              </div>
              <p className="mt-1 text-sm font-semibold">
                {format(parseISO(booking.start_time), "EEE, dd MMM yyyy", { locale: idLocale })}
              </p>
            </div>
            <div className="rounded-2xl bg-white/12 px-3 py-2.5">
              <div className="flex items-center gap-1.5 text-[11px] text-white/70">
                <Clock3 className="h-3.5 w-3.5" /> Jam
              </div>
              <p className="mt-1 text-sm font-semibold">
                {format(parseISO(booking.start_time), "HH:mm")} - {bookingEndLabel(booking.start_time, booking.end_time)}
              </p>
            </div>
          </div>

          {/* Countdown = pill ringkas di hero (paritas mobile "Sisa H:MM:SS"). */}
          {hasPaidDp && countdownData ? (
            <div className="mt-3 inline-flex items-center gap-2 rounded-2xl bg-white/12 px-3 py-2">
              <Clock3 className="h-4 w-4 text-white/80" />
              <span className="text-[13px] font-semibold text-white/80">
                {countdownData.type === "LIVE" ? "Sisa" : countdownData.label}
              </span>
              <span
                className={cn(
                  "text-base font-semibold tabular-nums",
                  countdownData.type === "LIVE" && countdownData.isCritical && "text-amber-300",
                )}
              >
                {countdownData.h}:{countdownData.m}:{countdownData.s}
              </span>
            </div>
          ) : null}
        </div>

        {!hasPaidDp &&
        sessionStatus !== "cancelled" &&
        balanceDue > 0 &&
        String(booking?.status) === "pending" &&
        !booking?.deposit_override_active &&
        booking?.hold_until &&
        parseISO(booking.hold_until) > now &&
        paymentStatus !== "awaiting_verification" ? (
          // Belum bayar → fokus pembayaran (mirror mobile): notice slot dikunci.
          // Batas = hold_until (dibuat+15mnt), BUKAN jam mulai sesi.
          <div className="rounded-2xl border border-amber-200 bg-amber-50 p-4 dark:border-amber-500/20 dark:bg-amber-500/10">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-300">
              <Lock className="h-3.5 w-3.5" />
              Slot dikunci sementara
            </div>
            <p className="mt-2 text-sm leading-6 text-amber-800 dark:text-amber-100">
              Selesaikan pembayaran sebelum{" "}
              <span className="font-semibold">
                {format(parseISO(booking.hold_until), "HH:mm")}
              </span>
              {(() => {
                const mins = differenceInMinutes(parseISO(booking.hold_until), now);
                return mins > 0 ? ` (±${mins} menit lagi)` : "";
              })()}
              , atau slot dilepas otomatis untuk orang lain.
            </p>
          </div>
        ) : null}

        {String(booking?.status) === "cancelled" &&
        String(booking?.cancellation_reason || "").trim() ? (
          // Alasan pembatalan - paritas mobile (kartu "Alasan pembatalan").
          <div className="rounded-2xl border border-rose-200 bg-rose-50 p-4 dark:border-rose-500/20 dark:bg-rose-500/10">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.18em] text-rose-700 dark:text-rose-300">
              <Ban className="h-3.5 w-3.5" />
              Alasan pembatalan
            </div>
            <p className="mt-2 text-sm leading-6 text-rose-800 dark:text-rose-100">
              {String(booking.cancellation_reason)}
            </p>
          </div>
        ) : null}

        {paymentNotice ? (
          <NoticeCard tone="emerald">{paymentNotice}</NoticeCard>
        ) : null}

        {liveNotice ? <NoticeCard tone="amber">{liveNotice}</NoticeCard> : null}

        {booking?.tenant_id ? (
          <BookingLoyaltyStrip
            tenantId={String(booking.tenant_id)}
            earned={sessionStatus === "completed" && (paymentStatus === "settled" || paymentStatus === "paid")}
            grandTotal={Number(booking.grand_total || 0)}
            bookingId={String(booking.id)}
            rewardAttached={Number(booking.loyalty_reward_value || 0) > 0}
            canUseReward={
              !["completed", "cancelled", "rejected", "expired", "no_show"].includes(String(booking.status)) &&
              Number(booking.balance_due ?? booking.grand_total ?? 0) > 0
            }
            canReleaseReward={
              !["completed", "cancelled", "rejected", "expired", "no_show"].includes(String(booking.status))
            }
            onChanged={() => void fetchDetail("background")}
          />
        ) : null}

        {shouldShowActivation ? (
          <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                  Aktivasi sesi
                </p>
                <p className="mt-2 text-sm leading-6 text-slate-700 dark:text-slate-200">
                  {!hasPaidDp
                    ? `${depositLabel} Rp ${depositAmount.toLocaleString("id-ID")} dulu untuk mengaktifkan.`
                    : !isTimeReached
                      ? "Belum masuk jam mulai."
                      : "Siap diaktifkan."}
                </p>
              </div>
              <Badge className="border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200">
                {hasPaidDp ? "Siap" : "Tertahan"}
              </Badge>
            </div>
            <Button
              onClick={handleActivateSession}
              disabled={activating || !hasPaidDp || !isTimeReached}
              className="mt-4 h-12 w-full rounded-xl bg-emerald-600 text-white hover:bg-emerald-500 disabled:bg-slate-300 disabled:text-slate-500 dark:disabled:bg-white/10"
            >
              <Zap className="mr-2 h-4 w-4" />
              {activating ? "Mengaktifkan..." : "Aktifkan"}
            </Button>
            {booking?.can_customer_cancel ? (
              <Button
                variant="ghost"
                onClick={() => setCancelOpen(true)}
                className="mt-2 h-11 w-full rounded-xl text-rose-600 hover:bg-rose-50 hover:text-rose-700 dark:text-rose-400 dark:hover:bg-rose-500/10"
              >
                <Ban className="mr-2 h-4 w-4" />
                Batalkan booking
              </Button>
            ) : null}
          </Card>
        ) : null}

        {/* Aksi sesi (paritas mobile): hanya saat sesi aktif, tanpa kartu
            pembungkus: baris tombol Tambah Menu + Add-on. Perpanjang & Selesai
            sesi ada di sticky action bar bawah. */}
        {hasPaidDp && isActiveStatus ? (
          <BookingLiveController
            ref={liveRef}
            active={isActiveStatus}
            booking={booking}
            menuItems={enableFnb ? menuItems : []}
            addonItems={enableAddons ? booking?.resource_addons || [] : []}
            enableFnb={enableFnb}
            enableAddons={enableAddons}
            onExtend={handleExtend}
            onOrderFnb={handleAddFnb}
            onOrderAddon={handleAddons}
            onComplete={handleCompleteSession}
            completeInline={false}
            extendInline={false}
          />
        ) : null}

        {/* Ubah jadwal mandiri (paritas mobile) - hanya bila tenant izinkan &
            sesi belum berjalan. */}
        {booking?.can_customer_reschedule && !isActiveStatus ? (
          <Button
            variant="outline"
            onClick={() => setRescheduleOpen(true)}
            className="h-12 w-full rounded-xl border-[var(--bookinaja-300)] text-[var(--bookinaja-700)] dark:border-[var(--bookinaja-500)]/40 dark:text-[var(--bookinaja-200)]"
          >
            <CalendarDays className="mr-2 h-4 w-4" />
            Ubah jadwal
          </Button>
        ) : null}

        {/* Simpan ke kalender pelanggan - hanya booking yang masih akan datang. */}
        {booking &&
        !["cancelled", "completed", "expired", "no_show"].includes(String(booking.status)) &&
        new Date(booking.end_time).getTime() > Date.now() ? (
          <AddToCalendar
            filename={`booking-${bookingReference}.ics`}
            event={{
              uid: String(booking.id),
              title: `${booking.resource_name} · ${booking.tenant_name || "Bookinaja"}`,
              start: booking.start_time,
              end: booking.end_time,
              details: `Booking ${bookingReference} di ${booking.tenant_name || "Bookinaja"}.\nDetail: ${typeof window !== "undefined" ? window.location.href : ""}`,
              location: booking.tenant_name || undefined,
            }}
          />
        ) : null}

        <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                Rincian
              </p>
            </div>
            <Badge className="border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200">
                {groupedMainOptions.length + ((enableAddons || hasAddonSnapshot) ? groupedAddonOptions.length : 0) + ((enableFnb || hasFnbSnapshot) ? groupedOrders.length : 0)} item
            </Badge>
          </div>

          {/* Satu daftar seperti struk (paritas mobile): paket → add-on → F&B →
              biaya lain → tambahan setelah sesi. */}
          <div className="mt-2 divide-y divide-slate-100 dark:divide-white/5">
            {orderedLines.length ? (
              orderedLines.map((line: any) =>
                line.kind === "order" ? (
                  <LineRow
                    key={`f-${String(line.item.item_name || "").toLowerCase()}`}
                    title={line.item.item_name}
                    subtitle={`${line.item.quantity} porsi · Rp ${Number(line.item.price_at_purchase || 0).toLocaleString("id-ID")}`}
                    value={`Rp ${Number(line.item.subtotal || 0).toLocaleString("id-ID")}`}
                  />
                ) : (
                  <LineRow
                    key={`o-${line.item.item_name}-${line.item.item_type}`}
                    title={`${line.item.item_name}${line.item.post_session ? " · setelah sesi" : ""}`}
                    subtitle={`${line.item.quantity} ${line.main ? getUnitLabel(booking.unit_duration) : "unit"} · Rp ${Number(line.item.unitPrice || 0).toLocaleString("id-ID")}`}
                    value={`Rp ${Number(line.item.totalPrice || 0).toLocaleString("id-ID")}`}
                  />
                ),
              )
            ) : (
              <p className="py-2 text-xs text-slate-400 dark:text-slate-500">Belum ada item.</p>
            )}
          </div>
        </Card>

        <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                Pembayaran
              </p>
            </div>
            <Badge className={cn("border-none", paymentStateTone)}>{paymentLabel}</Badge>
          </div>

          <div className="mt-4 grid grid-cols-3 gap-2">
            <MiniStat
              icon={ReceiptText}
              label="Total"
              value={`Rp ${Number(booking.grand_total || 0).toLocaleString("id-ID")}`}
            />
            <MiniStat
              icon={Wallet}
              label="Dibayar"
              value={`Rp ${paidAmount.toLocaleString("id-ID")}`}
            />
            <MiniStat
              icon={CreditCard}
              label="Sisa"
              // Sisa = yang benar-benar belum dibayar (total − dibayar), paritas
              // admin. balance_due backend = porsi pelunasan setelah DP, jadi
              // sebelum DP masuk ia tampak "Rp 250rb" padahal belum bayar apa pun.
              value={`Rp ${Math.max(Number(booking.grand_total || 0) - paidAmount, 0).toLocaleString("id-ID")}`}
            />
          </div>

          <div className="mt-4 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm font-medium text-slate-700 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-200">
            {paymentGuidance}
          </div>

          {/* Hanya relevan setelah pembayaran awal dilakukan (sisa = perpanjangan
              durasi). Saat masih menunggu bayar pertama (paidAmount 0), warning ini
              menyesatkan → sembunyikan. */}
          {isFullMode && balanceDue > 0 && paidAmount > 0 ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
              Perpanjangan durasi menambah tagihan{" "}
              <span className="font-semibold">Rp {balanceDue.toLocaleString("id-ID")}</span>. Dibayar
              di lokasi, atau lewat pelunasan setelah sesi selesai.
            </div>
          ) : null}

          {hasPromo ? (
            <div className="mt-3 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 dark:border-emerald-500/20 dark:bg-emerald-500/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-emerald-700 dark:text-emerald-200">
                    Promo
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                    {booking.promo_code}
                  </p>
                </div>
                <Badge className="border-none bg-emerald-600 text-white">
                  -Rp {Number(booking.discount_amount || 0).toLocaleString("id-ID")}
                </Badge>
              </div>
            </div>
          ) : null}

          {Number(booking.pricing_rule_discount || 0) !== 0 ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-500/20 dark:bg-amber-500/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-700 dark:text-amber-200">
                    Aturan harga
                  </p>
                  <p className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
                    {((booking.pricing_rule_snapshot as { name?: string }[] | null) || [])
                      .map((r) => r?.name)
                      .filter(Boolean)
                      .join(" • ") || "Happy hour"}
                  </p>
                </div>
                <Badge className="border-none bg-amber-600 text-white">
                  {Number(booking.pricing_rule_discount || 0) < 0 ? "-" : "+"}Rp{" "}
                  {Math.abs(Number(booking.pricing_rule_discount || 0)).toLocaleString("id-ID")}
                </Badge>
              </div>
            </div>
          ) : null}

          {paymentStatus === "awaiting_verification" && pendingManualSettlementAttempt ? (
            <div className="mt-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
              Pelunasan menunggu verifikasi. Ref {pendingManualSettlementAttempt.reference_code}.
            </div>
          ) : null}

          {/* CTA bayar/lunasi dipindah ke sticky action bar bawah (paritas mobile). */}
        </Card>

        {/* Metode bayar dibuka sebagai sheet (mirror layar bayar mobile). */}
        {paySurface ? (
          <Sheet open={showPay} onOpenChange={setShowPay}>
            <SheetContent
              side="bottom"
              className="max-h-[92dvh] overflow-y-auto rounded-t-2xl p-4"
            >
              <SheetHeader className="text-left">
                <SheetTitle>
                  {paySurface.scope === "settlement" ? "Pelunasan" : "Pembayaran"}
                </SheetTitle>
              </SheetHeader>
              <div className="mt-3">
                <PaymentPanel
                  amount={paySurface.amount}
                  methods={paySurface.methods}
                  tenantId={String(booking?.tenant_id || "")}
                  manualExtra={{ scope: paySurface.scope }}
                  onCheckout={async (methodCode) => {
                    const mode = paySurface.scope === "deposit" ? "dp" : "settlement";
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
                    qrisClaim: `/user/me/bookings/${params.id}/qris-claim`,
                  }}
                  onPaid={() => {
                    setShowPay(false);
                    void fetchDetail("background");
                  }}
                />
              </div>
            </SheetContent>
          </Sheet>
        ) : null}

        {/* Riwayat pembayaran - daftar attempt + thumbnail bukti + status
            (paritas mobile). */}
        {paymentAttempts.length ? (
          <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
            <div className="mb-3 flex items-start justify-between gap-3">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                Riwayat pembayaran
              </p>
              <Badge className="border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200">
                {paymentAttempts.length} entri
              </Badge>
            </div>
            <div className="space-y-2">
              {paymentAttempts.map((a: any) => (
                <div
                  key={a.id}
                  className="flex items-start gap-3 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 dark:border-white/10 dark:bg-white/[0.04]"
                >
                  {a.proof_url ? (
                    <button
                      type="button"
                      onClick={() => setProofPreview(a.proof_url)}
                      className="shrink-0 overflow-hidden rounded-lg"
                      aria-label="Perbesar bukti pembayaran"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img src={a.proof_url} alt="Bukti pembayaran" className="h-12 w-12 object-cover" />
                    </button>
                  ) : null}
                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-2">
                      <p className="truncate text-sm font-bold text-slate-950 dark:text-white">
                        Rp {Number(a.amount || 0).toLocaleString("id-ID")}
                        {attemptScopeLabel(a.payment_scope) ? ` · ${attemptScopeLabel(a.payment_scope)}` : ""}
                      </p>
                      <AttemptPill status={a.status} />
                    </div>
                    <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
                      {a.method_label || "Pembayaran"}
                    </p>
                    {a.proof_url ? (
                      <p className="mt-0.5 text-[11px] text-slate-400 dark:text-slate-500">
                        Ketuk bukti untuk perbesar
                      </p>
                    ) : null}
                    {["rejected", "denied", "failed"].includes(String(a.status || "").toLowerCase()) &&
                    a.admin_note ? (
                      <p className="mt-0.5 text-[11px] text-rose-600 dark:text-rose-400">
                        Catatan: {a.admin_note}
                      </p>
                    ) : null}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : null}

        {Array.isArray(booking?.form_answers) && booking.form_answers.some((a: any) => String(a?.answer || "").trim()) ? (
          <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
              Jawaban pertanyaan booking
            </p>
            <dl className="mt-3 space-y-3">
              {booking.form_answers
                .filter((a: any) => String(a?.answer || "").trim())
                .map((a: any, i: number) => (
                  <div key={a.question_id || i}>
                    <dt className="text-xs text-slate-500 dark:text-slate-400">{a.label || "Pertanyaan"}</dt>
                    <dd className="mt-0.5 whitespace-pre-line text-sm font-medium text-slate-900 dark:text-white">{a.answer}</dd>
                  </div>
                ))}
            </dl>
          </Card>
        ) : null}

        {(() => {
          const note = String(booking?.customer_note || "").trim();
          const canEditNote = !["completed", "cancelled", "rejected", "expired", "no_show"].includes(sessionStatus);
          if (!note && !canEditNote) return null;
          return (
            <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                    <MessageSquareText className="h-3.5 w-3.5" /> Pesan untuk bisnis
                  </p>
                  <p
                    className={cn(
                      "mt-2 whitespace-pre-line break-words text-sm leading-6",
                      note ? "text-slate-700 dark:text-slate-200" : "text-slate-400 dark:text-slate-500",
                    )}
                  >
                    {note || "Belum ada pesan"}
                  </p>
                </div>
                {canEditNote ? (
                  <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 rounded-full"
                    onClick={() => {
                      setNoteDraft(note);
                      setNoteOpen(true);
                    }}
                  >
                    {note ? "Ubah" : "Tambah"}
                  </Button>
                ) : null}
              </div>
            </Card>
          );
        })()}

        {booking?.cancel_cutoff_passed ? (
          <div className="flex items-start gap-3 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300">
            <Ban className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
            <div className="min-w-0 flex-1">
              Pembatalan mandiri hanya bisa sampai {Number(booking.cancel_cutoff_hours || 0)} jam sebelum jadwal.
              Hubungi bisnis untuk membatalkan.
              {String(booking.tenant_whatsapp || "").replace(/\D/g, "") ? (
                <a
                  href={`https://wa.me/${String(booking.tenant_whatsapp).replace(/\D/g, "").replace(/^0/, "62")}?text=${encodeURIComponent(`Halo, saya ingin membatalkan booking saya (${booking.booking_code || booking.id}).`)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1 block font-semibold text-emerald-600 hover:underline dark:text-emerald-400"
                >
                  Hubungi via WhatsApp →
                </a>
              ) : null}
            </div>
          </div>
        ) : null}

        <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
                Timeline
              </p>
            </div>
            <Badge className="border-none bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200">
              {booking.events?.length || 0} event
            </Badge>
          </div>

          {(() => {
            const all = (booking.events || []) as any[];
            if (!all.length) {
              return <EmptyState label="Timeline belum tersedia untuk booking ini." />;
            }
            // Ringkas: tampilkan kejadian terbaru, lipat yg lama (paritas timeline
            // admin "Lihat N kejadian sebelumnya"). Event urut lama→baru.
            const N = 4;
            const hidden = Math.max(all.length - N, 0);
            const visible = showAllEvents ? all : all.slice(-N);
            const visual = (title: string) => {
              const t = (title || "").toLowerCase();
              if (t.includes("batal") || t.includes("cancel") || t.includes("tolak"))
                return { Icon: Ban, cls: "bg-rose-100 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300" };
              if (t.includes("dp") || t.includes("deposit"))
                return { Icon: ReceiptText, cls: "bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300" };
              if (t.includes("lunas") || t.includes("bayar") || t.includes("pembayaran"))
                return { Icon: Wallet, cls: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" };
              if (t.includes("mulai"))
                return { Icon: Play, cls: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" };
              if (t.includes("selesai") || t.includes("akhir"))
                return { Icon: CheckCircle2, cls: "bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300" };
              if (t.includes("konfirmasi"))
                return { Icon: CheckCircle2, cls: "bg-blue-100 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300" };
              return { Icon: Clock3, cls: "bg-slate-100 text-slate-500 dark:bg-white/10 dark:text-slate-300" };
            };
            const when = (iso?: string) => {
              if (!iso) return "";
              const d = parseISO(iso);
              const sameDay = d.toDateString() === now.toDateString();
              return format(d, sameDay ? "HH:mm" : "dd MMM, HH:mm", { locale: idLocale });
            };
            return (
              <div className="space-y-0.5">
                {hidden > 0 && !showAllEvents ? (
                  <button
                    type="button"
                    onClick={() => setShowAllEvents(true)}
                    className="mb-1 flex items-center gap-1.5 text-[13px] font-semibold text-[var(--bookinaja-600)]"
                  >
                    <ChevronDown className="h-4 w-4" /> Lihat {hidden} kejadian sebelumnya
                  </button>
                ) : null}
                {visible.map((event: any) => {
                  const { Icon, cls } = visual(event.title || event.event_type);
                  // Sisi customer: tanpa nama/peran staf.
                  const sub = event.description || "";
                  return (
                    <div key={event.id} className="flex items-start gap-3 py-2">
                      <div className={cn("mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full", cls)}>
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-start justify-between gap-2">
                          <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                            {event.title || event.event_type}
                          </p>
                          <span className="shrink-0 text-xs text-slate-400 dark:text-slate-500">
                            {when(event.created_at)}
                          </span>
                        </div>
                        {sub ? (
                          <p className="mt-0.5 text-xs leading-5 text-slate-500 dark:text-slate-400">{sub}</p>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </Card>

        {/* Ulasan (saat selesai) - paritas mobile reviewCta. */}
        {sessionStatus === "completed" ? (
          <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b0f19]">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-400 dark:text-slate-500">
              Ulasan
            </p>
            <p className="mt-2 text-sm leading-6 text-slate-600 dark:text-slate-300">
              {existingReview
                ? `Kamu memberi ${existingReview.rating}★. Terima kasih!`
                : "Bagaimana pengalamanmu? Bantu tenant & customer lain dengan ulasanmu."}
            </p>
            <Button
              variant={existingReview ? "outline" : "default"}
              onClick={() => setReviewOpen(true)}
              className={cn(
                "mt-3 h-11 w-full rounded-2xl",
                !existingReview && "bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-500)]",
              )}
            >
              <Star className="mr-2 h-4 w-4" />
              {existingReview ? "Ubah ulasan" : "Beri ulasan"}
            </Button>
            {booking?.tenant_google_place_id ? (
              <a
                href={googleReviewUrl(booking.tenant_google_place_id)}
                target="_blank"
                rel="noreferrer"
                className="mt-2 flex h-11 w-full items-center justify-center rounded-xl border border-slate-200 text-sm font-semibold text-slate-700 hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5"
              >
                Ulas juga di Google Maps ↗
              </a>
            ) : null}
          </Card>
        ) : null}

        {/* Booking lagi - loop retensi (paritas mobile): kembali ke tenant. */}
        {booking?.tenant_slug && (sessionStatus === "completed" || sessionStatus === "cancelled") ? (
          <Button
            variant="outline"
            onClick={() => {
              if (typeof window !== "undefined") {
                window.location.href = `${window.location.protocol}//${booking.tenant_slug}.${window.location.host}`;
              }
            }}
            className="h-12 w-full rounded-xl border-[var(--bookinaja-300)] text-[var(--bookinaja-700)] dark:border-[var(--bookinaja-500)]/40 dark:text-[var(--bookinaja-200)]"
          >
            <RotateCcw className="mr-2 h-4 w-4" />
            Booking lagi
          </Button>
        ) : null}

        <Button
          variant="outline"
          className="h-12 w-full rounded-xl"
          onClick={() => window.print()}
        >
          Simpan sebagai PDF
        </Button>

        <MadeWithBookinaja slug={booking?.tenant_slug} variant="booking" className="pt-2" />
      </div>

      <Dialog open={cancelOpen} onOpenChange={(o) => !cancelling && setCancelOpen(o)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Batalkan booking?</DialogTitle>
            <DialogDescription>
              {paidAmount <= 0
                ? "Booking ini belum dibayar, pembatalan gratis, tanpa biaya."
                : `Kamu sudah membayar Rp ${paidAmount.toLocaleString("id-ID")}. Pengembalian dana mengikuti kebijakan tenant.`}{" "}
              Tindakan ini tidak bisa diurungkan.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <label className="text-xs font-semibold uppercase tracking-[0.14em] text-slate-500">
              Alasan {booking?.cancel_require_reason ? "(wajib)" : "(opsional)"}
            </label>
            <Textarea
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="mis. Berhalangan hadir, minta reschedule"
              rows={3}
              className="h-11 rounded-xl"
            />
          </div>
          <DialogFooter className="mt-1 gap-2 border-0 bg-transparent p-0 sm:gap-2 sm:px-0">
            <Button
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => setCancelOpen(false)}
              disabled={cancelling}
            >
              Kembali
            </Button>
            <Button
              className="h-11 rounded-xl bg-rose-600 text-white hover:bg-rose-500"
              onClick={handleCancelBooking}
              disabled={cancelling}
            >
              {cancelling ? "Membatalkan..." : "Ya, batalkan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={noteOpen} onOpenChange={(o) => !savingNote && setNoteOpen(o)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Pesan untuk bisnis</DialogTitle>
            <DialogDescription>
              Request khusus atau info tambahan terkait booking ini. Bisnis akan diberi tahu.
            </DialogDescription>
          </DialogHeader>
          <Textarea
            value={noteDraft}
            onChange={(e) => setNoteDraft(e.target.value.slice(0, 500))}
            maxLength={500}
            rows={4}
            placeholder="mis. datang lebih awal"
            className="h-11 rounded-xl"
          />
          <DialogFooter className="mt-1 gap-2 border-0 bg-transparent p-0 sm:gap-2 sm:px-0">
            <Button variant="outline" className="h-11 rounded-xl" onClick={() => setNoteOpen(false)} disabled={savingNote}>
              Batal
            </Button>
            <Button
              className="h-11 rounded-xl"
              disabled={savingNote}
              onClick={async () => {
                setSavingNote(true);
                try {
                  await api.put(`/user/me/bookings/${params.id}/note`, { note: noteDraft.trim() });
                  toast.success(noteDraft.trim() ? "Pesan disimpan" : "Pesan dihapus");
                  setNoteOpen(false);
                  await fetchDetail("background");
                } catch (error: any) {
                  toast.error(String(error?.response?.data?.error || "Pesan belum berhasil disimpan"));
                } finally {
                  setSavingNote(false);
                }
              }}
            >
              {savingNote ? "Menyimpan..." : "Simpan"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Lightbox bukti pembayaran. */}
      <Dialog open={!!proofPreview} onOpenChange={(o) => !o && setProofPreview(null)}>
        <DialogContent className="max-w-lg rounded-2xl p-2">
          <DialogHeader className="px-2 pt-2">
            <DialogTitle className="text-sm">Bukti pembayaran</DialogTitle>
          </DialogHeader>
          {proofPreview ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={proofPreview}
              alt="Bukti pembayaran"
              className="max-h-[70dvh] w-full rounded-2xl object-contain"
            />
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Sticky action bar (paritas action bar app): aksi utama sesi aktif di
          bawah, di atas bottom-nav portal. Aksi sekunder tetap di kartu kontrol. */}
      {/* Action bar bawah tetap (paritas _actionBar mobile): sesi aktif →
          Perpanjang/Selesai; selain itu & perlu bayar → Batalkan + bayar/lunasi. */}
      {(hasPaidDp && isActiveStatus) || paySurface ? (
        <>
          <div className="h-20" aria-hidden />
          <div className="fixed inset-x-0 bottom-[calc(3.5rem+env(safe-area-inset-bottom))] z-40 border-t border-slate-200 bg-white/95 backdrop-blur-xl dark:border-white/10 dark:bg-[#0b0f19]/95">
            <div className="mx-auto flex w-full max-w-2xl items-stretch gap-2 px-3 py-2.5">
              {hasPaidDp && isActiveStatus ? (
                <>
                  <Button
                    variant="outline"
                    onClick={() => liveRef.current?.openExtend()}
                    className="h-12 flex-1 rounded-xl border-[var(--bookinaja-300)] text-[var(--bookinaja-700)] dark:border-[var(--bookinaja-500)]/40 dark:text-[var(--bookinaja-200)]"
                  >
                    <Timer className="mr-2 h-4 w-4" />
                    Perpanjang
                  </Button>
                  <Button
                    onClick={() => setEndSessionOpen(true)}
                    className="h-12 flex-[2] rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-500)]"
                  >
                    <CheckCircle2 className="mr-2 h-4 w-4" />
                    Selesai sesi
                  </Button>
                </>
              ) : paySurface ? (
                <>
                  {booking?.can_customer_cancel ? (
                    <Button
                      variant="outline"
                      onClick={() => setCancelOpen(true)}
                      className="h-12 flex-1 rounded-xl border-rose-300 text-rose-600 hover:bg-rose-50 dark:border-rose-500/30 dark:text-rose-400 dark:hover:bg-rose-500/10"
                    >
                      <Ban className="mr-2 h-4 w-4" />
                      Batalkan
                    </Button>
                  ) : null}
                  <Button
                    onClick={() => setShowPay(true)}
                    className="h-12 flex-[2] rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-500)]"
                  >
                    <Wallet className="mr-2 h-4 w-4" />
                    {paySurface.scope === "settlement"
                      ? `Lunasi sisa · Rp ${paySurface.amount.toLocaleString("id-ID")}`
                      : "Lanjutkan pembayaran"}
                  </Button>
                </>
              ) : null}
            </div>
          </div>
        </>
      ) : null}

      <Dialog open={endSessionOpen} onOpenChange={(o) => !endingSession && setEndSessionOpen(o)}>
        <DialogContent className="rounded-2xl sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Selesai sesi?</DialogTitle>
            <DialogDescription>
              Sesi akan ditutup dan pelunasan mengikuti status tagihan booking.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="mt-1 gap-2 border-0 bg-transparent p-0 sm:gap-2 sm:px-0">
            <Button
              variant="outline"
              className="h-11 rounded-xl"
              onClick={() => setEndSessionOpen(false)}
              disabled={endingSession}
            >
              Kembali
            </Button>
            <Button
              className="h-11 rounded-xl bg-slate-950 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950"
              onClick={async () => {
                setEndingSession(true);
                try {
                  await handleCompleteSession();
                  setEndSessionOpen(false);
                } finally {
                  setEndingSession(false);
                }
              }}
              disabled={endingSession}
            >
              {endingSession ? "Menyelesaikan..." : "Selesai sesi"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <RescheduleDialog
        open={rescheduleOpen}
        onOpenChange={setRescheduleOpen}
        bookingId={String(params.id)}
        durationMinutes={Math.max(
          Math.round(
            (new Date(booking?.end_time || 0).getTime() -
              new Date(booking?.start_time || 0).getTime()) /
              60000,
          ),
          30,
        )}
        onDone={() => void fetchDetail("background")}
      />

      <ReviewDialog
        open={reviewOpen}
        onOpenChange={setReviewOpen}
        bookingId={String(params.id)}
        initialRating={existingReview?.rating ?? 0}
        initialComment={existingReview?.comment ?? ""}
        onDone={() =>
          api
            .get(`/user/me/bookings/${params.id}/review`)
            .then((res) => {
              const r = res.data?.review || res.data;
              if (r && typeof r.rating === "number")
                setExistingReview({ rating: r.rating, comment: r.comment || "" });
            })
            .catch(() => {})
        }
      />
    </div>
  );
}

function AttemptPill({ status }: { status?: string }) {
  const s = String(status || "").toLowerCase();
  if (s === "verified" || s === "approved" || s === "settled" || s === "paid") {
    return <Badge className="border-none bg-emerald-500 text-white">Terverifikasi</Badge>;
  }
  if (s === "rejected" || s === "denied" || s === "failed") {
    return <Badge className="border-none bg-red-500 text-white">Ditolak</Badge>;
  }
  return <Badge className="border-none bg-amber-500 text-white">Menunggu verifikasi</Badge>;
}

function attemptScopeLabel(scope?: string) {
  const s = String(scope || "").toLowerCase();
  if (s === "deposit") return "DP";
  if (s === "settlement") return "Pelunasan";
  return "";
}

function MiniStat({
  icon: Icon,
  label,
  value,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
}) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
      <div className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 dark:text-slate-400">
        <Icon className="h-3.5 w-3.5" />
        {label}
      </div>
      <p className="mt-2 text-xs font-semibold leading-5 text-slate-950 dark:text-white">
        {value}
      </p>
    </div>
  );
}

function NoticeCard({
  tone,
  children,
}: {
  tone: "emerald" | "amber";
  children: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-xl border px-4 py-3 text-sm leading-6",
        tone === "emerald" &&
          "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100",
        tone === "amber" &&
          "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100",
      )}
    >
      {children}
    </div>
  );
}

function LineRow({
  title,
  subtitle,
  value,
}: {
  title: string;
  subtitle: string;
  value: string;
}) {
  return (
    <div className="flex items-start justify-between gap-3 py-2">
      <div className="min-w-0">
        <p className="text-sm font-medium text-slate-950 dark:text-white">{title}</p>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{subtitle}</p>
      </div>
      <p className="shrink-0 text-sm font-semibold tabular-nums text-slate-950 dark:text-white">
        {value}
      </p>
    </div>
  );
}

function EmptyState({ label }: { label: string }) {
  return (
    <div className="rounded-xl border border-dashed border-slate-200 px-4 py-5 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
      {label}
    </div>
  );
}

function TicketSkeleton() {
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Skeleton className="h-10 rounded-xl" />
      <Skeleton className="h-40 rounded-2xl" />
      <Skeleton className="h-28 rounded-2xl" />
      <Skeleton className="h-48 rounded-2xl" />
      <Skeleton className="h-56 rounded-2xl" />
    </div>
  );
}

// Strip progres loyalti inline di detail booking - tampilkan kartu loyalti
// pelanggan di tenant ini (poin/stempel) agar earn tak "diam-diam". Sumber:
// GET /user/me/loyalty/card?tenant_id=. Tak muncul bila belum ada program/kartu.
function BookingLoyaltyStrip({
  tenantId,
  earned,
  grandTotal,
  bookingId,
  rewardAttached,
  canUseReward,
  canReleaseReward,
  onChanged,
}: {
  tenantId: string;
  earned: boolean;
  grandTotal: number;
  bookingId: string;
  rewardAttached: boolean;
  canUseReward: boolean;
  /** Lepas hadiah: cukup booking belum selesai/batal (walau tagihan sudah 0). */
  canReleaseReward: boolean;
  onChanged: () => void;
}) {
  const [busy, setBusy] = useState(false);
  // Pasang / lepas hadiah stempel langsung dari detail transaksi.
  const toggleReward = async (attach: boolean) => {
    setBusy(true);
    try {
      if (attach) await api.post(`/user/me/bookings/${bookingId}/loyalty-reward`);
      else await api.delete(`/user/me/bookings/${bookingId}/loyalty-reward`);
      toast.success(attach ? "Hadiah dipakai di booking ini" : "Hadiah dilepas");
      onChanged();
      const res = await api.get("/user/me/loyalty/card", { params: { tenant_id: tenantId } });
      setCard(res.data || null);
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal memproses hadiah");
    } finally {
      setBusy(false);
    }
  };
  const [card, setCard] = useState<{
    kind: string;
    tenant_id: string;
    primary?: { value: string; label: string };
    progress?: { current: number; target: number };
    reward_ready?: boolean;
    rp_per_point?: number;
    earn_per_amount?: number;
    earn_points?: number;
  } | null>(null);

  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const res = await api.get("/user/me/loyalty/card", { params: { tenant_id: tenantId } });
        if (alive) setCard(res.data || null);
      } catch {
        if (alive) setCard(null);
      }
    })();
    return () => {
      alive = false;
    };
  }, [tenantId]);

  if (!card || (card.kind !== "points" && card.kind !== "stamp")) return null;

  const isPoints = card.kind === "points";
  const balance = Number(card.primary?.value) || 0;
  const valueRp = isPoints ? balance * (card.rp_per_point ?? 0) : 0;
  const target = Math.max(1, Math.round(card.progress?.target ?? 1));
  const current = Math.min(target, Math.round(card.progress?.current ?? 0));

  // Headline = KONTRIBUSI transaksi ini (bukan saldo total). Poin dari booking =
  // floor(grand_total / earn_per_amount) × earn_points (persis engine). Saldo total
  // jadi info sekunder di subtitle agar tak rancu.
  let headline: string;
  let sub: string;
  if (isPoints) {
    const perAmount = card.earn_per_amount ?? 0;
    const thisEarn = perAmount > 0 && grandTotal >= perAmount ? Math.floor(grandTotal / perAmount) * (card.earn_points ?? 1) : 0;
    const saldo = `Saldo loyaltimu: ${balance.toLocaleString("id-ID")} poin${valueRp > 0 ? ` · ≈ Rp${valueRp.toLocaleString("id-ID")}` : ""}`;
    if (thisEarn > 0) {
      headline = earned ? `+${thisEarn.toLocaleString("id-ID")} poin dari transaksi ini` : `Akan dapat +${thisEarn.toLocaleString("id-ID")} poin`;
      sub = saldo;
    } else {
      headline = `${balance.toLocaleString("id-ID")} poin`;
      sub = "Transaksi ini belum menambah poin.";
    }
  } else {
    headline = `${current}/${target} stempel`;
    sub = card.reward_ready
      ? "Hadiah siap ditebus 🎁"
      : earned
        ? "Kartu loyaltimu bertambah dari transaksi ini."
        : "Selesaikan & lunasi transaksi untuk menambah stempel.";
  }

  const showUse = !isPoints && canUseReward && Boolean(card.reward_ready) && !rewardAttached;
  const showRelease = !isPoints && canReleaseReward && rewardAttached;
  if (rewardAttached && !isPoints) sub = "Hadiah stempel sedang dipakai di booking ini 🎁";

  return (
    <div className="rounded-2xl border border-amber-200 bg-amber-50 dark:border-amber-500/20 dark:bg-amber-500/10">
    <a
      href={`/user/me/loyalty/${card.tenant_id}`}
      className="flex items-center gap-3 p-4"
    >
      <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-lg dark:bg-amber-500/20">
        ✨
      </span>
      <div className="min-w-0 flex-1">
        <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-amber-600/80 dark:text-amber-300/80">
          Loyalti
        </div>
        <div className="truncate text-sm font-bold text-amber-800 dark:text-amber-200">{headline}</div>
        <div className="text-xs text-amber-600/80 dark:text-amber-200/70">{sub}</div>
      </div>
      <span className="shrink-0 text-amber-500">›</span>
    </a>
    {showUse || showRelease ? (
      <div className="border-t border-amber-200 px-4 py-3 dark:border-amber-500/20">
        <button
          type="button"
          disabled={busy}
          onClick={() => void toggleReward(showUse)}
          className={
            showUse
              ? "w-full rounded-xl bg-amber-500 py-2.5 text-sm font-bold text-white hover:bg-amber-600 disabled:opacity-60"
              : "w-full rounded-xl border border-amber-300 py-2.5 text-sm font-semibold text-amber-800 hover:bg-amber-100 disabled:opacity-60 dark:text-amber-200 dark:hover:bg-amber-500/10"
          }
        >
          {busy ? "Memproses…" : showUse ? "Pakai hadiah di booking ini" : "Lepas hadiah"}
        </button>
      </div>
    ) : null}
    </div>
  );
}
