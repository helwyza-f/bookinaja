"use client";

import { useEffect, useMemo, useState } from "react";
import type { AxiosError } from "axios";
import { Circle, CircleDot, Info, Loader2, Minus, Plus } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

type CancellationSettings = {
  customer_cancel_enabled: boolean;
  cutoff_hours: number;
  refund_mode: "forfeit" | "full";
  require_reason: boolean;
  allowed_statuses: string;
};

const DEFAULTS: CancellationSettings = {
  customer_cancel_enabled: false,
  cutoff_hours: 0,
  refund_mode: "forfeit",
  require_reason: false,
  allowed_statuses: "pending,confirmed",
};




export default function CancellationSettingsPage() {
  const [settings, setSettings] = useState<CancellationSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  const allowed = useMemo(
    () =>
      new Set(
        (settings.allowed_statuses || "")
          .split(",")
          .map((s) => s.trim().toLowerCase())
          .filter(Boolean),
      ),
    [settings.allowed_statuses],
  );

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.get("/admin/cancellation-settings");
        const data = res.data || {};
        setSettings({
          customer_cancel_enabled: Boolean(data.customer_cancel_enabled),
          cutoff_hours: Number(data.cutoff_hours ?? 0),
          refund_mode: data.refund_mode === "full" ? "full" : "forfeit",
          require_reason: Boolean(data.require_reason),
          allowed_statuses: String(data.allowed_statuses || DEFAULTS.allowed_statuses),
        });
      } catch {
        toast.error("Gagal memuat kebijakan pembatalan");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);


  const save = async () => {
    if (settings.customer_cancel_enabled && allowed.size === 0) {
      toast.error("Pilih minimal satu status yang boleh dibatalkan.");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        customer_cancel_enabled: settings.customer_cancel_enabled,
        cutoff_hours: Number(settings.cutoff_hours || 0),
        refund_mode: settings.refund_mode,
        require_reason: settings.require_reason,
        allowed_statuses: settings.allowed_statuses || DEFAULTS.allowed_statuses,
      };
      await api.put("/admin/cancellation-settings", payload);
      toast.success("Kebijakan pembatalan diperbarui");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan kebijakan pembatalan");
    } finally {
      setSaving(false);
    }
  };

  const set = <K extends keyof CancellationSettings>(k: K, v: CancellationSettings[K]) =>
    setSettings((c) => ({ ...c, [k]: v }));
  const cutoff = (d: number) => set("cutoff_hours", Math.min(168, Math.max(0, settings.cutoff_hours + d)));

  if (loading) {
    return (
      <div className="mx-auto max-w-xl space-y-4">
        <div className="h-20 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-48 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  // Tata letak mirror cancellation_settings.dart mobile.
  return (
    <div className="mx-auto max-w-xl space-y-4">
      <h1 className="text-lg font-bold text-slate-950 dark:text-white">Kebijakan Pembatalan</h1>

      <Box>
        <SwitchRow
          title="Izinkan customer batalkan sendiri"
          sub="Kalau mati, hanya admin yang bisa membatalkan."
          checked={settings.customer_cancel_enabled}
          onChange={(v) => set("customer_cancel_enabled", v)}
        />
      </Box>

      <div>
        <SectionLabel>Batas waktu</SectionLabel>
        <Box className="flex items-center gap-3">
          <span className="flex-1 text-sm text-slate-900 dark:text-white">Tak bisa cancel jika kurang dari …</span>
          <StepBtn onClick={() => cutoff(-1)} aria-label="Kurangi">
            <Minus className="h-4 w-4" />
          </StepBtn>
          <span className="min-w-[64px] text-center text-[15px] font-extrabold text-slate-950 dark:text-white">
            {settings.cutoff_hours} jam
          </span>
          <StepBtn onClick={() => cutoff(1)} aria-label="Tambah">
            <Plus className="h-4 w-4" />
          </StepBtn>
        </Box>
        <p className="mt-1.5 px-1 text-xs text-slate-500">
          {settings.cutoff_hours === 0
            ? "Bisa dibatalkan kapan saja."
            : "Contoh: 24 = tak bisa cancel < 24 jam sebelum mulai."}
        </p>
      </div>

      <div>
        <SectionLabel>Refund DP</SectionLabel>
        <div className="grid grid-cols-2 gap-2.5">
          {(
            [
              ["forfeit", "DP hangus"],
              ["full", "DP kembali penuh"],
            ] as const
          ).map(([v, label]) => {
            const on = settings.refund_mode === v;
            return (
              <button
                key={v}
                type="button"
                onClick={() => set("refund_mode", v)}
                className={cn(
                  "flex items-center gap-2 rounded-xl border px-3 py-3.5 text-left text-sm font-bold transition",
                  on
                    ? "border-blue-600 bg-blue-50 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300"
                    : "border-slate-200 bg-white text-slate-600 dark:border-white/10 dark:bg-[#0f0f17] dark:text-slate-300",
                )}
              >
                {on ? <CircleDot className="h-[18px] w-[18px]" /> : <Circle className="h-[18px] w-[18px] text-slate-400" />}
                {label}
              </button>
            );
          })}
        </div>
      </div>

      <Box>
        <SwitchRow
          title="Wajib isi alasan pembatalan"
          sub="Customer harus tulis alasan saat membatalkan."
          checked={settings.require_reason}
          onChange={(v) => set("require_reason", v)}
        />
      </Box>

      <div className="flex items-start gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-3 text-xs text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
        <Info className="mt-0.5 h-[18px] w-[18px] shrink-0 text-slate-400" />
        Hanya booking pending/terkonfirmasi yang bisa dibatalkan. Sesi yang sudah berjalan harus diakhiri.
      </div>

      <div className="sticky bottom-0 -mx-4 bg-gradient-to-t from-[var(--background,#fff)] via-[var(--background,#fff)] to-transparent px-4 pb-4 pt-6">
        <Button onClick={() => void save()} disabled={saving} className="h-12 w-full rounded-xl text-[15px] font-bold">
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : "Simpan"}
        </Button>
      </div>
    </div>
  );
}

function Box({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div className={cn("rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0f0f17]", className)}>
      {children}
    </div>
  );
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="mb-2 px-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">{children}</div>;
}

function SwitchRow({
  title,
  sub,
  checked,
  onChange,
}: {
  title: string;
  sub: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center gap-3">
      <div className="min-w-0 flex-1">
        <div className="text-sm font-bold text-slate-950 dark:text-white">{title}</div>
        <div className="mt-0.5 text-xs text-slate-500">{sub}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}

function StepBtn(props: React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      {...props}
      className="flex h-[38px] w-[38px] items-center justify-center rounded-[10px] border border-slate-200 bg-slate-50 text-slate-900 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5 dark:text-white"
    />
  );
}
