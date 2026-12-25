"use client";

import {
  BookingQuestionsFields,
  answersPayload,
  useBookingQuestions,
  questionsForResource,
  type BookingAnswerState,
} from "@/components/booking/booking-questions";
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
  User,
  Users,
  Phone,
  Loader2,
  ChevronRight,
  ArrowLeft,
  Box,
  ShieldCheck,
  Smartphone,
  Search,
  PlayCircle,
  Clock,
  X,
  AlertCircle,
} from "lucide-react";
import api from "@/lib/api";
import { effectiveStartStep } from "@/lib/slot-engine";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { useTenant } from "@/context/tenant-context";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { OperationsLockedWall, useOperationsLocked } from "@/components/dashboard/operations-locked-wall";
import { TimePickerField } from "@/components/bk/time-picker-field";
import { interdayStartCopy, isInterdayUnit, maxInterdayUnits, unitWord } from "@/lib/price-units";
import {
  itemsInGroup,
  packageGroupNames,
  packageGroupOf,
  shortPackageName,
  UNGROUPED_LABEL,
} from "@/lib/package-groups";
import { PackageFirstPicker } from "@/components/booking/package-first-picker";
import { PackageGroupTabs } from "@/components/booking/package-group-tabs";

type ResourceItem = {
  id: string;
  name: string;
  item_type: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
  is_default?: boolean;
  metadata?: {
    time_lock?: { enabled?: boolean; from?: string; to?: string };
    day_lock?: { enabled?: boolean; days?: number[] };
    group?: string;
  } | null;
};

// Penguncian paket (metadata.time_lock / day_lock) - sama dgn form booking
// customer & enforcement backend (reservation/timewindow.go).
function parseLockClock(hhmm?: string): number | null {
  if (!hhmm) return null;
  if (hhmm === "24:00") return 24 * 60;
  const [h, m] = String(hhmm).split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}
const LOCK_DAY_NAMES: Record<number, string> = {
  1: "Senin", 2: "Selasa", 3: "Rabu", 4: "Kamis", 5: "Jumat", 6: "Sabtu", 7: "Minggu",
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
  const opsLocked = useOperationsLocked();
  const durationRef = useRef<HTMLDivElement | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const [resources, setResources] = useState<ResourceRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busySlots, setBusySlots] = useState<BusySlot[]>([]);
  // Resource + tanggal yang jadwalnya sudah termuat; beda = masih memuat.
  const [busyLoadedFor, setBusyLoadedFor] = useState("");
  const [slotIntervalMin, setSlotIntervalMin] = useState<number>(0); // 0 = Auto
  const [isReturning, setIsReturning] = useState(false);
  // Step pilih unit (paritas mobile _resourceStep): pencarian + filter kategori.
  const [resQuery, setResQuery] = useState("");
  const [resCat, setResCat] = useState("Semua");
  // Tenant yang halaman depannya bergaya "Paket dulu" juga mulai dari paket di sini.
  const packageFirst = Boolean(
    profile?.landing_page_config?.sections?.some((s) => s.id === "catalog" && s.variant === "packages"),
  );
  const [startByRoom, setStartByRoom] = useState(false);
  const pickPackage = packageFirst && !startByRoom;

  // Form State
  const [selectedResourceId, setSelectedResourceId] = useState("");
  // Pertanyaan booking kustom tenant.
  const { questions: allBookingQuestions, loaded: questionsLoaded } = useBookingQuestions("/admin/booking-questions");
  const bookingQuestions = useMemo(
    () => questionsForResource(allBookingQuestions, selectedResourceId),
    [allBookingQuestions, selectedResourceId],
  );
  const [qAnswers, setQAnswers] = useState<BookingAnswerState>({});
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [custName, setCustName] = useState("");
  const [custPhone, setCustPhone] = useState("");
  // Nomor terdaftar & punya nama → nama dikunci (backend memakai nama
  // tersimpan). Paritas form publik & app mobile.
  const [nameLocked, setNameLocked] = useState(false);
  const nameAutoFilledRef = useRef(false);
  // Nomor baru dicek ke WhatsApp (/public/validate-phone) - paritas form publik & app.
  const [phoneInvalid, setPhoneInvalid] = useState(false);
  const phoneRef = useRef("");
  phoneRef.current = custPhone;
  const [customerPickerOpen, setCustomerPickerOpen] = useState(false);
  const [selectedTime, setSelectedTime] = useState("");
  // Jam-mulai custom (di luar grid) - dari "Mulai sekarang"/"Jam custom", boleh
  // lewat pada hari berjalan. Mirror slotIsCustom mobile.
  const [isCustomStart, setIsCustomStart] = useState(false);
  const [customTimeOpen, setCustomTimeOpen] = useState(false);
  const [customTimeInput, setCustomTimeInput] = useState("");
  const [durationValue, setDurationValue] = useState(1);
  const [selectedMainId, setSelectedMainId] = useState("");
  const [pickedGroup, setPickedGroup] = useState("");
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
  // Walk-in mode dihapus - semua booking mengikuti lifecycle terjadwal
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
    setIsCustomStart(false);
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

  // Kategori unik (urut) + "Semua" di depan - chip filter step pilih unit.
  const resourceCategories = useMemo(() => {
    const cats = Array.from(
      new Set(
        resources
          .map((r) => (r.category || "").trim())
          .filter((c) => c.length > 0),
      ),
    ).sort();
    return ["Semua", ...cats];
  }, [resources]);

  const filteredResources = useMemo(() => {
    const q = resQuery.trim().toLowerCase();
    const activeCat = resourceCategories.includes(resCat) ? resCat : "Semua";
    return resources.filter((r) => {
      const matchCat = activeCat === "Semua" || (r.category || "").trim() === activeCat;
      const matchQ =
        q.length === 0 ||
        r.name.toLowerCase().includes(q) ||
        (r.category || "").toLowerCase().includes(q);
      return matchCat && matchQ;
    });
  }, [resources, resQuery, resCat, resourceCategories]);

  const selectedItem = useMemo(
    () => currentResource?.items?.find((i) => i.id === selectedMainId),
    [currentResource, selectedMainId],
  );

  const isInterday = useMemo(() => {
    if (!selectedItem) return false;
    return isInterdayUnit(selectedItem.price_unit);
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

  // Kategori paket (opsional): kosong = daftar datar seperti biasa.
  const packageGroups = packageGroupNames(mainServiceOptions);
  const activeGroup =
    pickedGroup ||
    (selectedItem && (packageGroupOf(selectedItem) || UNGROUPED_LABEL)) ||
    packageGroups[0] ||
    "";
  const visiblePackages = packageGroups.length
    ? itemsInGroup(mainServiceOptions, activeGroup)
    : mainServiceOptions;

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
        let alive = true; // jawaban tanggal lama tak boleh menimpa yang baru
        const day = format(date, "yyyy-MM-dd");
        api
          .get(`/guest/availability/${selectedResourceId}?date=${day}`)
          .then((res) => {
            if (!alive) return;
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
          .catch(() => {
            if (alive) setBusySlots([]);
          })
          .finally(() => {
            if (alive) setBusyLoadedFor(`${selectedResourceId}|${day}`);
          });
        return () => {
          alive = false;
        };
      }
    }
  }, [selectedResourceId, date, isInterday, tenantOpenTime]);

  // 3. CRM Check
  useEffect(() => {
    setPhoneInvalid(false);
    if (custPhone.length < 9) {
      setIsReturning(false);
      setNameLocked(false);
      if (nameAutoFilledRef.current) {
        setCustName("");
        nameAutoFilledRef.current = false;
      }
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
          const storedName = String(resExist.data.name ?? "").trim();
          if (storedName) {
            setCustName(storedName.toUpperCase());
            setNameLocked(true);
            nameAutoFilledRef.current = true;
            toast.info(`Pelanggan terdaftar: ${storedName}`);
          } else {
            setNameLocked(false);
            if (nameAutoFilledRef.current) {
              setCustName("");
              nameAutoFilledRef.current = false;
            }
            toast.info("Nomor terdaftar tanpa nama. Isi nama customer.");
          }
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
          setNameLocked(false);
          if (nameAutoFilledRef.current) {
            setCustName("");
            nameAutoFilledRef.current = false;
          }
          setCustomerId("");
          setPointsInfo(null);
          setPointsToRedeem(0);
          try {
            const resWa = await api.get(
              `/public/validate-phone?phone=${encodeURIComponent(custPhone)}`,
            );
            if (phoneRef.current === custPhone) setPhoneInvalid(resWa.data?.valid !== true);
          } catch {
            // Gagal cek (jaringan/provider) - jangan blokir kasir.
            setPhoneInvalid(false);
          }
        }
      } catch {
        setIsReturning(false);
        setNameLocked(false);
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [custPhone]);

  // Rentang jam paket (bila dikunci) & hari yang diizinkan.
  const packageTimeWindow = useMemo(() => {
    const tl = selectedItem?.metadata?.time_lock;
    if (!tl?.enabled) return null;
    const from = parseLockClock(tl.from);
    const to = parseLockClock(tl.to);
    if (from == null || to == null || from >= to) return null;
    return { from, to, label: `${tl.from}–${tl.to}` };
  }, [selectedItem]);
  const packageDayLock = useMemo(() => {
    const dl = selectedItem?.metadata?.day_lock;
    if (!dl?.enabled || !Array.isArray(dl.days)) return null;
    const days = dl.days.filter((d) => d >= 1 && d <= 7);
    return days.length ? days : null;
  }, [selectedItem]);
  const dayLockAllowed = useMemo(() => {
    if (!packageDayLock || !date) return true;
    const wd = date.getDay() === 0 ? 7 : date.getDay();
    return packageDayLock.includes(wd);
  }, [packageDayLock, date]);
  // Jendela efektif = jam operasional ∩ jam paket.
  const slotWindow = useMemo(
    () =>
      packageTimeWindow
        ? {
            openMinutes: Math.max(operatingWindow.openMinutes, packageTimeWindow.from),
            closeMinutes: Math.min(operatingWindow.closeMinutes, packageTimeWindow.to),
          }
        : operatingWindow,
    [operatingWindow, packageTimeWindow],
  );

  // 4. Time Slots Generator
  const availableSlots = useMemo(() => {
    if (!selectedItem || isInterday) return [];
    if (!dayLockAllowed) return [];
    // Window = durasi 1 unit paket; granularitas jam-mulai dipisah agar paket
    // >1 jam tetap bisa mulai per jam (mis. paket 3 jam mulai 09/10/11…), bukan
    // hanya kelipatan durasinya. Samakan dgn slotStartStep() di mobile.
    const window = selectedItem.unit_duration || 60;
    // Granularitas jam-mulai per resource (default 30m), terpisah dari durasi,
    // tapi tak pernah lebih kasar dari durasi sesi itu sendiri.
    const startStep = effectiveStartStep(slotIntervalMin, window);
    const slots: string[] = [];
    if (packageTimeWindow) {
      // Paket berjam: slot harus muat penuh di dalam rentang paket.
      for (let m = slotWindow.openMinutes; m + window <= slotWindow.closeMinutes; m += startStep) {
        slots.push(minutesToClock(m));
      }
      return slots;
    }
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
  }, [selectedItem, isInterday, tenantOpenTime, operatingWindow, slotIntervalMin, packageTimeWindow, slotWindow, dayLockAllowed]);

  const recommendedWalkInSlot = useMemo(() => {
    if (bookingMode !== "walkin") return "";
    return resolveRecommendedWalkInSlot(availableSlots, date, tenantNow);
  }, [availableSlots, bookingMode, date, tenantNow]);

  // Slot untuk <SlotPicker> - startMin mentah (overnight ≥24j direkonstruksi dari
  // urutan string) + status available/past mengikuti aturan grid lama.
  const pickerSlots = useMemo<PickerSlot[]>(() => {
    let prevNaive = -1;
    let wrap = 0;
    const win = selectedItem?.unit_duration || 60;
    return availableSlots.map((t) => {
      const [h, m] = t.split(":").map(Number);
      const naive = h * 60 + m;
      if (naive < prevNaive) wrap += 1440;
      prevNaive = naive;
      // Bentrok bila rentang 1 sesi menabrak booking lain (bukan cuma jam mulai).
      const isBusy = busySlots.some(
        (s) => naive < s.end_min && naive + win > s.start_min,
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
  }, [availableSlots, busySlots, bookingMode, date, tenantToday, tenantNow, selectedItem]);

  const maxAvailableSessions = useMemo(() => {
    if (selectedItem && isInterday) return maxInterdayUnits(selectedItem.price_unit);
    if (!selectedTime || !selectedItem) return 12;
    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    let availableMin = slotWindow.closeMinutes - startMin;
    if (nextBusy)
      availableMin = Math.min(availableMin, nextBusy.start_min - startMin);
    return Math.floor(availableMin / (selectedItem.unit_duration || 60)) || 1;
  }, [selectedTime, busySlots, selectedItem, isInterday, slotWindow]);

  // Apa yang membatasi maxAvailableSessions: 'busy' (slot terisi berikutnya) atau
  // 'close' (jam tutup). Untuk hint di bawah badge "Slot Maks" - selaras mobile.
  const durationCapReason = useMemo<"busy" | "close" | "none">(() => {
    if (!selectedTime || !selectedItem || isInterday) return "none";
    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const closeRoom = slotWindow.closeMinutes - startMin;
    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    const busyRoom = nextBusy ? nextBusy.start_min - startMin : null;
    if (busyRoom !== null && busyRoom <= closeRoom) return "busy";
    return "close";
  }, [selectedTime, selectedItem, isInterday, busySlots, slotWindow]);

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
  // Tebus hadiah stempel - diskon ber-cap reward_value (XOR promo/poin).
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
    // Admin: pertanyaan wajib-customer tak memblokir (bisa dilengkapi di detail booking).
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
        ...(questionsLoaded ? { form_answers: answersPayload(bookingQuestions, qAnswers) } : {}),
      });
      toast.success(
        bookingMode === "walkin"
          ? "Sesi walk-in berhasil dibuat"
          : "Reservasi berhasil disimpan",
      );
      const newId = res.data?.booking_id || res.data?.booking?.id || "";
      const redirectPath =
        bookingMode === "walkin"
          ? `/admin/pos?active=${newId}`
          : newId
            ? // Langsung ke detail booking baru: catat DP, salin link pelanggan, dst.
              `/admin/bookings/${newId}`
            : // Fallback: Kalender di tanggal booking tersebut.
              `/admin/bookings?date=${format(date || tenantToday, "yyyy-MM-dd")}`;
      router.push(redirectPath);
    } catch (err: unknown) {
      toast.error((err as ApiError).response?.data?.error || "Gagal menyimpan");
    } finally {
      setIsSubmitting(false);
    }
  };

  // Quick-start jam-mulai (mirror mobile): "Mulai sekarang" (hari berjalan) &
  // "Jam custom". Jam bebas di luar grid; validasi hanya dalam jam operasional.
  const spanMinutes = selectedItem ? (selectedItem.unit_duration || 60) * durationValue : 60;
  const lockBlocks = (min: number) => {
    if (!dayLockAllowed) {
      toast.error("Paket tidak berlaku di hari ini", {
        description: `Hanya: ${(packageDayLock || []).map((d) => LOCK_DAY_NAMES[d]).join(", ")}.`,
      });
      return true;
    }
    if (packageTimeWindow && (min < slotWindow.openMinutes || min + spanMinutes > slotWindow.closeMinutes)) {
      toast.error("Di luar jam paket", {
        description: `Paket ini hanya berlaku jam ${packageTimeWindow.label}.`,
      });
      return true;
    }
    return false;
  };
  const setStartNow = () => {
    const hh = String(tenantNow.getHours()).padStart(2, "0");
    const mm = String(tenantNow.getMinutes()).padStart(2, "0");
    if (lockBlocks(tenantNow.getHours() * 60 + tenantNow.getMinutes())) return;
    setSelectedTime(`${hh}:${mm}`);
    setIsCustomStart(true);
    scrollToSection(summaryRef);
  };
  const applyCustomStart = (value: string) => {
    const [h, m] = value.split(":").map(Number);
    if (Number.isNaN(h) || Number.isNaN(m)) return;
    const min = h * 60 + m;
    if (lockBlocks(min)) return;
    if (min < operatingWindow.openMinutes || min + spanMinutes > operatingWindow.closeMinutes) {
      toast.error("Di luar jam operasional", {
        description: `Pilih jam dalam rentang ${tenantOpenTime}–${tenantCloseTime}.`,
      });
      return;
    }
    setSelectedTime(value);
    setIsCustomStart(true);
    setCustomTimeOpen(false);
    scrollToSection(summaryRef);
  };
  const clearCustomStart = () => {
    setSelectedTime("");
    setIsCustomStart(false);
  };

  // 2. Ganti blok loading lama dengan ini:
  if (loading) {
    return <ManualBookingSkeleton />;
  }

  const fullDateLabel = date
    ? format(date, "EEEE, dd MMMM yyyy", { locale: idLocale })
    : "";
  const showSchedule = Boolean(selectedMainId);
  const scheduleReady = isInterday || Boolean(selectedTime);
  const canSubmit = Boolean(selectedTime && custName && custPhone && !phoneInvalid);

  // Label CTA progresif (mirror tombol panel mobile).
  const submitLabel = !selectedMainId
    ? "Pilih paket dulu"
    : !scheduleReady
      ? "Pilih slot dulu"
      : !custName.trim()
        ? "Isi nama customer dulu"
        : "Simpan Booking";

  // Isi ringkasan - dipakai di panel samping (desktop) & kartu inline (mobile).
  const summaryInner = (
    <div className="space-y-2.5">
      <SumRow label="Customer" value={custName || "Belum diisi"} sub={custPhone || undefined} muted={!custName} />
      {currentResource ? (
        <SumRow label="Resource" value={currentResource.name} sub={currentResource.category || undefined} />
      ) : null}
      {selectedItem ? (
        <SumRow
          label="Paket"
          value={selectedItem.name}
          trailing={`Rp${selectedItem.price.toLocaleString("id-ID")}${selectedItem.price_unit ? `/${selectedItem.price_unit}` : ""}`}
        />
      ) : null}
      {selectedItem && scheduleReady ? (
        <SumRow label="Jadwal" value={timelineSummary} sub={fullDateLabel || undefined} />
      ) : (
        <p className="pt-1 text-[11px] leading-relaxed text-slate-400">
          Pilih paket &amp; jadwal dulu untuk melihat rincian harga.
        </p>
      )}

      {selectedItem && scheduleReady ? (
        <>
          <div className="my-1 border-t border-slate-100 dark:border-white/10" />
          <LineItem
            label={selectedItem.name}
            sub={`${durationValue} ${selectedItem.price_unit || "sesi"} × Rp${selectedItem.price.toLocaleString("id-ID")}`}
            value={`Rp${(selectedItem.price * durationValue).toLocaleString("id-ID")}`}
          />
          {(currentResource?.items || [])
            .filter((i) => selectedAddons.includes(i.id))
            .map((a) => (
              <LineItem key={a.id} label={a.name} value={`Rp${(a.price || 0).toLocaleString("id-ID")}`} />
            ))}
          {promoPreview?.valid ? (
            <LineItem
              label={`Promo ${promoPreview.label || promoCode}`}
              value={`− Rp${Number(promoPreview.discount_amount || 0).toLocaleString("id-ID")}`}
              green
            />
          ) : null}
          {!promoPreview?.valid && pointsDiscount > 0 ? (
            <LineItem label={`Tukar ${pointsToRedeem} poin`} value={`− Rp${pointsDiscount.toLocaleString("id-ID")}`} green />
          ) : null}
          {!promoPreview?.valid && rewardDiscount > 0 ? (
            <LineItem label="Hadiah loyalti" value={`− Rp${rewardDiscount.toLocaleString("id-ID")}`} green />
          ) : null}
        </>
      ) : null}

      <div className="my-1 border-t border-slate-100 dark:border-white/10" />
      <div className="flex items-center justify-between">
        <span className="text-sm font-extrabold text-slate-900 dark:text-white">Total</span>
        <span className="text-xl font-extrabold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
          Rp{totalAfterPromo().toLocaleString("id-ID")}
        </span>
      </div>
      <p className="text-[11px] font-medium text-slate-400">
        DP final mengikuti policy tenant &amp; override resource saat booking disimpan.
      </p>
    </div>
  );

  if (opsLocked) return <OperationsLockedWall />;

  return (
    <div className="min-h-screen bg-slate-50 pb-28 font-plus-jakarta dark:bg-[#050505]">
      <div className="mx-auto max-w-2xl px-3 pt-4 lg:max-w-5xl">
        {/* Header: back + judul (paritas AppBar mobile) */}
        <div className="mb-3 flex items-center gap-2">
          <Button
            variant="ghost"
            size="icon"
            onClick={() => (selectedResourceId ? setSelectedResourceId("") : router.back())}
            className="rounded-xl hover:bg-slate-100 dark:hover:bg-white/5"
          >
            <ArrowLeft size={20} className="dark:text-white" />
          </Button>
          <div className="min-w-0">
            <h1 className="truncate text-lg font-extrabold tracking-tight text-slate-900 dark:text-white">
              {currentResource ? currentResource.name : "Buat Booking"}
            </h1>
            <p className="truncate text-xs text-slate-500 dark:text-slate-400">
              {currentResource
                ? (currentResource.category || "Pilih paket, jadwal & pelanggan")
                : pickPackage
                  ? "Pilih paket, ruangnya terisi otomatis"
                  : "Pilih unit yang mau dibooking"}
            </p>
          </div>
        </div>

        {!selectedResourceId ? (
          /* ===== STEP 1: PILIH UNIT/RESOURCE (grid + cari + kategori) ===== */
          <div className="space-y-3">
            {packageFirst ? (
              <div role="group" aria-label="Mulai dari" className="grid grid-cols-2 gap-1 rounded-xl bg-slate-200/70 p-1 dark:bg-white/10">
                {[false, true].map((byRoom) => (
                  <button
                    key={String(byRoom)}
                    type="button"
                    aria-pressed={startByRoom === byRoom}
                    onClick={() => setStartByRoom(byRoom)}
                    className={cn(
                      "h-10 rounded-lg text-sm font-semibold transition-colors",
                      startByRoom === byRoom
                        ? "bg-white text-slate-900 shadow-sm dark:bg-[#0c0c0c] dark:text-white"
                        : "text-slate-600 dark:text-slate-300",
                    )}
                  >
                    {byRoom ? "Pilih ruang" : "Pilih paket"}
                  </button>
                ))}
              </div>
            ) : null}
            {pickPackage ? (
              <PackageFirstPicker
                resources={resources}
                onPick={({ resourceId, itemId }) => {
                  setSelectedResourceId(resourceId);
                  setSelectedMainId(itemId);
                  setPickedGroup("");
                  setSelectedTime("");
                  setIsCustomStart(false);
                  setSelectedAddons([]);
                  setDurationValue(1);
                  window.scrollTo({ top: 0 });
                }}
              />
            ) : (
            <>
            <div className="relative">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <Input
                value={resQuery}
                onChange={(e) => setResQuery(e.target.value)}
                placeholder="Cari resource / kategori…"
                className="h-11 rounded-xl border-slate-200 bg-white pl-10 text-sm dark:border-white/10 dark:bg-[#0c0c0c]"
              />
            </div>

            {resourceCategories.length > 1 ? (
              <div className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
                {resourceCategories.map((cat) => {
                  const on = (resourceCategories.includes(resCat) ? resCat : "Semua") === cat;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setResCat(cat)}
                      className={cn(
                        "shrink-0 rounded-full border px-4 py-1.5 text-xs font-bold transition",
                        on
                          ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                          : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
                      )}
                    >
                      {cat}
                    </button>
                  );
                })}
              </div>
            ) : null}

            {filteredResources.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-white p-8 text-center text-sm text-slate-500 dark:border-white/10 dark:bg-[#0c0c0c]">
                {resources.length === 0
                  ? "Belum ada resource yang bisa dibooking."
                  : "Tidak ada resource yang cocok."}
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                {filteredResources.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => {
                      setSelectedResourceId(r.id);
                      setSelectedMainId("");
                      setPickedGroup("");
                      setSelectedTime("");
                      setSelectedAddons([]);
                    }}
                    className="flex flex-col items-start rounded-2xl border border-slate-200 bg-white p-4 text-left shadow-sm transition-colors hover:border-[var(--bookinaja-300)] hover:bg-[var(--bookinaja-50)]/40 dark:border-white/10 dark:bg-[#0c0c0c] dark:hover:bg-white/5"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-600)] dark:bg-[var(--bookinaja-600)]/15 dark:text-[var(--bookinaja-300)]">
                      <Box size={18} />
                    </span>
                    <p className="mt-3 line-clamp-2 text-sm font-bold text-slate-900 dark:text-white">
                      {r.name}
                    </p>
                    {r.category ? (
                      <p className="mt-0.5 truncate text-xs text-slate-400">{r.category}</p>
                    ) : null}
                    {(r.items || []).some((i) =>
                      ["main_option", "main", "console_option"].includes(i.item_type),
                    ) ? (
                      <p className="mt-2 text-[11px] font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">
                        {
                          (r.items || []).filter((i) =>
                            ["main_option", "main", "console_option"].includes(i.item_type),
                          ).length
                        }{" "}
                        paket
                      </p>
                    ) : null}
                  </button>
                ))}
              </div>
            )}
            </>
            )}
          </div>
        ) : (
          /* ===== STEP 2: BUILDER (Customer → Paket → Jadwal → …) ===== */
          <div className="lg:grid lg:grid-cols-[minmax(0,1fr)_360px] lg:items-start lg:gap-6">
          <div className="space-y-5">
            {/* 01 CUSTOMER */}
            <div className="space-y-2.5">
              <StepLabel n="01" title="Customer" />
              <button
                type="button"
                onClick={() => setCustomerPickerOpen(true)}
                className="flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--bookinaja-50)] px-3 py-3 text-sm font-bold text-[var(--bookinaja-700)] transition hover:bg-[var(--bookinaja-100)] dark:bg-white/5 dark:text-[var(--bookinaja-300)] dark:hover:bg-white/10"
              >
                <Users className="h-4 w-4" />
                Pilih dari daftar pelanggan
              </button>
              <Card className="divide-y divide-slate-100 rounded-2xl border border-slate-200 bg-white px-3.5 shadow-sm dark:divide-white/10 dark:border-white/10 dark:bg-[#0c0c0c]">
                <div className="flex items-center gap-3 py-1">
                  <Phone className="h-4 w-4 shrink-0 text-slate-400" />
                  <Input
                    value={custPhone}
                    onChange={(e) => setCustPhone(e.target.value.replace(/\D/g, ""))}
                    placeholder="Nomor WhatsApp"
                    inputMode="tel"
                    className="h-11 border-0 bg-transparent px-0 text-sm font-semibold shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                  {phoneInvalid ? (
                    <AlertCircle className="h-4 w-4 shrink-0 text-red-500" />
                  ) : null}
                  {isReturning ? (
                    <Badge className="shrink-0 border-none bg-[var(--bookinaja-600)] text-[10px] font-semibold text-white">
                      Member
                    </Badge>
                  ) : null}
                </div>
                <div className="flex items-center gap-3 py-1">
                  <User className="h-4 w-4 shrink-0 text-slate-400" />
                  <Input
                    value={custName}
                    onChange={(e) => setCustName(e.target.value.toUpperCase())}
                    readOnly={nameLocked}
                    placeholder="Nama customer"
                    className="h-11 border-0 bg-transparent px-0 text-sm font-semibold shadow-none focus-visible:ring-0 dark:bg-transparent"
                  />
                </div>
              </Card>
              <p
                className={cn(
                  "flex items-center gap-1.5 px-1 text-[11px] font-medium",
                  phoneInvalid ? "text-red-500" : "text-slate-400",
                )}
              >
                <Smartphone className="h-3 w-3" />
                {phoneInvalid
                  ? "Nomor WhatsApp tidak valid."
                  : nameLocked
                  ? "Pelanggan terdaftar. Nama sesuai data pelanggan."
                  : isReturning
                    ? "Nomor terdaftar tanpa nama. Isi nama customer."
                    : "Nota & akses booking dikirim ke nomor ini."}
              </p>
            </div>

            {bookingQuestions.length > 0 ? (
              <Card className="p-4">
                <BookingQuestionsFields
                  questions={bookingQuestions}
                  value={qAnswers}
                  onChange={setQAnswers}
                  relaxRequired
                />
              </Card>
            ) : null}

            {/* 02 PAKET */}
            <div className="space-y-2.5">
              <StepLabel n="02" title="Paket" />
              {packageGroups.length ? (
                <PackageGroupTabs
                  groups={packageGroups}
                  active={activeGroup}
                  onChange={setPickedGroup}
                  primaryColor="var(--bookinaja-600)"
                  textClass="text-slate-800 dark:text-slate-100"
                />
              ) : null}
              {mainServiceOptions.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  {visiblePackages.map((item) => (
                    <Choice
                      key={item.id}
                      label={`${packageGroups.length ? shortPackageName(item) : item.name} · Rp${item.price.toLocaleString("id-ID")}${item.price_unit ? `/${unitWord(item.price_unit)}` : ""}`}
                      active={selectedMainId === item.id}
                      onClick={() => {
                        setSelectedMainId(item.id);
                        if (!isInterdayUnit(item.price_unit)) {
                          setSelectedTime("");
                          setIsCustomStart(false);
                        }
                      }}
                    />
                  ))}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                  Belum ada paket untuk unit ini. Tambahkan dulu dari pengaturan resource.
                </div>
              )}
            </div>

            {/* 03 JADWAL */}
            {showSchedule ? (
              <div className="space-y-3">
                <StepLabel n="03" title="Jadwal" />

                {/* Strip 14 hari + tombol kalender */}
                <div className="flex items-stretch gap-2">
                  <div className="-mx-1 flex flex-1 gap-2 overflow-x-auto px-1">
                    {Array.from({ length: 14 }).map((_, i) => {
                      const d = addDays(tenantToday, i);
                      const on = date ? isSameDay(date, d) : false;
                      return (
                        <button
                          key={i}
                          type="button"
                          onClick={() => {
                            setDate(d);
                            if (!isInterday) {
                              setSelectedTime("");
                              setIsCustomStart(false);
                            }
                          }}
                          className={cn(
                            "flex h-16 w-14 shrink-0 flex-col items-center justify-center rounded-xl border transition",
                            on
                              ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
                              : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-[#0c0c0c] dark:text-slate-300",
                          )}
                        >
                          <span className={cn("text-[10px] font-semibold", on ? "text-white/80" : "text-slate-400")}>
                            {i === 0 ? "Hari ini" : i === 1 ? "Besok" : format(d, "EEE", { locale: idLocale })}
                          </span>
                          <span className="mt-0.5 text-lg font-bold leading-none">{d.getDate()}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Popover>
                    <PopoverTrigger asChild>
                      <button
                        type="button"
                        className="flex h-16 w-12 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white text-[var(--bookinaja-600)] dark:border-white/10 dark:bg-[#0c0c0c]"
                      >
                        <CalendarIcon size={20} />
                      </button>
                    </PopoverTrigger>
                    <PopoverContent
                      className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl border border-slate-200 bg-white p-2 shadow-xl dark:border-slate-800 dark:bg-slate-950"
                      align="end"
                    >
                      <Calendar
                        mode="single"
                        selected={date}
                        onSelect={(value) => {
                          setDate(value ? normalizeCalendarDate(value) : value);
                          if (!isInterday) {
                            setSelectedTime("");
                            setIsCustomStart(false);
                          }
                        }}
                        disabled={(d) => normalizeCalendarDate(d) < tenantToday}
                        initialFocus
                        className="w-full [--cell-size:2.55rem]"
                      />
                    </PopoverContent>
                  </Popover>
                </div>
                {fullDateLabel ? (
                  <p className="px-1 text-xs font-medium text-slate-500 dark:text-slate-400">{fullDateLabel}</p>
                ) : null}

                {!isInterday && (packageTimeWindow || packageDayLock) ? (
                  <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                    {!dayLockAllowed
                      ? `Paket ini tidak berlaku di hari ini, hanya ${(packageDayLock || []).map((d) => LOCK_DAY_NAMES[d]).join(", ")}.`
                      : `Paket ini berlaku${packageTimeWindow ? ` jam ${packageTimeWindow.label}` : ""}${packageDayLock ? ` · hari ${packageDayLock.map((d) => LOCK_DAY_NAMES[d]).join(", ")}` : ""}.`}
                  </div>
                ) : null}

                {isInterday ? (
                  <div className="flex items-center gap-3 rounded-xl bg-[var(--bookinaja-50)] p-3 dark:bg-[var(--bookinaja-600)]/10">
                    <ShieldCheck className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" />
                    <p className="text-xs font-semibold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                      {interdayStartCopy(selectedItem?.price_unit, tenantOpenTime)}
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {/* Quick-start: Mulai sekarang (hari ini) + Jam custom */}
                    <div className="flex gap-2">
                      {date && isSameDay(date, tenantToday) ? (
                        <button
                          type="button"
                          onClick={setStartNow}
                          className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] text-sm font-bold text-[var(--bookinaja-700)] transition hover:bg-[var(--bookinaja-100)] dark:bg-[var(--bookinaja-600)]/10 dark:text-[var(--bookinaja-200)]"
                        >
                          <PlayCircle size={16} />
                          Mulai sekarang
                        </button>
                      ) : null}
                      <Popover open={customTimeOpen} onOpenChange={setCustomTimeOpen}>
                        <PopoverTrigger asChild>
                          <button
                            type="button"
                            onClick={() => setCustomTimeInput(selectedTime || "")}
                            className="flex h-11 flex-1 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white text-sm font-bold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:bg-[#0c0c0c] dark:text-slate-200 dark:hover:bg-white/5"
                          >
                            <Clock size={16} />
                            Jam custom
                          </button>
                        </PopoverTrigger>
                        <PopoverContent align="start" className="w-64 rounded-2xl p-3">
                          <p className="mb-2 text-xs font-semibold text-slate-500 dark:text-slate-400">
                            Jam mulai ({tenantOpenTime}–{tenantCloseTime})
                          </p>
                          <div className="flex gap-2">
                            <TimePickerField
                              value={customTimeInput}
                              onChange={(v) => setCustomTimeInput(v)}
                              className="h-11 flex-1 rounded-xl"
                            />
                            <Button
                              type="button"
                              onClick={() => customTimeInput && applyCustomStart(customTimeInput)}
                              disabled={!customTimeInput}
                              className="h-11 rounded-xl bg-[var(--bookinaja-600)] px-4 text-white hover:bg-[var(--bookinaja-700)]"
                            >
                              Set
                            </Button>
                          </div>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {isCustomStart && selectedTime ? (
                      <div className="flex items-center gap-2 rounded-xl border border-[var(--bookinaja-600)] bg-[var(--bookinaja-50)] px-3 py-2.5 dark:bg-[var(--bookinaja-600)]/10">
                        <Clock size={16} className="shrink-0 text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]" />
                        <span className="flex-1 text-sm font-bold text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]">
                          Mulai {selectedTime} · jam custom
                        </span>
                        <button
                          type="button"
                          onClick={clearCustomStart}
                          className="rounded-md p-1 text-[var(--bookinaja-600)] hover:bg-[var(--bookinaja-100)] dark:text-[var(--bookinaja-300)] dark:hover:bg-white/10"
                          aria-label="Hapus jam custom"
                        >
                          <X size={14} />
                        </button>
                      </div>
                    ) : null}

                    <div className="flex items-center gap-2">
                      <div className="h-px flex-1 bg-slate-100 dark:bg-white/10" />
                      <span className="text-[11px] font-medium text-slate-400">atau pilih slot</span>
                      <div className="h-px flex-1 bg-slate-100 dark:bg-white/10" />
                    </div>

                    <SlotPicker
                      key={`${date ? format(date, "yyyy-MM-dd") : ""}-${selectedMainId}`}
                      loading={!!date && busyLoadedFor !== `${selectedResourceId}|${format(date, "yyyy-MM-dd")}`}
                      onNextDay={
                        date
                          ? () => {
                              setDate(addDays(date, 1));
                              setSelectedTime("");
                              setIsCustomStart(false);
                            }
                          : undefined
                      }
                      slots={pickerSlots}
                      selected={isCustomStart ? null : selectedTime || null}
                      spanMinutes={selectedItem ? (selectedItem.unit_duration || 60) * durationValue : 0}
                      onSelect={(t) => handleTimeSelection(t)}
                    />
                  </div>
                )}

                {/* Jumlah unit / sesi (stepper) */}
                {scheduleReady ? (
                  <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white px-4 py-3 shadow-sm dark:border-white/10 dark:bg-[#0c0c0c]">
                    <div>
                      <p className="text-xs font-semibold text-slate-400">Jumlah {selectedItem?.price_unit || "sesi"}</p>
                      <p className="mt-0.5 text-[11px] text-slate-400">
                        Maks {maxAvailableSessions}
                        {durationCapReason === "busy"
                          ? " · dibatasi jadwal terisi"
                          : durationCapReason === "close"
                            ? " · sampai jam tutup"
                            : ""}
                      </p>
                    </div>
                    <div className="flex items-center gap-4">
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setDurationValue((d) => Math.max(1, d - 1))}
                        className="h-9 w-9 rounded-lg"
                      >
                        −
                      </Button>
                      <span className="w-8 text-center text-2xl font-bold tabular-nums text-[var(--bookinaja-600)]">
                        {durationValue}
                      </span>
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => setDurationValue((d) => Math.min(maxAvailableSessions, d + 1))}
                        className="h-9 w-9 rounded-lg"
                      >
                        +
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}

            {/* ADD-ON / PROMO / LOYALTI / RINGKASAN - setelah jadwal siap */}
            {showSchedule && scheduleReady ? (
              <>
                {enableAddons && addonOptions.length > 0 ? (
                  <div className="space-y-2.5">
                    <StepLabel n="04" title="Add-on" />
                    <div className="flex flex-wrap gap-2">
                      {addonOptions.map((addon) => (
                        <Choice
                          key={addon.id}
                          label={`${addon.name} · Rp${(addon.price || 0).toLocaleString("id-ID")}`}
                          active={selectedAddons.includes(addon.id)}
                          onClick={() =>
                            setSelectedAddons((p) =>
                              p.includes(addon.id) ? p.filter((x) => x !== addon.id) : [...p, addon.id],
                            )
                          }
                        />
                      ))}
                    </div>
                  </div>
                ) : null}

                {/* PROMO */}
                <div className="space-y-2">
                  <p className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Promo (opsional)</p>
                  <div className="flex gap-2">
                    <Input
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder="Kode voucher"
                      className="h-11 flex-1 rounded-xl border-slate-200 bg-white dark:border-white/10 dark:bg-[#0c0c0c]"
                    />
                    <Button
                      type="button"
                      onClick={handlePromoPreview}
                      disabled={isCheckingPromo}
                      className="h-11 rounded-xl bg-[var(--bookinaja-600)] px-4 text-white hover:bg-[var(--bookinaja-700)]"
                    >
                      {isCheckingPromo ? <Loader2 className="h-4 w-4 animate-spin" /> : "Cek"}
                    </Button>
                  </div>
                  {promoPreview?.valid ? (
                    <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs font-semibold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                      {promoPreview.label || promoCode} aktif · −Rp{Number(promoPreview.discount_amount || 0).toLocaleString("id-ID")}
                    </div>
                  ) : null}
                </div>

                {/* HADIAH LOYALTI (XOR promo/poin) */}
                {rewardReady && !promoPreview?.valid && pointsToRedeem === 0 ? (
                  <div className="space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Hadiah loyalti</p>
                    {useReward ? (
                      <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm dark:border-amber-500/20 dark:bg-amber-500/10">
                        <span className="font-semibold text-amber-800 dark:text-amber-200">
                          {calculateTotal() > 0 && rewardDiscount >= calculateTotal() ? "Sesi ini gratis 🎉" : "Hadiah stempel"} · −Rp{rewardDiscount.toLocaleString("id-ID")}
                        </span>
                        <button type="button" onClick={() => setUseReward(false)} className="text-xs font-medium text-rose-600 hover:underline dark:text-rose-300">
                          Lepas
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setUseReward(true)}
                        className="w-full rounded-xl border border-amber-300 bg-amber-50/60 px-4 py-3 text-left text-sm font-semibold text-amber-800 hover:bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                      >
                        {calculateTotal() > 0 && Math.min(pointsInfo?.reward_value || 0, calculateTotal()) >= calculateTotal()
                          ? `Tebus hadiah: ${pointsInfo?.reward_label || "Hadiah"} · sesi ini gratis 🎉`
                          : `Tebus hadiah stempel · potongan Rp${Math.min(pointsInfo?.reward_value || 0, calculateTotal()).toLocaleString("id-ID")}`}
                      </button>
                    )}
                  </div>
                ) : null}

                {/* TUKAR POIN */}
                {pointsInfo?.available && !promoPreview?.valid && !useReward ? (
                  <div className="space-y-2">
                    <p className="px-1 text-[11px] font-bold uppercase tracking-[0.12em] text-slate-400">Tukar poin (opsional)</p>
                    {pointsToRedeem > 0 ? (
                      <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm dark:border-emerald-500/20 dark:bg-emerald-500/10">
                        <span className="font-semibold text-emerald-700 dark:text-emerald-200">
                          Tukar {pointsToRedeem} poin · −Rp{pointsDiscount.toLocaleString("id-ID")}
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
                        <div className="flex gap-2">
                          <Input
                            type="number"
                            min={1}
                            max={maxRedeemablePoints}
                            value={pointsInput}
                            onChange={(e) => setPointsInput(e.target.value)}
                            placeholder="Jumlah poin"
                            className="h-11 flex-1 rounded-xl border-slate-200 bg-white dark:border-white/10 dark:bg-[#0c0c0c]"
                          />
                          <Button
                            type="button"
                            onClick={() => {
                              const n = Math.min(Math.max(Math.floor(Number(pointsInput) || 0), 0), maxRedeemablePoints);
                              if (n > 0) setPointsToRedeem(n);
                            }}
                            disabled={!pointsInput || Number(pointsInput) <= 0}
                            className="h-11 rounded-xl bg-[var(--bookinaja-600)] px-4 text-white hover:bg-[var(--bookinaja-700)]"
                          >
                            Tukar
                          </Button>
                        </div>
                        <p className="px-1 text-[11px] text-slate-500 dark:text-slate-400">
                          Saldo {pointsInfo.balance.toLocaleString("id-ID")} poin · 1 poin = Rp{pointsInfo.rp_per_point.toLocaleString("id-ID")}
                          {maxRedeemablePoints > 0 ? (
                            <button
                              type="button"
                              onClick={() => { setPointsToRedeem(maxRedeemablePoints); setPointsInput(String(maxRedeemablePoints)); }}
                              className="ml-2 font-semibold text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-300)]"
                            >
                              Pakai maks ({maxRedeemablePoints})
                            </button>
                          ) : null}
                        </p>
                      </>
                    )}
                  </div>
                ) : null}

                {/* RINGKASAN inline - hanya mobile; desktop pakai panel samping. */}
                <div className="space-y-2.5 lg:hidden">
                  <StepLabel n="05" title="Ringkasan" />
                  <Card className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0c0c0c]">
                    {summaryInner}
                  </Card>
                </div>
              </>
            ) : null}
          </div>

          {/* Panel ringkasan menetap (desktop) - mirror _summaryPanel mobile. */}
          <aside ref={summaryRef} className="hidden lg:block lg:sticky lg:top-4">
            <Card className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0c0c0c]">
              <h2 className="mb-3 text-base font-extrabold text-slate-900 dark:text-white">
                Ringkasan booking
              </h2>
              {summaryInner}
              <Button
                onClick={handleSave}
                disabled={isSubmitting || !canSubmit}
                className="mt-4 h-12 w-full rounded-xl bg-[var(--bookinaja-600)] text-sm font-bold text-white hover:bg-[var(--bookinaja-700)] disabled:opacity-60"
              >
                {isSubmitting ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <>
                    {submitLabel}
                    {canSubmit ? <ChevronRight size={20} strokeWidth={3} /> : null}
                  </>
                )}
              </Button>
            </Card>
          </aside>
          </div>
        )}
      </div>

      {/* Bottom bar submit (mobile saja - desktop pakai tombol di panel samping) */}
      {selectedResourceId ? (
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white/95 px-3 py-3 backdrop-blur lg:hidden dark:border-white/10 dark:bg-[#0a0a0a]/95">
          <div className="mx-auto flex max-w-2xl items-center gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-400">Total</p>
              <p className="truncate text-lg font-extrabold text-slate-900 dark:text-white">
                Rp{totalAfterPromo().toLocaleString("id-ID")}
              </p>
            </div>
            <Button
              onClick={handleSave}
              disabled={isSubmitting || !canSubmit}
              className="h-12 flex-1 rounded-xl bg-[var(--bookinaja-600)] text-sm font-bold text-white hover:bg-[var(--bookinaja-700)]"
            >
              {isSubmitting ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : (
                <>
                  Simpan Booking
                  <ChevronRight size={20} strokeWidth={3} />
                </>
              )}
            </Button>
          </div>
        </div>
      ) : null}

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

// Judul step bernomor (01/02/03…) - paritas _stepLabel mobile.
function StepLabel({ n, title }: { n: string; title: string }) {
  return (
    <div className="flex items-center gap-2 px-1">
      <span className="flex h-6 w-6 items-center justify-center rounded-lg bg-[var(--bookinaja-600)] text-[10px] font-extrabold text-white">
        {n}
      </span>
      <span className="text-sm font-extrabold text-slate-900 dark:text-white">{title}</span>
    </div>
  );
}

// Chip pilihan (paket / add-on) - paritas _choice mobile.
function Choice({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "rounded-xl border px-3.5 py-2 text-xs font-semibold transition",
        active
          ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)] text-white"
          : "border-slate-200 bg-white text-slate-600 hover:border-[var(--bookinaja-300)] dark:border-white/10 dark:bg-white/5 dark:text-slate-300",
      )}
    >
      {label}
    </button>
  );
}

// Baris ringkasan identitas/jadwal (label kiri, nilai kanan + sub).
function SumRow({ label, value, sub, trailing, muted }: { label: string; value: string; sub?: string; trailing?: string; muted?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <span className="shrink-0 text-xs font-medium text-slate-400">{label}</span>
      <div className="min-w-0 text-right">
        <p className={cn("truncate text-sm font-semibold", muted ? "text-slate-400" : "text-slate-900 dark:text-white")}>
          {value}
        </p>
        {trailing ? <p className="text-[11px] font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-300)]">{trailing}</p> : null}
        {sub ? <p className="truncate text-[11px] text-slate-400">{sub}</p> : null}
      </div>
    </div>
  );
}

// Baris rincian harga.
function LineItem({ label, sub, value, green }: { label: string; sub?: string; value: string; green?: boolean }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <div className="min-w-0">
        <p className="truncate text-sm text-slate-600 dark:text-slate-300">{label}</p>
        {sub ? <p className="truncate text-[11px] text-slate-400">{sub}</p> : null}
      </div>
      <span className={cn("shrink-0 text-sm font-semibold", green ? "text-emerald-600 dark:text-emerald-300" : "text-slate-900 dark:text-white")}>
        {value}
      </span>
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
