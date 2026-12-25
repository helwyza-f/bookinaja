"use client";

import { confirmAction } from "@/components/ui/confirm-dialog";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { format } from "date-fns";
import { id as idLocale } from "date-fns/locale";
import {
  ArrowLeft,
  CalendarCheck,
  CalendarClock,
  CalendarIcon,
  CheckCircle2,
  ChevronRight,
  Dices,
  LayoutGrid,
  Loader2,
  PauseCircle,
  SlidersHorizontal,
  Ticket,
  TicketPercent,
  Trash2,
  TrendingDown,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Calendar } from "@/components/ui/calendar";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Switch } from "@/components/ui/switch";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { TimePickerField } from "@/components/bk/time-picker-field";

type PromoItem = {
  id: string;
  code: string;
  name: string;
  description?: string;
  discount_behavior?: "locked" | "floating";
  discount_type: "percentage" | "fixed";
  discount_value: number;
  max_discount_amount?: number | null;
  min_booking_amount?: number | null;
  usage_limit_total?: number | null;
  usage_limit_per_customer?: number | null;
  starts_at?: string | null;
  ends_at?: string | null;
  valid_weekdays?: number[];
  time_start?: string | null;
  time_end?: string | null;
  resource_ids?: string[];
  is_active: boolean;
};

type ResourceItem = {
  id: string;
  name: string;
};

type PromoRedemption = {
  id: string;
  customer_name: string;
  resource_name: string;
  discount_amount: number;
  final_amount: number;
  booking_status: string;
  redeemed_at: string;
};

type PromoForm = {
  code: string;
  name: string;
  description: string;
  discount_behavior: "locked" | "floating";
  discount_type: "percentage" | "fixed";
  discount_value: string;
  max_discount_amount: string;
  min_booking_amount: string;
  usage_limit_total: string;
  usage_limit_per_customer: string;
  starts_at: string;
  ends_at: string;
  valid_weekdays: number[];
  time_start: string;
  time_end: string;
  resource_ids: string[];
  is_active: boolean;
};

const DAY_OPTIONS = [
  { value: 1, label: "Sen" },
  { value: 2, label: "Sel" },
  { value: 3, label: "Rab" },
  { value: 4, label: "Kam" },
  { value: 5, label: "Jum" },
  { value: 6, label: "Sab" },
  { value: 7, label: "Min" },
];

const EMPTY_FORM: PromoForm = {
  code: "",
  name: "",
  description: "",
  discount_behavior: "locked",
  discount_type: "percentage",
  discount_value: "",
  max_discount_amount: "",
  min_booking_amount: "",
  usage_limit_total: "",
  usage_limit_per_customer: "",
  starts_at: "",
  ends_at: "",
  valid_weekdays: [],
  time_start: "",
  time_end: "",
  resource_ids: [],
  is_active: true,
};

const formatIDR = (value?: number | null) =>
  `Rp ${new Intl.NumberFormat("id-ID").format(Number(value || 0))}`;

const onlyDigits = (value: string) => value.replace(/[^\d]/g, "");

const formatNumberInput = (value: string) => {
  const digits = onlyDigits(value);
  if (!digits) return "";
  return new Intl.NumberFormat("id-ID").format(Number(digits));
};

const formatRupiahInput = (value: string) => {
  const digits = onlyDigits(value);
  if (!digits) return "";
  return `Rp ${new Intl.NumberFormat("id-ID").format(Number(digits))}`;
};

function toLocalDate(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset() * 60000;
  return new Date(date.getTime() - offset).toISOString().slice(0, 10);
}

function toPayloadStartDate(value: string) {
  if (!value.trim()) return null;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function toPayloadEndDate(value: string) {
  if (!value.trim()) return null;
  const date = new Date(`${value}T23:59:59`);
  if (Number.isNaN(date.getTime())) return null;
  return date.toISOString();
}

function toPickerDate(value: string) {
  if (!value.trim()) return undefined;
  const date = new Date(`${value}T00:00:00`);
  if (Number.isNaN(date.getTime())) return undefined;
  return date;
}

function fromPickerDate(date?: Date) {
  if (!date) return "";
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function toForm(item?: PromoItem | null): PromoForm {
  if (!item) return EMPTY_FORM;
  return {
    code: item.code || "",
    name: item.name || "",
    description: item.description || "",
    discount_behavior: item.discount_behavior || "locked",
    discount_type: item.discount_type || "percentage",
    discount_value: String(item.discount_value || ""),
    max_discount_amount: item.max_discount_amount ? String(item.max_discount_amount) : "",
    min_booking_amount: item.min_booking_amount ? String(item.min_booking_amount) : "",
    usage_limit_total: item.usage_limit_total ? String(item.usage_limit_total) : "",
    usage_limit_per_customer: item.usage_limit_per_customer
      ? String(item.usage_limit_per_customer)
      : "",
    starts_at: toLocalDate(item.starts_at),
    ends_at: toLocalDate(item.ends_at),
    valid_weekdays: item.valid_weekdays || [],
    time_start: item.time_start || "",
    time_end: item.time_end || "",
    resource_ids: item.resource_ids || [],
    is_active: item.is_active,
  };
}

export function PromoFormScreen({
  promoId,
}: {
  promoId?: string;
}) {
  const router = useRouter();
  const { appMode } = useAdminSession();
  // pos_only: tak ada booking/resource → sembunyikan opsi khusus booking.
  const bookingEnabled = appMode !== "pos_only";
  const [deleting, setDeleting] = useState(false);
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [form, setForm] = useState<PromoForm>(EMPTY_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [redemptions, setRedemptions] = useState<PromoRedemption[]>([]);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const requests = [bookingEnabled ? api.get("/admin/resources/summary") : Promise.resolve({ data: { items: [] } })];
        if (promoId) {
          requests.push(api.get(`/admin/settings/promos/${promoId}`));
          requests.push(api.get(`/admin/settings/promos/${promoId}/redemptions`));
        }
        const responses = await Promise.all(requests);
        const resourceRes = responses[0];
        const resourceItems = Array.isArray(resourceRes.data?.items) ? resourceRes.data.items : [];
        setResources(resourceItems);

        if (promoId) {
          const detailRes = responses[1] as { data: PromoItem };
          const redemptionRes = responses[2] as { data?: { items?: PromoRedemption[] } };
          setForm(toForm(detailRes.data));
          setRedemptions(redemptionRes.data?.items || []);
        }
      } catch {
        toast.error("Gagal memuat form promo");
        router.push("/admin/settings/promo");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [promoId, router]);


  const requiredReady =
    form.code.trim() !== "" &&
    form.name.trim() !== "" &&
    form.discount_value.trim() !== "";

  // Hanya promo yang belum pernah dipakai boleh dihapus (salah input); yang
  // sudah dipakai cukup dinonaktifkan agar histori tetap utuh.
  const removePromo = async () => {
    if (!promoId) return;
    if (!(await confirmAction({ title: `Hapus promo ${form.code.toUpperCase()}?`, description: "Promo ini belum pernah dipakai, jadi aman dihapus.", confirmLabel: "Hapus", destructive: true }))) return;
    setDeleting(true);
    try {
      await api.delete(`/admin/settings/promos/${promoId}`);
      toast.success("Promo dihapus");
      router.push("/admin/settings/promo");
    } catch (err: unknown) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal menghapus promo");
    } finally {
      setDeleting(false);
    }
  };

  const submit = async () => {
    if (!requiredReady) {
      toast.error("Lengkapi semua field wajib dulu.");
      return;
    }

    setSaving(true);
    try {
      const payload = {
        code: form.code.trim().toUpperCase(),
        name: form.name.trim(),
        description: form.description.trim(),
        discount_behavior: form.discount_behavior,
        discount_type: form.discount_type,
        discount_value: Number(form.discount_value || 0),
        max_discount_amount: form.max_discount_amount ? Number(form.max_discount_amount) : null,
        min_booking_amount: form.min_booking_amount ? Number(form.min_booking_amount) : null,
        usage_limit_total: form.usage_limit_total ? Number(form.usage_limit_total) : null,
        usage_limit_per_customer: form.usage_limit_per_customer
          ? Number(form.usage_limit_per_customer)
          : null,
        starts_at: toPayloadStartDate(form.starts_at),
        ends_at: toPayloadEndDate(form.ends_at),
        valid_weekdays: form.valid_weekdays,
        time_start: form.time_start || null,
        time_end: form.time_end || null,
        resource_ids: form.resource_ids,
        is_active: form.is_active,
      };

      if (promoId) {
        await api.put(`/admin/settings/promos/${promoId}`, payload);
      } else {
        await api.post("/admin/settings/promos", payload);
      }

      toast.success(promoId ? "Promo diperbarui." : "Promo dibuat.");
      router.push("/admin/settings/promo");
    } catch (error: unknown) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Gagal menyimpan promo");
    } finally {
      setSaving(false);
    }
  };

  // Editor aturan (dialog) - mirror bottom sheet mobile: ubah draf langsung
  // pada form, "Batal" mengembalikan snapshot saat dibuka.
  const [editing, setEditing] = useState<null | "max" | "period" | "daytime" | "resource" | "quota">(null);
  const [snapshot, setSnapshot] = useState<PromoForm | null>(null);
  const openEditor = (k: NonNullable<typeof editing>) => {
    setSnapshot(form);
    setEditing(k);
  };
  const cancelEditor = () => {
    if (snapshot) setForm(snapshot);
    setEditing(null);
  };
  const set = <K extends keyof PromoForm>(k: K, v: PromoForm[K]) => setForm((f) => ({ ...f, [k]: v }));

  const generateCode = () => {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    set("code", Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join(""));
  };

  const valueNum = Number(form.discount_value || 0);
  const discountLabel =
    valueNum > 0 ? (form.discount_type === "percentage" ? `${valueNum}%` : formatIDR(valueNum)) : "-";
  const fmtDate = (v: string) => (v ? format(new Date(`${v}T00:00:00`), "d MMM yyyy", { locale: idLocale }) : "…");
  const periodSummary =
    !form.starts_at && !form.ends_at ? "Tanpa batas" : `${fmtDate(form.starts_at)} – ${fmtDate(form.ends_at)}`;
  const dayTimeSummary = [
    form.valid_weekdays.length
      ? [...form.valid_weekdays].sort().map((d) => DAY_OPTIONS[d - 1]?.label).join(", ")
      : "Setiap hari",
    form.time_start && form.time_end ? `${form.time_start}–${form.time_end}` : "",
  ]
    .filter(Boolean)
    .join(" · ");
  const quotaSummary =
    [
      form.min_booking_amount ? `Min ${formatIDR(Number(form.min_booking_amount))}` : "",
      form.usage_limit_total ? `Kuota ${form.usage_limit_total}` : "",
      form.usage_limit_per_customer ? `${form.usage_limit_per_customer}/customer` : "",
    ]
      .filter(Boolean)
      .join(" · ") || "Tanpa batas";

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-4 p-4 sm:p-6">
        <div className="h-32 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-4 p-4 pb-0 sm:p-6 sm:pb-0">
      <div className="flex items-center gap-2">
        <Button variant="ghost" size="icon" onClick={() => router.push("/admin/settings/promo")} aria-label="Kembali">
          <ArrowLeft className="h-5 w-5" />
        </Button>
        <h1 className="text-lg font-bold text-slate-950 dark:text-white">{promoId ? "Edit Promo" : "Promo Baru"}</h1>
      </div>

      {/* Preview voucher (tiket) - mirror _voucherPreview mobile */}
      <div className="flex overflow-hidden rounded-[18px] bg-gradient-to-br from-[#2F6BFF] to-[#5B8BFF] text-white shadow-[0_8px_18px_rgba(47,107,255,0.25)]">
        <div className="min-w-0 flex-1 p-[18px]">
          <div className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-white/70">
            <TicketPercent className="h-3.5 w-3.5" />
            <span className="truncate">{form.name.trim() || "Nama promo"}</span>
          </div>
          <div className="mt-2.5 text-[26px] font-black leading-tight">Diskon {discountLabel}</div>
          <div className="mt-1 text-xs text-white/70">
            {!form.starts_at && !form.ends_at ? "Berlaku tanpa batas waktu" : `Berlaku ${periodSummary}`}
          </div>
        </div>
        <div className="my-2 border-r border-dashed border-white/40" />
        <div className="flex items-center px-3.5">
          <span className="text-sm font-black tracking-[0.2em] [writing-mode:vertical-rl] rotate-180">
            {form.code.trim().toUpperCase() || "KODEKAMU"}
          </span>
        </div>
      </div>

      {/* Kartu diskon */}
      <FormCard>
        <div className="flex rounded-xl bg-slate-100 p-[3px] dark:bg-white/5">
          {(["percentage", "fixed"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setForm((f) => ({ ...f, discount_type: t, max_discount_amount: t === "fixed" ? "" : f.max_discount_amount }))}
              className={cn(
                "flex-1 rounded-[10px] py-2 text-sm font-bold transition",
                form.discount_type === t ? "bg-white text-slate-950 shadow-sm dark:bg-white/15 dark:text-white" : "text-slate-400",
              )}
            >
              {t === "percentage" ? "Persen (%)" : "Nominal (Rp)"}
            </button>
          ))}
        </div>
        <div className="mt-3.5 flex items-center gap-3">
          <span className="text-[22px] font-extrabold text-slate-400">{form.discount_type === "percentage" ? "%" : "Rp"}</span>
          <input
            inputMode="numeric"
            value={form.discount_type === "fixed" ? formatNumberInput(form.discount_value) : form.discount_value}
            onChange={(e) => set("discount_value", onlyDigits(e.target.value))}
            placeholder="0"
            className="min-w-0 flex-1 bg-transparent text-[30px] font-black text-slate-950 outline-none placeholder:text-slate-200 dark:text-white dark:placeholder:text-white/10"
          />
        </div>
        {form.discount_type === "percentage" ? (
          <>
            <Divider />
            <RuleRow
              icon={TrendingDown}
              label="Maksimal potongan"
              value={form.max_discount_amount ? formatIDR(Number(form.max_discount_amount)) : "Tanpa batas"}
              onClick={() => openEditor("max")}
            />
          </>
        ) : null}
        {bookingEnabled ? (
          <>
            <Divider />
            <button
              type="button"
              onClick={() => set("discount_behavior", form.discount_behavior === "floating" ? "locked" : "floating")}
              className="flex w-full items-center gap-3 text-left"
            >
              <SlidersHorizontal className="h-[18px] w-[18px] text-slate-400" />
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-bold text-slate-950 dark:text-white">Perilaku diskon</span>
                <span className="block text-xs text-slate-500">
                  {form.discount_behavior === "floating"
                    ? "Floating: ikut naik bila total bertambah"
                    : "Locked: dihitung di booking awal"}
                </span>
              </span>
              <span className="rounded-lg bg-slate-100 px-2.5 py-1 text-xs font-bold text-slate-600 dark:bg-white/10 dark:text-slate-300">
                {form.discount_behavior === "floating" ? "Floating" : "Locked"}
              </span>
            </button>
          </>
        ) : null}
      </FormCard>

      {/* Kartu identitas */}
      <FormCard>
        <div className="flex items-end gap-2">
          <PlainField label="Kode promo" className="flex-1">
            <input
              value={form.code}
              onChange={(e) => set("code", e.target.value.toUpperCase())}
              placeholder="WEEKDAY10"
              className="w-full bg-transparent text-[15px] font-semibold uppercase text-slate-950 outline-none placeholder:text-slate-300 dark:text-white"
            />
          </PlainField>
          <button
            type="button"
            onClick={generateCode}
            title="Buat kode acak"
            className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 text-blue-600 hover:bg-blue-100 dark:bg-blue-500/10 dark:text-blue-300"
          >
            <Dices className="h-5 w-5" />
          </button>
        </div>
        <Divider />
        <PlainField label="Nama promo">
          <input
            value={form.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Promo weekday siang"
            className="w-full bg-transparent text-[15px] font-semibold text-slate-950 outline-none placeholder:text-slate-300 dark:text-white"
          />
        </PlainField>
        <Divider />
        <PlainField label="Deskripsi (opsional)">
          <textarea
            rows={2}
            value={form.description}
            onChange={(e) => set("description", e.target.value)}
            placeholder="Catatan singkat untuk tim"
            className="w-full resize-none bg-transparent text-[15px] text-slate-950 outline-none placeholder:text-slate-300 dark:text-white"
          />
        </PlainField>
      </FormCard>

      {/* Kartu aktif */}
      <FormCard className="flex items-center gap-3">
        <span
          className={cn(
            "flex h-10 w-10 items-center justify-center rounded-xl",
            form.is_active ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10" : "bg-slate-100 text-slate-400 dark:bg-white/5",
          )}
        >
          {form.is_active ? <CheckCircle2 className="h-5 w-5" /> : <PauseCircle className="h-5 w-5" />}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-bold text-slate-950 dark:text-white">{form.is_active ? "Promo aktif" : "Nonaktif"}</span>
          <span className="block text-xs text-slate-500">
            {form.is_active ? "Bisa langsung dipakai customer" : "Disimpan tapi belum bisa dipakai"}
          </span>
        </span>
        <Switch checked={form.is_active} onCheckedChange={(v) => set("is_active", v)} />
      </FormCard>

      {/* Aturan */}
      <div className="px-1 pt-1">
        <div className="text-sm font-bold text-slate-950 dark:text-white">Aturan</div>
        <div className="text-xs text-slate-500">Semua opsional, ketuk untuk atur</div>
      </div>
      <FormCard className="space-y-0 px-2 py-1">
        <RuleRow icon={CalendarClock} label="Periode berlaku" value={periodSummary} onClick={() => openEditor("period")} padded />
        <Divider tight />
        <RuleRow icon={CalendarCheck} label="Hari & jam" value={dayTimeSummary} onClick={() => openEditor("daytime")} padded />
        {bookingEnabled ? (
          <>
            <Divider tight />
            <RuleRow
              icon={LayoutGrid}
              label="Resource berlaku"
              value={form.resource_ids.length ? `${form.resource_ids.length} resource dipilih` : "Semua resource"}
              onClick={resources.length ? () => openEditor("resource") : undefined}
              padded
            />
          </>
        ) : null}
        <Divider tight />
        <RuleRow icon={Ticket} label="Batas & kuota" value={quotaSummary} onClick={() => openEditor("quota")} padded />
      </FormCard>

      {promoId ? (
        <>
          <FormCard>
            <div className="mb-2.5 text-sm font-extrabold text-slate-950 dark:text-white">Pemakaian promo</div>
            {redemptions.length === 0 ? (
              <p className="text-sm text-slate-500">
                {bookingEnabled ? "Belum ada booking yang memakai promo ini." : "Belum ada transaksi yang memakai promo ini."}
              </p>
            ) : (
              <div className="space-y-2">
                {redemptions.map((r) => (
                  <div key={r.id} className="flex items-center gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-bold text-slate-950 dark:text-white">{r.customer_name}</div>
                      <div className="text-xs text-slate-500">
                        {bookingEnabled
                          ? `${r.resource_name} · ${r.booking_status}`
                          : r.resource_name === "-"
                            ? "Transaksi kasir"
                            : r.resource_name}
                      </div>
                    </div>
                    <span className="text-sm font-bold text-emerald-600">-{formatIDR(r.discount_amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </FormCard>
          {redemptions.length > 0 ? (
            <p className="px-1 text-xs text-slate-500">
              Promo ini sudah pernah dipakai, jadi tidak bisa dihapus, nonaktifkan saja.
            </p>
          ) : (
            <Button
              variant="outline"
              onClick={() => void removePromo()}
              disabled={deleting || saving}
              className="h-12 w-full gap-2 rounded-xl border-red-500 font-bold text-red-600 hover:bg-red-50 hover:text-red-600"
            >
              {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Hapus promo
            </Button>
          )}
        </>
      ) : null}

      {/* Tombol simpan menempel bawah - mirror bottomNavigationBar mobile */}
      <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 p-4 backdrop-blur dark:border-white/10 dark:bg-[#0b0b0b]/95 sm:-mx-6">
        <div>
          <Button
            onClick={() => void submit()}
            disabled={saving}
            className={cn("h-12 w-full rounded-xl text-[15px] font-bold", !requiredReady && "bg-slate-400 hover:bg-slate-400")}
          >
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : promoId ? "Simpan perubahan" : "Buat promo"}
          </Button>
        </div>
      </div>

      {/* Editor aturan */}
      <Dialog open={editing !== null} onOpenChange={(o) => !o && cancelEditor()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {editing === "max"
                ? "Maksimal potongan"
                : editing === "period"
                  ? "Periode berlaku"
                  : editing === "daytime"
                    ? "Hari & jam berlaku"
                    : editing === "resource"
                      ? "Resource berlaku"
                      : "Batas & kuota"}
            </DialogTitle>
          </DialogHeader>

          {editing === "max" ? (
            <div className="space-y-2">
              <Input
                inputMode="numeric"
                autoFocus
                value={formatRupiahInput(form.max_discount_amount)}
                onChange={(e) => set("max_discount_amount", onlyDigits(e.target.value))}
                placeholder="Rp 0"
              />
              <p className="text-xs text-slate-500">Batasi nominal diskon persen. Kosongkan bila tanpa batas.</p>
            </div>
          ) : null}

          {editing === "period" ? (
            <div className="space-y-2.5">
              <div className="flex items-center gap-3">
                <span className="w-[72px] text-sm font-semibold text-slate-500">Mulai</span>
                <div className="flex-1">
                  <DatePickerField value={form.starts_at} placeholder="Pilih tanggal" onChange={(v) => set("starts_at", v)} />
                </div>
              </div>
              <div className="flex items-center gap-3">
                <span className="w-[72px] text-sm font-semibold text-slate-500">Berakhir</span>
                <div className="flex-1">
                  <DatePickerField value={form.ends_at} placeholder="Pilih tanggal" onChange={(v) => set("ends_at", v)} />
                </div>
              </div>
              <p className="text-xs text-slate-500">Kosongkan salah satu untuk tanpa batas di sisi itu.</p>
            </div>
          ) : null}

          {editing === "daytime" ? (
            <div className="space-y-2">
              <div className="text-xs font-bold text-slate-500">Hari</div>
              <div className="flex flex-wrap gap-2">
                {DAY_OPTIONS.map((d) => {
                  const on = form.valid_weekdays.includes(d.value);
                  return (
                    <button
                      key={d.value}
                      type="button"
                      onClick={() =>
                        set("valid_weekdays", on ? form.valid_weekdays.filter((x) => x !== d.value) : [...form.valid_weekdays, d.value])
                      }
                      className={cn(
                        "rounded-full border px-3.5 py-1.5 text-sm font-semibold",
                        on ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                      )}
                    >
                      {d.label}
                    </button>
                  );
                })}
              </div>
              <p className="text-xs text-slate-500">
                {form.valid_weekdays.length ? `${form.valid_weekdays.length} hari dipilih` : "Kosong = berlaku setiap hari."}
              </p>
              <div className="pt-2 text-xs font-bold text-slate-500">Jam</div>
              <div className="flex gap-2.5">
                <div className="flex-1">
                  <TimePickerField value={form.time_start} onChange={(v) => set("time_start", v)} placeholder="Mulai" />
                </div>
                <div className="flex-1">
                  <TimePickerField value={form.time_end} onChange={(v) => set("time_end", v)} placeholder="Selesai" />
                </div>
              </div>
              <p className="text-xs text-slate-500">Isi dua-duanya bila promo hanya di jam tertentu.</p>
            </div>
          ) : null}

          {editing === "resource" ? (
            <div className="max-h-[50vh] space-y-1 overflow-y-auto">
              {resources.map((r) => {
                const on = form.resource_ids.includes(r.id);
                return (
                  <label key={r.id} className="flex cursor-pointer items-center gap-3 rounded-lg px-2 py-2 hover:bg-slate-50 dark:hover:bg-white/5">
                    <input
                      type="checkbox"
                      checked={on}
                      onChange={() =>
                        set("resource_ids", on ? form.resource_ids.filter((x) => x !== r.id) : [...form.resource_ids, r.id])
                      }
                      className="h-4 w-4 accent-blue-600"
                    />
                    <span className="text-sm font-semibold text-slate-900 dark:text-white">{r.name}</span>
                  </label>
                );
              })}
              <p className="px-2 pt-1 text-xs text-slate-500">Kosong = berlaku di semua resource.</p>
            </div>
          ) : null}

          {editing === "quota" ? (
            <div className="space-y-3">
              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-500">{bookingEnabled ? "Minimal transaksi" : "Minimal belanja"}</Label>
                <Input
                  inputMode="numeric"
                  value={formatRupiahInput(form.min_booking_amount)}
                  onChange={(e) => set("min_booking_amount", onlyDigits(e.target.value))}
                  placeholder="Tanpa minimal"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-500">Kuota total</Label>
                <Input
                  inputMode="numeric"
                  value={formatNumberInput(form.usage_limit_total)}
                  onChange={(e) => set("usage_limit_total", onlyDigits(e.target.value))}
                  placeholder="Tanpa batas"
                />
              </div>
              <div className="space-y-1">
                <Label className="text-xs font-bold text-slate-500">Batas per customer</Label>
                <Input
                  inputMode="numeric"
                  value={formatNumberInput(form.usage_limit_per_customer)}
                  onChange={(e) => set("usage_limit_per_customer", onlyDigits(e.target.value))}
                  placeholder="Tanpa batas"
                />
              </div>
            </div>
          ) : null}

          <DialogFooter>
            <Button variant="outline" onClick={cancelEditor}>
              Batal
            </Button>
            <Button onClick={() => setEditing(null)}>Simpan</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function FormCard({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]", className)}>
      {children}
    </div>
  );
}

function Divider({ tight }: { tight?: boolean }) {
  return <div className={cn("h-px bg-slate-100 dark:bg-white/5", tight ? "mx-2" : "my-[11px]")} />;
}

function PlainField({ label, children, className }: { label: string; children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("space-y-1", className)}>
      <div className="text-xs font-semibold text-slate-500">{label}</div>
      {children}
    </div>
  );
}

function RuleRow({
  icon: Icon,
  label,
  value,
  onClick,
  padded,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  value: string;
  onClick?: () => void;
  padded?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={!onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-xl text-left disabled:opacity-50",
        padded && "px-2 py-3 hover:bg-slate-50 dark:hover:bg-white/[0.03]",
      )}
    >
      <Icon className="h-[18px] w-[18px] shrink-0 text-slate-400" />
      <span className="flex-1 text-sm font-bold text-slate-950 dark:text-white">{label}</span>
      <span className="max-w-[55%] truncate text-right text-sm text-slate-500">{value}</span>
      <ChevronRight className="h-4 w-4 shrink-0 text-slate-300" />
    </button>
  );
}

function DatePickerField({
  value,
  placeholder,
  onChange,
}: {
  value: string;
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const selectedDate = toPickerDate(value);

  return (
    <div className="flex gap-2">
      <Popover>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="outline"
            className="h-11 flex-1 justify-between rounded-lg border-slate-200 bg-white px-3 text-left text-sm font-medium text-slate-900 dark:border-white/10 dark:bg-white/[0.03] dark:text-white"
          >
            <span className={cn(!selectedDate && "text-slate-400 dark:text-slate-500")}>
              {selectedDate
                ? format(selectedDate, "dd MMM yyyy", { locale: idLocale })
                : placeholder}
            </span>
            <CalendarIcon className="h-4 w-4 text-[var(--bookinaja-600)]" />
          </Button>
        </PopoverTrigger>
        <PopoverContent
          className="w-[min(22rem,calc(100vw-1.5rem))] overflow-hidden rounded-2xl p-2 shadow-xl"
          align="start"
        >
          <Calendar
            className="w-full [--cell-size:2.4rem]"
            locale={idLocale}
            weekStartsOn={1}
            mode="single"
            selected={selectedDate}
            onSelect={(date) => onChange(fromPickerDate(date))}
          />
        </PopoverContent>
      </Popover>

      {value ? (
        <Button
          type="button"
          variant="outline"
          className="h-11 rounded-lg px-3"
          onClick={() => onChange("")}
        >
          Reset
        </Button>
      ) : null}
    </div>
  );
}
