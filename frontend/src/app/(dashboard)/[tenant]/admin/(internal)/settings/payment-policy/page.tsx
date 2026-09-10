"use client";

import { useEffect, useMemo, useState } from "react";
import type { AxiosError } from "axios";
import {
  ChevronDown,
  Clock3,
  Edit3,
  Save,
  Settings2,
  Wallet,
  X,
} from "lucide-react";
import api from "@/lib/api";
import { analyzeTenantFeatureAccess } from "@/lib/plan-access";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { PlanFeatureCallout } from "@/components/dashboard/plan-feature-ux";

// Halaman "Kebijakan Pembayaran": satu rumah untuk mengatur KAPAN & BERAPA
// customer bayar. Mode-aware — section booking (DP) & section F&B (timing self-
// order) muncul sesuai app_mode workspace.
//   booking_only → hanya DP booking
//   pos_only     → hanya timing self-order F&B
//   booking_pos  → keduanya

type ResourceItem = {
  id: string;
  name: string;
  operating_mode?: string;
};

type DepositOverrideItem = {
  resource_id: string;
  resource_name?: string;
  override_dp: boolean;
  dp_enabled: boolean;
  dp_percentage: number;
};

type DepositSettings = {
  dp_enabled: boolean;
  dp_percentage: number;
  resource_configs: DepositOverrideItem[];
};

type PaymentMode = "partial" | "none" | "full";

// Kosakata tunggal (selaras booking & F&B): "Bayar penuh di depan" / "DP dulu" /
// "Bayar nanti". Nilai data tetap full/partial/none — hanya label yang seragam.
const PAYMENT_MODES: { value: PaymentMode; label: string; desc: string }[] = [
  { value: "full", label: "Bayar penuh di depan", desc: "Lunas 100% sebelum booking aktif" },
  { value: "partial", label: "DP dulu", desc: "Bayar sebagian di depan, sisanya nanti" },
  { value: "none", label: "Bayar nanti", desc: "Tanpa uang muka, bayar saat datang" },
];

// Selaras dgn payment-methods lama: semua resource dianggap "timed" kecuali
// direct_sale / hybrid. DP hanya berlaku untuk resource timed.
const normalizeOperatingMode = (mode?: string) => {
  const normalized = String(mode || "").toLowerCase();
  if (normalized === "direct_sale" || normalized === "hybrid") return normalized;
  return "timed" as const;
};

const sanitizePercentInput = (value: string) => value.replace(/[^\d]/g, "");

// Turunkan mode dari knob lama dp_enabled/dp_percentage.
const depositMode = (enabled: boolean, pct: number): PaymentMode => {
  if (!enabled) return "none";
  if (pct >= 100) return "full";
  return "partial";
};

// Ringkasan pendek untuk chip/summary.
const depositModeShort = (enabled: boolean, pct: number): string => {
  const mode = depositMode(enabled, pct);
  if (mode === "partial") return `DP ${pct}%`;
  if (mode === "full") return "Penuh di depan";
  return "Bayar nanti";
};

// Petakan mode ke knob dp_enabled/dp_percentage yang konsisten.
const depositFieldsForMode = (
  mode: PaymentMode,
  currentPct: number,
): { dp_enabled: boolean; dp_percentage: number } => {
  if (mode === "none") return { dp_enabled: false, dp_percentage: currentPct };
  if (mode === "full") return { dp_enabled: true, dp_percentage: 100 };
  const pct = currentPct >= 100 || currentPct <= 0 ? 40 : currentPct;
  return { dp_enabled: true, dp_percentage: pct };
};

type SelfOrderTiming = "pay_first" | "pay_later";

// Timing self-order F&B memakai sumbu yang sama — subset tanpa opsi DP:
// pay_first = "Bayar penuh di depan", pay_later = "Bayar nanti".
const TIMING_OPTIONS: { value: SelfOrderTiming; label: string; desc: string }[] = [
  {
    value: "pay_first",
    label: "Bayar penuh di depan",
    desc: "Customer bayar saat memesan, sebelum pesanan disiapkan.",
  },
  {
    value: "pay_later",
    label: "Bayar nanti",
    desc: "Customer pesan dulu, bayar di kasir atau saat selesai.",
  },
];

export default function PaymentPolicySettingsPage() {
  const { user, appMode } = useAdminSession();

  const showBooking = appMode !== "pos_only";
  const showFnb = appMode !== "booking_only";

  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [depositSettings, setDepositSettings] = useState<DepositSettings>({
    dp_enabled: true,
    dp_percentage: 40,
    resource_configs: [],
  });
  const [loading, setLoading] = useState(true);
  const [savingDeposit, setSavingDeposit] = useState(false);
  const [showDepositOverrides, setShowDepositOverrides] = useState(false);
  const [editingDeposit, setEditingDeposit] = useState(false);

  const [timing, setTiming] = useState<SelfOrderTiming>("pay_first");
  const [timingDraft, setTimingDraft] = useState<SelfOrderTiming>("pay_first");
  const [savingTiming, setSavingTiming] = useState(false);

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
        if (showBooking && !featureLocked) {
          const resourceRes = await api.get("/admin/resources/list");
          const resourceItems = Array.isArray(resourceRes.data?.items)
            ? resourceRes.data.items
            : Array.isArray(resourceRes.data)
              ? resourceRes.data
              : [];
          setResources(resourceItems);

          const depositRes = await api.get("/admin/deposit-settings");
          setDepositSettings({
            dp_enabled: Boolean(depositRes.data?.dp_enabled ?? true),
            dp_percentage: Number(depositRes.data?.dp_percentage ?? 40),
            resource_configs: Array.isArray(depositRes.data?.resource_configs)
              ? depositRes.data.resource_configs
              : [],
          });
        }

        if (showFnb) {
          const timingRes = await api.get("/admin/tenant/self-order-timing");
          const value =
            timingRes.data?.self_order_payment_timing === "pay_later"
              ? "pay_later"
              : "pay_first";
          setTiming(value);
          setTimingDraft(value);
        }
      } catch {
        toast.error("Gagal memuat kebijakan pembayaran");
      } finally {
        setLoading(false);
      }
    };

    void load();
  }, [featureLocked, showBooking, showFnb]);

  const timedResources = useMemo(
    () =>
      resources.filter(
        (resource) => normalizeOperatingMode(resource.operating_mode) === "timed",
      ),
    [resources],
  );

  const getOverride = (resourceId: string) =>
    depositSettings.resource_configs.find((item) => item.resource_id === resourceId);

  const updateDepositOverride = (
    resource: ResourceItem,
    patch: Partial<DepositOverrideItem>,
  ) => {
    setDepositSettings((current) => {
      const existing = current.resource_configs.find(
        (item) => item.resource_id === resource.id,
      );
      const nextItem: DepositOverrideItem = {
        resource_id: resource.id,
        resource_name: resource.name,
        override_dp: existing?.override_dp ?? false,
        dp_enabled: existing?.dp_enabled ?? current.dp_enabled,
        dp_percentage: existing?.dp_percentage ?? current.dp_percentage,
        ...patch,
      };
      const nextItems = current.resource_configs.filter(
        (item) => item.resource_id !== resource.id,
      );
      if (nextItem.override_dp) nextItems.push(nextItem);
      return { ...current, resource_configs: nextItems };
    });
  };

  const saveDepositSettings = async () => {
    if (depositSettings.dp_percentage < 0 || depositSettings.dp_percentage > 100) {
      toast.error("Persentase DP default harus 0 - 100.");
      return;
    }
    if (
      depositSettings.resource_configs.some(
        (item) => item.dp_percentage < 0 || item.dp_percentage > 100,
      )
    ) {
      toast.error("Persentase DP resource harus 0 - 100.");
      return;
    }
    setSavingDeposit(true);
    try {
      const timedResourceIds = new Set(timedResources.map((resource) => resource.id));
      const payload = {
        payment_mode: depositMode(depositSettings.dp_enabled, depositSettings.dp_percentage),
        dp_enabled: depositSettings.dp_enabled,
        dp_percentage: Number(depositSettings.dp_percentage || 0),
        resource_configs: depositSettings.resource_configs
          .filter((item) => timedResourceIds.has(item.resource_id))
          .map((item) => ({
            resource_id: item.resource_id,
            override_dp: item.override_dp,
            payment_mode: depositMode(item.dp_enabled, item.dp_percentage),
            dp_enabled: item.dp_enabled,
            dp_percentage: Number(item.dp_percentage || 0),
          })),
      };
      const res = await api.put("/admin/deposit-settings", payload);
      setDepositSettings({
        dp_enabled: Boolean(res.data?.data?.dp_enabled ?? payload.dp_enabled),
        dp_percentage: Number(res.data?.data?.dp_percentage ?? payload.dp_percentage),
        resource_configs: Array.isArray(res.data?.data?.resource_configs)
          ? res.data.data.resource_configs
          : payload.resource_configs,
      });
      setEditingDeposit(false);
      setShowDepositOverrides(false);
      toast.success("Kebijakan DP booking diperbarui");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan kebijakan DP");
    } finally {
      setSavingDeposit(false);
    }
  };

  const saveTiming = async () => {
    setSavingTiming(true);
    try {
      await api.put("/admin/tenant/self-order-timing", { timing: timingDraft });
      setTiming(timingDraft);
      toast.success("Kebijakan bayar self-order diperbarui");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan kebijakan bayar");
    } finally {
      setSavingTiming(false);
    }
  };

  const currentMode = depositMode(depositSettings.dp_enabled, depositSettings.dp_percentage);

  return (
    <div className="space-y-4 pb-12">
      <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="min-w-0">
          <p className="text-xs font-semibold text-[var(--bookinaja-600)] dark:text-[var(--bookinaja-200)]">
            Payments
          </p>
          <h1 className="mt-2 text-xl font-semibold tracking-tight text-slate-950 dark:text-white sm:text-2xl">
            Kebijakan Pembayaran
          </h1>
          <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
            Atur <span className="font-medium">kapan</span> dan{" "}
            <span className="font-medium">berapa</span> customer harus membayar.
            Metode/channel pembayaran diatur terpisah di menu Metode Bayar.
          </p>
        </div>
      </Card>

      {/* ── Section BOOKING (DP) ─────────────────────────────── */}
      {showBooking ? (
        <>
          <PlanFeatureCallout
            input={user || {}}
            title="Kebijakan DP booking"
            description="Atur berapa yang customer bayar di depan saat booking resource timed."
            requirement={{
              anyFeatures: ["payment_method_management", "manual_payment_verification"],
            }}
          />
          {!featureLocked ? (
            <Card className="rounded-[1.75rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
              <div className="border-b border-slate-100 px-5 py-4 dark:border-white/5">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <div className="rounded-lg bg-slate-900/5 p-2 dark:bg-white/10">
                      <Wallet className="h-4 w-4 text-slate-600 dark:text-slate-200" />
                    </div>
                    <div>
                      <p className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-400">
                        Booking
                      </p>
                      <h2 className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                        DP booking
                      </h2>
                      <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                        Hanya berlaku untuk resource timed.
                      </p>
                    </div>
                  </div>
                  {!editingDeposit ? (
                    <Button
                      type="button"
                      variant="ghost"
                      onClick={() => setEditingDeposit(true)}
                      className="h-9 rounded-lg px-3 text-xs"
                    >
                      <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                      Edit
                    </Button>
                  ) : null}
                </div>
              </div>

              <div className="space-y-4 p-4 sm:p-5">
                <div className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-white/[0.03]">
                  {!editingDeposit ? (
                    <div className="space-y-3">
                      <div className="rounded-lg border border-slate-200 bg-white px-4 py-4 dark:border-white/10 dark:bg-white/[0.04]">
                        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
                          <div>
                            <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
                              Default booking
                            </div>
                            <div className="mt-2 text-3xl font-semibold tracking-tight text-slate-950 dark:text-white">
                              {depositModeShort(
                                depositSettings.dp_enabled,
                                depositSettings.dp_percentage,
                              )}
                            </div>
                          </div>
                          <div className="text-sm text-slate-500 dark:text-slate-400 sm:text-right">
                            {currentMode === "none"
                              ? "Customer tidak diminta bayar di depan"
                              : currentMode === "full"
                                ? "Customer bayar penuh sebelum booking aktif"
                                : "Customer bayar DP di depan, sisanya nanti"}
                          </div>
                        </div>
                      </div>
                      <div className="text-sm leading-6 text-slate-500 dark:text-slate-400">
                        Resource direct sale tidak ikut aturan ini. Kalau sebagian
                        resource timed butuh aturan berbeda, pakai override per resource.
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-4">
                      <div>
                        <Label className="mb-2 block">Kebijakan bayar default</Label>
                        <div className="grid gap-2 sm:grid-cols-3">
                          {PAYMENT_MODES.map((mode) => {
                            const active = currentMode === mode.value;
                            return (
                              <button
                                key={mode.value}
                                type="button"
                                onClick={() =>
                                  setDepositSettings((current) => ({
                                    ...current,
                                    ...depositFieldsForMode(mode.value, current.dp_percentage),
                                  }))
                                }
                                className={cn(
                                  "rounded-xl border px-4 py-3 text-left transition-colors",
                                  active
                                    ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                                    : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04]",
                                )}
                              >
                                <div className="text-sm font-semibold text-slate-950 dark:text-white">
                                  {mode.label}
                                </div>
                                <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                  {mode.desc}
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>

                      {currentMode === "partial" ? (
                        <div className="grid gap-3 sm:grid-cols-[180px_minmax(0,1fr)]">
                          <div>
                            <Label>Persentase DP</Label>
                            <Input
                              inputMode="numeric"
                              pattern="[0-9]*"
                              value={String(depositSettings.dp_percentage)}
                              onChange={(event) =>
                                setDepositSettings((current) => ({
                                  ...current,
                                  dp_percentage: Number(
                                    sanitizePercentInput(event.target.value) || 0,
                                  ),
                                }))
                              }
                            />
                          </div>
                          <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                            {`Customer bayar DP ${depositSettings.dp_percentage}% saat booking resource timed, sisanya dilunasi kemudian (kecuali ada override).`}
                          </div>
                        </div>
                      ) : (
                        <div className="rounded-lg border border-slate-200 bg-white px-4 py-3 text-sm leading-6 text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
                          {currentMode === "full"
                            ? "Customer wajib bayar penuh 100% di depan sebelum booking aktif (kecuali ada override)."
                            : "Tanpa uang muka. Booking resource timed langsung terkonfirmasi dan sisa dibayar saat datang (kecuali ada override)."}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowDepositOverrides((current) => !current)}
                  disabled={!editingDeposit}
                  className="flex w-full items-center justify-between rounded-lg border border-slate-200 bg-white px-4 py-3 text-left disabled:cursor-not-allowed disabled:opacity-70 dark:border-white/10 dark:bg-white/[0.03]"
                >
                  <div className="flex items-center gap-3">
                    <div className="rounded-lg bg-slate-900/5 p-2 dark:bg-white/10">
                      <Settings2 className="h-4 w-4 text-slate-600 dark:text-slate-200" />
                    </div>
                    <div>
                      <p className="text-sm font-semibold text-slate-950 dark:text-white">
                        Override per resource
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {editingDeposit
                          ? "Buka hanya kalau ada resource timed yang butuh aturan berbeda."
                          : "Masuk edit mode dulu untuk atur aturan khusus per resource."}
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={cn(
                      "h-4 w-4 text-slate-500 transition-transform",
                      showDepositOverrides && "rotate-180",
                    )}
                  />
                </button>

                {editingDeposit && showDepositOverrides ? (
                  timedResources.length > 0 ? (
                    <div className="space-y-3">
                      {timedResources.map((resource) => {
                        const override = getOverride(resource.id);
                        const overrideMode = override
                          ? depositMode(override.dp_enabled, override.dp_percentage)
                          : "none";
                        return (
                          <div
                            key={resource.id}
                            className="rounded-lg border border-slate-200 bg-slate-50/60 p-4 dark:border-white/10 dark:bg-white/[0.03]"
                          >
                            <div className="flex items-center justify-between gap-3">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                                  {resource.name}
                                </p>
                                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                                  {override?.override_dp
                                    ? (PAYMENT_MODES.find((m) => m.value === overrideMode)?.label ||
                                        "") +
                                      (overrideMode === "partial"
                                        ? ` ${override.dp_percentage}%`
                                        : "")
                                    : "Ikut default tenant"}
                                </p>
                              </div>
                              <Switch
                                checked={Boolean(override?.override_dp)}
                                onCheckedChange={(checked) =>
                                  updateDepositOverride(resource, {
                                    override_dp: checked,
                                    dp_enabled: checked
                                      ? (override?.dp_enabled ?? depositSettings.dp_enabled)
                                      : depositSettings.dp_enabled,
                                    dp_percentage: checked
                                      ? (override?.dp_percentage ?? depositSettings.dp_percentage)
                                      : depositSettings.dp_percentage,
                                  })
                                }
                              />
                            </div>

                            {override?.override_dp ? (
                              <div className="mt-3 space-y-3">
                                <div className="grid gap-2 sm:grid-cols-3">
                                  {PAYMENT_MODES.map((mode) => {
                                    const active = overrideMode === mode.value;
                                    return (
                                      <button
                                        key={mode.value}
                                        type="button"
                                        onClick={() =>
                                          updateDepositOverride(
                                            resource,
                                            depositFieldsForMode(mode.value, override.dp_percentage),
                                          )
                                        }
                                        className={cn(
                                          "rounded-xl border px-3 py-2.5 text-left transition-colors",
                                          active
                                            ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                                            : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04]",
                                        )}
                                      >
                                        <div className="text-xs font-semibold text-slate-950 dark:text-white">
                                          {mode.label}
                                        </div>
                                      </button>
                                    );
                                  })}
                                </div>
                                {overrideMode === "partial" ? (
                                  <div className="max-w-[200px]">
                                    <Label>Persentase DP</Label>
                                    <Input
                                      inputMode="numeric"
                                      pattern="[0-9]*"
                                      value={String(override.dp_percentage)}
                                      onChange={(event) =>
                                        updateDepositOverride(resource, {
                                          dp_percentage: Number(
                                            sanitizePercentInput(event.target.value) || 0,
                                          ),
                                        })
                                      }
                                    />
                                  </div>
                                ) : null}
                              </div>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  ) : (
                    <div className="rounded-[1.25rem] border border-dashed border-slate-200 bg-slate-50/60 px-4 py-5 text-sm text-slate-500 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-400">
                      Belum ada resource timed. Kebijakan DP tidak dipakai untuk direct sale.
                    </div>
                  )
                ) : null}

                {editingDeposit ? (
                  <div className="flex flex-col-reverse gap-2 sm:flex-row">
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => {
                        setEditingDeposit(false);
                        setShowDepositOverrides(false);
                      }}
                      disabled={savingDeposit}
                      className="h-10 flex-1 rounded-xl"
                    >
                      <X className="mr-1.5 h-3.5 w-3.5" />
                      Batal
                    </Button>
                    <Button
                      onClick={() => void saveDepositSettings()}
                      disabled={savingDeposit}
                      className="h-10 flex-1 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                    >
                      <Save className="mr-1.5 h-3.5 w-3.5" />
                      {savingDeposit ? "Menyimpan..." : "Simpan"}
                    </Button>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}
        </>
      ) : null}

      {/* ── Section F&B (timing self-order) ──────────────────── */}
      {showFnb ? (
        <Card className="rounded-[1.75rem] border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="border-b border-slate-100 px-5 py-4 dark:border-white/5">
            <div className="flex items-start gap-3">
              <div className="rounded-lg bg-slate-900/5 p-2 dark:bg-white/10">
                <Clock3 className="h-4 w-4 text-slate-600 dark:text-slate-200" />
              </div>
              <div>
                <p className="text-[11px] font-black uppercase tracking-[0.22em] text-slate-400">
                  F&amp;B · Self-order
                </p>
                <h2 className="mt-1 text-base font-semibold text-slate-950 dark:text-white">
                  Bayar self-order (di meja / QR)
                </h2>
                <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                  Kapan customer diarahkan membayar saat pesan sendiri.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-4 p-4 sm:p-5">
            <div className="grid gap-2 sm:grid-cols-2">
              {TIMING_OPTIONS.map((option) => {
                const active = timingDraft === option.value;
                return (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setTimingDraft(option.value)}
                    className={cn(
                      "rounded-xl border px-4 py-3 text-left transition-colors",
                      active
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-500/10"
                        : "border-slate-200 bg-white hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04]",
                    )}
                  >
                    <div className="text-sm font-semibold text-slate-950 dark:text-white">
                      {option.label}
                    </div>
                    <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {option.desc}
                    </div>
                  </button>
                );
              })}
            </div>

            <p className="text-xs leading-5 text-slate-500 dark:text-slate-400">
              Timing hanya mengatur kapan customer diarahkan membayar di aplikasi —
              terpisah dari status penyiapan pesanan (dapur/kasir).
            </p>

            {timingDraft !== timing ? (
              <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setTimingDraft(timing)}
                  disabled={savingTiming}
                  className="h-10 rounded-xl sm:px-6"
                >
                  <X className="mr-1.5 h-3.5 w-3.5" />
                  Batal
                </Button>
                <Button
                  onClick={() => void saveTiming()}
                  disabled={savingTiming}
                  className="h-10 rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)] sm:px-6"
                >
                  <Save className="mr-1.5 h-3.5 w-3.5" />
                  {savingTiming ? "Menyimpan..." : "Simpan"}
                </Button>
              </div>
            ) : null}
          </div>
        </Card>
      ) : null}

      {loading ? (
        <p className="px-1 text-xs text-slate-400">Memuat kebijakan pembayaran…</p>
      ) : null}
    </div>
  );
}
