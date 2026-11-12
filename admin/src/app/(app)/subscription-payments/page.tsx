"use client";

import { useEffect, useState } from "react";
import { toast } from "sonner";
import {
  getSubscriptionPaymentConfig,
  updateSubscriptionPaymentConfig,
  type SubscriptionPaymentConfig,
} from "@/lib/platform-admin";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

function Toggle({
  label,
  desc,
  value,
  onChange,
  disabled,
}: {
  label: string;
  desc: string;
  value: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChange(!value)}
      className="flex w-full items-start justify-between gap-3 rounded-xl border p-3 text-left transition hover:bg-muted/40 disabled:opacity-50"
    >
      <div>
        <div className="text-sm font-semibold">{label}</div>
        <div className="text-xs text-muted-foreground">{desc}</div>
      </div>
      <span
        className={`mt-0.5 inline-flex h-6 w-10 shrink-0 items-center rounded-full p-0.5 transition ${
          value ? "bg-primary" : "bg-muted"
        }`}
      >
        <span
          className={`h-5 w-5 rounded-full bg-white shadow transition ${value ? "translate-x-4" : ""}`}
        />
      </span>
    </button>
  );
}

export default function SubscriptionPaymentsPage() {
  const [cfg, setCfg] = useState<SubscriptionPaymentConfig | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    getSubscriptionPaymentConfig().then(setCfg).catch(() => setCfg(null));
  }, []);

  async function save(next: SubscriptionPaymentConfig) {
    setCfg(next);
    setSaving(true);
    try {
      const saved = await updateSubscriptionPaymentConfig(next);
      setCfg(saved);
      toast.success("Setelan pembayaran langganan tersimpan");
    } catch {
      toast.error("Gagal menyimpan setelan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="grid gap-4">
      <Card>
        <CardHeader>
          <CardTitle>Pembayaran Langganan</CardTitle>
          <CardDescription>
            Langganan tenant→Bookinaja ditagih lewat QRIS Xendit akun platform.
            Mode tes/live ditentukan oleh key Xendit di server; saklar &quot;Mode
            sandbox&quot; di bawah hanya menampilkan label &quot;demo&quot; ke tenant.
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3">
          {!cfg ? (
            <div className="text-sm text-muted-foreground">Memuat…</div>
          ) : (
            <>
              <Toggle
                label="Payment gateway (Xendit)"
                desc="Tampilkan jalur gateway otomatis ke tenant untuk bayar langganan."
                value={cfg.gateway_enabled}
                disabled={saving}
                onChange={(v) => save({ ...cfg, gateway_enabled: v })}
              />
              <Toggle
                label="Mode sandbox (label demo)"
                desc="Tampilkan peringatan &quot;masih demo&quot; di halaman bayar tenant. Matikan di produksi."
                value={cfg.gateway_is_sandbox}
                disabled={saving}
                onChange={(v) => save({ ...cfg, gateway_is_sandbox: v })}
              />
            </>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
