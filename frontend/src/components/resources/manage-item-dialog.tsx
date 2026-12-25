"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Zap,
  Camera,
  Trophy,
  Briefcase,
  Monitor,
} from "lucide-react";
import { cn } from "@/lib/utils";
import api from "@/lib/api";
import { toast } from "sonner";
import { TimePickerField } from "@/components/bk/time-picker-field";
import { defaultUnitMinutes, unitWord } from "@/lib/price-units";
import { packageGroupOf } from "@/lib/package-groups";
import { packagePoints } from "@/lib/package-offers";
import {
  fetchOtherRooms,
  joinNames,
  packageTwinsOf,
  samePoints,
  twinPayload,
  type PackageTwin,
} from "@/lib/package-twins";
import { Textarea } from "@/components/ui/textarea";
import { CategoryChipPicker } from "@/components/resources/category-chip-picker";

// Pola jual - mirrors the onboarding resource step so both surfaces speak the
// same language (per jam / per sesi / per hari), no raw minutes for the owner.
// Urutan & label paritas dengan mobile (kPriceUnits di admin_resource.dart).
const PRICE_UNIT_CARDS = [
  ["hour", "Per jam", "PC, PS, room, court"],
  ["session", "Per sesi", "Studio, slot tetap"],
  ["day", "Per hari", "Sewa harian / full day"],
  ["week", "Per minggu", "Sewa mingguan"],
  ["month", "Per bulan", "Kos, apartemen, kantor"],
  ["year", "Per tahun", "Sewa tahunan"],
] as const;

const SESSION_DURATION_PRESETS = [
  { label: "1 jam", minutes: 60 },
  { label: "1,5 jam", minutes: 90 },
  { label: "2 jam", minutes: 120 },
  { label: "3 jam", minutes: 180 },
];

function defaultDurationForUnit(unit: string) {
  return defaultUnitMinutes(unit);
}

function humanizeDuration(minutesValue: number) {
  const total = Number(minutesValue || 0);
  if (total <= 0) return "";
  const hours = Math.floor(total / 60);
  const minutes = total % 60;
  if (hours === 0) return `${minutes} menit`;
  if (minutes === 0) return `${hours} jam`;
  return `${hours} jam ${minutes} menit`;
}

interface ManageItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  editingItem: ResourceItemConfig | null;
  resourceId: string;
  resourceName: string;
  businessCategory: string;
  onSuccess: () => void;
  // Tipe item default saat menambah (bukan edit): "main" paket, "addon" add-on.
  defaultType?: "main" | "addon";
  // Kategori yang sudah dipakai paket lain di resource ini.
  groupOptions?: string[];
  // Kategori awal saat menambah paket dari dalam sebuah kategori.
  defaultGroup?: string;
}

export type ResourceItemConfig = {
  id: string;
  name: string;
  price: number;
  price_unit?: string;
  unit_duration?: number;
  is_default?: boolean;
  item_type?: string;
  metadata?: {
    time_lock?: { enabled?: boolean; from?: string; to?: string };
    day_lock?: { enabled?: boolean; days?: number[] };
    group?: string;
    points?: string[];
  } | null;
};

// Hari dalam penomoran ISO (1=Senin ... 7=Minggu), konsisten dengan backend.
const WEEKDAY_OPTIONS: { value: number; label: string }[] = [
  { value: 1, label: "Sen" },
  { value: 2, label: "Sel" },
  { value: 3, label: "Rab" },
  { value: 4, label: "Kam" },
  { value: 5, label: "Jum" },
  { value: 6, label: "Sab" },
  { value: 7, label: "Min" },
];

export function ManageItemDialog({
  open,
  onOpenChange,
  editingItem,
  resourceId,
  resourceName,
  businessCategory,
  onSuccess,
  defaultType = "main",
  groupOptions = [],
  defaultGroup = "",
}: ManageItemDialogProps) {
  // Resource selalu "timed" (mode direct_sale/hybrid sudah dihapus) - item
  // sekarang cuma jual lewat Menu, bukan resource.
  // Form States
  const [name, setName] = useState("");
  const [displayPrice, setDisplayPrice] = useState("");
  const [rawPrice, setRawPrice] = useState(0);
  const [isDefault, setIsDefault] = useState(false);
  const [itemType, setItemType] = useState("main"); // "main" atau "addon"
  const [priceUnit, setPriceUnit] = useState("hour");
  const [unitDuration, setUnitDuration] = useState<number>(60);
  const [customDuration, setCustomDuration] = useState(false);
  const [loading, setLoading] = useState(false);
  const [group, setGroup] = useState("");
  // Isi paket, satu baris satu poin.
  const [points, setPoints] = useState("");
  // Penguncian jam paket (opsional). Default: tersedia semua jam.
  const [lockEnabled, setLockEnabled] = useState(false);
  const [lockFrom, setLockFrom] = useState("08:00");
  const [lockTo, setLockTo] = useState("17:00");
  // Penguncian hari paket (opsional). Default: tersedia semua hari.
  const [dayLockEnabled, setDayLockEnabled] = useState(false);
  const [lockDays, setLockDays] = useState<number[]>([]);

  // Paket yang sama di ruang lain: perubahannya bisa ikut diterapkan ke sana.
  const [twins, setTwins] = useState<PackageTwin[]>([]);
  const [copyContent, setCopyContent] = useState(false);
  const [copyPrice, setCopyPrice] = useState(false);
  useEffect(() => {
    setTwins([]);
    setCopyPrice(false);
    if (!open || !editingItem || editingItem.item_type !== "main_option") return;
    let active = true;
    fetchOtherRooms(resourceId)
      .then((rooms) => {
        if (!active) return;
        const found = packageTwinsOf(rooms, editingItem);
        setTwins(found);
        // Isi yang memang sengaja beda jangan tertimpa tanpa diminta.
        setCopyContent(found.every((t) => samePoints(t.item, editingItem)));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [open, editingItem, resourceId]);

  const formatIDR = (val: number) => new Intl.NumberFormat("id-ID").format(val);
  const resetForm = useCallback(() => {
    setName("");
    setGroup("");
    setPoints("");
    setDisplayPrice("");
    setRawPrice(0);
    setIsDefault(false);
    setItemType("main");
    setPriceUnit("hour");
    setUnitDuration(60);
    setCustomDuration(false);
    setLockEnabled(false);
    setLockFrom("08:00");
    setLockTo("17:00");
    setDayLockEnabled(false);
    setLockDays([]);
  }, []);

  useEffect(() => {
    if (editingItem) {
      setName(editingItem.name);
      setGroup(packageGroupOf(editingItem));
      setPoints(packagePoints(editingItem).join("\n"));
      setRawPrice(editingItem.price);
      setDisplayPrice(formatIDR(editingItem.price));
      setIsDefault(Boolean(editingItem.is_default));
      // Mapping dari backend type ke UI state
      setItemType(editingItem.item_type === "main_option" ? "main" : "add_on");
      const defaultUnit = "hour";
      const nextUnit = editingItem.price_unit || defaultUnit;
      const nextDuration = editingItem.unit_duration || defaultUnitMinutes(nextUnit);
      setPriceUnit(nextUnit);
      setUnitDuration(nextDuration);
      setCustomDuration(
        nextUnit === "session" &&
          !SESSION_DURATION_PRESETS.some((preset) => preset.minutes === nextDuration),
      );
      // Muat konfigurasi penguncian jam kalau ada.
      const lock = editingItem.metadata?.time_lock;
      setLockEnabled(Boolean(lock?.enabled));
      setLockFrom(lock?.from || "08:00");
      // "24:00" (akhir hari) dipetakan ke 00:00 untuk input type=time.
      setLockTo(lock?.to === "24:00" ? "00:00" : lock?.to || "17:00");
      // Muat konfigurasi penguncian hari kalau ada.
      const dayLock = editingItem.metadata?.day_lock;
      setDayLockEnabled(Boolean(dayLock?.enabled));
      setLockDays(Array.isArray(dayLock?.days) ? dayLock!.days! : []);
    } else {
      resetForm();
      setItemType(defaultType === "addon" ? "addon" : "main");
      setGroup(defaultGroup);
    }
  }, [editingItem, open, resetForm, defaultType, defaultGroup]);

  function selectPriceUnit(nextUnit: string) {
    setPriceUnit(nextUnit);
    setUnitDuration(defaultDurationForUnit(nextUnit));
    setCustomDuration(false);
  }

  const handlePriceChange = (val: string) => {
    const numeric = parseInt(val.replace(/\D/g, "")) || 0;
    setRawPrice(numeric);
    setDisplayPrice(formatIDR(numeric));
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();

    // Penguncian jam hanya untuk paket utama berbasis waktu.
    const supportsLock = itemType === "main";
    // "00:00" sebagai jam selesai berarti tutup tengah malam (akhir hari).
    const normalizedTo = lockTo === "00:00" ? "24:00" : lockTo;
    if (supportsLock && lockEnabled) {
      const [fh, fm] = lockFrom.split(":").map(Number);
      const [th, tm] = normalizedTo.split(":").map(Number);
      const fromMin = fh * 60 + fm;
      const toMin = normalizedTo === "24:00" ? 1440 : th * 60 + tm;
      if (!(fromMin < toMin)) {
        toast.error("Jam mulai harus lebih awal dari jam selesai.");
        return;
      }
    }

    const timeLock = supportsLock
      ? lockEnabled
        ? { enabled: true, from: lockFrom, to: normalizedTo }
        : { enabled: false }
      : undefined;

    // Penguncian hari mengikuti syarat yang sama dengan penguncian jam.
    if (supportsLock && dayLockEnabled && lockDays.length === 0) {
      toast.error("Pilih minimal satu hari untuk penguncian paket.");
      return;
    }
    const dayLock = supportsLock
      ? dayLockEnabled
        ? { enabled: true, days: [...lockDays].sort((a, b) => a - b) }
        : { enabled: false }
      : undefined;

    // Gabung kedua konfigurasi ke satu objek metadata agar tidak saling timpa.
    const metadata =
      timeLock || dayLock
        ? {
            ...(timeLock ? { time_lock: timeLock } : {}),
            ...(dayLock ? { day_lock: dayLock } : {}),
            group: group.trim(),
            // Buang tanda daftar yang ikut tersalin ("- ", "• ", "✓ ").
            points: points.split("\n").map((p) => p.replace(/^\s*[-•*✓✔]\s*/, "").trim()).filter(Boolean),
          }
        : undefined;

    setLoading(true);

    const payload = {
      name: name.toUpperCase(),
      price: rawPrice,
      // Add-on selalu flat per item (parity dgn mobile): simpan satuan "pcs",
      // bukan mewarisi satuan opsi harga (yg bisa "hour" dan bikin data rancu).
      price_unit: itemType === "main" ? priceUnit : "pcs",
      unit_duration: itemType === "main" ? Number(unitDuration) : 0,
      is_default: itemType === "addon" ? false : isDefault,
      // Universal mapping: console_option diganti menjadi main_option
      item_type: itemType === "main" ? "main_option" : "add_on",
      ...(metadata ? { metadata } : {}),
    };

    try {
      if (editingItem) {
        await api.put(`/resources-all/items/${editingItem.id}`, payload);
        const failed: string[] = [];
        if (metadata && (copyContent || copyPrice)) {
          for (const twin of twins) {
            const body = twinPayload(
              twin.item,
              { ...payload, group: metadata.group, points: metadata.points },
              { content: copyContent, price: copyPrice },
            );
            await api.put(`/resources-all/items/${twin.item.id}`, body).catch(() => failed.push(twin.roomName));
          }
        }
        if (failed.length > 0) {
          toast.warning(`Tersimpan di sini, tapi gagal diterapkan ke ${joinNames(failed)}`);
        } else {
          toast.success("Konfigurasi berhasil diperbarui");
        }
      } else {
        await api.post(`/resources-all/${resourceId}/items`, payload);
        toast.success("Item baru berhasil ditambahkan");
      }
      onSuccess();
      onOpenChange(false);
    } catch (error) {
      const message = (error as { response?: { data?: { error?: string } } })
        ?.response?.data?.error;
      toast.error(message || "Gagal menyimpan data");
    } finally {
      setLoading(false);
    }
  };

  const getContextConfig = () => {
    switch (businessCategory) {
      case "gaming_hub":
        return {
          title: "Setup Gaming",
          mainLabel: "Unit Utama",
          mainIcon: <Monitor className="h-5 w-5" />,
          placeholder: "CONTOH: PC HIGH-END / PS5 PRO",
          inputLabel: "NAMA UNIT UTAMA",
          addonPlaceholder: "CONTOH: STIK TAMBAHAN / HEADSET",
        };
      case "creative_space":
        return {
          title: "Paket Studio",
          mainLabel: "Tipe Paket",
          mainIcon: <Camera className="h-5 w-5" />,
          placeholder: "CONTOH: PAKET PODCAST / STUDIO GREEN SCREEN",
          inputLabel: "NAMA TIPE PAKET",
          addonPlaceholder: "CONTOH: SEWA LENSA / LIGHTING EXTRA",
        };
      case "sport_center":
        return {
          title: "Opsi Fasilitas",
          mainLabel: "Jenis Sewa",
          mainIcon: <Trophy className="h-5 w-5" />,
          placeholder: "CONTOH: LAPANGAN VINYL / SINTETIS",
          inputLabel: "NAMA JENIS SEWA",
          addonPlaceholder: "CONTOH: SEWA RAKET / SHUTTLECOCK",
        };
      case "social_space":
        return {
          title: "Opsi Ruang",
          mainLabel: "Konfigurasi",
          mainIcon: <Briefcase className="h-5 w-5" />,
          placeholder: "CONTOH: MEJA PRIVATE / MEETING ROOM",
          inputLabel: "NAMA KONFIGURASI RUANG",
          addonPlaceholder: "CONTOH: PROYEKTOR / SNACK BOX",
        };
      default:
        return {
          title: "Inventory",
          mainLabel: "Unit Utama",
          mainIcon: <Zap className="h-5 w-5" />,
          placeholder: "NAMA ITEM UTAMA",
          inputLabel: "NAMA ITEM UTAMA",
          addonPlaceholder: "NAMA LAYANAN TAMBAHAN",
        };
    }
  };

  const config = getContextConfig();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[calc(100dvh-1rem)] w-[94vw] flex-col overflow-hidden rounded-[2rem] border-none bg-background p-4 shadow-2xl sm:w-auto sm:max-w-[500px] sm:p-6">
        <DialogHeader className="shrink-0 space-y-1.5 text-left">
          <DialogTitle className="text-xl font-bold leading-tight">
            {editingItem
              ? itemType === "main"
                ? "Edit opsi harga"
                : "Edit add-on"
              : itemType === "main"
                ? "Tambah opsi harga"
                : "Tambah add-on"}
          </DialogTitle>
          <DialogDescription className="text-xs font-medium text-slate-500 dark:text-slate-400 leading-relaxed">
            {itemType === "main"
              ? "Paket harga yang bisa dipesan customer"
              : "Layanan tambahan opsional"}{" "}
            untuk{" "}
            <span className="font-semibold text-slate-900 dark:text-white">
              {resourceName}
            </span>
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSave} className="min-h-0 space-y-5 overflow-y-auto px-1 -mx-1 pt-4 overscroll-contain">
          {/* Tipe item dikunci sesuai entri yang dibuka (opsi harga / add-on),
              sama seperti mobile yang memisahkan jadi dua lembar terpisah. */}
          {itemType !== "main" ? (
            <AddonCopyPicker
              editing={!!editingItem}
              currentResourceId={resourceId}
              onPick={(nm, price) => {
                setName(nm.toUpperCase());
                setRawPrice(price);
                setDisplayPrice(formatIDR(price));
              }}
            />
          ) : null}

          {/* NAMA ITEM */}
          <div className="space-y-1.5">
            <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 italic">
              {itemType === "main"
                ? config.inputLabel
                : "NAMA LAYANAN TAMBAHAN"}
            </Label>
            <Input
              value={name}
              onChange={(e) => setName(e.target.value.toUpperCase())}
              placeholder={
                itemType === "main"
                  ? config.placeholder
                  : config.addonPlaceholder
              }
              className="h-12 rounded-2xl font-bold bg-slate-50 dark:bg-slate-900 border-none px-4 text-sm focus-visible:ring-blue-600 transition-all"
              required
            />
          </div>

          {/* KATEGORI PAKET (opsional) */}
          {itemType === "main" ? (
            <div className="space-y-1.5">
              <Label className="px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Kategori (opsional)
              </Label>
              <CategoryChipPicker
                key={editingItem?.id ?? "new"}
                value={group}
                onChange={setGroup}
                options={groupOptions}
                placeholder="MISAL: COUPLE / PAGI"
              />
              <p className="px-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Kalau ada dua kategori atau lebih, paket di halaman booking tampil per kategori.
              </p>
            </div>
          ) : null}

          {/* ISI PAKET (opsional) */}
          {itemType === "main" ? (
            <div className="space-y-1.5">
              <Label htmlFor="package-points" className="px-1 text-xs font-semibold text-slate-600 dark:text-slate-300">
                Isi paket (opsional)
              </Label>
              <Textarea
                id="package-points"
                value={points}
                onChange={(e) => setPoints(e.target.value)}
                rows={4}
                placeholder={"1 background\n5 foto diedit\n3 cetak 20x25"}
                className="rounded-xl text-sm leading-relaxed"
              />
              <p className="px-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
                Tulis satu isi per baris. Tampil di halaman depan bergaya &quot;Paket dulu&quot;.
              </p>
            </div>
          ) : null}

          {/* HARGA */}
          <div className="space-y-1.5">
            <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 italic">
              HARGA (RP)
            </Label>
            <Input
              value={displayPrice}
              onChange={(e) => handlePriceChange(e.target.value)}
              placeholder="0"
              className="h-11 rounded-xl font-black bg-slate-50 dark:bg-slate-900 border-none shadow-inner text-base"
              required
            />
          </div>

          {/* CATATAN ADD-ON (parity dgn mobile): add-on selalu flat per item */}
          {itemType !== "main" ? (
            <p className="px-1 text-[11px] font-medium leading-relaxed text-slate-500 dark:text-slate-400">
              Add-on dihitung per pcs (per item). Customer memilih jumlahnya saat
              booking.
            </p>
          ) : null}

          {/* POLA JUAL + DURASI (main + timed) */}
          {itemType === "main" ? (
            <div className="space-y-3">
              <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 italic">
                POLA JUAL
              </Label>
              <div className="grid grid-cols-3 gap-2">
                {PRICE_UNIT_CARDS.map(([value, label, desc]) => {
                  const active = priceUnit === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      onClick={() => selectPriceUnit(value)}
                      className={cn(
                        "rounded-xl border-2 px-3 py-2.5 text-left transition-all",
                        active
                          ? "border-blue-600 bg-blue-50 dark:bg-blue-900/20"
                          : "border-slate-100 bg-slate-50 hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900",
                      )}
                    >
                      <div
                        className={cn(
                          "text-xs font-black uppercase leading-none",
                          active ? "text-blue-700 dark:text-blue-300" : "text-slate-700 dark:text-slate-200",
                        )}
                      >
                        {label}
                      </div>
                      <div className="mt-1 text-[9px] font-semibold leading-tight text-slate-400">
                        {desc}
                      </div>
                    </button>
                  );
                })}
              </div>

              {priceUnit === "session" ? (
                <div className="space-y-2 animate-in slide-in-from-top-2">
                  <Label className="text-[9px] font-black uppercase tracking-widest text-slate-400 px-1 italic">
                    DURASI 1 SESI
                  </Label>
                  <div className="flex flex-wrap gap-2">
                    {SESSION_DURATION_PRESETS.map((preset) => {
                      const active = !customDuration && unitDuration === preset.minutes;
                      return (
                        <button
                          key={preset.minutes}
                          type="button"
                          onClick={() => {
                            setCustomDuration(false);
                            setUnitDuration(preset.minutes);
                          }}
                          className={cn(
                            "rounded-xl border-2 px-3.5 py-2 text-xs font-bold transition-all",
                            active
                              ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300"
                              : "border-slate-100 bg-slate-50 text-slate-600 hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
                          )}
                        >
                          {preset.label}
                        </button>
                      );
                    })}
                    <button
                      type="button"
                      onClick={() => setCustomDuration(true)}
                      className={cn(
                        "rounded-xl border-2 px-3.5 py-2 text-xs font-bold transition-all",
                        customDuration
                          ? "border-blue-600 bg-blue-50 text-blue-700 dark:bg-blue-900/20 dark:text-blue-300"
                          : "border-slate-100 bg-slate-50 text-slate-600 hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300",
                      )}
                    >
                      Durasi lain
                    </button>
                  </div>
                  {customDuration ? (
                    <div className="flex items-center gap-2">
                      <Input
                        type="number"
                        value={unitDuration || ""}
                        onChange={(e) => setUnitDuration(Number(e.target.value) || 0)}
                        placeholder="90"
                        className="h-10 w-28 rounded-xl font-bold bg-slate-50 dark:bg-slate-900 border-none text-sm"
                      />
                      <span className="text-xs font-medium text-slate-500">
                        menit
                        {unitDuration ? ` · ${humanizeDuration(unitDuration)}` : ""}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2.5 text-[11px] font-medium text-slate-500 dark:border-white/10 dark:bg-white/5">
                  <span className="font-bold text-slate-700 dark:text-slate-200">
                    1 {unitWord(priceUnit)} per unit.
                  </span>{" "}
                  Customer memilih jumlahnya saat booking.
                </div>
              )}
            </div>
          ) : null}

          {/* PENGUNCIAN JAM (opsional, main + timed) */}
          {itemType === "main" ? (
            <div className="space-y-3 rounded-2xl border-2 border-dashed border-slate-100 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={lockEnabled}
                  onChange={(e) => setLockEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-md border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="min-w-0">
                  <span className="block text-[10px] font-black uppercase italic leading-none tracking-widest text-slate-700 dark:text-slate-200">
                    Batasi jam paket ini
                  </span>
                  <span className="mt-1.5 block text-[10px] font-medium leading-tight text-slate-400">
                    Default paket tersedia semua jam. Aktifkan agar paket ini hanya
                    bisa dipesan pada rentang jam tertentu.
                  </span>
                </span>
              </label>

              {lockEnabled ? (
                <div className="grid grid-cols-2 gap-2.5 animate-in slide-in-from-top-2">
                  <div className="space-y-1.5">
                    <Label className="px-1 text-[9px] font-black uppercase italic tracking-widest text-slate-400">
                      Dari jam
                    </Label>
                    <TimePickerField
                      value={lockFrom}
                      onChange={(v) => setLockFrom(v)}
                      className="h-11 rounded-xl border-none bg-white font-bold dark:bg-slate-900"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="px-1 text-[9px] font-black uppercase italic tracking-widest text-slate-400">
                      Sampai jam
                    </Label>
                    <TimePickerField
                      value={lockTo}
                      onChange={(v) => setLockTo(v)}
                      className="h-11 rounded-xl border-none bg-white font-bold dark:bg-slate-900"
                    />
                    <span className="px-1 text-[9px] font-medium leading-tight text-slate-400">
                      Pilih 00:00 untuk “sampai tutup / tengah malam”.
                    </span>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}

          {/* PENGUNCIAN HARI (opsional, main + timed) */}
          {itemType === "main" ? (
            <div className="space-y-3 rounded-2xl border-2 border-dashed border-slate-100 bg-slate-50/60 p-3.5 dark:border-slate-800 dark:bg-slate-900/40">
              <label className="flex cursor-pointer items-start gap-3">
                <input
                  type="checkbox"
                  checked={dayLockEnabled}
                  onChange={(e) => setDayLockEnabled(e.target.checked)}
                  className="mt-0.5 h-4 w-4 rounded-md border-slate-300 text-blue-600 focus:ring-blue-600"
                />
                <span className="min-w-0">
                  <span className="block text-[10px] font-black uppercase italic leading-none tracking-widest text-slate-700 dark:text-slate-200">
                    Batasi hari paket ini
                  </span>
                  <span className="mt-1.5 block text-[10px] font-medium leading-tight text-slate-400">
                    Default paket tersedia semua hari. Aktifkan untuk membedakan
                    harga weekday vs weekend, mis. paket ini khusus Sabtu–Minggu.
                  </span>
                </span>
              </label>

              {dayLockEnabled ? (
                <div className="flex flex-wrap gap-1.5 animate-in slide-in-from-top-2">
                  {WEEKDAY_OPTIONS.map((day) => {
                    const active = lockDays.includes(day.value);
                    return (
                      <button
                        key={day.value}
                        type="button"
                        onClick={() =>
                          setLockDays((prev) =>
                            active
                              ? prev.filter((d) => d !== day.value)
                              : [...prev, day.value],
                          )
                        }
                        className={
                          "h-10 min-w-[44px] rounded-xl px-2 text-[11px] font-black uppercase italic tracking-wider transition-colors " +
                          (active
                            ? "bg-blue-600 text-white"
                            : "bg-white text-slate-500 hover:bg-slate-100 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800")
                        }
                      >
                        {day.label}
                      </button>
                    );
                  })}
                </div>
              ) : null}
            </div>
          ) : null}

          {/* DEFAULT CHECKBOX */}
          {itemType === "main" && (
            <div className="flex items-center space-x-3 p-3.5 rounded-2xl border-2 border-dashed bg-blue-50/50 dark:bg-blue-900/10 border-blue-100 dark:border-blue-900 transition-all">
              <input
                type="checkbox"
                id="def"
                checked={isDefault}
                onChange={(e) => setIsDefault(e.target.checked)}
                className="h-4 w-4 rounded-md border-slate-300 text-blue-600 focus:ring-blue-600 cursor-pointer"
              />
              <Label
                htmlFor="def"
                className="text-[10px] font-black uppercase italic text-slate-700 dark:text-slate-200 cursor-pointer leading-none"
              >
                Jadikan Paket Default
              </Label>
            </div>
          )}

          {twins.length > 0 ? (
            <TwinOptions
              twins={twins}
              editingItem={editingItem}
              content={copyContent}
              onContent={setCopyContent}
              price={copyPrice}
              onPrice={setCopyPrice}
            />
          ) : null}

          <Button
            type="submit"
            disabled={loading}
            className="w-full h-13 rounded-2xl bg-slate-900 dark:bg-blue-600 hover:bg-black dark:hover:bg-blue-700 font-semibold text-sm shadow-lg text-white transition-all active:scale-95"
          >
            {loading ? (
              <Loader2 className="animate-spin h-5 w-5" />
            ) : editingItem ? (
              "Simpan"
            ) : (
              "Tambah"
            )}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function TwinOptions({
  twins,
  editingItem,
  content,
  onContent,
  price,
  onPrice,
}: {
  twins: PackageTwin[];
  editingItem: ResourceItemConfig | null;
  content: boolean;
  onContent: (v: boolean) => void;
  price: boolean;
  onPrice: (v: boolean) => void;
}) {
  const rupiah = (value: number) => `Rp ${new Intl.NumberFormat("id-ID").format(value)}`;
  const differs = editingItem ? twins.some((t) => !samePoints(t.item, editingItem)) : false;
  const options = [
    {
      label: "Terapkan nama, kategori, dan isi paket ke sana",
      hint: differs ? "Isi paket di sana sekarang berbeda, akan ditimpa kalau dicentang." : "",
      checked: content,
      onChange: onContent,
    },
    {
      label: "Samakan harga dan durasinya juga",
      hint: `Sekarang ${twins.map((t) => (twins.length > 1 ? `${t.roomName} ${rupiah(t.item.price)}` : rupiah(t.item.price))).join(", ")}`,
      checked: price,
      onChange: onPrice,
    },
  ];
  return (
    <div className="space-y-3 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/5">
      <p className="text-sm font-semibold text-slate-900 dark:text-white">
        Paket ini juga ada di {joinNames(twins.map((t) => t.roomName))}
      </p>
      {options.map((o) => (
        <label key={o.label} className="flex cursor-pointer items-start gap-3">
          <input
            type="checkbox"
            checked={o.checked}
            onChange={(e) => o.onChange(e.target.checked)}
            className="mt-0.5 h-4 w-4 shrink-0 rounded-md border-slate-300 text-blue-600 focus:ring-blue-600"
          />
          <span className="min-w-0 text-sm leading-snug text-slate-700 dark:text-slate-200">
            {o.label}
            {o.hint ? <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{o.hint}</span> : null}
          </span>
        </label>
      ))}
    </div>
  );
}

// Komponen Loader simpel untuk button
function Loader2({ className }: { className?: string }) {
  return (
    <svg
      className={cn("animate-spin", className)}
      xmlns="http://www.w3.org/2000/svg"
      fill="none"
      viewBox="0 0 24 24"
    >
      <circle
        className="opacity-25"
        cx="12"
        cy="12"
        r="10"
        stroke="currentColor"
        strokeWidth="4"
      ></circle>
      <path
        className="opacity-75"
        fill="currentColor"
        d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4zm2 5.291A7.962 7.962 0 014 12H0c0 3.042 1.135 5.824 3 7.938l3-2.647z"
      ></path>
    </svg>
  );
}

// --- Salin dari add-on lain (parity dgn mobile) ---
type CatalogAddon = { name: string; price: number; resourceName: string };

function AddonCopyPicker({
  editing,
  currentResourceId,
  onPick,
}: {
  editing: boolean;
  currentResourceId: string;
  onPick: (name: string, price: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [items, setItems] = useState<CatalogAddon[]>([]);

  // Hanya untuk add-on BARU (bukan saat edit), sama seperti mobile.
  if (editing) return null;

  async function toggle() {
    const next = !open;
    setOpen(next);
    if (next && !loaded) {
      setLoading(true);
      try {
        const res = await api.get("/admin/resources/addons-catalog");
        // Endpoint mengembalikan { items: [...] }.
        const rows = (res.data?.items ??
          res.data?.data ??
          res.data ??
          []) as Array<{
          resource_id: string;
          resource_name: string;
          addons?: Array<{ name: string; price: number }>;
        }>;
        const flat: CatalogAddon[] = [];
        const seen = new Set<string>();
        for (const r of Array.isArray(rows) ? rows : []) {
          if (r.resource_id === currentResourceId) continue;
          for (const a of r.addons ?? []) {
            // Dedupe nama+harga yang sama (add-on identik lintas room).
            const key = `${a.name}|${a.price}`;
            if (seen.has(key)) continue;
            seen.add(key);
            flat.push({ name: a.name, price: a.price, resourceName: r.resource_name });
          }
        }
        setItems(flat);
      } catch {
        setItems([]);
      } finally {
        setLoading(false);
        setLoaded(true);
      }
    }
  }

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/40">
      <button
        type="button"
        onClick={toggle}
        className="flex w-full items-center justify-between px-3.5 py-2.5 text-left"
      >
        <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
          Salin dari add-on lain
        </span>
        <span className="text-[10px] font-medium text-slate-400">
          {open ? "Tutup" : "Buka"}
        </span>
      </button>
      {open ? (
        <div className="max-h-44 overflow-y-auto border-t border-slate-200 px-2 py-2 dark:border-slate-800">
          {loading ? (
            <p className="px-2 py-3 text-xs text-slate-400">Memuat…</p>
          ) : items.length === 0 ? (
            <p className="px-2 py-3 text-xs text-slate-400">
              Belum ada add-on di resource lain untuk disalin.
            </p>
          ) : (
            items.map((a, i) => (
              <button
                key={`${a.name}-${i}`}
                type="button"
                onClick={() => {
                  onPick(a.name, a.price);
                  setOpen(false);
                }}
                className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <span className="min-w-0">
                  <span className="block truncate text-xs font-semibold text-slate-700 dark:text-slate-200">
                    {a.name}
                  </span>
                  <span className="block truncate text-[10px] text-slate-400">
                    {a.resourceName}
                  </span>
                </span>
                <span className="shrink-0 text-xs font-bold text-slate-600 dark:text-slate-300">
                  Rp{new Intl.NumberFormat("id-ID").format(a.price)}
                </span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}
