"use client";

import { useEffect, useState } from "react";
import type { AxiosError } from "axios";
import { Info, Save, Wallet } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";

// Setelan Cash Drawer & Sesi Kas — mirror mobile `cash_drawer_settings_screen.dart`.
// Sepenuhnya opt-in, default MATI. Tersimpan server-side (GET/PUT /admin/cash/settings)
// & dipakai POS mobile (buka laci via printer thermal). Web tak menggerakkan hardware,
// jadi tombol "tes buka laci" tak ada di sini — cukup konfigurasi kebijakannya.

type CashSettings = {
  cash_drawer_enabled: boolean;
  cash_drawer_pin: 2 | 5;
  cash_drawer_open_on_cash: boolean;
  cash_drawer_open_on_print: boolean;
  cash_session_enabled: boolean;
  cash_session_require_daily_close: boolean;
};

const DEFAULTS: CashSettings = {
  cash_drawer_enabled: false,
  cash_drawer_pin: 2,
  cash_drawer_open_on_cash: true,
  cash_drawer_open_on_print: false,
  cash_session_enabled: false,
  cash_session_require_daily_close: false,
};

export default function CashDrawerSettingsPage() {
  const [settings, setSettings] = useState<CashSettings>(DEFAULTS);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      try {
        const res = await api.get("/admin/cash/settings");
        const d = res.data || {};
        setSettings({
          cash_drawer_enabled: Boolean(d.cash_drawer_enabled),
          cash_drawer_pin: d.cash_drawer_pin === 5 ? 5 : 2,
          cash_drawer_open_on_cash:
            d.cash_drawer_open_on_cash === undefined || d.cash_drawer_open_on_cash === null
              ? true
              : Boolean(d.cash_drawer_open_on_cash),
          cash_drawer_open_on_print: Boolean(d.cash_drawer_open_on_print),
          cash_session_enabled: Boolean(d.cash_session_enabled),
          cash_session_require_daily_close: Boolean(d.cash_session_require_daily_close),
        });
      } catch {
        toast.error("Gagal memuat setelan cash drawer");
      } finally {
        setLoading(false);
      }
    };
    void load();
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      await api.put("/admin/cash/settings", {
        cash_drawer_enabled: settings.cash_drawer_enabled,
        cash_drawer_pin: settings.cash_drawer_pin === 5 ? 5 : 2,
        cash_drawer_open_on_cash: settings.cash_drawer_open_on_cash,
        cash_drawer_open_on_print: settings.cash_drawer_open_on_print,
        cash_session_enabled: settings.cash_session_enabled,
        cash_session_require_daily_close: settings.cash_session_require_daily_close,
      });
      toast.success("Setelan cash drawer disimpan");
    } catch (error) {
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal menyimpan setelan");
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="mx-auto max-w-3xl space-y-4">
        <div className="h-24 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-64 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
        <div className="h-40 animate-pulse rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <div className="flex items-start gap-3">
          <div className="rounded-xl bg-blue-50 p-2 text-blue-600 dark:bg-blue-500/10 dark:text-blue-300">
            <Wallet className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">Cash Drawer</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Fitur opsional untuk bisnis yang punya laci kas. Kalau tak diaktifkan, kasir
              berjalan seperti biasa tanpa perubahan apa pun.
            </p>
          </div>
        </div>
      </Card>

      <div className="flex items-start gap-2.5 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" />
        <span>
          Laci kas terhubung ke printer thermal (kabel RJ11) lewat aplikasi kasir di HP/tablet.
          Setelan di sini tersimpan untuk seluruh perangkat; buka laci fisik hanya bekerja dari
          aplikasi mobile yang terhubung printer.
        </span>
      </div>

      {/* LACI KAS (HARDWARE) */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Laci kas (hardware)
        </p>
        <div className="space-y-4">
          <ToggleRow
            title="Aktifkan laci kas"
            desc="Laci terhubung ke printer thermal (kabel RJ11)."
            checked={settings.cash_drawer_enabled}
            onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_enabled: v }))}
          />

          <div
            className={cn(
              "space-y-4 transition-opacity",
              settings.cash_drawer_enabled ? "opacity-100" : "pointer-events-none opacity-50",
            )}
          >
            <div className="rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-semibold text-slate-900 dark:text-white">
                    Pin sinyal laci
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Kebanyakan laci pakai pin 2. Ganti ke 5 kalau tak terbuka.
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {[2, 5].map((pin) => {
                    const active = settings.cash_drawer_pin === pin;
                    return (
                      <button
                        key={pin}
                        type="button"
                        onClick={() =>
                          setSettings((c) => ({ ...c, cash_drawer_pin: pin as 2 | 5 }))
                        }
                        className={cn(
                          "rounded-full border px-4 py-1.5 text-sm font-bold transition-colors",
                          active
                            ? "border-blue-500 bg-blue-500 text-white"
                            : "border-slate-200 bg-white text-slate-500 hover:border-slate-300 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300",
                        )}
                      >
                        Pin {pin}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <ToggleRow
              title="Buka otomatis saat bayar tunai"
              desc="Laci pop begitu pembayaran tunai selesai."
              checked={settings.cash_drawer_open_on_cash}
              onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_open_on_cash: v }))}
            />
            <ToggleRow
              title="Buka otomatis saat cetak struk"
              desc="Laci pop tiap struk dicetak."
              checked={settings.cash_drawer_open_on_print}
              onChange={(v) => setSettings((c) => ({ ...c, cash_drawer_open_on_print: v }))}
            />
          </div>
        </div>
      </Card>

      {/* SESI KAS / SHIFT */}
      <Card className="rounded-[1.75rem] border-slate-200 bg-white p-6 dark:border-white/10 dark:bg-[#0f0f17]">
        <p className="mb-4 text-xs font-semibold uppercase tracking-wide text-slate-400">
          Sesi kas / shift
        </p>
        <div className="space-y-4">
          <ToggleRow
            title="Aktifkan sesi kas (shift)"
            desc="Catat modal awal, kas masuk/keluar, dan selisih saat tutup shift."
            checked={settings.cash_session_enabled}
            onChange={(v) => setSettings((c) => ({ ...c, cash_session_enabled: v }))}
          />
          <div
            className={cn(
              "transition-opacity",
              settings.cash_session_enabled ? "opacity-100" : "pointer-events-none opacity-50",
            )}
          >
            <ToggleRow
              title="Wajib tutup buku tiap hari"
              desc="Kasir diingatkan menutup sesi bila terlewat ganti hari, sehingga tiap hari punya laporan tutup buku."
              checked={settings.cash_session_require_daily_close}
              onChange={(v) =>
                setSettings((c) => ({ ...c, cash_session_require_daily_close: v }))
              }
            />
          </div>
        </div>
      </Card>

      <div className="flex justify-end">
        <Button onClick={() => void save()} disabled={saving} className="gap-2">
          <Save className="h-4 w-4" />
          {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>
    </div>
  );
}

function ToggleRow({
  title,
  desc,
  checked,
  onChange,
}: {
  title: string;
  desc: string;
  checked: boolean;
  onChange: (v: boolean) => void;
}) {
  return (
    <div className="flex items-center justify-between gap-4 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
      <div>
        <div className="text-sm font-semibold text-slate-900 dark:text-white">{title}</div>
        <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{desc}</div>
      </div>
      <Switch checked={checked} onCheckedChange={onChange} />
    </div>
  );
}
