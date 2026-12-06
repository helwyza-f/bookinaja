"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Save, Loader2 } from "lucide-react";
import {
  getBillingLifecycle,
  updateBillingLifecycle,
  type BillingLifecycle,
} from "@/lib/platform-admin";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export default function LifecyclePage() {
  const { data, isLoading, mutate } = useSWR("billing-lifecycle", getBillingLifecycle);
  const [draft, setDraft] = useState<BillingLifecycle>({
    trial_days: 60,
    grace_friction_day: 8,
    grace_lock_day: 15,
  });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) {
      setDraft({
        trial_days: data.trial_days,
        grace_friction_day: data.grace_friction_day,
        grace_lock_day: data.grace_lock_day,
      });
    }
  }, [data]);

  function setVal(key: keyof BillingLifecycle, val: string) {
    const n = Math.max(0, Math.round(Number(val) || 0));
    setDraft((d) => ({ ...d, [key]: n }));
  }

  const invalid =
    draft.trial_days < 1 ||
    draft.grace_friction_day < 1 ||
    draft.grace_lock_day <= draft.grace_friction_day;

  async function save() {
    if (invalid) {
      toast.error("Nilai tidak valid: trial ≥ 1, dan 1 ≤ friksi < lock.");
      return;
    }
    setSaving(true);
    try {
      await updateBillingLifecycle(draft);
      toast.success("Konfigurasi trial & grace disimpan");
      mutate();
    } catch {
      toast.error("Gagal menyimpan konfigurasi");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Berlaku runtime untuk tenant baru (durasi trial) & perhitungan fase
          grace. Tersimpan tanpa perlu deploy.
        </p>
        <Button onClick={save} disabled={saving || isLoading || invalid}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Simpan
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        <Card>
          <CardHeader>
            <CardTitle>Durasi trial</CardTitle>
            <CardDescription>
              Lama tenant baru mencicipi paket Pro penuh sebelum turun ke Free.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Label>Hari</Label>
            <Input
              type="number"
              min={1}
              value={draft.trial_days}
              onChange={(e) => setVal("trial_days", e.target.value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Mulai friksi</CardTitle>
            <CardDescription>
              Hari ke-berapa setelah langganan lewat, tenant mulai tak bisa buat
              item baru (katalog beku).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Label>Hari sejak lewat</Label>
            <Input
              type="number"
              min={1}
              value={draft.grace_friction_day}
              onChange={(e) => setVal("grace_friction_day", e.target.value)}
            />
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Lock</CardTitle>
            <CardDescription>
              Hari ke-berapa akun dikunci ke Free (transaksi baru diblokir; harus
              &gt; hari friksi).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1.5">
            <Label>Hari sejak lewat</Label>
            <Input
              type="number"
              min={draft.grace_friction_day + 1}
              value={draft.grace_lock_day}
              onChange={(e) => setVal("grace_lock_day", e.target.value)}
            />
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Cara kerja fase grace</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm text-muted-foreground">
          <p>
            <span className="font-medium text-foreground">Aktif / trial:</span>{" "}
            fitur penuh sesuai plan.
          </p>
          <p>
            <span className="font-medium text-foreground">
              Soft (hari 0–{draft.grace_friction_day - 1} setelah lewat):
            </span>{" "}
            masih fitur penuh - masa tenggang halus.
          </p>
          <p>
            <span className="font-medium text-foreground">
              Friksi (hari {draft.grace_friction_day}–{draft.grace_lock_day - 1}):
            </span>{" "}
            turun ke Free - tak bisa buat item baru, tapi transaksi masih jalan.
          </p>
          <p>
            <span className="font-medium text-foreground">
              Lock (hari ≥ {draft.grace_lock_day}):
            </span>{" "}
            transaksi baru diblokir; hanya rampungkan yang berjalan.
          </p>
          {invalid && (
            <p className="text-destructive">
              Nilai tidak valid: trial ≥ 1, dan 1 ≤ friksi &lt; lock.
            </p>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
