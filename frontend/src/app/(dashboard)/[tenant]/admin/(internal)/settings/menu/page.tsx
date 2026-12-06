"use client";

import { useEffect, useMemo, useState } from "react";
import {
  CalendarCheck,
  Check,
  Info,
  LayoutGrid,
  Loader2,
  Store,
  type LucideIcon,
} from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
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
import { cn } from "@/lib/utils";
import {
  defaultTenantProfile,
  type TenantProfile,
} from "@/app/(dashboard)/[tenant]/admin/(internal)/settings/bisnis/sections/types";

// Mode Aplikasi (mirror app_mode_settings.dart mobile): booking, kasir, atau
// keduanya. Tersimpan di booking_form_config (app_mode + pos_* + fnb_mode legacy).
type AppMode = "booking_pos" | "booking_only" | "pos_only";

const OPTIONS: { value: AppMode; label: string; desc: string; icon: LucideIcon }[] = [
  { value: "booking_pos", label: "Reservasi + Kasir", desc: "Booking dan kasir jalan bersamaan.", icon: LayoutGrid },
  { value: "booking_only", label: "Reservasi saja", desc: "Booking murni — tanpa kasir, menu, atau add-on.", icon: CalendarCheck },
  { value: "pos_only", label: "Kasir saja", desc: "Hanya kasir/POS. Booking hilang dari aplikasi.", icon: Store },
];

const MODE_EFFECTS: Record<AppMode, string[]> = {
  booking_pos: [
    "Menu Pesanan (booking) dan Kasir sama-sama aktif.",
    "Pelanggan bisa booking online dan pesan menu/add-on saat sesi.",
  ],
  booking_only: [
    "Menu Kasir, katalog menu & stok disembunyikan dari aplikasi.",
    "Pelanggan tidak bisa pesan menu/add-on saat sesi.",
  ],
  pos_only: [
    "Tab Booking & semua akses booking disembunyikan dari aplikasi.",
    "Halaman booking online tidak menerima booking baru.",
  ],
};

type ModeState = {
  mode: AppMode;
  posStandalone: boolean;
  posOnSession: boolean;
  posAddonOnSession: boolean;
};

function deriveState(profile: TenantProfile): ModeState {
  const cfg = profile.booking_form_config || {};
  let mode = cfg.app_mode as AppMode | undefined;
  let standalone = cfg.pos_standalone !== false;
  let onSession = cfg.pos_on_session !== false;
  const addonOnSession = cfg.pos_addon_on_session !== false;
  if (mode !== "booking_pos" && mode !== "booking_only" && mode !== "pos_only") {
    // Fallback ke fnb_mode legacy bila app_mode belum ada.
    switch (cfg.fnb_mode) {
      case "standalone":
        mode = "booking_pos";
        standalone = true;
        onSession = false;
        break;
      case "off":
        mode = "booking_only";
        standalone = false;
        onSession = false;
        break;
      default:
        mode = "booking_pos";
        standalone = true;
        onSession = true;
    }
  }
  return { mode, posStandalone: standalone, posOnSession: onSession, posAddonOnSession: addonOnSession };
}

export default function AppModeSettingsPage() {
  const [profile, setProfile] = useState<TenantProfile>(defaultTenantProfile);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [state, setState] = useState<ModeState>({
    mode: "booking_pos",
    posStandalone: true,
    posOnSession: true,
    posAddonOnSession: true,
  });

  useEffect(() => {
    api
      .get<TenantProfile>("/admin/profile")
      .then((res) => {
        const p = { ...defaultTenantProfile, ...(res.data || {}) };
        setProfile(p);
        setState(deriveState(p));
      })
      .catch(() => toast.error("Gagal memuat mode aplikasi"))
      .finally(() => setLoading(false));
  }, []);

  const savedState = useMemo(() => deriveState(profile), [profile]);
  const dirty =
    state.mode !== savedState.mode ||
    (state.mode === "booking_pos" &&
      (state.posStandalone !== savedState.posStandalone ||
        state.posOnSession !== savedState.posOnSession ||
        state.posAddonOnSession !== savedState.posAddonOnSession));

  const allKasirOff =
    state.mode === "booking_pos" &&
    !state.posStandalone &&
    !state.posOnSession &&
    !state.posAddonOnSession;

  // Ganti mode = perubahan besar → tampilkan dialog "efek perubahan" dulu.
  const requestSave = () => {
    if (state.mode !== savedState.mode) setConfirmOpen(true);
    else void save();
  };

  const save = async () => {
    setSaving(true);
    const legacyFnbMode =
      state.mode === "booking_only"
        ? "off"
        : state.mode === "pos_only"
          ? "standalone"
          : state.posOnSession
            ? "integrated"
            : "standalone";
    try {
      const nextProfile: TenantProfile = {
        ...profile,
        booking_form_config: {
          ...(profile.booking_form_config || {}),
          app_mode: state.mode,
          pos_standalone: state.posStandalone,
          pos_on_session: state.posOnSession,
          pos_addon_on_session: state.posAddonOnSession,
          fnb_mode: legacyFnbMode,
          controller_features: {
            ...(profile.booking_form_config?.controller_features || {}),
            enable_fnb: state.mode === "booking_pos" && state.posOnSession,
            enable_addons: state.mode === "booking_pos" && state.posAddonOnSession,
          },
        },
      };
      const res = await api.put("/admin/profile", nextProfile);
      setProfile({ ...defaultTenantProfile, ...(res.data?.data || nextProfile) });
      toast.success("Mode aplikasi disimpan");
      // Muat ulang agar gating booking/kasir/nav (appMode) langsung berubah.
      setTimeout(() => window.location.reload(), 700);
    } catch {
      toast.error("Gagal menyimpan mode aplikasi");
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-8 md:px-8">
        <div className="flex items-center gap-2 text-sm text-slate-400">
          <Loader2 className="h-4 w-4 animate-spin" /> Memuat mode aplikasi…
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-3xl space-y-5 px-4 py-8 md:px-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
          Mode Aplikasi
        </h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Pilih bagaimana aplikasi bekerja. Kamu bisa nyalakan booking, kasir, atau keduanya.
        </p>
      </div>

      <div className="space-y-3">
        {OPTIONS.map((o) => {
          const on = state.mode === o.value;
          const Icon = o.icon;
          const showToggles = on && o.value === "booking_pos";
          return (
            <div
              key={o.value}
              className={cn(
                "rounded-2xl border p-4 transition",
                on
                  ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:border-[rgba(74,141,255,0.4)] dark:bg-[rgba(74,141,255,0.08)]"
                  : "border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-950",
              )}
            >
              <button
                type="button"
                onClick={() => setState((s) => ({ ...s, mode: o.value }))}
                aria-pressed={on}
                className="flex w-full items-center gap-3 text-left"
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl",
                    on ? "bg-[var(--bookinaja-600)] text-white" : "bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300",
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className={cn("block text-sm font-semibold", on ? "text-[var(--bookinaja-700)] dark:text-[var(--bookinaja-200)]" : "text-slate-950 dark:text-white")}>
                    {o.label}
                  </span>
                  <span className="mt-0.5 block text-xs leading-5 text-slate-500 dark:text-slate-400">
                    {o.desc}
                  </span>
                </span>
                <span
                  className={cn(
                    "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border-2",
                    on ? "border-[var(--bookinaja-600)] bg-[var(--bookinaja-600)]" : "border-slate-300 dark:border-white/20",
                  )}
                >
                  {on ? <Check className="h-3 w-3 text-white" /> : null}
                </span>
              </button>

              {showToggles ? (
                <div className="mt-3 space-y-1 border-t border-[var(--bookinaja-200)] pt-3 dark:border-[rgba(74,141,255,0.2)]">
                  <GroupLabel>Kasir mandiri</GroupLabel>
                  <ToggleRow
                    title="Walk-in / customer"
                    subtitle="Transaksi kasir berdiri sendiri"
                    checked={state.posStandalone}
                    onChange={(v) => setState((s) => ({ ...s, posStandalone: v }))}
                  />
                  <GroupLabel className="pt-2">Saat sesi berjalan</GroupLabel>
                  <ToggleRow
                    title="Jual Menu"
                    subtitle="Tombol “Tambah Menu” di detail booking"
                    checked={state.posOnSession}
                    onChange={(v) => setState((s) => ({ ...s, posOnSession: v }))}
                  />
                  <ToggleRow
                    title="Tawarkan add-on"
                    subtitle="Tombol “Add-on” (layanan tambahan) di detail booking"
                    checked={state.posAddonOnSession}
                    onChange={(v) => setState((s) => ({ ...s, posAddonOnSession: v }))}
                  />
                  {allKasirOff ? (
                    <div className="mt-2 flex items-start gap-2 rounded-xl bg-amber-50 p-3 text-xs leading-5 text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">
                      <Info className="mt-0.5 h-4 w-4 shrink-0" />
                      <span>
                        Semua kasir dimatikan — mode ini praktis jadi reservasi saja. Pilih
                        “Reservasi saja” bila memang tak butuh kasir.
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}
      </div>

      <div className="flex justify-end">
        <AlertDialog open={confirmOpen} onOpenChange={setConfirmOpen}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Ganti ke &ldquo;{OPTIONS.find((o) => o.value === state.mode)?.label}&rdquo;?
              </AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2 text-sm">
                  <p>Yang berubah setelah disimpan:</p>
                  <ul className="list-disc space-y-1 pl-5">
                    {MODE_EFFECTS[state.mode].map((line) => (
                      <li key={line}>{line}</li>
                    ))}
                    <li>Data lama tetap aman di server. Kamu bisa ganti mode lagi kapan saja.</li>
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
        <Button
          onClick={requestSave}
          disabled={!dirty || saving}
          className="rounded-xl bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
        >
          {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
          {saving ? "Menyimpan…" : dirty ? "Simpan" : "Tersimpan"}
        </Button>
      </div>
    </main>
  );
}

function GroupLabel({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("px-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-400 dark:text-slate-500", className)}>
      {children}
    </div>
  );
}

function ToggleRow({
  title,
  subtitle,
  checked,
  onChange,
}: {
  title: string;
  subtitle: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <button
      type="button"
      onClick={() => onChange(!checked)}
      className="flex w-full items-center gap-3 rounded-lg px-1 py-2 text-left"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-slate-900 dark:text-slate-100">{title}</span>
        <span className="mt-0.5 block text-xs leading-4 text-slate-500 dark:text-slate-400">{subtitle}</span>
      </span>
      <Switch checked={checked} onCheckedChange={onChange} className="pointer-events-none" />
    </button>
  );
}
