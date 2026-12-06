"use client";

import { useEffect, useState } from "react";
import type { AxiosError } from "axios";
import { ChevronDown, Circle, CircleDot, Info, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

// Kebijakan pembayaran booking (DP) - mirror booking_dp_settings.dart mobile:
// 3 kartu mode (penuh / DP dulu / bayar nanti) + persentase DP. Alur bayar
// self-order F&B ada di "Terima pesanan" (sama dgn mobile), bukan di sini.
// Tambahan web: pengecualian per resource (kartu lipat di bawah).

type ResourceItem = { id: string; name: string };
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
  dp_nominal: number;
  payment_hold_minutes: number;
  resource_configs: DepositOverrideItem[];
};
type PaymentMode = "full" | "partial" | "none";

const MODES: { value: PaymentMode; title: string; desc: string }[] = [
  { value: "full", title: "Bayar penuh di depan", desc: "Customer wajib bayar 100% sebelum booking aktif." },
  { value: "partial", title: "DP dulu", desc: "Customer bayar sebagian di depan, sisanya dilunasi kemudian." },
  { value: "none", title: "Bayar nanti", desc: "Tanpa uang muka. Booking langsung terkonfirmasi, bayar saat datang." },
];

const MODE_EFFECTS: Record<PaymentMode, string[]> = {
  full: [
    "Customer harus bayar 100% online saat booking. Pastikan QRIS/transfer sudah aktif.",
    "Booking yang belum dibayar sampai batas waktu bayar akan batal otomatis.",
  ],
  partial: [
    "Customer bayar DP online saat booking, sisanya dilunasi di tempat.",
    "Booking yang belum bayar DP sampai batas waktu bayar akan batal otomatis.",
  ],
  none: [
    "Booking langsung terkonfirmasi tanpa bayar di muka - risiko customer tidak datang lebih besar.",
    "Semua pembayaran dicatat di tempat (kasir).",
  ],
};

const modeOf = (enabled: boolean, pct: number): PaymentMode => (!enabled ? "none" : pct >= 100 ? "full" : "partial");
const fieldsFor = (mode: PaymentMode, pct: number) =>
  mode === "none"
    ? { dp_enabled: false, dp_percentage: pct }
    : mode === "full"
      ? { dp_enabled: true, dp_percentage: 100 }
      : { dp_enabled: true, dp_percentage: pct > 0 && pct < 100 ? pct : 40 };
const pctInput = (v: string) => Math.min(100, Number(v.replace(/[^\d]/g, "") || 0));

export default function PaymentPolicySettingsPage() {
  const [resources, setResources] = useState<ResourceItem[]>([]);
  const [s, setS] = useState<DepositSettings>({ dp_enabled: false, dp_percentage: 0, dp_nominal: 0, payment_hold_minutes: 15, resource_configs: [] });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showOverrides, setShowOverrides] = useState(false);
  const [dpType, setDpType] = useState<"percent" | "nominal">("percent");
  // Mode yang tersimpan di server → dasar dialog "efek perubahan".
  const [savedMode, setSavedMode] = useState<PaymentMode | null>(null);
  const [confirmOpen, setConfirmOpen] = useState(false);

  useEffect(() => {
    void (async () => {
      try {
        const [resRes, depRes] = await Promise.all([
          api.get("/admin/resources/list"),
          api.get("/admin/deposit-settings"),
        ]);
        const items = Array.isArray(resRes.data?.items) ? resRes.data.items : Array.isArray(resRes.data) ? resRes.data : [];
        setResources(items);
        const configs = Array.isArray(depRes.data?.resource_configs) ? depRes.data.resource_configs : [];
        setS({
          dp_enabled: depRes.data?.dp_enabled === true,
          dp_percentage: Number(depRes.data?.dp_percentage ?? 0),
          dp_nominal: Number(depRes.data?.dp_nominal ?? 0),
          payment_hold_minutes: Number(depRes.data?.payment_hold_minutes || 15),
          resource_configs: configs,
        });
        setShowOverrides(configs.some((c: DepositOverrideItem) => c.override_dp));
        if (Number(depRes.data?.dp_nominal ?? 0) > 0) setDpType("nominal");
        setSavedMode(modeOf(depRes.data?.dp_enabled === true, Number(depRes.data?.dp_percentage ?? 0)));
      } catch {
        toast.error("Gagal memuat kebijakan pembayaran");
      } finally {
        setLoading(false);
      }
    })();
  }, []);

  const mode = modeOf(s.dp_enabled, s.dp_percentage);
  const override = (id: string) => s.resource_configs.find((c) => c.resource_id === id);
  const patchOverride = (r: ResourceItem, patch: Partial<DepositOverrideItem>) =>
    setS((cur) => {
      const ex = cur.resource_configs.find((c) => c.resource_id === r.id);
      const next: DepositOverrideItem = {
        resource_id: r.id,
        resource_name: r.name,
        override_dp: ex?.override_dp ?? false,
        dp_enabled: ex?.dp_enabled ?? cur.dp_enabled,
        dp_percentage: ex?.dp_percentage ?? cur.dp_percentage,
        ...patch,
      };
      const rest = cur.resource_configs.filter((c) => c.resource_id !== r.id);
      return { ...cur, resource_configs: next.override_dp ? [...rest, next] : rest };
    });

  const save = async () => {
    setSaving(true);
    try {
      const ids = new Set(resources.map((r) => r.id));
      await api.put("/admin/deposit-settings", {
        payment_mode: mode,
        dp_enabled: s.dp_enabled,
        dp_percentage: Number(s.dp_percentage || 0),
        // Mode DP nominal hanya berlaku saat "DP dulu"; selain itu 0.
        dp_nominal: mode === "partial" && dpType === "nominal" ? Number(s.dp_nominal || 0) : 0,
        payment_hold_minutes: Math.min(1440, Math.max(5, Number(s.payment_hold_minutes || 15))),
        resource_configs: s.resource_configs
          .filter((c) => ids.has(c.resource_id))
          .map((c) => ({
            resource_id: c.resource_id,
            override_dp: c.override_dp,
            payment_mode: modeOf(c.dp_enabled, c.dp_percentage),
            dp_enabled: c.dp_enabled,
            dp_percentage: Number(c.dp_percentage || 0),
          })),
      });
      toast.success("Kebijakan DP disimpan");
      setSavedMode(mode);
    } catch (error) {
      toast.error((error as AxiosError<{ error?: string }>).response?.data?.error || "Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[88px] animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        ))}
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-3">
      <h1 className="text-lg font-bold text-slate-950 dark:text-white">Kebijakan pembayaran</h1>
      <p className="text-xs text-slate-500">Kapan &amp; berapa customer bayar saat booking.</p>

      {MODES.map((m) => {
        const on = mode === m.value;
        return (
          <button
            key={m.value}
            type="button"
            onClick={() => setS((cur) => ({ ...cur, ...fieldsFor(m.value, cur.dp_percentage) }))}
            className={cn(
              "flex w-full items-start gap-2.5 rounded-2xl border p-3.5 text-left transition",
              on ? "border-blue-500/60 bg-blue-500/[0.06]" : "border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]",
            )}
          >
            {on ? <CircleDot className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" /> : <Circle className="mt-0.5 h-5 w-5 shrink-0 text-slate-400" />}
            <span>
              <span className="block text-sm font-extrabold text-slate-950 dark:text-white">{m.title}</span>
              <span className="mt-0.5 block text-xs leading-relaxed text-slate-500">{m.desc}</span>
            </span>
          </button>
        );
      })}

      {mode === "partial" ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-slate-400">Besar DP</div>
          <div className="mt-2.5 grid grid-cols-2 gap-2" role="group" aria-label="Cara hitung DP">
            {([
              { v: "percent", label: "Persentase (%)" },
              { v: "nominal", label: "Nominal tetap (Rp)" },
            ] as const).map((o) => (
              <button
                key={o.v}
                type="button"
                aria-pressed={dpType === o.v}
                onClick={() => setDpType(o.v)}
                className={cn(
                  "min-h-10 rounded-xl border text-sm font-semibold",
                  dpType === o.v
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                )}
              >
                {o.label}
              </button>
            ))}
          </div>
          {dpType === "percent" ? (
            <>
              <div className="mt-3 flex items-center gap-3">
                <Input
                  inputMode="numeric"
                  placeholder="0-100"
                  aria-label="Persentase DP"
                  value={s.dp_percentage ? String(s.dp_percentage) : ""}
                  onChange={(e) => setS((cur) => ({ ...cur, dp_percentage: pctInput(e.target.value) }))}
                />
                <span className="text-lg font-bold text-slate-900 dark:text-white">%</span>
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Customer bayar {s.dp_percentage}% dari harga booking sebagai DP (minimal Rp10.000), sisanya dilunasi kemudian.
              </p>
            </>
          ) : (
            <>
              <div className="mt-3 flex items-center gap-3">
                <span className="text-lg font-bold text-slate-900 dark:text-white">Rp</span>
                <Input
                  inputMode="numeric"
                  placeholder="50000"
                  aria-label="Nominal DP"
                  value={s.dp_nominal ? s.dp_nominal.toLocaleString("id-ID") : ""}
                  onChange={(e) => setS((cur) => ({ ...cur, dp_nominal: Number(e.target.value.replace(/[^\d]/g, "") || 0) }))}
                />
              </div>
              <p className="mt-2 text-xs leading-relaxed text-slate-500">
                Setiap booking bayar DP Rp{(s.dp_nominal || 0).toLocaleString("id-ID")}, berapa pun harganya. Kalau harga
                booking lebih kecil, customer cukup bayar sebesar harganya. Unit dengan aturan sendiri tetap pakai persentase.
              </p>
            </>
          )}
        </div>
      ) : null}

      {/* Tambahan web: pengecualian per resource */}
      {resources.length > 0 ? (
        <div className="rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0f0f17]">
          <button
            type="button"
            onClick={() => setShowOverrides((v) => !v)}
            className="flex w-full items-center gap-3 p-4 text-left"
          >
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-bold text-slate-950 dark:text-white">Atur per resource</span>
              <span className="block text-xs text-slate-500">
                {s.resource_configs.filter((c) => c.override_dp).length
                  ? `${s.resource_configs.filter((c) => c.override_dp).length} resource punya aturan sendiri`
                  : "Semua resource ikut kebijakan di atas"}
              </span>
            </span>
            <ChevronDown className={cn("h-4 w-4 text-slate-400 transition", showOverrides && "rotate-180")} />
          </button>
          {showOverrides ? (
            <div className="divide-y divide-slate-100 border-t border-slate-100 dark:divide-white/5 dark:border-white/5">
              {resources.map((r) => {
                const o = override(r.id);
                const on = Boolean(o?.override_dp);
                const rm = o ? modeOf(o.dp_enabled, o.dp_percentage) : mode;
                return (
                  <div key={r.id} className="space-y-2.5 p-4">
                    <div className="flex items-center gap-3">
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900 dark:text-white">{r.name}</span>
                      <span className="text-xs text-slate-500">Aturan sendiri</span>
                      <Switch checked={on} onCheckedChange={(v) => patchOverride(r, { override_dp: v })} />
                    </div>
                    {on && o ? (
                      <div className="flex flex-wrap items-center gap-2">
                        {MODES.map((m) => (
                          <button
                            key={m.value}
                            type="button"
                            onClick={() => patchOverride(r, fieldsFor(m.value, o.dp_percentage))}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-semibold",
                              rm === m.value ? "border-blue-600 bg-blue-600 text-white" : "border-slate-200 text-slate-600 dark:border-white/10 dark:text-slate-300",
                            )}
                          >
                            {m.title}
                          </button>
                        ))}
                        {rm === "partial" ? (
                          <span className="flex items-center gap-1.5">
                            <Input
                              inputMode="numeric"
                              className="h-8 w-16"
                              value={o.dp_percentage ? String(o.dp_percentage) : ""}
                              onChange={(e) => patchOverride(r, { dp_percentage: pctInput(e.target.value) })}
                            />
                            <span className="text-sm font-bold">%</span>
                          </span>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {mode !== "none" ? (
        <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]">
          <label htmlFor="hold-minutes" className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Batas waktu bayar
          </label>
          <div className="mt-2.5 flex items-center gap-3">
            <Input
              id="hold-minutes"
              inputMode="numeric"
              className="w-28"
              value={s.payment_hold_minutes ? String(s.payment_hold_minutes) : ""}
              onChange={(e) =>
                setS((cur) => ({ ...cur, payment_hold_minutes: Math.min(1440, Number(e.target.value.replace(/[^\d]/g, "") || 0)) }))
              }
            />
            <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">menit</span>
          </div>
          <p className="mt-2 text-xs leading-relaxed text-slate-500">
            Slot ditahan selama ini menunggu pembayaran. Lewat dari itu tanpa bayar, booking batal otomatis dan slot
            dibuka lagi. Pakai transfer manual? Beri 30–60 menit supaya customer sempat transfer &amp; kirim bukti.
          </p>
        </div>
      ) : null}

      <div className="flex items-start gap-2 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-blue-600" />
        Kebijakan ini berlaku untuk semua resource, kecuali yang punya aturan sendiri di &ldquo;Atur per resource&rdquo;.
      </div>

      <div className="sticky bottom-0 -mx-4 bg-gradient-to-t from-[var(--background,#fff)] via-[var(--background,#fff)] to-transparent px-4 pb-4 pt-6">
        <Button
          onClick={() => (savedMode && savedMode !== mode ? setConfirmOpen(true) : void save())}
          disabled={saving}
          className="h-12 w-full rounded-xl text-[15px] font-bold"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan"}
        </Button>
      </div>

      <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Ganti ke &ldquo;{MODES.find((m) => m.value === mode)?.title}&rdquo;?</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-sm">
                <p>Yang berubah setelah disimpan:</p>
                <ul className="list-disc space-y-1 pl-5">
                  {MODE_EFFECTS[mode].map((line) => (
                    <li key={line}>{line}</li>
                  ))}
                  <li>Booking yang sudah dibuat tidak ikut berubah.</li>
                </ul>
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Batal</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setConfirmOpen(false);
                void save();
              }}
            >
              Saya paham, simpan
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
