"use client";

import { useState, useEffect, useMemo, useRef } from "react";
import { useRouter } from "next/navigation";
import {
  format,
  addMinutes,
  parse,
  isBefore,
  isSameDay,
  addDays,
  addWeeks,
  addMonths,
  addYears,
} from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Calendar } from "@/components/ui/calendar";
import { ManualBookingSkeleton } from "@/components/dashboard/booking-manual-skeleton";
import { SlotPicker, type PickerSlot } from "@/components/booking/slot-picker";
import { CustomerPickerDialog } from "@/components/booking/customer-picker-dialog";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  CalendarIcon,
  Clock,
  User,
  Users,
  Phone,
  Loader2,
  ChevronRight,
  ArrowLeft,
  Zap,
  Box,
  ShieldCheck,
  Smartphone,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { effectiveStartStep } from "@/lib/slot-engine";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useTenant } from "@/context/tenant-context";
import { useAdminSession } from "@/components/dashboard/admin-session-context";

type ResourceItem = {
  id: string;
  name: string;
  item_type: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
  is_default?: boolean;
};

type ResourceRow = {
  id: string;
  name: string;
  category?: string;
  operating_mode?: string;
  items?: ResourceItem[];
};

type PricingCatalogRow = {
  resource_id: string;
  resource_name: string;
  category?: string;
  status?: string;
  operating_mode?: string;
  main_items?: ResourceItem[];
};

type AddonCatalogRow = {
  resource_id: string;
  addons?: ResourceItem[];
};

type BusySlot = {
  start_min: number;
  end_min: number;
};

type AvailabilitySlot = {
  start_time: string;
  end_time: string;
};

type ApiError = {
  response?: {
    data?: {
      error?: string;
    };
  };
};

type BookingMode = "scheduled" | "walkin";

function resolveRecommendedWalkInSlot(
  slots: string[],
  targetDate?: Date,
  nowDate?: Date,
) {
  if (!targetDate || !nowDate || slots.length === 0) return "";
  const sameDay = isSameDay(targetDate, nowDate);
  if (!sameDay) return slots[0] || "";

  const currentMinutes = nowDate.getHours() * 60 + nowDate.getMinutes();
  let candidate = slots[0] || "";
  for (const slot of slots) {
    const [hours, minutes] = slot.split(":").map(Number);
    const slotMinutes = hours * 60 + minutes;
    if (slotMinutes <= currentMinutes) {
      candidate = slot;
      continue;
    }
    return candidate || slot;
  }
  return candidate;
}

export default function NewManualBookingPage() {
  const router = useRouter();
  const { profile } = useTenant();
  const { user } = useAdminSession();
  const packageRef = useRef<HTMLDivElement | null>(null);
  const scheduleRef = useRef<HTMLDivElement | null>(null);
  const durationRef = useRef<HTMLDivElement | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busySlots, setBusySlots] = useState<BusySlot[]>([]);
  const [slotIntervalMin, setSlotIntervalMin] = useState<number>(0); // 0 = Auto
  const [isReturning, setIsReturning] = useState(false);

  // Form State
  const [selectedResourceId, setSelectedResourceId] = useState("");
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [selectedTime, setSelectedTime] = useState("");
  const [showCustomTime, setShowCustomTime] = useState(false);
  const [durationValue, setDurationValue] = useState(1);
  const [selectedMainId, setSelectedMainId] = useState("");
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [promoCode, setPromoCode] = useState("");
  const [promoPreview, setPromoPreview] = useState<{
    valid?: boolean;
    label?: string;
    message?: string;
    discount_amount?: number;
    final_amount?: number;
  } | null>(null);
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);
  // Tukar poin loyalti (Fase 1b). Poin XOR promo. Saldo diambil saat pelanggan
  // terdeteksi (butuh customer_id dari validate-customer).
  const [customerId, setCustomerId] = useState("");
  const [pointsInfo, setPointsInfo] = useState<{ available: boolean; balance: number; rp_per_point: number; reward_available?: boolean; reward_value?: number; reward_label?: string } | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [useReward, setUseReward] = useState(false);
  const [pointsInput, setPointsInput] = useState("");
  // Walk-in mode dihapus — semua booking mengikuti lifecycle terjadwal
  // (pending/DP → aktivasi manual). Tetap useState (tanpa setter) agar tipe
  // union terjaga & percabangan lama type-check, selalu resolve ke "scheduled".
  const [bookingMode] = useState<BookingMode>("scheduled");
  const hasBootstrappedRef = useRef(false);

  const scrollToSection = (ref: React.RefObject<HTMLDivElement | null>) => {
    window.setTimeout(() => {
      ref.current?.scrollIntoView({
        behavior: "smooth",
        block: "start",
      });
    }, 80);
  };

  const handleTimeSelection = (time: string) => {
    setSelectedTime(time);
    if (
      typeof window !== "undefined" &&
      window.matchMedia("(max-width: 1023px)").matches
    ) {
      scrollToSection(durationRef);
      return;
    }
    scrollToSection(summaryRef);
  };

  // 1. Fetch Resources
  useEffect(() => {
    if (hasBootstrappedRef.current) return;
    hasBootstrappedRef.current = true;

    Promise.all([
      api.get("/admin/resources/pricing-catalog"),
      api.get("/admin/resources/addons-catalog"),
    ])
      .then(([pricingRes, addonRes]) => {
        const pricingItems = Array.isArray(pricingRes.data?.items)
          ? (pricingRes.data.items as PricingCatalogRow[])
          : [];
        const addonItems = Array.isArray(addonRes.data?.items)
          ? (addonRes.data.items as AddonCatalogRow[])
          : [];
        const addonsByResource = new Map(
          addonItems.map((item) => [
            item.resource_id,
            (item.addons || []).map((addon) => ({
              ...addon,
              item_type: addon.item_type || "add_on",
            })),
          ]),
        );
        const merged = pricingItems.map((item) => ({
          id: item.resource_id,
          name: item.resource_name,
          category: item.category,
          operating_mode: item.operating_mode,
          items: [
            ...(item.main_items || []).map((mainItem) => ({
              ...mainItem,
              item_type: "main_option",
            })),
            ...(addonsByResource.get(item.resource_id) || []),
          ],
        }));
        // Semua resource kini "timed" (mode direct_sale/hybrid sudah dihapus).
        setResources(merged);
      })
      .catch(() => toast.error("Gagal memuat daftar unit"))
      .finally(() => setLoading(false));
  }, []);

  const currentResource = useMemo(
    () => resources.find((r) => r.id === selectedResourceId),
    [resources, selectedResourceId],
  );

  const selectedItem = useMemo(
    () => currentResource?.items?.find((i) => i.id === selectedMainId),
    [currentResource, selectedMainId],
  );

  const isInterday = useMemo(() => {
    if (!selectedItem) return false;
    return ["day", "week", "month", "year"].includes(
      selectedItem.price_unit || "",
    );
  }, [selectedItem]);

  const tenantTimezone = profile?.timezone || "Asia/Jakarta";
  const tenantOpenTime = normalizeTenantClock(profile?.open_time || "09:00");
  const tenantCloseTime = normalizeTenantClock(profile?.close_time || "22:00");
  const enableAddons =
    profile?.booking_form_config?.controller_features?.enable_addons !== false;
  const tenantNow = useMemo(
    () => getTenantNow(new Date(), tenantTimezone),
    [tenantTimezone],
  );
  const tenantToday = useMemo(
    () => getTenantToday(new Date(), tenantTimezone),
    [tenantTimezone],
  );

  const operatingWindow = useMemo(
    () => getOperatingWindow(tenantOpenTime, tenantCloseTime),
    [tenantOpenTime, tenantCloseTime],
  );

  const mainServiceOptions = useMemo(
    () =>
      currentResource?.items?.filter((item) =>
        ["main_option", "main", "console_option"].includes(item.item_type),
      ) || [],
    [currentResource],
  );

  const addonOptions = useMemo(
    () =>
      enableAddons
        ? currentResource?.items?.filter((item) =>
            ["add_on", "addon"].includes(item.item_type),
          ) || []
        : [],
    [currentResource, enableAddons],
  );

  const effectiveSelectedAddons = useMemo(
    () => (enableAddons ? selectedAddons : []),
    [enableAddons, selectedAddons],
  );

  useEffect(() => {
    setDate((current) => current ?? getTenantToday(new Date(), tenantTimezone));
  }, [tenantTimezone]);

  // 2. Load Availability & Auto-select Interday
  useEffect(() => {
    if (selectedResourceId && date) {
      if (isInterday) {
        setSelectedTime(tenantOpenTime);
      } else {
        api
          .get(
            `/guest/availability/${selectedResourceId}?date=${format(date, "yyyy-MM-dd")}`,
          )
          .then((res) => {
            const normalized = (
              (res.data.busy_slots || []) as AvailabilitySlot[]
            ).map((slot) => {
              const [h, m] = slot.start_time.split(":").map(Number);
              const [eh, em] = slot.end_time.split(":").map(Number);
              return { start_min: h * 60 + m, end_min: eh * 60 + em };
            });
            setBusySlots(normalized);
            const iv = Number(res.data.slot_interval_minutes);
            setSlotIntervalMin(Number.isFinite(iv) && iv >= 0 ? iv : 0);
          })
          .catch(() => setBusySlots([]));
      }
    }
  }, [selectedResourceId, date, isInterday, tenantOpenTime]);

  // 3. CRM Check
  useEffect(() => {
    if (custPhone.length < 9) {
      setIsReturning(false);
      setCustomerId("");
      setPointsInfo(null);
      setPointsToRedeem(0);
      return;
    }
    const timer = setTimeout(async () => {
      try {
        const resExist = await api.get(
          `/public/validate-customer?phone=${custPhone}`,
        );
        if (resExist.data) {
          setIsReturning(true);
          setCustName(resExist.data.name);
          toast.info(`Pelanggan Terdaftar: ${resExist.data.name}`);
          const cid = resExist.data.id ? String(resExist.data.id) : "";
          setCustomerId(cid);
          // Ambil saldo poin untuk opsi tukar poin (diam-diam no-op bila bukan poin).
          if (cid) {
            try {
              const pres = await api.get(`/admin/loyalty/points`, { params: { customer_id: cid } });
              setPointsInfo(pres.data || null);
            } catch {
              setPointsInfo(null);
            }
          } else {
            setPointsInfo(null);
          }
        } else {
          setIsReturning(false);
          setCustomerId("");
          setPointsInfo(null);
          setPointsToRedeem(0);
        }
      } catch {
        setIsReturning(false);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [custPhone]);

  // 4. Time Slots Generator
  const availableSlots = useMemo(() => {
    if (!selectedItem || isInterday) return [];
    // Window = durasi 1 unit paket; granularitas jam-mulai dipisah agar paket
    // >1 jam tetap bisa mulai per jam (mis. paket 3 jam mulai 09/10/11…), bukan
    // hanya kelipatan durasinya. Samakan dgn slotStartStep() di mobile.
    const window = selectedItem.unit_duration || 60;
    // Granularitas jam-mulai per resource (default 30m), terpisah dari durasi,
    // tapi tak pernah lebih kasar dari durasi sesi itu sendiri.
    const startStep = effectiveStartStep(slotIntervalMin, window);
    const slots: string[] = [];
    let current = parse(tenantOpenTime, "HH:mm", new Date());
    const end = parse(
      minutesToClock(
        Math.max(operatingWindow.openMinutes + window, operatingWindow.closeMinutes),
      ),
      "HH:mm",
      new Date(),
    );
    while (isBefore(addMinutes(current, window - 1), end)) {
      slots.push(format(current, "HH:mm"));
      current = addMinutes(current, startStep);
    }
    return slots;
  }, [selectedItem, isInterday, tenantOpenTime, operatingWindow, slotIntervalMin]);

  const recommendedWalkInSlot = useMemo(() => {
    if (bookingMode !== "walkin") return "";
    return resolveRecommendedWalkInSlot(availableSlots, date, tenantNow);
  }, [availableSlots, bookingMode, date, tenantNow]);

  // Slot "Mulai sekarang" (walk-in) — paritas mobile: slot terdekat ≤ jam
  // berjalan untuk hari ini, atau slot pertama bila bukan hari ini / belum lewat.
  const startNowSlot = useMemo(
    () => resolveRecommendedWalkInSlot(availableSlots, tenantToday, tenantNow) || availableSlots[0] || "",
    [availableSlots, tenantToday, tenantNow],
  );
  // selectedTime di luar grid (mis. jam custom) → tampilkan sebagai chip terpisah.
  const isCustomTime = Boolean(
    selectedTime && !availableSlots.includes(selectedTime),
  );

  // Slot untuk <SlotPicker> — startMin mentah (overnight ≥24j direkonstruksi dari
  // urutan string) + status available/past mengikuti aturan grid lama.
  const pickerSlots = useMemo<PickerSlot[]>(() => {
    let prevNaive = -1;
    let wrap = 0;
    return availableSlots.map((t) => {
      const [h, m] = t.split(":").map(Number);
      const naive = h * 60 + m;
      if (naive < prevNaive) wrap += 1440;
      prevNaive = naive;
      const isBusy = busySlots.some(
        (s) => naive >= s.start_min && naive < s.end_min,
      );
      const isPast =
        bookingMode !== "walkin" &&
        !!date &&
        isSameDay(date, tenantToday) &&
        isBefore(parse(t, "HH:mm", date), tenantNow);
      return {
        time: t,
        startMin: naive + wrap,
        available: !isBusy && !isPast,
        past: isPast,
      };
    });
  }, [availableSlots, busySlots, bookingMode, date, tenantToday, tenantNow]);

  const maxAvailableSessions = useMemo(() => {
    if (!selectedTime || !selectedItem || isInterday) return 12;
    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    let availableMin = operatingWindow.closeMinutes - startMin;
    if (nextBusy)
      availableMin = Math.min(availableMin, nextBusy.start_min - startMin);
    return Math.floor(availableMin / (selectedItem.unit_duration || 60)) || 1;
  }, [selectedTime, busySlots, selectedItem, isInterday, operatingWindow]);

  // Apa yang membatasi maxAvailableSessions: 'busy' (slot terisi berikutnya) atau
  // 'close' (jam tutup). Untuk hint di bawah badge "Slot Maks" — selaras mobile.
  const durationCapReason = useMemo<"busy" | "close" | "none">(() => {
    if (!selectedTime || !selectedItem || isInterday) return "none";
    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const closeRoom = operatingWindow.closeMinutes - startMin;
    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    const busyRoom = nextBusy ? nextBusy.start_min - startMin : null;
    if (busyRoom !== null && busyRoom <= closeRoom) return "busy";
    return "close";
  }, [selectedTime, selectedItem, isInterday, busySlots, operatingWindow]);

  useEffect(() => {
    if (durationValue > maxAvailableSessions) setDurationValue(1);
  }, [durationValue, maxAvailableSessions]);

  useEffect(() => {
    if (bookingMode !== "walkin") return;
    setDate(tenantToday);
    if (!selectedTime && recommendedWalkInSlot) {
      setSelectedTime(recommendedWalkInSlot);
    }
  }, [bookingMode, recommendedWalkInSlot, selectedTime, tenantToday]);

  // 5. Timeline Summary
  const timelineSummary = useMemo(() => {
    if (!selectedTime || !selectedItem || !date) return "Tentukan Jadwal";
    const startObj = parse(selectedTime, "HH:mm", date);
    let endObj;
    switch (selectedItem.price_unit) {
      case "day":
        endObj = addDays(startObj, durationValue);
        break;
      case "week":
        endObj = addWeeks(startObj, durationValue);
        break;
      case "month":
        endObj = addMonths(startObj, durationValue);
        break;
      case "year":
        endObj = addYears(startObj, durationValue);
        break;
      default:
        endObj = addMinutes(
          startObj,
          (selectedItem.unit_duration || 60) * durationValue,
        );
    }
    return `${format(startObj, "HH:mm")} s/d ${format(endObj, isInterday ? "dd MMM, HH:mm" : "HH:mm")}`;
  }, [selectedTime, selectedItem, date, durationValue, isInterday]);

  const calculateTotal = () => {
    if (!selectedItem) return 0;
    const addonsPrice =
      currentResource?.items
        ?.filter((i) => effectiveSelectedAddons.includes(i.id))
        .reduce((acc, curr) => acc + (curr.price || 0), 0) || 0;
    return selectedItem.price * durationValue + addonsPrice;
  };

  // Diskon tukar poin (client, dibatasi ke subtotal). Server menerapkan otentik.
  const maxRedeemablePoints =
    pointsInfo?.available && pointsInfo.rp_per_point > 0
      ? Math.min(pointsInfo.balance, Math.floor(calculateTotal() / pointsInfo.rp_per_point))
      : 0;
  const pointsDiscount =
    pointsToRedeem > 0 && pointsInfo
      ? Math.min(pointsToRedeem * pointsInfo.rp_per_point, calculateTotal())
      : 0;
  // Tebus hadiah stempel — diskon ber-cap reward_value (XOR promo/poin).
  const rewardReady = !!pointsInfo?.reward_available && (pointsInfo.reward_value || 0) > 0;
  const rewardDiscount =
    useReward && rewardReady ? Math.min(pointsInfo!.reward_value || 0, calculateTotal()) : 0;

  const totalAfterPromo = () => {
    if (promoPreview?.valid) return Number(promoPreview.final_amount || 0);
    return Math.max(calculateTotal() - pointsDiscount - rewardDiscount, 0);
  };

  useEffect(() => {
    setPromoPreview(null);
    setPointsToRedeem(0);
    setPointsInput("");
    setUseReward(false);
  }, [selectedResourceId, selectedMainId, effectiveSelectedAddons, selectedTime, date, durationValue]);

  const handlePromoPreview = async () => {
    if (!promoCode.trim()) return toast.error("Masukkan kode promo.");
    if (!selectedResourceId || !selectedMainId || !selectedTime || !date) {
      return toast.error("Pilih unit, layanan, dan jadwal dulu.");
    }
    setIsCheckingPromo(true);
    try {
      const fullDate = buildTenantDateTime(date, selectedTime, tenantTimezone);
      const res = await api.post("/public/promos/preview", {
        code: promoCode.trim().toUpperCase(),
        resource_id: selectedResourceId,
        start_time: fullDate.toISOString(),
        end_time: fullDate.toISOString(),
        subtotal: calculateTotal(),
      });
      setPromoPreview(res.data);
      if (res.data?.valid) {
        setPointsToRedeem(0); // promo XOR poin
        setPointsInput("");
        toast.success("Promo berhasil diterapkan.");
      } else {
        toast.error(res.data?.message || "Promo tidak berlaku.");
      }
    } catch (err: unknown) {
      toast.error((err as ApiError).response?.data?.error || "Gagal memvalidasi promo");
    } finally {
      setIsCheckingPromo(false);
    }
  };

  const handleSave = async () => {
    if (!selectedTime || !custName || !custPhone || !currentResource)
      return toast.error("Data belum lengkap");
    if (!user?.tenant_id) return toast.error("Sesi tenant tidak valid");
    setIsSubmitting(true);
    try {
      const effectiveDate = date || tenantToday;
      const fullDate = buildTenantDateTime(
        effectiveDate,
        selectedTime,
        tenantTimezone,
      );
        const res = await api.post("/bookings/manual", {
        tenant_id: user?.tenant_id,
        resource_id: selectedResourceId,
        customer_name: custName.toUpperCase(),
        customer_phone: custPhone,
        item_ids: [selectedMainId, ...effectiveSelectedAddons],
        start_time: fullDate.toISOString(),
        duration: durationValue,
        booking_mode: bookingMode,
        promo_code: promoPreview?.valid ? promoCode.trim().toUpperCase() : "",
        ...(pointsToRedeem > 0 && !promoPreview?.valid ? { loyalty_points: pointsToRedeem } : {}),
        ...(useReward && !promoPreview?.valid && pointsToRedeem === 0 ? { loyalty_reward: true } : {}),
      });
      toast.success(
        bookingMode === "walkin"
          ? "Sesi walk-in berhasil dibuat"
          : "Reservasi berhasil disimpan",
      );
      const redirectPath =
        bookingMode === "walkin"
          ? `/admin/pos?active=${res.data?.booking_id || res.data?.booking?.id || ""}`
          : "/admin/bookings";
      router.push(redirectPath);
    } catch (err: unknown) {
      toast.error((err as ApiError).response?.data?.error || "Gagal menyimpan");
    } finally {
      setIsSubmitting(false);
    }
  };

  // 2. Ganti blok loading lama dengan ini:
  if (loading) {
    return <ManualBookingSkeleton />;
  }

  const steps = [
    {
      label: "Unit",
      active: Boolean(selectedResourceId),
      current: !selectedResourceId,
    },
    {
      label: "Paket",
      active: Boolean(selectedMainId),
      current: Boolean(selectedResourceId) && !selectedMainId,
    },
    {
      label: "Jadwal",
      active: Boolean(selectedTime),
      current: Boolean(selectedMainId) && !selectedTime,
    },
    {
      label: "Customer",
      active: Boolean(custName && custPhone),
      current: Boolean(selectedTime) && !custName,
    },
  ];

  return (
    <div className="min-h-screen bg-slate-50 pb-24 pt-6 px-3 font-plus-jakarta dark:bg-[#050505]">
      <div className="mx-auto max-w-400 space-y-4  md:p-4 lg:p-6">
        <header className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-white/5 dark:bg-[#0a0a0a]">
          <div className="h-1 bg-blue-600" />
          <div className="flex flex-col gap-4 p-4 md:flex-row md:items-center md:justify-between md:p-5">
            <div className="flex items-center gap-3">
              <Button
                variant="ghost"
                size="icon"
                onClick={() => router.back()}
                className="rounded-xl hover:bg-slate-100 dark:hover:bg-white/5"
              >
                <ArrowLeft size={20} className="dark:text-white" />
              </Button>
              <div>
                <h1 className="text-xl font-semibold text-slate-900 dark:text-white md:text-3xl">
                  {bookingMode === "walkin" ? "Walk-in Sekarang" : "Booking Terjadwal"}
                </h1>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  {bookingMode === "walkin"
                    ? "Buka sesi langsung tanpa DP lalu lanjutkan billing dari POS."
                    : "Catat booking yang akan datang dan tetap ikuti flow konfirmasi + DP."}
                </p>
              </div>
            </div>
            <div className="flex flex-col gap-3 md:min-w-[420px]">
            <div className="grid grid-cols-4 gap-2 md:min-w-[420px]">
              {steps.map((step, index) => (
                <div
                  key={step.label}
                  className={cn(
                    "rounded-xl border px-2.5 py-2 text-center transition-colors",
                    step.active
                      ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-300"
                      : step.current
                        ? "border-slate-300 bg-white text-slate-900 dark:border-white/15 dark:bg-white/5 dark:text-white"
                        : "border-slate-200 bg-slate-50 text-slate-400 dark:border-white/5 dark:bg-white/[0.03]",
                  )}
                >
                  <div className="text-[10px] font-semibold">{index + 1}</div>
                  <div className="mt-0.5 truncate text-[10px] font-medium">
                    {step.label}
                  </div>
                </div>
              ))}
            </div>
            </div>
          </div>
        </header>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 md:gap-6 items-start p-0 ">
          {/* LEFT: SELECTION FLOW */}
          <div className="lg:col-span-8 space-y-5">
            {/* 01. PILIH UNIT & PAKET */}
            <Card className="rounded-xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/5 dark:bg-[#0c0c0c] md:p-6">
              <div className="flex items-center gap-3 mb-5">
                <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bookinaja-600)] text-white">
                  <Box size={16} />
                </div>
                <h2 className="text-base font-semibold text-slate-900 dark:text-white">
                  Pilih Unit & Layanan
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
                {resources.map((r) => (
                  <button
                    key={r.id}
                    onClick={() => {
                      setSelectedResourceId(r.id);
                      setSelectedMainId("");
                      setSelectedTime("");
                      scrollToSection(packageRef);
                    }}
                    className={cn(
                      "rounded-lg border p-4 text-left transition-colors",
                      selectedResourceId === r.id
                        ? "border-blue-300 bg-blue-50 shadow-sm dark:border-blue-500/40 dark:bg-blue-600/10"
                        : "border-slate-200 bg-slate-50 text-slate-600 hover:border-blue-200 hover:bg-white dark:border-white/5 dark:bg-white/5 dark:text-slate-300",
                    )}
                  >
                    <p
                      className={cn(
                        "truncate text-sm font-semibold",
                        selectedResourceId === r.id
                          ? "text-blue-600"
                          : "text-slate-900 dark:text-slate-200",
                      )}
                    >
                      {r.name}
                    </p>
                    <p className="mt-1 text-xs text-slate-400">{r.category}</p>
                  </button>
                ))}
              </div>

              {currentResource && (
                <div
                  ref={packageRef}
                  className="mt-5 scroll-mt-20 border-t border-slate-100 pt-5 dark:border-white/5"
                >
                  <p className="mb-3 text-xs font-semibold text-slate-400">
                    Paket Tersedia
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {mainServiceOptions.length > 0 ? (
                      mainServiceOptions.map((item) => (
                        <button
                          key={item.id}
                          onClick={() => {
                            setSelectedMainId(item.id);
                            if (!isInterday) setSelectedTime("");
                            scrollToSection(scheduleRef);
                          }}
                          className={cn(
                            "rounded-lg border px-4 py-2.5 text-xs font-medium transition-colors",
                            selectedMainId === item.id
                              ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                              : "border-slate-200 bg-white text-slate-500 hover:border-blue-200 hover:text-slate-900 dark:border-white/10 dark:bg-white/5 dark:hover:text-white",
                          )}
                        >
                          {item.name} | Rp{item.price.toLocaleString()}
                        </button>
                      ))
                    ) : (
                      <div className="w-full rounded-lg border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                        Belum ada paket utama untuk unit ini. Tambahkan dulu dari pengaturan resource.
                      </div>
                    )}
                  </div>
                </div>
              )}
            </Card>

            {/* 02. JADWAL & DURASI - LEBIH BESAR */}
            <Card
              ref={scheduleRef}
              className={cn(
                "scroll-mt-20 rounded-xl border border-slate-200 bg-white p-4 shadow-sm transition-all dark:border-white/5 dark:bg-[#0c0c0c] md:p-6",
                !selectedMainId && "pointer-events-none opacity-60",
              )}
            >
              <div className="mb-5 flex flex-col justify-between gap-4 md:flex-row md:items-center">
                <div className="flex items-center gap-3">
                    <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-[var(--bookinaja-600)] text-white shadow-sm">
                      <Clock size={18} />
                    </div>
                    <div>
                      <h2 className="text-base font-semibold text-slate-900 dark:text-white md:text-lg">
                        Jadwal & Durasi
                      </h2>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Jam operasional: {tenantOpenTime} - {tenantCloseTime}
                      </p>
                    </div>
                </div>

                <Popover>
                  <PopoverTrigger asChild>
                    <Button
                      variant="outline"
                      className="h-10 rounded-lg border-slate-200 bg-slate-50 px-4 text-xs font-medium text-slate-900 dark:border-white/5 dark:bg-white/5 dark:text-white"
                    >
                      <CalendarIcon size={16} className="text-blue-600" />
                      {date
                        ? format(date, "dd MMMM yyyy", { locale: idLocale })
                        : "Pilih Tanggal"}
                    </Button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-950"
                    align="end"
                  >
                    <Calendar
                      mode="single"
                      selected={date}
                      onSelect={(value) =>
                        setDate(value ? normalizeCalendarDate(value) : value)
                      }
                      disabled={(d) =>
                        bookingMode === "walkin"
                          ? !isSameDay(normalizeCalendarDate(d), tenantToday)
                          : normalizeCalendarDate(d) < tenantToday
                      }
                      initialFocus
                      className="w-full [--cell-size:2.55rem]"
                    />
                  </PopoverContent>
                </Popover>
              </div>

              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
                <div className="order-1 lg:col-span-8">
                  {!isInterday ? (
                    <div className="space-y-3">
                      {/* Walk-in: Mulai sekarang + Jam custom (paritas mobile) */}
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          disabled={!startNowSlot}
                          onClick={() => {
                            setShowCustomTime(false);
                            setDate(tenantToday);
                            handleTimeSelection(startNowSlot);
                          }}
                          className="inline-flex items-center gap-1.5 rounded-full border border-[var(--bookinaja-300)] bg-[var(--bookinaja-50)] px-3.5 py-1.5 text-xs font-semibold text-[var(--bookinaja-700)] transition hover:bg-[var(--bookinaja-100)] disabled:opacity-40 dark:border-white/15 dark:bg-white/5 dark:text-[var(--bookinaja-300)]"
                        >
                          <Zap className="h-3.5 w-3.5" /> Mulai sekarang
                        </button>
                        <button
                          type="button"
                          onClick={() => setShowCustomTime((v) => !v)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition",
                            showCustomTime || isCustomTime
                              ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/10 dark:text-white"
                              : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300",
                          )}
                        >
                          <Clock className="h-3.5 w-3.5" /> Jam custom
                        </button>
                        {isCustomTime ? (
                          <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bookinaja-600)] px-3 py-1.5 text-xs font-semibold text-white">
                            Mulai {selectedTime}
                            <button
                              type="button"
                              onClick={() => {
                                setSelectedTime("");
                                setShowCustomTime(false);
                              }}
                              className="rounded-full p-0.5 hover:bg-white/20"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </span>
                        ) : null}
                      </div>
                      {showCustomTime ? (
                        <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5 dark:border-white/10 dark:bg-white/5">
                          <Clock className="h-4 w-4 text-[var(--bookinaja-600)]" />
                          <Input
                            type="time"
                            value={isCustomTime ? selectedTime : ""}
                            onChange={(e) => {
                              if (e.target.value) handleTimeSelection(e.target.value);
                            }}
                            className="h-9 w-auto rounded-lg text-sm"
                          />
                          <span className="text-xs text-slate-400">
                            Jam mulai bebas (walk-in)
                          </span>
                        </div>
                      ) : null}
                      <SlotPicker
                        slots={pickerSlots}
                        selected={isCustomTime ? null : selectedTime || null}
                        spanMinutes={
                          selectedItem
                            ? (selectedItem.unit_duration || 60) * durationValue
                            : 0
                        }
                        onSelect={(t) => {
                          setShowCustomTime(false);
                          handleTimeSelection(t);
                        }}
                      />
                    </div>
                  ) : (
                      <div className="flex h-full items-center gap-4 rounded-lg border border-blue-500/10 bg-blue-500/5 p-4 md:gap-5 md:p-6">
                      <ShieldCheck className="h-9 w-9 shrink-0 text-blue-500" />
                      <p className="text-sm font-medium leading-relaxed text-blue-700 dark:text-blue-200">
                        Paket antar hari dimulai otomatis pukul {tenantOpenTime} sesuai jam buka tenant untuk paket {selectedItem?.price_unit}.
                      </p>
                    </div>
                  )}
                </div>

                <div
                  ref={durationRef}
                  className="order-2 flex flex-col items-center justify-center rounded-lg bg-slate-50 p-4 dark:bg-white/5 lg:col-span-4"
                >
                  <span className="mb-4 text-center text-xs font-semibold text-slate-400 dark:text-slate-300">
                    Jumlah Unit / Sesi
                  </span>
                  <div className="flex items-center gap-6">
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() =>
                        setDurationValue((d) => Math.max(1, d - 1))
                      }
                      className="h-10 w-10 rounded-lg border-slate-200 bg-white text-slate-900 shadow-sm hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white"
                    >
                      -
                    </Button>
                    <span className="text-5xl font-semibold tabular-nums leading-none text-[var(--bookinaja-600)] md:text-6xl">
                      {durationValue}
                    </span>
                    <Button
                      variant="outline"
                      size="icon"
                      onClick={() =>
                        setDurationValue((d) =>
                          Math.min(maxAvailableSessions, d + 1),
                        )
                      }
                      className="h-10 w-10 rounded-lg border-slate-200 bg-white text-slate-900 shadow-sm hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:text-white"
                    >
                      +
                    </Button>
                  </div>
                  <Badge
                    variant="secondary"
                    className="mt-4 px-4 py-1 text-[10px] font-semibold dark:bg-white/5 dark:text-slate-300"
                  >
                    Slot Maks: {maxAvailableSessions}
                  </Badge>
                  {selectedTime &&
                    (durationCapReason === "busy" ||
                      (durationCapReason === "close" &&
                        maxAvailableSessions <= 3)) && (
                      <p className="mt-2 max-w-[12rem] text-center text-[10px] leading-snug text-slate-400 dark:text-slate-500">
                        {durationCapReason === "busy"
                          ? "Dibatasi jadwal yang sudah terisi setelahnya."
                          : "Sampai jam tutup."}
                      </p>
                    )}
                </div>
              </div>
            </Card>
          </div>

          {/* SISI KANAN: RINGKASAN & KONFIRMASI */}
          <div
            ref={summaryRef}
            className={cn(
              "scroll-mt-20 space-y-5 transition-all duration-300 lg:sticky lg:top-6 lg:col-span-4",
              !selectedTime && "pointer-events-none opacity-70",
            )}
          >
            <Card className="space-y-5 rounded-xl border border-slate-200 bg-white p-4 text-slate-900 shadow-sm dark:border-white/10 dark:bg-[#0f172a] dark:text-white md:p-6">
              {/* CUSTOMER INFO */}
              <div className="space-y-4">
                <div className="flex items-center justify-between border-b border-slate-100 pb-3 dark:border-white/5">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">
                    Profil Pelanggan
                  </p>
                  <Smartphone
                    size={16}
                    className="text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]"
                  />
                </div>
                <div className="space-y-4">
                  <button
                    type="button"
                    onClick={() => setCustomerPickerOpen(true)}
                    className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-[var(--bookinaja-300)] bg-[var(--bookinaja-50)] px-3 py-2.5 text-sm font-semibold text-[var(--bookinaja-700)] transition hover:bg-[var(--bookinaja-100)] dark:border-white/15 dark:bg-white/5 dark:text-[var(--bookinaja-300)] dark:hover:bg-white/10"
                  >
                    <Users className="h-4 w-4" />
                    Pilih dari daftar pelanggan
                  </button>
                  <div className="relative group">
                    <Phone className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <Input
                      placeholder="NOMOR WHATSAPP (08...)"
                      value={custPhone}
                      onChange={(e) =>
                        setCustPhone(e.target.value.replace(/\D/g, ""))
                      }
                      className="h-11 rounded-lg border-slate-200 bg-slate-50 pl-12 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus-visible:ring-[var(--bookinaja-500)] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-600"
                    />
                    {isReturning && (
                      <Badge className="absolute right-3 top-1/2 -translate-y-1/2 border-none bg-[var(--bookinaja-600)] text-[10px] font-semibold text-white">
                        Member
                      </Badge>
                    )}
                  </div>
                  <div className="relative group">
                    <User className="absolute left-4 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 dark:text-slate-500" />
                    <Input
                      placeholder="NAMA LENGKAP"
                      value={custName}
                      onChange={(e) =>
                        setCustName(e.target.value.toUpperCase())
                      }
                      className="h-11 rounded-lg border-slate-200 bg-slate-50 pl-12 text-sm font-semibold text-slate-900 placeholder:text-slate-400 focus-visible:ring-[var(--bookinaja-500)] dark:border-white/10 dark:bg-white/5 dark:text-white dark:placeholder:text-slate-600"
                    />
                  </div>
                </div>
              </div>

              {/* FLOW & ADDONS */}
              <div className="space-y-5 border-t border-slate-100 pt-4 dark:border-white/5">
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">
                    Flow Booking
                  </p>
                  <div className="rounded-lg border border-orange-200 bg-orange-50 px-4 py-4 dark:border-orange-500/15 dark:bg-orange-500/10">
                    <div className="flex items-center justify-between gap-3">
                      <div>
                        <p className="text-[10px] font-semibold text-orange-500 dark:text-orange-200">
                          Status awal otomatis
                        </p>
                        <p className="mt-1 text-sm font-semibold text-orange-900 dark:text-white">
                          {bookingMode === "walkin"
                            ? "Aktif sekarang, lanjut di POS"
                            : "Pending, menunggu jadwal & aktivasi"}
                        </p>
                      </div>
                      <Badge
                        className={cn(
                          "border-none text-[10px] font-semibold",
                          bookingMode === "walkin"
                            ? "bg-emerald-600 text-white"
                            : "bg-orange-600 text-white",
                        )}
                      >
                        {bookingMode === "walkin" ? "active" : "pending"}
                      </Badge>
                    </div>
                    <p className="mt-3 text-[10px] font-bold leading-relaxed text-orange-700 dark:text-orange-50/85">
                      {bookingMode === "walkin"
                        ? "Mode walk-in langsung membuka sesi tanpa DP. Tagihan tetap berjalan, lalu pelunasan dilakukan dari POS atau saat sesi selesai."
                        : "Mode scheduled dipakai untuk transaksi yang akan datang. Booking masuk sebagai pending dan tetap mengikuti flow konfirmasi serta pembayaran DP."}
                    </p>
                  </div>
                </div>

                {enableAddons ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">
                    Layanan Tambahan
                  </p>
                  <div className="flex flex-wrap gap-2">
                    {addonOptions.map((addon) => {
                        const active = selectedAddons.includes(addon.id);
                        return (
                          <button
                            key={addon.id}
                            onClick={() =>
                              setSelectedAddons((p) =>
                                active
                                  ? p.filter((x) => x !== addon.id)
                                  : [...p, addon.id],
                              )
                            }
                            className={cn(
                              "rounded-md px-3.5 py-2 text-[10px] font-medium transition-colors",
                              active
                                ? "bg-[var(--bookinaja-600)] text-white"
                                : "bg-slate-100 text-slate-500 hover:bg-slate-200 hover:text-slate-700 dark:bg-white/5 dark:text-slate-500 dark:hover:text-slate-300",
                            )}
                          >
                            {addon.name}
                          </button>
                        );
                      })}
                  </div>
                </div>
                ) : null}
              </div>

              <div className="space-y-3">
                <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">
                  Promo Booking
                </p>
                <div className="grid gap-2 md:grid-cols-[1fr_auto]">
                  <Input
                    value={promoCode}
                    onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                    placeholder="Masukkan voucher"
                    className="h-10 rounded-lg border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                  />
                  <Button type="button" onClick={handlePromoPreview} disabled={isCheckingPromo} className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]">
                    {isCheckingPromo ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Zap className="mr-2 h-4 w-4" />}
                    Cek Promo
                  </Button>
                </div>
                {promoPreview?.valid && (
                  <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                    {promoPreview.label || promoCode} aktif | Potongan Rp{Number(promoPreview.discount_amount || 0).toLocaleString()}
                  </div>
                )}
              </div>

              {/* TEBUS HADIAH STEMPEL — kartu penuh → diskon ber-cap (XOR promo/poin) */}
              {rewardReady && !promoPreview?.valid && pointsToRedeem === 0 ? (
                <div className="space-y-2">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">Hadiah Loyalti</p>
                  {useReward ? (
                    <div className="flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/20 dark:bg-amber-500/10">
                      <span className="font-semibold text-amber-800 dark:text-amber-200">
                        {calculateTotal() > 0 && rewardDiscount >= calculateTotal() ? "Sesi ini gratis 🎉" : "Hadiah stempel"} · −Rp{rewardDiscount.toLocaleString("id-ID")}
                      </span>
                      <button type="button" onClick={() => setUseReward(false)} className="text-rose-600 hover:underline dark:text-rose-300">
                        Lepas
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setUseReward(true)}
                      className="w-full rounded-lg border border-amber-300 bg-amber-50/60 px-4 py-3 text-left text-sm font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                    >
                      {calculateTotal() > 0 && Math.min(pointsInfo?.reward_value || 0, calculateTotal()) >= calculateTotal()
                        ? `Tebus hadiah: ${pointsInfo?.reward_label || "Hadiah"} · sesi ini gratis 🎉`
                        : `Tebus hadiah stempel · potongan Rp${Math.min(pointsInfo?.reward_value || 0, calculateTotal()).toLocaleString("id-ID")}`}
                    </button>
                  )}
                </div>
              ) : null}

              {/* TUKAR POIN (Fase 1b) — hanya bila pelanggan punya saldo poin & tak pakai promo */}
              {pointsInfo?.available && !promoPreview?.valid && !useReward ? (
                <div className="space-y-3">
                  <p className="text-xs font-semibold text-slate-400 dark:text-slate-300">
                    Tukar Poin
                  </p>
                  {pointsToRedeem > 0 ? (
                    <div className="flex items-center justify-between rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm dark:border-emerald-500/20 dark:bg-emerald-500/10">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-200">
                        Tukar {pointsToRedeem} poin · −Rp{pointsDiscount.toLocaleString()}
                      </span>
                      <button
                        type="button"
                        onClick={() => { setPointsToRedeem(0); setPointsInput(""); }}
                        className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-300"
                      >
                        Lepas
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="grid gap-2 md:grid-cols-[1fr_auto]">
                        <Input
                          type="number"
                          min={1}
                          max={maxRedeemablePoints}
                          value={pointsInput}
                          onChange={(e) => setPointsInput(e.target.value)}
                          placeholder="Jumlah poin"
                          className="h-10 rounded-lg border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/5"
                        />
                        <Button
                          type="button"
                          onClick={() => {
                            const n = Math.min(Math.max(Math.floor(Number(pointsInput) || 0), 0), maxRedeemablePoints);
                            if (n > 0) setPointsToRedeem(n);
                          }}
                          disabled={!pointsInput || Number(pointsInput) <= 0}
                          className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                        >
                          Tukar
                        </Button>
                      </div>
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Saldo {pointsInfo.balance.toLocaleString()} poin · 1 poin = Rp{pointsInfo.rp_per_point.toLocaleString()}
                        {maxRedeemablePoints > 0 ? (
                          <button
                            type="button"
                            onClick={() => { setPointsToRedeem(maxRedeemablePoints); setPointsInput(String(maxRedeemablePoints)); }}
                            className="ml-2 font-medium text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-300)]"
                          >
                            Pakai maks ({maxRedeemablePoints})
                          </button>
                        ) : null}
                      </p>
                    </>
                  )}
                </div>
              ) : null}

              {/* TOTAL BILL */}
              <div className="relative space-y-4 overflow-hidden rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-white/5 dark:bg-white/5 md:p-5">
                <div className="relative z-10">
                  <p className="mb-1 text-[10px] font-semibold text-slate-400 dark:text-slate-400">
                    Estimasi Tagihan
                  </p>
                <p className="text-3xl font-semibold leading-none text-slate-950 dark:text-white md:text-4xl">
                  Rp{totalAfterPromo().toLocaleString()}
                </p>
                {promoPreview?.valid && (
                  <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                    Diskon Rp{Number(promoPreview.discount_amount || 0).toLocaleString()}
                  </p>
                )}
                {!promoPreview?.valid && pointsDiscount > 0 && (
                  <p className="mt-2 text-xs font-semibold text-emerald-600 dark:text-emerald-300">
                    Tukar poin −Rp{pointsDiscount.toLocaleString()}
                  </p>
                )}
                <p className="mt-2 text-xs font-medium text-slate-500 dark:text-slate-400">
                  DP final mengikuti policy tenant dan override resource saat booking disimpan.
                </p>
              </div>
                <div className="relative z-10 flex items-center justify-between gap-4 border-t border-slate-200 pt-4 dark:border-white/5">
                  <div className="flex flex-col">
                    <span className="mb-1.5 text-[7px] font-semibold leading-none tracking-[0.2em] text-slate-500 dark:text-slate-500">
                      Timeline
                    </span>
                    <span className="text-xs font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
                      {timelineSummary}
                    </span>
                  </div>
                  <Badge className="border-none bg-orange-600 px-3 py-1 text-[10px] font-semibold">
                    {bookingMode === "walkin" ? "active / unpaid" : "pending / dp"}
                  </Badge>
                </div>
                <Zap className="absolute right-[-15px] top-[-15px] size-24 -rotate-12 text-slate-900/5 dark:text-white/5" />
              </div>

              <Button
                onClick={handleSave}
                disabled={isSubmitting || !selectedTime || !custName}
                className="h-12 w-full rounded-lg bg-[var(--bookinaja-600)] text-sm font-semibold text-white transition-colors hover:bg-[var(--bookinaja-700)] md:text-base"
              >
                {isSubmitting ? (
                  <Loader2 className="animate-spin" />
                ) : (
                  <>
                    {bookingMode === "walkin" ? "Buka Sesi Sekarang" : "Simpan Booking"}
                    <ChevronRight size={22} strokeWidth={4} />
                  </>
                )}
              </Button>
            </Card>
          </div>
        </div>
      </div>

      <CustomerPickerDialog
        open={customerPickerOpen}
        onOpenChange={setCustomerPickerOpen}
        onSelect={(c) => {
          setCustName((c.name || "").toUpperCase());
          setCustPhone((c.phone || "").replace(/\D/g, ""));
          setIsReturning(true);
        }}
      />
    </div>
  );
}

function normalizeCalendarDate(date: Date) {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate(), 0, 0, 0, 0);
}

function normalizeTenantClock(value: string) {
  const match = value.match(/^(\d{1,2}):(\d{2})/);
  if (!match) return "09:00";
  const hours = Math.min(23, Math.max(0, Number(match[1] || "9")));
  const minutes = Math.min(59, Math.max(0, Number(match[2] || "0")));
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function clockToMinutes(value: string) {
  const [hours, minutes] = normalizeTenantClock(value).split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToClock(totalMinutes: number) {
  const safe = Math.max(0, Math.min(totalMinutes, 23 * 60 + 59));
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function getOperatingWindow(openTime: string, closeTime: string) {
  const openMinutes = clockToMinutes(openTime);
  let closeMinutes = clockToMinutes(closeTime);
  if (closeMinutes <= openMinutes) {
    closeMinutes = 23 * 60 + 59;
  }
  return { openMinutes, closeMinutes };
}

function getTimeZoneParts(date: Date, timezone = "Asia/Jakarta") {
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  const parts = formatter.formatToParts(date);
  const pick = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value || "0");

  return {
    year: pick("year"),
    month: pick("month"),
    day: pick("day"),
    hour: pick("hour"),
    minute: pick("minute"),
    second: pick("second"),
  };
}

function getTenantNow(date: Date, timezone = "Asia/Jakarta") {
  const parts = getTimeZoneParts(date, timezone);
  return new Date(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second,
    0,
  );
}

function getTenantToday(date: Date, timezone = "Asia/Jakarta") {
  return normalizeCalendarDate(getTenantNow(date, timezone));
}

function parseTimeZoneOffsetMinutes(offsetLabel: string) {
  if (offsetLabel === "GMT" || offsetLabel === "UTC") return 0;

  const match = offsetLabel.match(/(?:GMT|UTC)([+-])(\d{1,2})(?::?(\d{2}))?/);
  if (!match) return 0;

  const sign = match[1] === "-" ? -1 : 1;
  const hours = Number(match[2] || "0");
  const minutes = Number(match[3] || "0");
  return sign * (hours * 60 + minutes);
}

function getTimeZoneOffsetMinutes(date: Date, timezone = "Asia/Jakarta") {
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: timezone,
    timeZoneName: "shortOffset",
    hour: "2-digit",
  });
  const label =
    formatter.formatToParts(date).find((part) => part.type === "timeZoneName")
      ?.value || "GMT";
  return parseTimeZoneOffsetMinutes(label);
}

function buildTenantDateTime(
  date: Date,
  timeValue: string,
  timezone = "Asia/Jakarta",
) {
  const [hour, minute] = timeValue.split(":").map(Number);
  const baseUtc = Date.UTC(
    date.getFullYear(),
    date.getMonth(),
    date.getDate(),
    hour || 0,
    minute || 0,
    0,
    0,
  );

  const offset = getTimeZoneOffsetMinutes(new Date(baseUtc), timezone);
  let utcMillis = baseUtc - offset * 60 * 1000;

  const refinedOffset = getTimeZoneOffsetMinutes(new Date(utcMillis), timezone);
  if (refinedOffset !== offset) {
    utcMillis = baseUtc - refinedOffset * 60 * 1000;
  }

  return new Date(utcMillis);
}
