"use client";

import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  CheckCircle2,
  Edit3,
  Landmark,
  Link2,
  Plus,
  QrCode,
  Save,
  Trash2,
  Wallet,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import { SingleImageUpload } from "@/components/upload/single-image-upload";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";

type PaymentMethodItem = {
  code: string;
  display_name: string;
  category: string;
  verification_type: string;
  channel?: string; // 'online' | 'offline'
  provider: string;
  instructions: string;
  is_active: boolean;
  sort_order: number;
  metadata?: {
    bank_name?: string;
    account_name?: string;
    account_number?: string;
    qr_image_url?: string;
    footer_note?: string;
  };
};


const defaults: PaymentMethodItem[] = [
  {
    code: "midtrans",
    display_name: "Pembayaran Online (QRIS, VA, E-wallet)",
    category: "gateway",
    verification_type: "auto",
    channel: "online",
    provider: "midtrans",
    instructions: "Pembayaran diverifikasi otomatis oleh gateway pembayaran.",
    is_active: true,
    sort_order: 1,
    metadata: {},
  },
  {
    code: "bank_transfer",
    display_name: "Transfer Bank",
    category: "manual",
    verification_type: "manual",
    channel: "online",
    provider: "bank_transfer",
    instructions:
      "Transfer ke rekening tenant lalu kirim bukti bayar untuk diverifikasi admin.",
    is_active: false,
    sort_order: 2,
    metadata: {},
  },
  {
    code: "qris_static",
    display_name: "QRIS Static",
    category: "manual",
    verification_type: "manual",
    channel: "online",
    provider: "qris_static",
    instructions:
      "Scan QRIS tenant lalu kirim bukti bayar untuk diverifikasi admin.",
    is_active: false,
    sort_order: 3,
    metadata: {},
  },
  {
    code: "cash",
    display_name: "Cash / Bayar di Tempat",
    category: "manual",
    verification_type: "manual",
    channel: "offline",
    provider: "cash",
    instructions: "Pembayaran diterima langsung oleh admin atau kasir tenant.",
    is_active: true,
    sort_order: 4,
    metadata: {},
  },
];

// QRIS Bookinaja adalah metode platform-managed: QR & identitas provider
// dikelola Bookinaja, aktivasi butuh rekening payout + consent T&C. Diatur di
// halaman khusus, bukan editor metode generik.
const isBookinajaManaged = (item: PaymentMethodItem): boolean =>
  item.provider === "bookinaja_qris_static" || item.code === "bookinaja_qris_static";

// Jenis metode diturunkan dari kategori/code/provider — bukan dari code tetap —
// agar tenant bisa punya lebih dari satu rekening/QRIS (code unik arbitrer).
// Selaras dengan PaymentMethod.manualKind di mobile.
type MethodKind = "gateway" | "cash" | "transfer" | "ewallet" | "qris";

const methodKind = (item: PaymentMethodItem): MethodKind => {
  const cat = item.category.toLowerCase();
  const code = item.code.toLowerCase();
  const prov = item.provider.toLowerCase();
  const vt = item.verification_type.toLowerCase();
  if (cat === "gateway" || vt === "auto" || vt === "gateway") return "gateway";
  if (code === "cash" || prov === "cash" || vt === "cash") return "cash";
  const k = `${cat} ${code} ${prov}`;
  if (k.includes("qris")) return "qris";
  if (k.includes("ewallet") || k.includes("wallet")) return "ewallet";
  return "transfer";
};

// Code unik untuk metode manual baru; prefix = jenis agar methodKind mendeteksi.
const newManualCode = (kind: "transfer" | "ewallet" | "qris") =>
  `${kind}_${Date.now().toString(36)}`;

const kindDefaults: Record<
  "transfer" | "ewallet" | "qris",
  { name: string; provider: string; instructions: string }
> = {
  transfer: {
    name: "Transfer Bank",
    provider: "bank_transfer",
    instructions: "Transfer ke rekening tenant lalu kirim bukti bayar untuk diverifikasi admin.",
  },
  ewallet: {
    name: "E-wallet",
    provider: "ewallet",
    instructions: "Transfer ke e-wallet tenant lalu kirim bukti bayar untuk diverifikasi admin.",
  },
  qris: {
    name: "QRIS",
    provider: "qris_static",
    instructions: "Scan QRIS tenant lalu kirim bukti bayar untuk diverifikasi admin.",
  },
};

const methodTone = (item: PaymentMethodItem): string => {
  switch (methodKind(item)) {
    case "gateway":
      return "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200";
    case "transfer":
    case "ewallet":
      return "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200";
    case "qris":
      return "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-200";
    default:
      return "bg-slate-100 text-slate-700 dark:bg-white/10 dark:text-slate-200";
  }
};

const methodLabel = (item: PaymentMethodItem): string =>
  methodKind(item) === "gateway" ? "Otomatis" : "Manual";

const methodSummary = (item: PaymentMethodItem) => {
  switch (methodKind(item)) {
    case "transfer":
    case "ewallet":
      return (
        [item.metadata?.bank_name, item.metadata?.account_number, item.metadata?.account_name]
          .filter(Boolean)
          .join(" / ") || "Rekening belum diatur"
      );
    case "qris":
      return item.metadata?.qr_image_url ? "QRIS siap dipakai customer" : "QRIS belum diatur";
    case "cash":
      return "Konfirmasi langsung ke kasir atau admin";
    default:
      return "Pembayaran online otomatis untuk DP dan pelunasan";
  }
};

const methodGuide = (item: PaymentMethodItem) => {
  switch (methodKind(item)) {
    case "transfer":
      return "Isi rekening tujuan dan instruksi singkat.";
    case "ewallet":
      return "Isi penyedia & nomor tujuan, lalu instruksi singkat.";
    case "qris":
      return "Upload QRIS lalu cek preview sebelum diaktifkan.";
    case "cash":
      return "Cocok untuk bayar di venue atau kasir.";
    default:
      return "Metode otomatis untuk pembayaran online.";
  }
};

const methodIcon = (item: PaymentMethodItem) => {
  switch (methodKind(item)) {
    case "qris":
      return QrCode;
    case "cash":
      return Wallet;
    case "ewallet":
      return Wallet;
    default:
      return Landmark;
  }
};

export default function PaymentMethodsSettingsPage() {
  const { user } = useAdminSession();
  const [items, setItems] = useState<PaymentMethodItem[]>(defaults);
  const [editingCode, setEditingCode] = useState<string | null>(null);
  const [draftItem, setDraftItem] = useState<PaymentMethodItem | null>(null);
  const [loading, setLoading] = useState(true);
  const [savingMethodCode, setSavingMethodCode] = useState<string | null>(null);
  const planGate = useMemo(
    () =>
      analyzeTenantFeatureAccess(user || {}, {
        anyFeatures: ["payment_method_management", "manual_payment_verification"],
      }),
    [user],
  );
  const featureLocked = planGate.state !== "available";

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        if (featureLocked) {
          setItems(defaults);
          return;
        }

        const paymentRes = await api.get("/admin/payment-methods");
        setItems(paymentRes.data?.items?.length ? paymentRes.data.items : defaults);
      } catch {
        toast.error("Gagal memuat pengaturan pembayaran");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [featureLocked]);

  const activeCount = useMemo(
    () => items.filter((item) => item.is_active).length,
    [items],
  );

  const getMethodValidationErrors = (item: PaymentMethodItem) => {
    const errors: string[] = [];
    const kind = methodKind(item);
    if (!item.display_name.trim()) errors.push("Nama tampil wajib diisi.");
    if (!item.instructions.trim()) errors.push("Instruksi pembayaran wajib diisi.");
    if (kind === "transfer") {
      if (!item.metadata?.bank_name?.trim()) errors.push("Nama bank wajib diisi.");
      if (!item.metadata?.account_name?.trim()) errors.push("Nama pemilik rekening wajib diisi.");
      if (!item.metadata?.account_number?.trim()) errors.push("Nomor rekening wajib diisi.");
    }
    if (kind === "ewallet") {
      if (!item.metadata?.bank_name?.trim()) errors.push("Penyedia e-wallet wajib diisi.");
      if (!item.metadata?.account_number?.trim()) errors.push("Nomor / ID e-wallet wajib diisi.");
    }
    if (kind === "qris" && !item.metadata?.qr_image_url?.trim()) {
      errors.push("Gambar QRIS wajib diisi.");
    }
    return errors;
  };

  // Tambah metode manual baru (rekening/e-wallet/QRIS ke-N) dan langsung buka
  // editor-nya. Belum tersimpan sampai editor di-Simpan.
  const addManualMethod = (kind: "transfer" | "ewallet" | "qris") => {
    const d = kindDefaults[kind];
    const item: PaymentMethodItem = {
      code: newManualCode(kind),
      display_name: d.name,
      category: "manual",
      verification_type: "manual",
      provider: d.provider,
      instructions: d.instructions,
      is_active: false,
      sort_order: items.length + 1,
      metadata: {},
    };
    setItems((current) => [...current, item]);
    startEditing(item);
  };

  const removeMethod = async (item: PaymentMethodItem) => {
    const nextItems = items.filter((entry) => entry.code !== item.code);
    await saveItems(nextItems, `${item.display_name} dihapus`, item.code);
  };

  const startEditing = (item: PaymentMethodItem) => {
    setEditingCode(item.code);
    setDraftItem({ ...item, metadata: { ...(item.metadata || {}) } });
  };

  const cancelEditing = () => {
    setEditingCode(null);
    setDraftItem(null);
  };

  const updateDraft = (patch: Partial<PaymentMethodItem>) => {
    setDraftItem((current) => {
      if (!current) return current;
      return {
        ...current,
        ...patch,
        metadata: {
          ...(current.metadata || {}),
          ...(patch.metadata || {}),
        },
      };
    });
  };

  const saveItems = async (
    nextItems: PaymentMethodItem[],
    successMessage: string,
    code?: string,
  ) => {
    setSavingMethodCode(code || "all");
    try {
      await api.put("/admin/payment-methods", { items: nextItems });
      setItems(nextItems);
      toast.success(successMessage);
      return true;
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan metode pembayaran");
      return false;
    } finally {
      setSavingMethodCode(null);
    }
  };

  const saveDraft = async () => {
    if (!draftItem) return;
    const errors = draftItem.is_active ? getMethodValidationErrors(draftItem) : [];
    if (errors.length > 0) {
      toast.error("Lengkapi data metode ini dulu.");
      return;
    }
    const nextItems = items.map((item) =>
      item.code === draftItem.code ? draftItem : item,
    );
    const ok = await saveItems(nextItems, "Metode pembayaran diperbarui", draftItem.code);
    if (ok) cancelEditing();
  };

  const toggleMethod = async (item: PaymentMethodItem, checked: boolean) => {
    if (checked) {
      const errors = getMethodValidationErrors({ ...item, is_active: true });
      if (errors.length > 0) {
        startEditing(item);
        toast.error(`Lengkapi ${item.display_name} sebelum diaktifkan.`);
        return;
      }
    }
    const nextItems = items.map((entry) =>
      entry.code === item.code ? { ...entry, is_active: checked } : entry,
    );
    await saveItems(
      nextItems,
      checked ? `${item.display_name} diaktifkan` : `${item.display_name} dinonaktifkan`,
      item.code,
    );
  };

  const draftErrors =
    draftItem && draftItem.is_active ? getMethodValidationErrors(draftItem) : [];

  return (
    <div className="space-y-4 pb-12">
      <PlanFeatureCallout
        input={user || {}}
        title="Metode bayar dan verifikasi manual"
        description="Atur metode yang tampil ke customer dan cara verifikasi pembayaran."
        requirement={{ anyFeatures: ["payment_method_management", "manual_payment_verification"] }}
      />
      <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0">
            <p className="text-xs font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
              Payments
            </p>
            <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
              Metode Bayar
            </h1>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
              Pilih metode/channel pembayaran dan cara verifikasinya. Kebijakan{" "}
              <span className="font-medium">kapan &amp; berapa</span> customer bayar
              diatur di{" "}
              <Link
                href="/admin/settings/payment-policy"
                className="font-medium text-[var(--bookinaja-600)] underline underline-offset-2 dark:text-[var(--bookinaja-200)]"
              >
                Kebijakan Pembayaran
              </Link>
              .
            </p>
          </div>
          <div className="grid grid-cols-1 gap-2 lg:min-w-[160px]">
            <SummaryStat label="Metode aktif" value={String(activeCount)} />
          </div>
        </div>
      </Card>

      <Card className="rounded-[1.75rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="border-b border-slate-100 px-5 py-4 dark:border-white/5">
          <p className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-400">
            Metode Bayar
          </p>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            Aktifkan yang tersedia untuk customer.
          </p>
        </div>

        <div className="grid gap-3 p-4 sm:p-5 xl:grid-cols-2">
          {items.map((item) => {
            const Icon = methodIcon(item);
            const kind = methodKind(item);
            const busy = savingMethodCode === item.code || savingMethodCode === "all";
            const ready = getMethodValidationErrors(item).length === 0;

            if (isBookinajaManaged(item)) {
              return (
                <div
                  key={item.code}
                  className="rounded-[1.35rem] border border-[var(--bookinaja-200)] bg-[linear-gradient(180deg,rgba(240,246,255,0.9),rgba(255,255,255,0.95))] p-4 shadow-sm dark:border-[rgba(74,141,255,0.28)] dark:bg-[linear-gradient(180deg,rgba(74,141,255,0.08),rgba(255,255,255,0.02))]"
                >
                  <div className="flex items-start gap-3">
                    <div className="rounded-2xl bg-[var(--bookinaja-50)] p-3 text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                      <QrCode className="h-4 w-4" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                          QRIS Bookinaja
                        </h2>
                        <span
                          className={cn(
                            "rounded-md px-2.5 py-1 text-[11px] font-medium",
                            item.is_active
                              ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
                              : "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                          )}
                        >
                          {item.is_active ? "Aktif" : "Nonaktif"}
                        </span>
                        <span className="rounded-md bg-[var(--bookinaja-50)] px-2.5 py-1 text-[11px] font-medium text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
                          Dikelola Bookinaja
                        </span>
                      </div>
                      <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                        QR & identitas provider dikelola platform. Pembayaran
                        diverifikasi manual oleh tim Bookinaja; saldo masuk ke dompet
                        Bookinaja Anda.
                      </p>
                      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                        Aktivasi butuh rekening payout & persetujuan Terms &amp;
                        Conditions.
                      </p>
                      <div className="mt-3">
                        <Link
                          href="/admin/settings/qris-bookinaja"
                          className="inline-flex h-10 items-center gap-1.5 rounded-xl bg-[var(--bookinaja-600)] px-3.5 text-xs font-medium text-white hover:bg-[var(--bookinaja-700)]"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                          Atur QRIS Bookinaja
                        </Link>
                      </div>
                    </div>
                  </div>
                </div>
              );
            }

            return (
              <div
                key={item.code}
                className="rounded-[1.35rem] border border-slate-200 bg-[linear-gradient(180deg,rgba(255,255,255,0.98),rgba(248,250,252,0.92))] p-4 shadow-sm dark:border-white/10 dark:bg-[linear-gradient(180deg,rgba(255,255,255,0.04),rgba(255,255,255,0.02))]"
              >
                <div className="flex items-start gap-3">
                  <div className={cn("rounded-2xl p-3", methodTone(item))}>
                    <Icon className="h-4 w-4" />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h2 className="text-base font-semibold text-slate-950 dark:text-white">
                            {item.display_name}
                          </h2>
                          <span
                            className={cn(
                              "rounded-md px-2.5 py-1 text-[11px] font-medium",
                              item.is_active
                                ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
                                : "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                            )}
                          >
                            {item.is_active ? "Aktif" : "Nonaktif"}
                          </span>
                          <span className="rounded-md bg-slate-200 px-2.5 py-1 text-[11px] font-medium text-slate-600 dark:bg-white/10 dark:text-slate-300">
                            {methodLabel(item)}
                          </span>
                        </div>
                        <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                          {methodSummary(item)}
                        </p>
                        <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                          {methodGuide(item)}
                        </p>
                      </div>

                      <Switch
                        checked={item.is_active}
                        disabled={busy || loading}
                        onCheckedChange={(checked) => void toggleMethod(item, checked)}
                      />
                    </div>

                    <div className="mt-4 space-y-3">
                      <div className="flex flex-wrap gap-2">
                        {kind === "transfer" || kind === "ewallet" ? (
                          <MiniChip label={item.metadata?.bank_name || (kind === "ewallet" ? "Penyedia belum diatur" : "Bank belum diatur")} />
                        ) : null}
                        {kind === "qris" ? (
                          <MiniChip label={item.metadata?.qr_image_url ? "QRIS siap" : "QRIS kosong"} />
                        ) : null}
                        {kind === "gateway" ? <MiniChip label="DP & settlement auto" /> : null}
                        {kind === "cash" ? <MiniChip label="Tanpa bukti upload" /> : null}
                        <MiniChip
                          label={ready ? "Siap dipakai" : "Perlu dilengkapi"}
                          tone={ready ? "emerald" : "amber"}
                        />
                      </div>
                      <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-white px-3 py-3 dark:border-white/10 dark:bg-white/[0.04]">
                        <div>
                          <p className="text-xs font-semibold text-slate-900 dark:text-white">
                            Detail metode
                          </p>
                          <p className="text-xs text-slate-500 dark:text-slate-400">
                            Nama tampil, instruksi, dan data verifikasi.
                          </p>
                        </div>
                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            onClick={() => startEditing(item)}
                            disabled={busy}
                            className="h-10 rounded-xl px-3 text-xs"
                          >
                            <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                            Edit
                          </Button>
                          {kind === "transfer" || kind === "ewallet" || kind === "qris" ? (
                            <Button
                              type="button"
                              variant="ghost"
                              onClick={() => void removeMethod(item)}
                              disabled={busy}
                              className="h-10 rounded-xl px-2 text-xs text-rose-600 hover:text-rose-700"
                              title="Hapus metode"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </Button>
                          ) : null}
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        {/* Tambah metode manual — tenant boleh punya banyak rekening/QRIS. */}
        <div className="flex flex-col gap-2 border-t border-slate-100 px-4 py-4 dark:border-white/5 sm:flex-row sm:items-center sm:px-5">
          <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
            Tambah rekening / QRIS lain:
          </span>
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => addManualMethod("transfer")}
              disabled={featureLocked}
              className="h-9 rounded-lg px-3 text-xs"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              <Landmark className="mr-1.5 h-3.5 w-3.5" />
              Transfer bank
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => addManualMethod("qris")}
              disabled={featureLocked}
              className="h-9 rounded-lg px-3 text-xs"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              <QrCode className="mr-1.5 h-3.5 w-3.5" />
              QRIS
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={() => addManualMethod("ewallet")}
              disabled={featureLocked}
              className="h-9 rounded-lg px-3 text-xs"
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              <Wallet className="mr-1.5 h-3.5 w-3.5" />
              E-wallet
            </Button>
          </div>
        </div>
      </Card>

      <PaymentMethodEditorDialog
        open={Boolean(editingCode && draftItem)}
        item={draftItem}
        errors={draftErrors}
        busy={Boolean(
          draftItem && (savingMethodCode === draftItem.code || savingMethodCode === "all"),
        )}
        onOpenChange={(open) => {
          if (!open) cancelEditing();
        }}
        onChange={updateDraft}
        onCancel={cancelEditing}
        onSave={() => void saveDraft()}
      />
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[1.1rem] border border-slate-200/80 bg-white/80 px-3 py-3 shadow-sm backdrop-blur dark:border-white/10 dark:bg-white/[0.04]">
      <p className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-400">
        {label}
      </p>
      <p className="mt-1 text-lg font-black tracking-tight text-slate-950 dark:text-white">
        {value}
      </p>
    </div>
  );
}

function Field({
  label,
  children,
  className,
}: {
  label: string;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div className={cn("space-y-2", className)}>
      <Label>{label}</Label>
      {children}
    </div>
  );
}

function MiniChip({
  label,
  tone = "slate",
}: {
  label: string;
  tone?: "slate" | "emerald" | "amber";
}) {
  const tones = {
    slate:
      "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300",
    emerald:
      "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200",
    amber:
      "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200",
  };

  return (
    <span className={cn("rounded-md border px-2.5 py-1 text-[11px] font-medium", tones[tone])}>
      {label}
    </span>
  );
}

function PaymentMethodEditorDialog({
  open,
  item,
  errors,
  busy,
  onOpenChange,
  onChange,
  onCancel,
  onSave,
}: {
  open: boolean;
  item: PaymentMethodItem | null;
  errors: string[];
  busy: boolean;
  onOpenChange: (open: boolean) => void;
  onChange: (patch: Partial<PaymentMethodItem>) => void;
  onCancel: () => void;
  onSave: () => void;
}) {
  if (!item) return null;
  const kind = methodKind(item);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-dvh !w-screen !max-w-none flex-col overflow-hidden rounded-none border-0 bg-background p-0 sm:h-auto sm:!w-[760px] sm:!max-w-[calc(100vw-2rem)] sm:max-h-[calc(100dvh-2rem)] sm:rounded-xl sm:border sm:p-0">
        <DialogHeader className="shrink-0 border-b px-4 py-4 sm:px-6 sm:py-5">
          <DialogTitle className="text-lg font-semibold tracking-tight text-slate-950 dark:text-white sm:text-xl">
            Edit {item.display_name}
          </DialogTitle>
          <DialogDescription className="text-sm leading-6 text-slate-500 dark:text-slate-400">
            Rapikan data yang memang dipakai customer saat checkout atau saat diminta bayar manual.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4 sm:px-6 sm:py-5">
          <div className="space-y-4">
            <div className="grid gap-3 md:grid-cols-[minmax(0,1fr)_240px]">
              <Field label="Nama tampil">
                <Input
                  value={item.display_name}
                  onChange={(e) => onChange({ display_name: e.target.value })}
                  disabled={busy}
                />
              </Field>

              <Field label="Status">
                <div className="flex min-h-11 items-center justify-between rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-white/10 dark:bg-white/[0.03]">
                  <div>
                    <div className="text-sm font-medium text-slate-900 dark:text-white">
                      {item.is_active ? "Aktif" : "Nonaktif"}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400">
                      {item.is_active ? "Metode ini tampil ke customer" : "Metode ini disembunyikan"}
                    </div>
                  </div>
                  <Switch
                    checked={item.is_active}
                    onCheckedChange={(checked) => onChange({ is_active: checked })}
                    disabled={busy}
                  />
                </div>
              </Field>
            </div>

            {kind !== "gateway" && kind !== "cash" ? (
              <Field label="Diterima di mana">
                <div className="grid grid-cols-2 gap-2">
                  {(
                    [
                      { value: "online", title: "Online", sub: "Customer bayar dari HP" },
                      { value: "offline", title: "Offline", sub: "Bayar langsung di lokasi" },
                    ] as const
                  ).map((opt) => {
                    const current = String(item.channel || "online").toLowerCase();
                    const selected = current === opt.value;
                    return (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={busy}
                        onClick={() => onChange({ channel: opt.value })}
                        className={cn(
                          "rounded-lg border px-3 py-2 text-left transition",
                          selected
                            ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                            : "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.03]",
                        )}
                      >
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          {opt.title}
                        </div>
                        <div className="text-xs text-slate-500 dark:text-slate-400">{opt.sub}</div>
                      </button>
                    );
                  })}
                </div>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Metode offline (mis. QRIS/Debit EDC di mesin counter) hanya diterima di lokasi dan
                  tidak muncul di halaman bayar online customer.
                </p>
              </Field>
            ) : null}

            {kind === "transfer" || kind === "ewallet" ? (
              <div className="grid gap-3 md:grid-cols-2">
                <Field label={kind === "ewallet" ? "Penyedia (DANA/GoPay/OVO)" : "Nama bank"}>
                  <Input
                    value={item.metadata?.bank_name || ""}
                    onChange={(e) =>
                      onChange({ metadata: { bank_name: e.target.value } })
                    }
                    disabled={busy}
                  />
                </Field>
                <Field label="Atas nama">
                  <Input
                    value={item.metadata?.account_name || ""}
                    onChange={(e) =>
                      onChange({ metadata: { account_name: e.target.value } })
                    }
                    disabled={busy}
                  />
                </Field>
                <Field label={kind === "ewallet" ? "Nomor HP / ID e-wallet" : "Nomor rekening"} className="md:col-span-2">
                  <Input
                    value={item.metadata?.account_number || ""}
                    onChange={(e) =>
                      onChange({ metadata: { account_number: e.target.value } })
                    }
                    disabled={busy}
                  />
                </Field>
              </div>
            ) : null}

            {kind === "qris" ? (
              <Field label="QRIS">
                <div className="rounded-lg border border-slate-200 bg-slate-50/80 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)] lg:items-center">
                    <div className="flex justify-center">
                      <div className="w-full max-w-[240px]">
                        <SingleImageUpload
                          value={item.metadata?.qr_image_url || ""}
                          onChange={(url) => onChange({ metadata: { qr_image_url: url } })}
                          endpoint="/admin/upload-media"
                          label=""
                          aspect="square"
                          className="max-w-[240px]"
                          uploadPreset="qris"
                        />
                      </div>
                    </div>

                    <div className="space-y-3">
                      <div>
                        <div className="text-sm font-medium text-slate-900 dark:text-white">
                          Upload QRIS final
                        </div>
                        <div className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                          Pakai gambar QRIS yang jelas dan final. Customer cukup scan dari halaman checkout atau bukti bayar.
                        </div>
                      </div>

                      <Input
                        value={item.metadata?.qr_image_url || ""}
                        onChange={(e) =>
                          onChange({ metadata: { qr_image_url: e.target.value } })
                        }
                        disabled={busy}
                        placeholder="Atau isi URL gambar QRIS"
                      />

                      <div className="flex flex-wrap items-center gap-2">
                        <MiniChip
                          label={item.metadata?.qr_image_url ? "QRIS terpasang" : "Belum ada QRIS"}
                          tone={item.metadata?.qr_image_url ? "emerald" : "amber"}
                        />
                        {item.metadata?.qr_image_url ? (
                          <a
                            href={item.metadata.qr_image_url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 text-xs font-medium text-blue-600"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                            Buka preview
                          </a>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </div>
              </Field>
            ) : null}

            <Field label="Instruksi">
              <Textarea
                value={item.instructions}
                onChange={(e) => onChange({ instructions: e.target.value })}
                rows={4}
                disabled={busy}
              />
            </Field>
          </div>

          <div className="mt-4">
            {errors.length > 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm leading-6 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
                {errors.join(" ")}
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-3 text-sm text-emerald-800 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-100">
                <CheckCircle2 className="h-3.5 w-3.5" />
                Siap dipakai.
              </div>
            )}
          </div>
        </div>

        <DialogFooter className="shrink-0 border-t bg-background px-4 py-4 sm:px-6">
          <Button
            type="button"
            variant="outline"
            onClick={onCancel}
            disabled={busy}
            className="h-10 rounded-lg"
          >
            <X className="mr-1.5 h-3.5 w-3.5" />
            Batal
          </Button>
          <Button
            type="button"
            onClick={onSave}
            disabled={busy}
            className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
          >
            <Save className="mr-1.5 h-3.5 w-3.5" />
            {busy ? "Menyimpan..." : "Simpan"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
