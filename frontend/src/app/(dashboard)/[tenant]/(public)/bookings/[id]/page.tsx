"use client";
/* eslint-disable @typescript-eslint/no-explicit-any */
import {
  BookingQuestionsFields,
  answersPayload,
  missingRequired,
  useBookingQuestions,
  type BookingAnswerState,
} from "@/components/booking/booking-questions";
import { useEffect, useState, useMemo, useRef } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Image from "next/image";
import {
  addDays,
  format,
  parse,
  isSameDay,
} from "date-fns";
import { id as idLocale } from "date-fns/locale";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  ChevronRight,
  ArrowLeft,
  Calendar as CalendarIcon,
  Loader2,
  ShieldCheck,
  Image as ImageIcon,
  Check,
  Plus,
  AlertCircle,
  Clock,
  Zap,
  Gift,
  Info,
} from "lucide-react";
import api from "@/lib/api";
import { effectiveStartStep } from "@/lib/slot-engine";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import { useTenant } from "@/context/tenant-context";
import { setCustomerAuthCookie, syncTenantCookies } from "@/lib/tenant-session";
import { getCookie } from "cookies-next";
import { trackDiscoveryEvent } from "@/lib/discovery-analytics";
import { trackSiteEvent } from "@/lib/site-analytics";
import { publicThemeConfig } from "@/lib/page-builder";
import {
  getPreviewSurfaceClass,
  getThemeVisuals,
} from "@/components/tenant/public/landing/builder-renderer";
import { useCustomerSessionPreview } from "@/lib/customer-session-preview";
import {
  INTERDAY_PAST_COPY,
  RANGE_CONFLICT_COPY,
  interdayStartCopy,
  isInterdayUnit,
  maxInterdayUnits,
  bookingEndDate,
} from "@/lib/price-units";
import {
  itemsInGroup,
  packageGroupNames,
  packageGroupOf,
  shortPackageName,
  UNGROUPED_LABEL,
} from "@/lib/package-groups";
import { PackageGroupTabs } from "@/components/booking/package-group-tabs";
import { SlotPicker, type PickerSlot } from "@/components/booking/slot-picker";
import {
  BogoExplainerContent,
  type PublicBogo,
} from "@/components/booking/bogo-explainer";

function priceUnitLabel(value?: string) {
  switch (String(value || "").toLowerCase()) {
    case "hour":
      return "jam";
    case "session":
      return "sesi";
    case "day":
      return "hari";
    case "week":
      return "minggu";
    case "month":
      return "bulan";
    case "year":
      return "tahun";
    default:
      return "sesi";
  }
}

function durationCountLabel(value?: string) {
  switch (String(value || "").toLowerCase()) {
    case "hour":
      return "jam";
    case "day":
      return "hari";
    case "week":
      return "minggu";
    case "month":
      return "bulan";
    case "year":
      return "tahun";
    default:
      return "sesi";
  }
}

// Penguncian paket (opsional): baca metadata.time_lock / day_lock supaya slot
// di luar rentang jam / hari yang diizinkan tidak bisa dipilih customer.
// Selaras dengan enforcement backend (reservation/timewindow.go).
function parseLockClock(hhmm?: string): number | null {
  if (!hhmm) return null;
  if (hhmm === "24:00") return 24 * 60;
  const [h, m] = String(hhmm).split(":").map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

// Penomoran ISO: 1=Senin ... 7=Minggu (konsisten dengan backend).
function isoWeekdayOf(d: Date): number {
  const wd = d.getDay();
  return wd === 0 ? 7 : wd;
}

const INDO_WEEKDAY_NAMES: Record<number, string> = {
  1: "Senin",
  2: "Selasa",
  3: "Rabu",
  4: "Kamis",
  5: "Jumat",
  6: "Sabtu",
  7: "Minggu",
};

// Mirrors backend calculateDepositAmount (reservation/service.go) so the
// customer sees the exact "pay now" amount before committing to the booking.
function calculateDepositPreview(
  grandTotal: number,
  enabled?: boolean,
  percentage?: number,
  nominal?: number,
) {
  if (!enabled || grandTotal <= 0) return 0;
  // DP nominal tetap (setelan tenant) menggantikan persentase.
  const fixed = Number(nominal || 0);
  if (fixed > 0) return Math.min(Math.round(fixed), grandTotal);
  const pct = Number(percentage || 0);
  if (pct <= 0) return 0;
  let dp = Math.round(grandTotal * (pct / 100));
  if (dp < 10000) dp = 10000;
  if (dp > grandTotal) dp = grandTotal;
  return dp;
}

function isMainBookingItem(item: any) {
  return ["main_option", "main", "console_option", "package", "pricing"].includes(
    String(item?.item_type || "").toLowerCase(),
  );
}

function isAddonBookingItem(item: any) {
  return ["add_on", "addon"].includes(String(item?.item_type || "").toLowerCase());
}

export default function ResourceBookingDetail() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const { profile } = useTenant();

  const [resource, setResource] = useState<any>(null);
  const [busySlots, setBusySlots] = useState<any[]>([]);
  // Tanggal yang jadwalnya sudah termuat; beda dari `date` = masih memuat.
  const [busyLoadedFor, setBusyLoadedFor] = useState("");
  // Granularitas jam-mulai (menit) per resource dari server. Default 30.
  const [slotIntervalMin, setSlotIntervalMin] = useState<number>(0); // 0 = Auto
  const [loading, setLoading] = useState(true);

  // Scroll Refs
  const step2Ref = useRef<HTMLDivElement>(null);
  const step3Ref = useRef<HTMLDivElement>(null);
  // Only auto-scroll the first time a step is revealed, so changing an earlier
  // choice later doesn't yank the page forward.
  const didScrollStep2Ref = useRef(false);
  const didScrollStep3Ref = useRef(false);

  // Form State
  const [date, setDate] = useState<Date | undefined>(undefined);
  const [custName, setCustName] = useState("");
  // Pertanyaan booking kustom tenant (mis. "Jenis Pemotretan").
  const [qAnswers, setQAnswers] = useState<BookingAnswerState>({});
  // Pesan/request khusus customer untuk bisnis (opsional).
  const [custNote, setCustNote] = useState("");
  const [qShowErrors, setQShowErrors] = useState(false);
  const { questions: bookingQuestions, loaded: questionsLoaded } = useBookingQuestions(
    params?.id ? `/public/booking-questions?resource_id=${params.id}` : null,
  );
  const [custPhone, setCustPhone] = useState("");
  const [selectedTime, setSelectedTime] = useState("");
  const [durationValue, setDurationValue] = useState(1);
  const [selectedMainId, setSelectedMainId] = useState("");
  const [pickedGroup, setPickedGroup] = useState("");
  // Paket sudah dipilih di halaman sebelumnya (?paket=): cukup tampilkan paket
  // itu, daftar lengkap dibuka lewat "Ganti".
  const [packageLocked, setPackageLocked] = useState(false);
  const [selectedAddons, setSelectedAddons] = useState<string[]>([]);
  const [promoCode, setPromoCode] = useState("");
  const [promoPreview, setPromoPreview] = useState<any | null>(null);
  // Preview harga server-authoritative (aturan harga fleksibel diterapkan pada
  // harga baris DASAR). null = belum ada / tak berlaku → fallback hitung klien.
  const [rulePreview, setRulePreview] = useState<any | null>(null);
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  // Tukar poin loyalti (Fase 1b). Hanya untuk customer login (ambil saldo sendiri
  // via /user/me/loyalty/card - hindari bocor saldo lewat nomor HP). Poin XOR promo.
  const [pointsInfo, setPointsInfo] = useState<{ available: boolean; balance: number; rp_per_point: number; min_redeem_points: number } | null>(null);
  const [pointsToRedeem, setPointsToRedeem] = useState(0);
  const [pointsInput, setPointsInput] = useState("");
  // Tebus hadiah stempel: kartu penuh → diskon ber-cap reward_value (XOR promo/poin).
  const [rewardInfo, setRewardInfo] = useState<{ value: number; label: string } | null>(null);
  const [useReward, setUseReward] = useState(false);

  // UI States
  const [isCalendarOpen, setIsCalendarOpen] = useState(false);
  const [phoneStatus, setPhoneStatus] = useState<
    "idle" | "validating" | "valid" | "invalid"
  >("idle");
  const [isReturning, setIsReturning] = useState(false);
  // Nomor terdaftar: nama tersimpan ditampilkan read-only, dan pemesan wajib
  // membuktikan kepemilikan nomor lewat OTP (kecuali sudah login sbg pemiliknya).
  const [registeredName, setRegisteredName] = useState("");
  const [phoneRegistered, setPhoneRegistered] = useState(false);
  const [ownerVerified, setOwnerVerified] = useState(false);
  const [inlineOtp, setInlineOtp] = useState("");
  const [inlineOtpSent, setInlineOtpSent] = useState(false);
  const [inlineOtpSending, setInlineOtpSending] = useState(false);
  const [inlineOtpVerifying, setInlineOtpVerifying] = useState(false);
  // Jeda kirim ulang OTP (detik) - selaras otpSendCooldown backend (60 dtk).
  const [otpCooldown, setOtpCooldown] = useState(0);
  // Tamu (belum login) yang nomornya punya hadiah/poin di bisnis ini.
  const [loyaltyHint, setLoyaltyHint] = useState<{ has_reward: boolean; has_points: boolean } | null>(null);
  const customerPrefilledRef = useRef(false);
  const userTouchedNameRef = useRef(false);
  const userTouchedPhoneRef = useRef(false);
  // Promo BOGO aktif tenant (nama + waktu berlaku) untuk popover penjelasan.
  const [bogoPromoInfo, setBogoPromoInfo] = useState<PublicBogo | null>(null);
  const { customer: sessionCustomer, isAuthenticated: hasCustomerSession } =
    useCustomerSessionPreview();

  // Ambil saldo poin customer login di tenant ini (tukar poin, Fase 1b).
  useEffect(() => {
    const tid = resource?.tenant_id;
    if (!hasCustomerSession || !tid) {
      setPointsInfo(null);
      setPointsToRedeem(0);
      setRewardInfo(null);
      setUseReward(false);
      return;
    }
    let cancelled = false;
    api
      .get(`/user/me/loyalty/card`, { params: { tenant_id: tid } })
      .then((res) => {
        if (cancelled) return;
        const d = res.data;
        const bal = Number(d?.points_balance) || 0;
        const rpp = Number(d?.rp_per_point) || 0;
        const min = Number(d?.min_redeem_points) || 0;
        // available hanya bila saldo sudah memenuhi ambang tukar minimum (0 = bebas).
        const meetsMin = min > 0 ? bal >= min : bal > 0;
        if (d && d.kind === "points" && rpp > 0 && meetsMin) {
          setPointsInfo({ available: true, balance: bal, rp_per_point: rpp, min_redeem_points: min });
        } else {
          setPointsInfo(null);
        }
        // Stempel penuh → tawarkan tebus hadiah (diskon ber-cap reward_value).
        const rv = Number(d?.reward_value) || 0;
        if (d && d.kind === "stamp" && d.reward_ready && rv > 0) {
          setRewardInfo({ value: rv, label: String(d.reward_label || "Hadiah") });
        } else {
          setRewardInfo(null);
          setUseReward(false);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setPointsInfo(null);
          setRewardInfo(null);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [hasCustomerSession, resource?.tenant_id]);

  // Promo BOGO aktif tenant (publik) → nama & waktu berlaku di popover.
  useEffect(() => {
    const tid = resource?.tenant_id;
    if (!tid) return;
    let cancelled = false;
    api
      .get(`/public/bogo-promos`, { params: { tenant_id: tid } })
      .then((res) => {
        if (cancelled) return;
        const items: PublicBogo[] = Array.isArray(res.data?.items)
          ? res.data.items
          : [];
        setBogoPromoInfo(items.length > 0 ? items[0] : null);
      })
      .catch(() => {
        if (!cancelled) setBogoPromoInfo(null);
      });
    return () => {
      cancelled = true;
    };
  }, [resource?.tenant_id]);

  // 1. Fetch Detail Resource
  useEffect(() => {
    const fetchData = async () => {
      try {
        const resDetail = await api.get(`/public/resources/${params.id}`);
        setResource(resDetail.data);
      } catch {
        toast.error("Gagal memuat data unit");
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, [params.id]);

  const selectedItem = useMemo(
    () => resource?.items?.find((i: any) => i.id === selectedMainId),
    [resource, selectedMainId],
  );
  const activeTheme = useMemo(
    () =>
      publicThemeConfig(
        profile?.landing_theme_config,
        profile?.primary_color,
      ),
    [profile],
  );
  const themeVisuals = useMemo(() => getThemeVisuals(activeTheme), [activeTheme]);
  const surfaceClass = useMemo(
    () => getPreviewSurfaceClass(activeTheme),
    [activeTheme],
  );

  const mainPackages: any[] = (resource?.items || []).filter(isMainBookingItem);
  const packageGroups = packageGroupNames(mainPackages);
  const activeGroup =
    pickedGroup ||
    (selectedItem && (packageGroupOf(selectedItem) || UNGROUPED_LABEL)) ||
    packageGroups[0] ||
    "";
  const visiblePackages = packageLocked
    ? mainPackages.filter((item) => item.id === selectedMainId)
    : packageGroups.length > 0
      ? itemsInGroup(mainPackages, activeGroup)
      : mainPackages;

  const isInterday = useMemo(() => {
    if (!selectedItem) return false;
    return isInterdayUnit(selectedItem.price_unit);
  }, [selectedItem]);

  // Rentang jam paket (kalau dikunci). null = tersedia semua jam.
  const packageTimeWindow = useMemo(() => {
    const tl = selectedItem?.metadata?.time_lock;
    if (!tl?.enabled) return null;
    const from = parseLockClock(tl.from);
    const to = parseLockClock(tl.to);
    if (from == null || to == null || from >= to) return null;
    return { from, to, fromLabel: tl.from as string, toLabel: tl.to as string };
  }, [selectedItem]);

  // Hari yang diizinkan paket (kalau dikunci). null = tersedia semua hari.
  const packageDayLock = useMemo(() => {
    const dl = selectedItem?.metadata?.day_lock;
    if (!dl?.enabled || !Array.isArray(dl.days) || dl.days.length === 0) return null;
    const days = (dl.days as number[]).filter((d) => d >= 1 && d <= 7);
    if (days.length === 0) return null;
    return { days };
  }, [selectedItem]);

  // Apakah tanggal terpilih diizinkan oleh penguncian hari paket.
  const dayLockAllowed = useMemo(() => {
    if (!packageDayLock || !date) return true;
    return packageDayLock.days.includes(isoWeekdayOf(date));
  }, [packageDayLock, date]);

  const packageDayLabels = useMemo(
    () =>
      packageDayLock
        ? [...packageDayLock.days]
            .sort((a, b) => a - b)
            .map((d) => INDO_WEEKDAY_NAMES[d])
            .join(", ")
        : "",
    [packageDayLock],
  );

  const tenantTimezone = profile?.timezone || "Asia/Jakarta";
  const tenantNow = useMemo(
    () => getTenantNow(new Date(), tenantTimezone),
    [tenantTimezone],
  );
  const tenantToday = useMemo(
    () => getTenantToday(new Date(), tenantTimezone),
    [tenantTimezone],
  );

  useEffect(() => {
    setDate((current) => {
      if (current) return current;
      const q = searchParams.get("date");
      if (q) {
        const parsed = parse(q, "yyyy-MM-dd", new Date());
        if (!isNaN(parsed.getTime())) return parsed;
      }
      return getTenantToday(new Date(), tenantTimezone);
    });
  }, [tenantTimezone, searchParams]);

  // Auto-pilih paket agar context ?date & ?time dari PDP (peek availability)
  // ter-terap - slot bergantung paket terpilih, jadi tanpa ini time gagal
  // dikonsumsi & user "mulai dari awal". Pilih paket PERTAMA (default) saat datang
  // membawa context, atau saat resource hanya punya satu paket. Mirror mobile
  // (`if (packages.length == 1) pkg = packages.first` + konsumsi slot dari peek).
  useEffect(() => {
    if (selectedMainId) return;
    const items = resource?.items;
    if (!Array.isArray(items)) return;
    // Hanya paket layanan utama (bukan add-on) yang boleh dipilih - samakan dgn
    // daftar yang dirender di step "Pilih Layanan".
    const mains = items.filter(isMainBookingItem);
    const first = mains.find((i: any) => i?.id);
    if (!first) return;
    // ?paket=<id item>: paket sudah dipilih di halaman sebelumnya.
    const requested = mains.find((i: any) => i?.id && i.id === searchParams.get("paket"));
    if (requested) {
      setSelectedMainId(requested.id);
      setPackageLocked(mains.length > 1);
      didScrollStep2Ref.current = true;
      return;
    }
    const hasContext = Boolean(searchParams.get("time") || searchParams.get("date"));
    if (hasContext || mains.length === 1) {
      setSelectedMainId(first.id);
    }
  }, [resource, selectedMainId, searchParams]);

  // Smooth Scroll Trigger - first reveal only
  useEffect(() => {
    if (selectedMainId && !loading && !didScrollStep2Ref.current) {
      didScrollStep2Ref.current = true;
      step2Ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selectedMainId, loading]);

  useEffect(() => {
    if (selectedTime && !didScrollStep3Ref.current) {
      didScrollStep3Ref.current = true;
      step3Ref.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [selectedTime]);

  useEffect(() => {
    if (isInterday && profile?.open_time) {
      setSelectedTime(profile.open_time);
    } else if (!isInterday) {
      setSelectedTime("");
    }
  }, [isInterday, profile]);

  useEffect(() => {
    if (date && params.id) {
      let alive = true; // jawaban tanggal lama tak boleh menimpa yang baru
      const formattedDate = format(date, "yyyy-MM-dd");
      const fetchBusy = async () => {
        try {
          const resBusy = await api.get(
            `/guest/availability/${params.id}?date=${formattedDate}`,
          );
          if (!alive) return;
          const normalized = (resBusy.data.busy_slots || []).map(
            (slot: any) => {
              const [h, m] = slot.start_time.split(":").map(Number);
              const [eh, em] = slot.end_time.split(":").map(Number);
              const startMin = h * 60 + m;
              let endMin = eh * 60 + em;
              if (endMin <= startMin) endMin = 24 * 60;
              return { start_min: startMin, end_min: endMin };
            },
          );
          setBusySlots(normalized);
          const iv = Number(resBusy.data.slot_interval_minutes);
          setSlotIntervalMin(Number.isFinite(iv) && iv >= 0 ? iv : 0);
        } catch {
          if (!alive) return;
          console.error("Gagal sinkron jadwal");
          setBusySlots([]);
        }
        setBusyLoadedFor(formattedDate);
      };
      fetchBusy();
      return () => {
        alive = false;
      };
    }
  }, [date, params.id]);

  useEffect(() => {
    if (!hasCustomerSession || !sessionCustomer) return;

    const normalizedPhone = String(sessionCustomer.phone || "")
      .replace(/\D/g, "")
      .trim();
    const normalizedName = String(sessionCustomer.name || "").trim();

    const appliedPhone = !userTouchedPhoneRef.current && normalizedPhone && !custPhone;
    const appliedName = !userTouchedNameRef.current && normalizedName && !custName;

    if (appliedPhone) {
      setCustPhone(normalizedPhone);
    }
    if (appliedName) {
      setCustName(normalizedName);
    }
    if (appliedPhone || appliedName) {
      customerPrefilledRef.current = true;
      setPhoneStatus("valid");
      setIsReturning(true);
    }
  }, [custName, custPhone, hasCustomerSession, sessionCustomer]);

  useEffect(() => {
    setLoyaltyHint(null);
    setRegisteredName("");
    setPhoneRegistered(false);
    setInlineOtp("");
    setInlineOtpSent(false);
    setOtpCooldown(0);
    const samePhone = (a: string, b: string) => {
      const n = (v: string) => v.replace(/\D/g, "").replace(/^62/, "0");
      return Boolean(a) && n(a) === n(b);
    };
    setOwnerVerified(
      hasCustomerSession && samePhone(String(sessionCustomer?.phone || ""), custPhone),
    );
    if (custPhone.length < 9) {
      setPhoneStatus("idle");
      setIsReturning(false);
      return;
    }
    const timer = setTimeout(async () => {
      setPhoneStatus("validating");
      try {
        const resExist = await api.get(
          `/public/validate-customer?phone=${custPhone}`,
        );
        if (resExist.data) {
          // Nomor terdaftar tanpa nama tersimpan tetap diminta isi nama.
          setIsReturning(Boolean(String(resExist.data.name ?? "").trim()));
          setRegisteredName(String(resExist.data.name ?? "").trim());
          setPhoneRegistered(true);
          if (!hasCustomerSession && resource?.tenant_id) {
            api
              .get(`/public/loyalty-hint`, { params: { tenant_id: resource.tenant_id, phone: custPhone } })
              .then((r) => setLoyaltyHint(r.data?.has_reward || r.data?.has_points ? r.data : null))
              .catch(() => setLoyaltyHint(null));
          }
          setPhoneStatus("valid");
          customerPrefilledRef.current = false;
        } else {
          setIsReturning(false);
          const resVal = await api.get(
            `/public/validate-phone?phone=${custPhone}`,
          );
          setPhoneStatus(resVal.data.valid ? "valid" : "invalid");
        }
      } catch {
        setPhoneStatus("invalid");
      }
    }, 800);
    return () => clearTimeout(timer);
  }, [custPhone, durationValue, hasCustomerSession, sessionCustomer?.phone]);

  const availableSlots = useMemo(() => {
    if (!selectedItem || !profile || isInterday) return [];
    // Paket dikunci ke hari tertentu dan tanggal ini tidak termasuk → tanpa slot.
    if (!dayLockAllowed) return [];
    // Window = durasi 1 unit paket (yang harus muat sebelum tutup & dicek
    // overlap). Granularitas jam-mulai DIPISAH: paket >1 jam tetap boleh mulai
    // per jam (mis. paket 3 jam bisa mulai 09/10/11…), bukan hanya kelipatan
    // durasinya. Paket <1 jam pakai durasinya sendiri sebagai step. Samakan
    // dengan slotStartStep() di mobile (lib/utils/slot_engine.dart).
    const window =
      selectedItem.unit_duration > 0 ? selectedItem.unit_duration : 60;
    // Granularitas jam-mulai TERPISAH dari durasi paket (config per resource,
    // default 30m), tapi tak pernah lebih kasar dari durasi sesi itu sendiri.
    const startStep = effectiveStartStep(slotIntervalMin, window);
    const operatingWindow = getOperatingWindow(
      profile.open_time || "08:00",
      profile.close_time || "22:00",
    );
    // Persempit grid ke rentang jam paket kalau dikunci.
    const startMinutes = packageTimeWindow
      ? Math.max(operatingWindow.openMinutes, packageTimeWindow.from)
      : operatingWindow.openMinutes;
    const endMinutes = packageTimeWindow
      ? Math.min(operatingWindow.closeMinutes, packageTimeWindow.to)
      : operatingWindow.closeMinutes;
    const slots = [];
    let currentMinutes = startMinutes;

    while (currentMinutes + window <= endMinutes) {
      slots.push(minutesToClock(currentMinutes));
      currentMinutes += startStep;
    }
    return slots;
  }, [selectedItem, profile, isInterday, packageTimeWindow, dayLockAllowed, slotIntervalMin]);

  const formattedSelectedDate = useMemo(() => {
    if (!date) return "";
    return format(date, "EEEE, dd MMM yyyy", { locale: idLocale });
  }, [date]);

  const maxAvailableSessions = useMemo(() => {
    if (!selectedTime || !selectedItem || !profile) return 1;
    if (isInterday) return maxInterdayUnits(selectedItem.price_unit);

    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const unitMin = selectedItem.unit_duration || 60;
    const operatingWindow = getOperatingWindow(
      profile.open_time || "08:00",
      profile.close_time || "22:00",
    );

    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    // Batasi durasi agar tidak melewati akhir rentang jam paket (kalau dikunci).
    const closeCap = packageTimeWindow
      ? Math.min(operatingWindow.closeMinutes, packageTimeWindow.to)
      : operatingWindow.closeMinutes;
    let availableMin = closeCap - startMin;
    if (nextBusy) {
      availableMin = Math.min(availableMin, nextBusy.start_min - startMin);
    }

    const max = Math.floor(availableMin / unitMin);
    return max > 0 ? max : 1;
  }, [selectedTime, busySlots, selectedItem, profile, isInterday, packageTimeWindow]);

  // Apa yang membatasi maxAvailableSessions: 'busy' (slot terisi berikutnya) atau
  // 'close' (jam tutup / akhir rentang paket). Untuk hint di bawah pilihan durasi
  // - selaras admin & mobile.
  const durationCapReason = useMemo<"busy" | "close" | "none">(() => {
    if (!selectedTime || !selectedItem || !profile || isInterday) return "none";
    const [h, m] = selectedTime.split(":").map(Number);
    const startMin = h * 60 + m;
    const operatingWindow = getOperatingWindow(
      profile.open_time || "08:00",
      profile.close_time || "22:00",
    );
    const closeCap = packageTimeWindow
      ? Math.min(operatingWindow.closeMinutes, packageTimeWindow.to)
      : operatingWindow.closeMinutes;
    const closeRoom = closeCap - startMin;
    const nextBusy = busySlots
      .filter((s) => s.start_min > startMin)
      .sort((a, b) => a.start_min - b.start_min)[0];
    const busyRoom = nextBusy ? nextBusy.start_min - startMin : null;
    if (busyRoom !== null && busyRoom <= closeRoom) return "busy";
    return "close";
  }, [selectedTime, selectedItem, profile, isInterday, busySlots, packageTimeWindow]);

  useEffect(() => {
    if (durationValue > maxAvailableSessions) setDurationValue(1);
  }, [durationValue, maxAvailableSessions]);

  // Slot untuk <SlotPicker> - startMin mentah (overnight ≥24j direkonstruksi dari
  // urutan string) + status available/past mengikuti aturan grid lama.
  const pickerSlots = useMemo<PickerSlot[]>(() => {
    let prevNaive = -1;
    let wrap = 0;
    const nowMin = tenantNow.getHours() * 60 + tenantNow.getMinutes();
    const win =
      selectedItem && selectedItem.unit_duration > 0 ? selectedItem.unit_duration : 60;
    return availableSlots.map((t) => {
      const [h, m] = t.split(":").map(Number);
      const naive = h * 60 + m;
      if (naive < prevNaive) wrap += 1440;
      prevNaive = naive;
      const isPast = !!date && isSameDay(date, tenantToday) && naive <= nowMin;
      // Slot bentrok bila RENTANG 1 sesi (bukan cuma jam mulai) menabrak booking
      // lain - mis. Fullday 08–17 harus penuh kalau 13–17 sudah terisi.
      const isBusy = busySlots.some((s) =>
        intervalsOverlap(naive, naive + win, s.start_min, s.end_min),
      );
      return {
        time: t,
        startMin: naive + wrap,
        available: !isBusy && !isPast,
        past: isPast,
      };
    });
  }, [availableSlots, busySlots, date, tenantToday, tenantNow, selectedItem]);

  // Pre-select jam dari query (?time=) yang dibawa saat tap slot di PDP (peek) -
  // sekali saja, dan hanya bila slotnya benar-benar tersedia. Interday memakai
  // open_time (dilewati). Tanpa ini, tap slot di PDP "mulai dari awal".
  const initialTimeConsumed = useRef(false);
  useEffect(() => {
    if (initialTimeConsumed.current || isInterday) return;
    const t = searchParams.get("time");
    if (!t) {
      initialTimeConsumed.current = true;
      return;
    }
    if (pickerSlots.length === 0) return; // tunggu slot termuat
    if (pickerSlots.some((s) => s.time === t && s.available)) {
      setSelectedTime(t);
    }
    initialTimeConsumed.current = true;
  }, [searchParams, pickerSlots, isInterday]);

  const smartTimeline = useMemo(() => {
    if (!selectedTime || !selectedItem || !date) return { start: "", end: "" };
    const startObj = parse(selectedTime, "HH:mm", date);
    const endObj = bookingEndDate(
      startObj,
      selectedItem.price_unit,
      selectedItem.unit_duration,
      durationValue,
    );

    return {
      start: isInterday
        ? format(startObj, "HH:mm, dd MMM")
        : format(startObj, "HH:mm"),
      end: isInterday
        ? format(endObj, "HH:mm, dd MMM yyyy")
        : format(endObj, "HH:mm"),
      fullDate: format(date, "EEEE, dd MMMM yyyy", { locale: idLocale }),
    };
  }, [selectedTime, selectedItem, date, durationValue, isInterday]);

  const selectedRangeState = useMemo(() => {
    if (!selectedTime || !selectedItem || !date) {
      return { isPast: false, isBusy: false };
    }
    const startMin = clockToMinutes(selectedTime);
    const durationMin = (selectedItem.unit_duration || 60) * durationValue;
    const endMin = isInterday
      ? Math.min(24 * 60, startMin + durationMin)
      : startMin + durationMin;
    const isPast =
      isSameDay(date, tenantToday) &&
      startMin <= tenantNow.getHours() * 60 + tenantNow.getMinutes();
    // Bentrok lokal (hari terpilih) ATAU dari server sepanjang rentang penuh
    // (paket inter-hari bisa menabrak booking di hari-hari berikutnya).
    const isBusy =
      busySlots.some((slot) =>
        intervalsOverlap(startMin, endMin, slot.start_min, slot.end_min),
      ) || rulePreview?.range_available === false;
    return { isPast, isBusy };
  }, [busySlots, date, durationValue, isInterday, selectedItem, selectedTime, tenantNow, tenantToday, rulePreview]);

  const calculateTotal = () => {
    if (!selectedItem) return 0;
    // Utamakan harga efektif dari server (sudah menerapkan aturan harga fleksibel
    // pada harga baris dasar). Ini juga jadi subtotal yang dikirim ke promo agar
    // promo dihitung SETELAH aturan. Fallback hitung klien bila preview belum ada.
    if (rulePreview && typeof rulePreview.grand_total === "number") {
      return Number(rulePreview.grand_total);
    }
    const mainPrice = (selectedItem.price || 0) * durationValue;
    const addonsPrice =
      resource?.items
        ?.filter((i: any) => selectedAddons.includes(i.id))
        .reduce((acc: number, curr: any) => acc + (curr.price || 0), 0) || 0;
    return mainPrice + addonsPrice;
  };

  // Efek aturan harga (dari preview server). ruleDiscount negatif = harga turun.
  const ruleDiscount = rulePreview ? Number(rulePreview.pricing_rule_discount || 0) : 0;
  const appliedRules: { name: string; delta: number }[] =
    rulePreview?.applied_pricing_rules || [];
  const hasRuleEffect = ruleDiscount !== 0 && appliedRules.length > 0;
  // Promo BOGO (beli N gratis M lintas-booking). bogoFree = pilihan ini gratis;
  // bogoNextFree = pilihan ini bayar, tapi 1 booking identik lagi → gratis (nudge).
  const bogoFree = !!rulePreview?.bogo_free;
  const bogoNextFree = !bogoFree && !!rulePreview?.bogo_next_free;
  const bogoPromoName = String(rulePreview?.bogo_promo_name || "").trim();

  // Tukar poin (Fase 1b) - diskon client, dibatasi ke subtotal efektif. Server otentik.
  const maxRedeemablePoints =
    pointsInfo?.available && pointsInfo.rp_per_point > 0
      ? Math.min(pointsInfo.balance, Math.floor(calculateTotal() / pointsInfo.rp_per_point))
      : 0;
  // Ambang minimal poin per penukaran (0 = bebas → minimal 1 poin berguna).
  const effectiveMinRedeem = Math.max(1, Number(pointsInfo?.min_redeem_points) || 0);
  // Tukar poin baru berguna bila saldo & tagihan sama-sama memenuhi ambang.
  const canRedeemPoints = !!pointsInfo?.available && maxRedeemablePoints >= effectiveMinRedeem;
  const pointsDiscount =
    pointsToRedeem > 0 && pointsInfo
      ? Math.min(pointsToRedeem * pointsInfo.rp_per_point, calculateTotal())
      : 0;
  // Tebus hadiah stempel - diskon ber-cap reward_value, dibatasi tagihan.
  const rewardDiscount =
    useReward && rewardInfo ? Math.min(rewardInfo.value, calculateTotal()) : 0;

  const totalAfterPromo = () => {
    if (promoPreview?.valid) return Number(promoPreview.final_amount || 0);
    return Math.max(calculateTotal() - pointsDiscount - rewardDiscount, 0);
  };

  const totalBooking = totalAfterPromo();
  const depositAmount = calculateDepositPreview(
    totalBooking,
    resource?.dp_enabled,
    resource?.dp_percentage,
    resource?.dp_nominal,
  );
  const balanceAtVenue = Math.max(0, totalBooking - depositAmount);
  // Mode pembayaran efektif untuk resource ini (partial | none | full).
  // "full" menagih 100% di muka, jadi wording-nya "Bayar penuh", bukan "DP".
  const paymentMode = String(resource?.payment_mode || "").toLowerCase();
  const isFullMode = paymentMode === "full";
  const payNowLabel = isFullMode ? "Bayar penuh" : "Bayar sekarang (DP)";

  useEffect(() => {
    // Selection berubah → promo & preview harga lama tak valid lagi.
    setPromoPreview(null);
    setRulePreview(null);
    setPointsToRedeem(0);
    setPointsInput("");
    setUseReward(false);
    if (!resource?.id || !selectedMainId || !selectedTime || !date || !durationValue) {
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const fullDate = buildTenantDateTime(date, selectedTime, tenantTimezone);
        const res = await api.post("/public/bookings/preview", {
          resource_id: resource.id,
          item_ids: [selectedMainId, ...selectedAddons],
          start_time: fullDate.toISOString(),
          duration: durationValue,
          // Nomor HP valid → backend hitung pasangan BOGO akurat (gratis vs nudge).
          ...(phoneStatus === "valid" && custPhone.trim()
            ? { customer_phone: custPhone.trim() }
            : {}),
        });
        if (!cancelled) setRulePreview(res.data);
      } catch {
        if (!cancelled) setRulePreview(null);
      }
    })();
    return () => {
      cancelled = true;
    };
    // custPhone sengaja TIDAK di deps: reset promo/poin di atas tak boleh jalan
    // tiap ketikan nomor. phoneStatus flip ke "valid" sudah memicu re-preview
    // dengan nomor terkini (cukup untuk hitung pasangan BOGO).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedMainId, selectedAddons, selectedTime, date, durationValue, resource?.id, tenantTimezone, phoneStatus]);

  const buildCustomerAccessRedirect = (
    accessToken: string,
    fallbackRedirect: string,
    nextStep?: "payment",
    scope?: "deposit" | "settlement",
  ) => {
    const baseUrl = accessToken
      ? `/user/verify?code=${encodeURIComponent(accessToken)}`
      : fallbackRedirect;

    if (!nextStep) return baseUrl;

    const isAbsolute =
      baseUrl.startsWith("http://") || baseUrl.startsWith("https://");

    try {
      const parsed = isAbsolute
        ? new URL(baseUrl)
        : new URL(baseUrl, "https://bookinaja.local");
      parsed.searchParams.set("next", nextStep);
      if (scope) {
        parsed.searchParams.set("scope", scope);
      }

      if (isAbsolute) return parsed.toString();
      return `${parsed.pathname}${parsed.search}${parsed.hash}`;
    } catch {
      return baseUrl;
    }
  };

  // Validasi lalu buka sheet konfirmasi (review sebelum lanjut ke pembayaran) -
  // paritas dengan mobile.
  const needsOwnerOtp = phoneStatus === "valid" && phoneRegistered && !ownerVerified;

  useEffect(() => {
    if (otpCooldown <= 0) return;
    const t = setTimeout(() => setOtpCooldown((v) => Math.max(0, v - 1)), 1000);
    return () => clearTimeout(t);
  }, [otpCooldown]);

  const OTP_COOLDOWN_SECONDS = 60;
  const isCooldownError = (msg?: string) => Boolean(msg && /tunggu sebentar/i.test(msg));

  const requestInlineOtp = async () => {
    if (otpCooldown > 0) return;
    setInlineOtpSending(true);
    try {
      await api.post("/public/customer/booking-otp", { phone: custPhone.replace(/\D/g, "") });
      setInlineOtpSent(true);
      setOtpCooldown(OTP_COOLDOWN_SECONDS);
      toast.success("Kode dikirim ke WhatsApp nomor ini.");
    } catch (err: any) {
      const msg = err.response?.data?.error;
      if (isCooldownError(msg)) setOtpCooldown(OTP_COOLDOWN_SECONDS);
      toast.error(msg || "Gagal mengirim kode");
    } finally {
      setInlineOtpSending(false);
    }
  };

  const verifyInlineOtp = async (code: string) => {
    setInlineOtpVerifying(true);
    try {
      const res = await api.post("/public/customer/verify", {
        phone: custPhone.replace(/\D/g, ""),
        code,
      });
      setCustomerAuthCookie(res.data.token);
      setOwnerVerified(true);
      toast.success("Nomor terverifikasi.");
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Kode salah atau sudah kedaluwarsa");
    } finally {
      setInlineOtpVerifying(false);
    }
  };

  // Yang masih kurang sebelum bisa lanjut, urut dari atas halaman. Tombol bawah
  // menyebutkannya dan mengantar ke bagian itu, bukan sekadar pudar.
  const blocker = ((): { label: string; hint: string; target: string } | null => {
    if (!selectedMainId)
      return { label: "Pilih layanan", hint: "Pilih layanan dulu untuk melihat jam yang kosong.", target: "bk-layanan" };
    if (!selectedTime || !date)
      return { label: "Pilih jam", hint: "Belum ada jam yang dipilih.", target: "bk-jadwal" };
    if (selectedRangeState.isPast)
      return { label: "Pilih jam lain", hint: `Jam ${selectedTime} sudah lewat.`, target: "bk-jadwal" };
    if (selectedRangeState.isBusy)
      return {
        label: "Pilih jam lain",
        hint:
          durationValue > 1
            ? `Jadwal mulai ${selectedTime} bentrok dengan booking lain. Ganti jam atau kurangi durasi.`
            : `Jam ${selectedTime} sudah terisi.`,
        target: "bk-jadwal",
      };
    if (phoneStatus === "invalid")
      return { label: "Cek nomor WhatsApp", hint: "Nomor WhatsApp tidak valid.", target: "bk-wa" };
    if (phoneStatus !== "valid")
      return { label: "Isi nomor WhatsApp", hint: "Isi nomor WhatsApp untuk menerima e-ticket.", target: "bk-wa" };
    if (needsOwnerOtp)
      return { label: "Verifikasi nomor", hint: "Nomor ini sudah terdaftar. Masukkan kode dari WhatsApp.", target: "bk-otp" };
    if (!isReturning && !custName.trim())
      return { label: "Isi nama", hint: "Isi nama untuk membuat akun.", target: "bk-nama" };
    const missingQ = missingRequired(bookingQuestions, qAnswers);
    if (missingQ)
      return { label: "Lengkapi formulir", hint: `Mohon isi: ${missingQ}`, target: "bk-tanya" };
    return null;
  })();
  const checkingPhone = phoneStatus === "validating";

  const goToBlocker = () => {
    if (!blocker) return;
    if (blocker.target === "bk-tanya") setQShowErrors(true);
    const el = document.getElementById(blocker.target);
    if (!el) return;
    el.scrollIntoView({ behavior: "smooth", block: "start" });
    if (blocker.target !== "bk-layanan" && blocker.target !== "bk-jadwal")
      el.querySelector<HTMLElement>("input, textarea")?.focus({ preventScroll: true });
  };

  const openConfirm = () => {
    if (phoneStatus !== "valid") return toast.error("Nomor WhatsApp tidak valid");
    if (needsOwnerOtp) return toast.error("Verifikasi nomor dengan kode OTP dulu");
    if (!isReturning && !custName.trim())
      return toast.error("Isi nama untuk membuat akun");
    if (!selectedTime || !date)
      return toast.error("Lengkapi formulir booking");
    const missingQ = missingRequired(bookingQuestions, qAnswers);
    if (missingQ) {
      setQShowErrors(true);
      return toast.error(`Mohon isi: ${missingQ}`);
    }
    if (selectedRangeState.isPast) return toast.error("Jam booking sudah lewat");
    if (selectedRangeState.isBusy) return toast.error(RANGE_CONFLICT_COPY);
    setConfirmOpen(true);
  };

  const handleBooking = async () => {
    if (phoneStatus !== "valid")
      return toast.error("Nomor WhatsApp tidak valid");
    if (needsOwnerOtp) return toast.error("Verifikasi nomor dengan kode OTP dulu");
    if (!isReturning && !custName.trim())
      return toast.error("Isi nama untuk membuat akun");
    if (!selectedTime || !date)
      return toast.error("Lengkapi formulir booking");
    if (selectedRangeState.isPast)
      return toast.error("Jam booking sudah lewat");
    if (selectedRangeState.isBusy)
      return toast.error(RANGE_CONFLICT_COPY);

    setConfirmOpen(false);
    setIsSubmitting(true);
    try {
      const fullDate = buildTenantDateTime(date, selectedTime, tenantTimezone);
      const payload = {
        tenant_id: resource.tenant_id,
        customer_name: isReturning ? "" : custName.trim(),
        customer_phone: custPhone,
        resource_id: resource.id,
        item_ids: [selectedMainId, ...selectedAddons],
        start_time: fullDate.toISOString(),
        duration: durationValue,
        promo_code: promoPreview?.valid ? promoCode.trim().toUpperCase() : "",
        ...(pointsToRedeem > 0 && !promoPreview?.valid ? { loyalty_points: pointsToRedeem } : {}),
        ...(useReward && !promoPreview?.valid && pointsToRedeem === 0 ? { loyalty_reward: true } : {}),
        ...(questionsLoaded ? { form_answers: answersPayload(bookingQuestions, qAnswers) } : {}),
        ...(custNote.trim() ? { customer_note: custNote.trim() } : {}),
      };

      // Kirim sesi customer (bila ada) secara eksplisit: backend memakainya
      // untuk mengenali pemilik nomor tanpa OTP.
      const customerToken = getCookie("customer_auth");
      const res = await api.post(
        "/public/bookings",
        payload,
        customerToken ? { headers: { Authorization: `Bearer ${customerToken}` } } : undefined,
      );
      trackSiteEvent(params.tenant as string, "booking_submit");
      const booking = res.data.booking || {};
      const sourcePost = searchParams.get("source_post");
      if (sourcePost) {
        trackDiscoveryEvent({
          tenant_id: resource.tenant_id,
          tenant_slug: params.tenant as string,
          event_type: "booking_start",
          surface: "tenant-booking",
          section_id: "resource-booking",
          card_variant: "booking-sheet",
          position_index: 0,
          metadata: {
            post_id: sourcePost,
            resource_id: resource.id,
            booking_id: res.data.booking_id,
            source_tenant: searchParams.get("source_tenant"),
            source_surface: searchParams.get("source_surface"),
          },
        });
      }
      syncTenantCookies(params.tenant as string);
      if (res.data.requires_otp) {
        // Jarang terjadi: form mengunci booking sampai OTP inline terverifikasi.
        // Bila sesi hilang di tengah jalan, minta pemilik nomor masuk dulu.
        const bookingId = String(res.data.booking_id || booking.id || "");
        toast.success("Booking dibuat. Masuk dengan nomor ini untuk melihatnya.");
        router.push(`/user/login?next=${encodeURIComponent(`/user/me/bookings/${bookingId}`)}`);
        return;
      }
      const defaultRedirect =
        res.data.redirect_url ||
        `/user/verify?code=${encodeURIComponent(booking.access_token || "")}`;
      if ((booking.deposit_amount || 0) > 0) {
        const verifyRedirect = buildCustomerAccessRedirect(
          String(booking.access_token || ""),
          defaultRedirect,
          "payment",
          "deposit",
        );
        toast.success("Booking dibuat. Pilih metode pembayaran DP untuk melanjutkan.");
        setTimeout(() => router.push(verifyRedirect), 800);
        return;
      }
      const verifyRedirect = buildCustomerAccessRedirect(
        String(booking.access_token || ""),
        defaultRedirect,
      );
      toast.success("Booking berhasil dibuat!");
      setTimeout(() => router.push(verifyRedirect), 800);
    } catch (err: any) {
      toast.error(err.response?.data?.error || "Gagal membuat reservasi");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handlePromoPreview = async () => {
    if (!promoCode.trim()) return toast.error("Masukkan kode promo dulu.");
    if (!selectedTime || !selectedMainId || !date) {
      return toast.error("Pilih layanan dan jadwal dulu.");
    }
    setIsCheckingPromo(true);
    try {
      const fullDate = buildTenantDateTime(date, selectedTime, tenantTimezone);
      const res = await api.post("/public/promos/preview", {
        tenant_id: resource.tenant_id,
        code: promoCode.trim().toUpperCase(),
        resource_id: resource.id,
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
    } catch {
      toast.error("Gagal memvalidasi promo.");
    } finally {
      setIsCheckingPromo(false);
    }
  };

  if (loading) return <BookingSkeleton />;

  return (
    <div
      className={cn(
        "min-h-screen overflow-x-hidden pb-[16rem] font-plus-jakarta transition-colors duration-500 md:pb-36",
        surfaceClass,
      )}
    >
      <div className="relative h-[22vh] min-h-[190px] w-full bg-slate-900 md:h-[34vh]">
        {resource?.image_url ? (
          <Image
            src={resource.image_url}
            alt="Unit"
            fill
            unoptimized
            sizes="100vw"
            className="object-cover opacity-50"
          />
        ) : (
          <div className="flex h-full w-full items-center justify-center bg-slate-800">
            <ImageIcon className="h-10 w-10 text-slate-700" />
          </div>
        )}
        <div className="absolute inset-0 bg-gradient-to-t from-white dark:from-[#050505] via-transparent" />
        <div className="absolute top-4 left-4 z-40">
          <Button
            onClick={() => router.back()}
            size="sm"
            className="h-8 rounded-full border border-white/10 bg-black/35 px-3 text-[10px] font-semibold text-white backdrop-blur-md"
          >
            <ArrowLeft size={14} className="mr-1.5" /> Kembali
          </Button>
        </div>
        <div className="absolute bottom-6 left-5 right-5 z-30 space-y-1">
          <Badge
            className="px-2 py-0 text-[8px] font-semibold uppercase tracking-[0.12em] text-white"
            style={{ backgroundColor: activeTheme.primary_color }}
          >
            {resource?.category}
          </Badge>
          <h1
            className={cn(
              "break-words text-3xl font-semibold uppercase leading-none tracking-normal md:text-5xl",
              themeVisuals.heroTitleClass,
            )}
          >
            {resource?.name}
          </h1>
        </div>
      </div>

      <main className="relative z-40 mx-auto max-w-4xl -translate-y-4 space-y-4 px-3">
        <Card
          className={cn(
            themeVisuals.panelClass,
            "space-y-6 rounded-2xl p-4 shadow-[0_18px_50px_rgba(15,23,42,0.1)] md:p-8",
          )}
        >
          {/* STEP 1: PAKET */}
          <section id="bk-layanan" className="scroll-mt-20 space-y-4">
            <div className="flex items-center gap-2 px-1">
              <span
                className="flex h-6 w-6 items-center justify-center rounded-lg text-[10px] font-semibold text-white"
                style={{ backgroundColor: activeTheme.accent_color }}
              >
                01
              </span>
              <h2 className={cn("text-sm font-semibold uppercase tracking-[0.08em]", themeVisuals.titleClass)}>
                Pilih Layanan
              </h2>
            </div>
            {packageGroups.length > 0 && !packageLocked ? (
              <PackageGroupTabs
                groups={packageGroups}
                active={activeGroup}
                onChange={setPickedGroup}
                primaryColor={activeTheme.primary_color}
                textClass={themeVisuals.titleClass}
              />
            ) : null}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              {visiblePackages.map((item: any) => (
                  <button
                    key={item.id}
                    onClick={() => {
                      setSelectedMainId(item.id);
                      setDurationValue(1);
                    }}
                    className={cn(
                      "relative overflow-hidden rounded-xl border-2 p-4 text-left transition-all active:scale-95",
                      selectedMainId === item.id
                        ? "shadow-md"
                        : "border-slate-50 dark:border-white/5 bg-slate-50/50",
                    )}
                    style={
                      selectedMainId === item.id
                        ? {
                            borderColor: activeTheme.primary_color,
                            backgroundColor: `${activeTheme.primary_color}12`,
                          }
                        : undefined
                    }
                  >
                    <p
                      className={cn(
                        "text-base font-semibold uppercase leading-none tracking-normal",
                        selectedMainId === item.id
                          ? ""
                          : "text-slate-900 dark:text-slate-100",
                      )}
                      style={
                        selectedMainId === item.id
                          ? { color: activeTheme.primary_color }
                          : undefined
                      }
                    >
                      {packageGroups.length > 0 && !packageLocked ? shortPackageName(item) : item.name}
                    </p>
                    <p className={cn("mt-1.5 text-[10px] font-semibold uppercase leading-none tracking-normal", themeVisuals.mutedClass)}>
                      Rp {item.price.toLocaleString()} /{" "}
                      {priceUnitLabel(item.price_unit)}
                    </p>
                    {selectedMainId === item.id && (
                      <Check
                        className="absolute right-3 top-1/2 h-8 w-8 -translate-y-1/2 opacity-10"
                        style={{ color: activeTheme.primary_color }}
                      />
                    )}
                  </button>
                ))}
            </div>
            {packageLocked ? (
              <Button
                type="button"
                variant="outline"
                onClick={() => setPackageLocked(false)}
                className="h-11 rounded-xl px-4 text-xs font-semibold"
              >
                Ganti paket
              </Button>
            ) : null}
          </section>

          {/* STEP 2: WAKTU / TANGGAL */}
          <section
            id="bk-jadwal"
            ref={step2Ref}
            className="space-y-4 pt-4 border-t border-slate-100 dark:border-white/5 scroll-mt-20"
          >
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-2">
                <span
                  className="flex h-6 w-6 items-center justify-center rounded-lg text-[10px] font-semibold text-white"
                  style={{ backgroundColor: activeTheme.primary_color }}
                >
                  02
                </span>
                <h2 className={cn("text-sm font-semibold uppercase tracking-[0.08em]", themeVisuals.titleClass)}>
                  Jadwal Kehadiran
                </h2>
              </div>
              <Badge
                variant="outline"
                className={cn("border-slate-200 text-[9px] font-semibold uppercase tracking-normal dark:border-white/10", themeVisuals.mutedClass)}
              >
                {profile?.open_time} - {profile?.close_time}
              </Badge>
            </div>

            <Popover open={isCalendarOpen} onOpenChange={setIsCalendarOpen}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  className="h-12 w-full justify-start rounded-xl border border-slate-100 bg-slate-50/70 px-4 text-sm font-semibold shadow-inner transition-all hover:bg-slate-100 dark:border-white/5 dark:bg-white/5"
                >
                  <CalendarIcon
                    className="mr-2 h-4 w-4"
                    style={{ color: activeTheme.primary_color }}
                  />
                  {date ? formattedSelectedDate : "PILIH TANGGAL"}
                </Button>
              </PopoverTrigger>
              <PopoverContent
                className="w-[310px] overflow-hidden rounded-2xl border-none bg-white p-2 shadow-2xl dark:bg-slate-900 md:w-[340px]"
                align="center"
              >
                <Calendar
                  mode="single"
                  selected={date}
                  onSelect={(d) => {
                    setDate(d ? normalizeCalendarDate(d) : d);
                    setIsCalendarOpen(false);
                  }}
                  disabled={(d) => normalizeCalendarDate(d) < tenantToday}
                  className="w-full"
                />
              </PopoverContent>
            </Popover>

            {date && selectedMainId && !isInterday && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 px-1">
                  <div className={cn("text-[10px] font-semibold uppercase tracking-[0.1em]", themeVisuals.eyebrowMutedClass)}>
                    Zona waktu {tenantTimezone}
                  </div>
                  {packageTimeWindow || packageDayLock ? (
                    <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[11px] font-medium text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                      Paket ini berlaku
                      {packageTimeWindow
                        ? ` jam ${packageTimeWindow.fromLabel}–${packageTimeWindow.toLabel}`
                        : ""}
                      {packageTimeWindow && packageDayLock ? " ·" : ""}
                      {packageDayLock ? ` hari ${packageDayLabels}` : ""}
                    </div>
                  ) : null}
                </div>
                {availableSlots.length === 0 ? (
                  <div className={cn("rounded-2xl border border-dashed border-slate-200 bg-slate-50/30 p-6 text-center text-sm dark:border-white/10", themeVisuals.mutedClass)}>
                    {!dayLockAllowed
                      ? `Paket ini hanya tersedia hari ${packageDayLabels}. Pilih tanggal lain atau paket berbeda.`
                      : "Slot tidak tersedia untuk tanggal ini."}
                  </div>
                ) : (
                  <SlotPicker
                    key={`${format(date, "yyyy-MM-dd")}-${selectedMainId}`}
                    loading={busyLoadedFor !== format(date, "yyyy-MM-dd")}
                    onNextDay={() => setDate(addDays(date, 1))}
                    slots={pickerSlots}
                    selected={selectedTime || null}
                    spanMinutes={
                      selectedItem
                        ? (selectedItem.unit_duration || 60) * durationValue
                        : 0
                    }
                    onSelect={setSelectedTime}
                    accentColor={activeTheme.primary_color}
                  />
                )}
              </div>
            )}

            {isInterday && (
              <div
                className={cn(
                  "p-4 rounded-2xl border flex items-center gap-3 animate-in slide-in-from-top-2",
                  selectedRangeState.isPast || selectedRangeState.isBusy
                    ? "border-red-500/15 bg-red-500/5"
                    : "border-emerald-500/10 bg-emerald-500/5",
                )}
              >
                <ShieldCheck
                  className={cn(
                    "h-5 w-5 shrink-0",
                    selectedRangeState.isPast || selectedRangeState.isBusy
                      ? "text-red-500"
                      : "text-emerald-500",
                  )}
                />
                <p className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.strongBodyClass)}>
                  {selectedRangeState.isPast
                    ? INTERDAY_PAST_COPY
                    : selectedRangeState.isBusy
                      ? RANGE_CONFLICT_COPY
                      : interdayStartCopy(selectedItem?.price_unit, selectedTime || profile?.open_time || "")}
                </p>
              </div>
            )}
          </section>

          {/* STEP 3: DURATION */}
          {selectedTime && (
            <section
              ref={step3Ref}
              className="space-y-6 pt-4 border-t border-slate-100 dark:border-white/5 animate-in fade-in slide-in-from-bottom-2 scroll-mt-20"
            >
              <div className="space-y-4">
                <div className="flex items-center justify-between px-1">
                  <div className="flex items-center gap-2 text-emerald-500">
                    <span
                      className="flex h-6 w-6 items-center justify-center rounded-lg text-[10px] font-semibold text-white"
                      style={{ backgroundColor: activeTheme.primary_color }}
                    >
                      03
                    </span>
                    <h2 className={cn("text-sm font-semibold uppercase tracking-[0.08em]", themeVisuals.titleClass)}>
                      Pilih Durasi
                    </h2>
                  </div>
                  <Badge
                    className="rounded-full border-none text-[9px] font-semibold uppercase tracking-[0.08em]"
                    style={{
                      backgroundColor: `${activeTheme.primary_color}16`,
                      color: activeTheme.primary_color,
                    }}
                  >
                    {maxAvailableSessions} {durationCountLabel(selectedItem.price_unit)} tersedia
                  </Badge>
                </div>
                <div className="flex gap-2 overflow-x-auto pb-2 no-scrollbar snap-x px-1">
                  {Array.from(
                    { length: maxAvailableSessions },
                    (_, i) => i + 1,
                  ).map((val) => (
                    <button
                      key={val}
                      onClick={() => setDurationValue(val)}
                      className={cn(
                        "flex h-14 min-w-[65px] snap-center flex-col items-center justify-center rounded-xl border-2 text-lg font-semibold leading-none transition-all",
                        durationValue === val
                          ? "text-white shadow-xl scale-105"
                          : "bg-slate-50 dark:bg-white/5 border-transparent text-slate-500 dark:text-slate-300",
                      )}
                      style={
                        durationValue === val
                          ? {
                              backgroundColor: activeTheme.primary_color,
                              borderColor: activeTheme.primary_color,
                            }
                          : undefined
                      }
                    >
                      {val}
                      <span
                        className={cn(
                          "mt-0.5 text-[10px] font-bold uppercase tracking-[0.08em]",
                          durationValue === val
                            ? "text-white/90"
                            : "text-slate-500 dark:text-slate-300",
                        )}
                      >
                        {durationCountLabel(selectedItem.price_unit)}
                      </span>
                    </button>
                  ))}
                </div>
                {selectedTime &&
                  (durationCapReason === "busy" ||
                    (durationCapReason === "close" &&
                      maxAvailableSessions <= 3)) && (
                    <p className="px-1 text-[11px] leading-snug text-slate-400 dark:text-slate-500">
                      {durationCapReason === "busy"
                        ? "Maks dibatasi jadwal yang sudah terisi setelahnya."
                        : "Maks sampai jam tutup."}
                    </p>
                  )}

                {/* DETAILED TIMELINE BOX */}
                <div className={cn(themeVisuals.innerPanelClass, "relative space-y-4 overflow-hidden rounded-2xl border border-slate-100 p-4 shadow-sm dark:border-white/5")}>
                  <div className="mb-2 flex items-center gap-2" style={{ color: activeTheme.primary_color }}>
                    <Clock size={14} />
                    <span className="text-[10px] font-semibold uppercase tracking-[0.1em]">
                      Rangkuman Jadwal
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-6 relative z-10">
                    <div className="space-y-1">
                      <span className={cn("text-[9px] font-semibold uppercase tracking-[0.1em]", themeVisuals.eyebrowMutedClass)}>
                        Waktu Mulai
                      </span>
                      <p className={cn("text-lg font-semibold leading-none", themeVisuals.titleClass)}>
                        {smartTimeline.start}
                      </p>
                      <p className={cn("text-[10px] font-medium", themeVisuals.mutedClass)}>
                        {smartTimeline.fullDate}
                      </p>
                    </div>
                    <div className="space-y-1 text-right border-l border-white/5 pl-6">
                      <span className={cn("text-[9px] font-semibold uppercase tracking-[0.1em]", themeVisuals.eyebrowMutedClass)}>
                        Waktu Selesai
                      </span>
                      <p
                        className="text-lg font-semibold leading-none"
                        style={{ color: activeTheme.primary_color }}
                      >
                        {smartTimeline.end}
                      </p>
                      <p className={cn("text-[10px] font-medium", themeVisuals.mutedClass)}>
                        {isInterday ? "Akses Berakhir" : smartTimeline.fullDate}
                      </p>
                    </div>
                  </div>
                  <Zap className="absolute right-[-10px] bottom-[-10px] size-24 opacity-5 text-white -rotate-12" />
                </div>
              </div>

              {/* ADDONS */}
              {(profile?.booking_form_config?.controller_features?.enable_addons ?? true) &&
                resource.items?.some(isAddonBookingItem) ? (
              <div className="space-y-4 pt-2">
                <h2 className={cn("flex items-center gap-2 px-1 text-[11px] font-semibold uppercase tracking-[0.08em]", themeVisuals.mutedClass)}>
                  <Plus size={14} /> Tambahan opsional
                </h2>
                <div className="grid grid-cols-1 gap-2 px-1">
                  {resource.items
                    ?.filter(isAddonBookingItem)
                    .map((item: any) => {
                      const isSel = selectedAddons.includes(item.id);
                      return (
                        <button
                          key={item.id}
                          onClick={() =>
                            setSelectedAddons((p) =>
                              isSel
                                ? p.filter((a) => a !== item.id)
                                : [...p, item.id],
                            )
                          }
                          className={cn(
                            "p-3 rounded-xl border-2 transition-all flex items-center justify-between active:scale-95",
                            isSel
                              ? "shadow-sm"
                              : "border-slate-50 dark:border-white/5 bg-slate-50/50",
                          )}
                          style={
                            isSel
                              ? {
                                  borderColor: activeTheme.primary_color,
                                  backgroundColor: `${activeTheme.primary_color}12`,
                                }
                              : undefined
                          }
                        >
                          <div className="text-left leading-none">
                            <p className="text-[10px] font-semibold uppercase leading-none dark:text-white">
                              {item.name}
                            </p>
                            <p className={cn("mt-1 text-[8px] font-bold leading-none", themeVisuals.mutedClass)}>
                              +Rp {item.price.toLocaleString()}
                            </p>
                          </div>
                          <div
                            className={cn(
                              "h-6 w-6 rounded-lg flex items-center justify-center transition-colors shadow-sm",
                              isSel
                                ? "text-white"
                                : "bg-white dark:bg-white/10 border",
                            )}
                            style={
                              isSel
                                ? { backgroundColor: activeTheme.primary_color }
                                : undefined
                            }
                          >
                            {isSel ? (
                              <Check size={12} strokeWidth={4} />
                            ) : (
                              <Plus size={12} className="opacity-20" />
                            )}
                          </div>
                        </button>
                      );
                    })}
                </div>
              </div>
              ) : null}

              {/* CUSTOMER FORM */}
              <div className="space-y-6 pt-8 border-t-4 border-slate-50 dark:border-white/5 animate-in fade-in duration-1000">
                <div className="space-y-1">
                  <h2 className="text-xl font-semibold uppercase leading-none tracking-normal dark:text-white">
                    Konfirmasi{" "}
                    <span style={{ color: activeTheme.primary_color }}>
                      Booking
                    </span>
                  </h2>
                  <p className={cn("text-[10px] font-semibold uppercase tracking-[0.1em]", themeVisuals.mutedClass)}>
                    E-Ticket dikirim via WhatsApp
                  </p>
                </div>

                <div className="grid grid-cols-1 gap-4">
                  <div className="space-y-2">
                    <div className="ml-1 flex items-center gap-2">
                      <Label className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                        Kode Promo
                      </Label>
                      <span className={cn("rounded-full bg-slate-100 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.08em] dark:bg-white/5", themeVisuals.mutedClass)}>
                        Opsional
                      </span>
                    </div>
                    <div className="grid gap-2 md:grid-cols-[1fr_auto]">
                      <Input
                        value={promoCode}
                        onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                        className="h-12 rounded-xl border border-slate-100 bg-slate-50 px-4 font-semibold uppercase tracking-[0.08em] shadow-inner dark:border-white/5 dark:bg-black"
                        placeholder="VOUCHER"
                      />
                      <Button
                        type="button"
                        onClick={handlePromoPreview}
                        disabled={isCheckingPromo}
                        className="h-12 rounded-xl px-4 text-xs font-semibold uppercase tracking-[0.08em]"
                        style={{ backgroundColor: activeTheme.primary_color }}
                      >
                        {isCheckingPromo ? <Loader2 className="h-4 w-4 animate-spin" /> : "Pakai Promo"}
                      </Button>
                    </div>
                    {promoPreview?.valid && (
                      <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11px] font-bold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                        {promoPreview.label || promoCode} aktif • Potongan Rp {Number(promoPreview.discount_amount || 0).toLocaleString()}
                      </div>
                    )}
                  </div>

                  {/* TEBUS HADIAH STEMPEL - kartu penuh → diskon ber-cap (XOR promo/poin) */}
                  {rewardInfo && !promoPreview?.valid && pointsToRedeem === 0 ? (
                    <div className="space-y-2">
                      <div className="ml-1 flex items-center gap-2">
                        <Label className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                          Hadiah Loyalti
                        </Label>
                        <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.08em] text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                          Kartu penuh 🎉
                        </span>
                      </div>
                      {useReward ? (
                        <div className="flex items-center justify-between rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-[11px] font-bold text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
                          <span>{calculateTotal() > 0 && rewardDiscount >= calculateTotal() ? "Sesi ini gratis 🎉" : "Hadiah stempel"} • −Rp{rewardDiscount.toLocaleString("id-ID")}</span>
                          <button type="button" onClick={() => setUseReward(false)} className="text-rose-600 hover:underline dark:text-rose-300">
                            Lepas
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setUseReward(true)}
                          className="w-full rounded-xl border border-amber-300 bg-amber-50/60 px-4 py-3 text-left text-[12px] font-bold text-amber-800 transition hover:bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
                        >
                          {calculateTotal() > 0 && Math.min(rewardInfo.value, calculateTotal()) >= calculateTotal()
                            ? `Tebus hadiah: ${rewardInfo.label} · sesi ini gratis 🎉`
                            : `Tebus hadiah stempel · potongan Rp${Math.min(rewardInfo.value, calculateTotal()).toLocaleString("id-ID")}`}
                        </button>
                      )}
                    </div>
                  ) : null}

                  {/* TUKAR POIN (Fase 1b) - customer login dgn saldo poin, tak pakai promo */}
                  {canRedeemPoints && !promoPreview?.valid && !useReward ? (
                    <div className="space-y-2">
                      <div className="ml-1 flex items-center gap-2">
                        <Label className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                          Tukar Poin
                        </Label>
                        <span className={cn("rounded-full bg-slate-100 px-2 py-0.5 text-[8px] font-semibold uppercase tracking-[0.08em] dark:bg-white/5", themeVisuals.mutedClass)}>
                          Opsional
                        </span>
                      </div>
                      {pointsToRedeem > 0 ? (
                        <div className="flex items-center justify-between rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-[11px] font-bold text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200">
                          <span>Tukar {pointsToRedeem} poin • −Rp{pointsDiscount.toLocaleString()}</span>
                          <button
                            type="button"
                            onClick={() => { setPointsToRedeem(0); setPointsInput(""); }}
                            className="text-rose-600 hover:underline dark:text-rose-300"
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
                              className="h-12 rounded-xl border border-slate-100 bg-slate-50 px-4 font-semibold shadow-inner dark:border-white/5 dark:bg-black"
                              placeholder="Jumlah poin"
                            />
                            <Button
                              type="button"
                              onClick={() => {
                                const n = Math.min(Math.max(Math.floor(Number(pointsInput) || 0), 0), maxRedeemablePoints);
                                if (n > 0 && n < effectiveMinRedeem) {
                                  toast.error(`Minimal ${effectiveMinRedeem} poin per penukaran`);
                                  return;
                                }
                                if (n > 0) setPointsToRedeem(n);
                              }}
                              disabled={!pointsInput || Number(pointsInput) <= 0}
                              className="h-12 rounded-xl px-4 text-xs font-semibold uppercase tracking-[0.08em]"
                              style={{ backgroundColor: activeTheme.primary_color }}
                            >
                              Tukar
                            </Button>
                          </div>
                          <p className={cn("ml-1 text-[11px]", themeVisuals.mutedClass)}>
                            Saldo {pointsInfo.balance.toLocaleString()} poin • 1 poin = Rp{pointsInfo.rp_per_point.toLocaleString()}
                            {pointsInfo.min_redeem_points > 0 ? ` • min ${pointsInfo.min_redeem_points.toLocaleString()}` : ""}
                            {maxRedeemablePoints > 0 ? (
                              <button
                                type="button"
                                onClick={() => { setPointsToRedeem(maxRedeemablePoints); setPointsInput(String(maxRedeemablePoints)); }}
                                className="ml-2 font-semibold underline"
                                style={{ color: activeTheme.primary_color }}
                              >
                                Pakai maks ({maxRedeemablePoints})
                              </button>
                            ) : null}
                          </p>
                        </>
                      )}
                    </div>
                  ) : null}

                  <div id="bk-wa" className="scroll-mt-20 space-y-1.5">
                    <Label className={cn("ml-1 text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                      WhatsApp Aktif
                    </Label>
                      <div className="relative">
                        <Input
                          value={custPhone}
                          onChange={(e) => {
                            userTouchedPhoneRef.current = true;
                            customerPrefilledRef.current = false;
                            setCustPhone(e.target.value.replace(/\D/g, ""));
                          }}
                          className={cn(
                            "h-14 rounded-xl border border-slate-100 bg-slate-50 px-4 text-base font-semibold shadow-inner dark:border-white/5 dark:bg-black",
                            phoneStatus === "valid"
                            ? "ring-2"
                            : phoneStatus === "invalid"
                              ? "ring-2 ring-red-500"
                              : "",
                        )}
                        style={
                          phoneStatus === "valid"
                            ? {
                                boxShadow: `0 0 0 2px ${activeTheme.primary_color}`,
                              }
                            : undefined
                        }
                        placeholder="08..."
                      />
                      <div className="absolute right-4 top-1/2 -translate-y-1/2">
                        {phoneStatus === "validating" ? (
                          <Loader2 className="animate-spin text-blue-500 size-5" />
                        ) : phoneStatus === "valid" ? (
                          <ShieldCheck className="text-emerald-500 size-5" />
                        ) : phoneStatus === "invalid" ? (
                          <AlertCircle className="text-red-500 size-5" />
                        ) : (
                          <Smartphone className="text-slate-300 size-5" />
                        )}
                      </div>
                    </div>
                    {phoneStatus === "validating" ? (
                      <p className="ml-1 flex items-center gap-1.5 text-[11px] font-medium text-blue-500">
                        <Loader2 className="size-3 animate-spin" />
                        Mengecek nomor WhatsApp...
                      </p>
                    ) : phoneStatus === "invalid" ? (
                      <p className="ml-1 flex items-center gap-1.5 text-[11px] font-medium text-red-500">
                        <AlertCircle className="size-3" />
                        Nomor WhatsApp tidak valid. Cek lagi, e-ticket dikirim ke nomor ini.
                      </p>
                    ) : phoneStatus === "valid" && isReturning ? (
                      <p className="ml-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-500">
                        <ShieldCheck className="size-3" />
                        {ownerVerified
                          ? "Nomor terverifikasi. Booking masuk ke akunmu."
                          : "Nomor terdaftar. Verifikasi dengan kode dari WhatsApp."}
                      </p>
                    ) : phoneStatus === "valid" ? (
                      <p className="ml-1 flex items-center gap-1.5 text-[11px] font-medium text-emerald-500">
                        <ShieldCheck className="size-3" />
                        Nomor belum terdaftar. Isi nama, akunmu dibuat otomatis.
                      </p>
                    ) : (
                      <p className={cn("ml-1 text-[11px] font-medium", themeVisuals.mutedClass)}>
                        E-ticket & akses booking dikirim ke nomor WhatsApp ini.
                      </p>
                    )}
                    {loyaltyHint && !hasCustomerSession ? (
                      <div className="mt-2 flex items-center gap-3 rounded-xl border border-emerald-200 bg-emerald-50 px-3 py-2.5 dark:border-emerald-500/20 dark:bg-emerald-500/10">
                        <Gift className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                        <p className="min-w-0 flex-1 text-xs font-medium text-emerald-800 dark:text-emerald-200">
                          {loyaltyHint.has_reward
                            ? "Kamu punya hadiah siap dipakai di sini."
                            : "Kamu punya poin loyalti di sini."}{" "}
                          Pakai di detail booking setelah booking dibuat.
                        </p>
                      </div>
                    ) : null}
                  </div>
                  {phoneStatus === "valid" && isReturning ? (
                    <div className="space-y-3">
                      <div className="space-y-1.5">
                        <Label className={cn("px-1 text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                          Nama
                        </Label>
                        <Input
                          value={registeredName || String(sessionCustomer?.name || "")}
                          readOnly
                          className="h-14 cursor-default rounded-xl border border-slate-100 bg-slate-100 px-4 text-base font-semibold text-slate-600 dark:border-white/5 dark:bg-white/5 dark:text-slate-300"
                        />
                      </div>
                    </div>
                  ) : null}
                  {needsOwnerOtp ? (
                    <div id="bk-otp" className="scroll-mt-20 space-y-3">
                        <div className="space-y-1.5">
                          <Label className={cn("px-1 text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                            Kode OTP
                          </Label>
                          <div className="flex gap-2">
                            <Input
                              value={inlineOtp}
                              onChange={(e) => {
                                const v = e.target.value.replace(/\D/g, "").slice(0, 6);
                                setInlineOtp(v);
                                if (v.length === 6 && !inlineOtpVerifying) verifyInlineOtp(v);
                              }}
                              inputMode="numeric"
                              autoComplete="one-time-code"
                              placeholder="6 digit"
                              disabled={inlineOtpVerifying}
                              className="h-14 flex-1 rounded-xl border border-slate-100 bg-slate-50 px-4 text-base font-semibold tracking-[0.3em] shadow-inner dark:border-white/5 dark:bg-black"
                            />
                            <Button
                              type="button"
                              variant="outline"
                              disabled={inlineOtpSending || inlineOtpVerifying || otpCooldown > 0}
                              onClick={requestInlineOtp}
                              className="h-14 min-w-[104px] shrink-0 rounded-xl px-4 text-xs font-bold tabular-nums"
                            >
                              {inlineOtpSending ? (
                                <Loader2 className="h-4 w-4 animate-spin" />
                              ) : otpCooldown > 0 ? (
                                `Ulang ${otpCooldown}d`
                              ) : inlineOtpSent ? (
                                "Kirim ulang"
                              ) : (
                                "Minta kode"
                              )}
                            </Button>
                          </div>
                          <p className={cn("ml-1 text-[11px] font-medium", themeVisuals.mutedClass)}>
                            {inlineOtpVerifying
                              ? "Memeriksa kode..."
                              : inlineOtpSent
                                ? otpCooldown > 0
                                  ? `Kode dikirim ke WhatsApp nomor ini. Belum masuk? Kirim ulang dalam ${otpCooldown} detik.`
                                  : "Belum menerima kode? Ketuk Kirim ulang. Kode berlaku 5 menit."
                                : "Untuk keamanan akun, minta kode dulu ke WhatsApp nomor ini."}
                          </p>
                        </div>
                    </div>
                  ) : null}
                  {phoneStatus === "valid" && !isReturning ? (
                    <div id="bk-nama" className="scroll-mt-20 space-y-1.5">
                      <Label className={cn("px-1 text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                        Nama
                      </Label>
                      <Input
                        value={custName}
                        onChange={(e) => {
                          userTouchedNameRef.current = true;
                          setCustName(e.target.value);
                        }}
                        className="h-14 rounded-xl border border-slate-100 bg-slate-50 px-4 text-base font-semibold shadow-inner dark:border-white/5 dark:bg-black"
                        placeholder="Nama lengkap"
                      />
                    </div>
                  ) : null}
                </div>
                {bookingQuestions.length > 0 ? (
                  <div id="bk-tanya" className="mt-6 scroll-mt-20">
                    <BookingQuestionsFields
                      questions={bookingQuestions}
                      value={qAnswers}
                      onChange={setQAnswers}
                      showErrors={qShowErrors}
                    />
                  </div>
                ) : null}
                <div className="mt-6 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <Label className={cn("text-[10px] font-semibold uppercase tracking-[0.08em]", themeVisuals.eyebrowMutedClass)}>
                      Pesan untuk bisnis <span className="normal-case tracking-normal opacity-70">(opsional)</span>
                    </Label>
                    {custNote.length > 400 ? (
                      <span className="text-[10px] text-slate-400">{custNote.length}/500</span>
                    ) : null}
                  </div>
                  <Textarea
                    value={custNote}
                    onChange={(e) => setCustNote(e.target.value.slice(0, 500))}
                    rows={3}
                    maxLength={500}
                    placeholder="mis. datang lebih awal"
                    className="min-h-[88px] rounded-xl border border-slate-100 bg-slate-50 px-4 py-3 text-base shadow-inner dark:border-white/5 dark:bg-black"
                  />
                </div>
              </div>
            </section>
          )}
        </Card>
      </main>

      {/* STICKY BILLING */}
      <div className="fixed inset-x-0 bottom-0 z-50 border-t border-slate-100/80 bg-white/90 backdrop-blur-2xl dark:border-white/5 dark:bg-black/90 animate-in slide-in-from-bottom-full duration-500">
        <div className="mx-auto max-w-4xl px-3 py-3 md:px-4 md:py-4">
          <div className="grid gap-3 md:grid-cols-[1fr_auto] md:items-center">
            <div className="space-y-2">
              {selectedMainId ? (
                <>
                  <span className={cn("text-[10px] font-semibold uppercase tracking-[0.1em]", themeVisuals.mutedClass)}>
                    {depositAmount > 0 ? payNowLabel : "Total booking"}
                  </span>
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex items-baseline gap-1">
                      <span
                        className="text-sm font-semibold"
                        style={{ color: activeTheme.primary_color }}
                      >
                        Rp
                      </span>
                      <h3 className="text-2xl font-semibold leading-none tracking-normal text-slate-950 dark:text-white md:text-3xl">
                        {(depositAmount > 0 ? depositAmount : totalBooking).toLocaleString("id-ID")}
                      </h3>
                    </div>
                    {promoPreview?.valid && (
                      <Badge className="rounded-full border-none bg-emerald-500 px-3 py-1 text-[9px] font-semibold uppercase text-white">
                        Diskon Rp{Number(promoPreview.discount_amount || 0).toLocaleString("id-ID")}
                      </Badge>
                    )}
                    {hasRuleEffect && (
                      <Badge
                        className={cn(
                          "rounded-full border-none px-3 py-1 text-[9px] font-semibold uppercase text-white",
                          ruleDiscount < 0 ? "bg-amber-500" : "bg-slate-500",
                        )}
                      >
                        {appliedRules.map((r) => r.name).join(" • ")}{" "}
                        {ruleDiscount < 0 ? "−" : "+"}Rp
                        {Math.abs(ruleDiscount).toLocaleString("id-ID")}
                      </Badge>
                    )}
                  </div>
                  {hasRuleEffect && (
                    <p className={cn("text-[11px] font-medium", themeVisuals.mutedClass)}>
                      Harga normal{" "}
                      <span className="line-through">
                        Rp{(calculateTotal() - ruleDiscount).toLocaleString("id-ID")}
                      </span>
                    </p>
                  )}
                  {depositAmount > 0 ? (
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-medium">
                      <span className={themeVisuals.mutedClass}>
                        Total booking Rp{totalBooking.toLocaleString("id-ID")}
                      </span>
                      <span aria-hidden className={cn("opacity-40", themeVisuals.mutedClass)}>•</span>
                      <span className={themeVisuals.mutedClass}>
                        {isFullMode
                          ? "Pembayaran lunas di muka"
                          : `Sisa dibayar di lokasi Rp${balanceAtVenue.toLocaleString("id-ID")}`}
                      </span>
                    </div>
                  ) : (
                    <p className={cn("max-w-md text-[11px] font-medium leading-relaxed", themeVisuals.mutedClass)}>
                      Tanpa DP. Pembayaran penuh dilakukan saat sesi berlangsung.
                    </p>
                  )}
                </>
              ) : (
                <>
                  <span className={cn("text-[10px] font-semibold uppercase tracking-[0.1em]", themeVisuals.mutedClass)}>
                    Total Booking
                  </span>
                  <h3 className="text-base font-semibold text-slate-950 dark:text-white">
                    Pilih layanan dulu
                  </h3>
                </>
              )}
            </div>
            <div className="space-y-1.5">
              {blocker && selectedMainId && !checkingPhone ? (
                <p
                  role="status"
                  className={cn(
                    "text-[11px] font-medium md:max-w-72 md:text-right",
                    selectedRangeState.isPast || selectedRangeState.isBusy
                      ? "text-red-600 dark:text-red-400"
                      : themeVisuals.mutedClass,
                  )}
                >
                  {blocker.hint}
                </p>
              ) : null}
              <Button
                disabled={isSubmitting || checkingPhone}
                onClick={blocker ? goToBlocker : openConfirm}
                className={cn(
                  "h-14 w-full gap-2 rounded-2xl text-sm font-semibold uppercase tracking-[0.08em] transition-all active:scale-95 md:w-full md:px-10",
                  blocker ? "border text-slate-900 shadow-none dark:text-white" : "text-white shadow-xl active:border-b-0",
                )}
                style={
                  blocker
                    ? {
                        backgroundColor: `color-mix(in srgb, ${activeTheme.primary_color} 12%, transparent)`,
                        borderColor: `color-mix(in srgb, ${activeTheme.primary_color} 45%, transparent)`,
                      }
                    : {
                        backgroundColor: activeTheme.primary_color,
                        borderBottom: `4px solid ${activeTheme.accent_color}`,
                        boxShadow: `0 14px 28px -10px ${activeTheme.primary_color}80`,
                      }
                }
              >
                {isSubmitting || checkingPhone ? (
                  <Loader2 className="animate-spin size-5" />
                ) : (
                  <>
                    {blocker ? blocker.label : "Simpan & lanjut"}{" "}
                    <ChevronRight strokeWidth={4} size={18} />
                  </>
                )}
              </Button>
            </div>
          </div>
        </div>
      </div>


      {/* Sheet konfirmasi (mirror mobile): bottom-sheet di HP, dialog di layar
          lebar. Review jadwal + harga + pembayaran sebelum lanjut. */}
      {confirmOpen ? (
        <div className="fixed inset-0 z-[200] flex items-end justify-center sm:items-center">
          <div
            className="absolute inset-0 bg-black/50"
            onClick={() => (!isSubmitting ? setConfirmOpen(false) : null)}
          />
          <div className="relative z-10 max-h-[88vh] w-full max-w-[460px] overflow-y-auto rounded-t-[1.6rem] bg-white p-5 shadow-xl dark:bg-[#0f0f17] sm:rounded-[1.6rem]">
            <div className="mb-3 flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h3 className="text-lg font-black text-slate-950 dark:text-white">
                  Konfirmasi booking
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Cek ringkasan sebelum lanjut ke pembayaran.
                </p>
              </div>
              <button
                type="button"
                onClick={() => (!isSubmitting ? setConfirmOpen(false) : null)}
                className="shrink-0 text-sm font-semibold text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                Tutup
              </button>
            </div>

            <div className="space-y-3">
              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-3 text-sm dark:border-white/10 dark:bg-white/[0.04]">
                <div className="font-semibold text-slate-950 dark:text-white">
                  {resource?.name}
                  {selectedItem?.name ? ` · ${selectedItem.name}` : ""}
                </div>
                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {smartTimeline.fullDate}
                </div>
                <div className="mt-1 text-sm font-medium text-slate-700 dark:text-slate-200">
                  {smartTimeline.start} – {smartTimeline.end} · {durationValue}{" "}
                  {durationCountLabel(selectedItem?.price_unit)}
                </div>
              </div>

              <div className="space-y-1.5 rounded-2xl border border-slate-200 p-3 text-sm dark:border-white/10">
                {calculateTotal() - ruleDiscount !== totalBooking ? (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-500 dark:text-slate-400">
                      Subtotal
                    </span>
                    <span className={cn(hasRuleEffect ? "text-slate-500 line-through dark:text-slate-400" : "font-semibold text-slate-950 dark:text-white")}>
                      Rp{(calculateTotal() - ruleDiscount).toLocaleString("id-ID")}
                    </span>
                  </div>
                ) : null}
                {hasRuleEffect ? (
                  <div className="flex items-center justify-between">
                    <span className="min-w-0 flex-1 truncate text-slate-600 dark:text-slate-300">
                      {appliedRules.map((r) => r.name).join(" • ")}
                    </span>
                    <span className={cn("shrink-0 font-semibold", ruleDiscount < 0 ? "text-amber-600 dark:text-amber-400" : "text-slate-600 dark:text-slate-300")}>
                      {ruleDiscount < 0 ? "−" : "+"}Rp{Math.abs(ruleDiscount).toLocaleString("id-ID")}
                    </span>
                  </div>
                ) : null}
                {promoPreview?.valid ? (
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 dark:text-slate-300">Promo {promoPreview.label || promoCode.toUpperCase()}</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400">
                      −Rp{Number(promoPreview.discount_amount || 0).toLocaleString("id-ID")}
                    </span>
                  </div>
                ) : null}
                <div className="flex items-center justify-between border-slate-200 not-first:border-t not-first:pt-1.5 dark:border-white/10">
                  <span className="font-black text-slate-950 dark:text-white">Total</span>
                  <span className="font-black" style={{ color: activeTheme.primary_color }}>
                    Rp{totalBooking.toLocaleString("id-ID")}
                  </span>
                </div>
              </div>

              {(bogoFree || bogoNextFree) && (
                <Popover>
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2.5 rounded-2xl border border-emerald-200 bg-emerald-50 p-3 text-left dark:border-emerald-500/20 dark:bg-emerald-500/10"
                    >
                      <Gift className="size-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
                      <span className="flex-1 text-xs font-bold leading-5 text-emerald-800 dark:text-emerald-200">
                        {bogoFree
                          ? bogoPromoName
                            ? `Lapangan ini GRATIS: ${bogoPromoName}`
                            : "Lapangan ini GRATIS (promo beli 1 gratis 1)"
                          : "Pesan 1 lapangan lagi di tanggal, jam & durasi yang sama → lapangan itu GRATIS 🎉"}
                      </span>
                      <Info className="size-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent align="start" className="w-80 text-sm">
                    <BogoExplainerContent promo={bogoPromoInfo} />
                  </PopoverContent>
                </Popover>
              )}

              <div className="rounded-2xl bg-blue-50 p-3 text-xs font-medium leading-5 text-blue-900 dark:bg-blue-500/10 dark:text-blue-100">
                {depositAmount > 0
                  ? isFullMode
                    ? `Bayar penuh di muka Rp${totalBooking.toLocaleString("id-ID")}.`
                    : `Bayar DP sekarang Rp${depositAmount.toLocaleString("id-ID")} · sisa Rp${balanceAtVenue.toLocaleString("id-ID")} di lokasi.`
                  : "Tanpa DP. Pembayaran penuh dilakukan saat sesi."}
              </div>
            </div>

            <Button
              disabled={isSubmitting}
              onClick={handleBooking}
              className="mt-4 h-12 w-full gap-2 rounded-2xl text-sm font-bold uppercase tracking-[0.06em] text-white"
              style={{ backgroundColor: activeTheme.primary_color }}
            >
              {isSubmitting ? (
                <Loader2 className="animate-spin size-5" />
              ) : (
                <>
                  Lanjut ke pembayaran <ChevronRight strokeWidth={4} size={16} />
                </>
              )}
            </Button>
            <p className="mt-3 text-center text-xs leading-5 text-slate-500 dark:text-slate-400">
              Dengan melanjutkan, kamu menyetujui{" "}
              <a href={`/t/${params.tenant}/terms`} target="_blank" rel="noopener" className="font-semibold text-slate-700 underline underline-offset-2 dark:text-slate-200">
                Syarat &amp; Ketentuan
              </a>{" "}
              dan{" "}
              <a href={`/t/${params.tenant}/privacy`} target="_blank" rel="noopener" className="font-semibold text-slate-700 underline underline-offset-2 dark:text-slate-200">
                Kebijakan Privasi
              </a>{" "}
              {profile?.name || "tempat ini"}.
            </p>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function BookingSkeleton() {
  return (
    <div className="min-h-screen bg-white dark:bg-black p-4 space-y-6">
      <Skeleton className="h-[25vh] w-full rounded-[2.5rem]" />
      <div className="max-w-4xl mx-auto space-y-6">
        <Skeleton className="h-20 w-full rounded-2xl" />
        <Skeleton className="h-14 w-full rounded-xl" />
        <div className="grid grid-cols-4 gap-2">
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
        </div>
      </div>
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
  const safe = Math.max(0, Math.min(totalMinutes, 24 * 60));
  if (safe === 24 * 60) return "24:00";
  const hours = Math.floor(safe / 60);
  const minutes = safe % 60;
  return `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}`;
}

function getOperatingWindow(openTime: string, closeTime: string) {
  const openMinutes = clockToMinutes(openTime);
  let closeMinutes = clockToMinutes(closeTime);
  if (normalizeTenantClock(closeTime) === "23:59") {
    closeMinutes = 24 * 60;
  }
  if (closeMinutes <= openMinutes) {
    closeMinutes = 24 * 60;
  }
  return { openMinutes, closeMinutes };
}

function intervalsOverlap(startA: number, endA: number, startB: number, endB: number) {
  const normalizedEndA = endA <= startA ? 24 * 60 : endA;
  const normalizedEndB = endB <= startB ? 24 * 60 : endB;
  return startA < normalizedEndB && normalizedEndA > startB;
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
  const year = date.getFullYear();
  const month = date.getMonth();
  const day = date.getDate();
  const baseUtc = Date.UTC(year, month, day, hour || 0, minute || 0, 0, 0);

  const offset = getTimeZoneOffsetMinutes(new Date(baseUtc), timezone);
  let utcMillis = baseUtc - offset * 60 * 1000;

  const refinedOffset = getTimeZoneOffsetMinutes(new Date(utcMillis), timezone);
  if (refinedOffset !== offset) {
    utcMillis = baseUtc - refinedOffset * 60 * 1000;
  }

  return new Date(utcMillis);
}

function Smartphone({
  className,
  size,
}: {
  className?: string;
  size?: number;
}) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.5"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <rect width="14" height="20" x="5" y="2" rx="2" ry="2" />
      <path d="M12 18h.01" />
    </svg>
  );
}
