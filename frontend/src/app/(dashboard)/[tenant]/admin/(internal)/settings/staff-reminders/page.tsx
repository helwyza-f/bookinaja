"use client";

// Pengingat sesi untuk staff — push ke HP admin/staff (app Bookinaja) N menit
// sebelum sesi booking mulai. Opt-in per tenant.

import { useEffect, useState } from "react";
import { BellRing, Smartphone } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";

type Settings = { enabled: boolean; offsets: number[] };

const OPTIONS: { value: number; label: string }[] = [
  { value: 15, label: "15 menit" },
  { value: 30, label: "30 menit" },
  { value: 60, label: "1 jam" },
  { value: 120, label: "2 jam" },
  { value: 1440, label: "1 hari" },
];

export default function StaffRemindersPage() {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);

  const load = () => {
    setLoadFailed(false);
    api
      .get("/admin/staff-reminders")
      .then((res) => setSettings(res.data?.settings ?? { enabled: false, offsets: [60] }))
      .catch(() => setLoadFailed(true));
  };
  useEffect(load, []);

  const update = (next: Settings) => {
    setSettings(next);
    setDirty(true);
  };

  const toggleOffset = (v: number) => {
    if (!settings) return;
    const has = settings.offsets.includes(v);
    update({ ...settings, offsets: has ? settings.offsets.filter((o) => o !== v) : [...settings.offsets, v] });
  };

  const save = async () => {
    if (!settings) return;
    if (settings.enabled && settings.offsets.length === 0) {
      toast.error("Pilih minimal satu waktu pengingat");
      return;
    }
    setSaving(true);
    try {
      const res = await api.put("/admin/staff-reminders", settings);
      setSettings(res.data?.settings ?? settings);
      setDirty(false);
      toast.success("Pengaturan pengingat disimpan");
    } catch {
      toast.error("Gagal menyimpan pengaturan pengingat");
    } finally {
      setSaving(false);
    }
  };

  if (loadFailed) {
    return (
      <Card className="mx-auto max-w-2xl p-8 text-center">
        <p className="font-semibold">Gagal memuat pengaturan pengingat</p>
        <Button className="mt-4" variant="outline" onClick={load}>
          Coba lagi
        </Button>
      </Card>
    );
  }

  if (settings === null) {
    return (
      <div className="mx-auto max-w-2xl space-y-4 pb-24" aria-busy="true">
        <Skeleton className="h-6 w-48" />
        <Skeleton className="h-4 w-80 max-w-full" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-36 w-full rounded-xl" />
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-2xl space-y-4 pb-24">
      <div>
        <h1 className="text-xl font-bold text-slate-950 dark:text-white">Pengingat sesi</h1>
        <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
          Kirim notifikasi ke HP admin & staff sebelum sesi booking dimulai, supaya tim siap tepat waktu.
        </p>
      </div>

      <Card className="flex items-start gap-4 p-5">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-blue-50 text-blue-600 dark:bg-blue-500/10">
          <BellRing className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="font-semibold text-slate-950 dark:text-white">Aktifkan pengingat untuk staff</p>
          <p className="mt-0.5 text-sm text-slate-500 dark:text-slate-400">
            Contoh: &ldquo;Pengingat: Studio 3 1 jam lagi — Mulai 16:00 · Nama customer&rdquo;
          </p>
        </div>
        <Switch
          checked={settings.enabled}
          onCheckedChange={(v) => update({ ...settings, enabled: v, offsets: v && settings.offsets.length === 0 ? [60] : settings.offsets })}
          aria-label="Aktifkan pengingat sesi"
        />
      </Card>

      <Card className={cn("space-y-3 p-5", !settings.enabled && "pointer-events-none opacity-50")}>
        <div>
          <p className="font-semibold text-slate-950 dark:text-white">Kirim pengingat</p>
          <p className="text-sm text-slate-500 dark:text-slate-400">Bisa pilih lebih dari satu.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {OPTIONS.map((o) => {
            const on = settings.offsets.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                onClick={() => toggleOffset(o.value)}
                aria-pressed={on}
                className={cn(
                  "rounded-full border px-4 py-2 text-sm font-medium transition-colors",
                  on
                    ? "border-blue-600 bg-blue-600 text-white"
                    : "border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200",
                )}
              >
                {o.label} sebelum
              </button>
            );
          })}
        </div>
      </Card>

      <Card className="flex items-start gap-3 p-4 text-sm text-slate-600 dark:text-slate-300">
        <Smartphone className="mt-0.5 h-4 w-4 shrink-0" />
        <p>
          Notifikasi dikirim ke semua admin & staff yang login di aplikasi Bookinaja (Android/iOS) dengan izin
          notifikasi aktif. Berlaku untuk booking yang menunggu pembayaran maupun yang sudah dikonfirmasi.
        </p>
      </Card>

      <div className="sticky bottom-4 flex justify-end">
        <Button onClick={save} disabled={!dirty || saving}>
          {saving ? "Menyimpan..." : "Simpan"}
        </Button>
      </div>
    </div>
  );
}
