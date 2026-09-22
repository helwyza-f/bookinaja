"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Check, X, Loader2, ExternalLink } from "lucide-react";
import {
  getSubscriptionPaymentConfig,
  updateSubscriptionPaymentConfig,
  getSubscriptionPayments,
  reviewSubscriptionPayment,
  type SubscriptionPaymentConfig,
  type SubscriptionPayment,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const STATUS_META: Record<string, { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }> = {
  awaiting_verification: { label: "Menunggu verifikasi", variant: "secondary" },
  pending: { label: "Belum bayar", variant: "outline" },
  paid: { label: "Lunas", variant: "default" },
  rejected: { label: "Ditolak", variant: "destructive" },
};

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

function ConfigCard() {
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
    <Card>
      <CardHeader>
        <CardTitle>Metode Pembayaran Langganan</CardTitle>
        <CardDescription>
          Atur cara tenant membayar langganan. Saat gateway prod belum siap,
          pakai QRIS Bookinaja (verifikasi manual). Jangan tampilkan gateway
          sandbox ke tenant tanpa peringatan.
        </CardDescription>
      </CardHeader>
      <CardContent className="grid gap-3">
        {!cfg ? (
          <div className="text-sm text-muted-foreground">Memuat…</div>
        ) : (
          <>
            <Toggle
              label="QRIS Bookinaja (manual)"
              desc="Tenant bayar ke QRIS platform lalu unggah bukti; kamu verifikasi di bawah."
              value={cfg.manual_qris_enabled}
              disabled={saving}
              onChange={(v) => save({ ...cfg, manual_qris_enabled: v })}
            />
            <Toggle
              label="Payment gateway (Midtrans/Xendit)"
              desc="Tampilkan jalur gateway otomatis ke tenant."
              value={cfg.gateway_enabled}
              disabled={saving}
              onChange={(v) => save({ ...cfg, gateway_enabled: v })}
            />
            <Toggle
              label="Gateway masih sandbox"
              desc="Jika aktif, tenant melihat peringatan 'masih demo, belum bisa dipakai' pada opsi gateway."
              value={cfg.gateway_is_sandbox}
              disabled={saving || !cfg.gateway_enabled}
              onChange={(v) => save({ ...cfg, gateway_is_sandbox: v })}
            />
          </>
        )}
      </CardContent>
    </Card>
  );
}

export default function SubscriptionPaymentsPage() {
  const [status, setStatus] = useState("awaiting_verification");
  const { data, isLoading, mutate } = useSWR(["sub-pay", status], () =>
    getSubscriptionPayments(status),
    { refreshInterval: 10000, revalidateOnFocus: true },
  );
  const [busy, setBusy] = useState<string | null>(null);

  const items = useMemo(() => data || [], [data]);

  async function act(order: SubscriptionPayment, action: "approve" | "reject") {
    if (action === "reject" && !confirm(`Tolak tagihan ${order.tenant_name}?`)) return;
    setBusy(order.order_id);
    try {
      await reviewSubscriptionPayment(order.order_id, action, "");
      toast.success(action === "approve" ? "Langganan diaktifkan" : "Tagihan ditolak");
      void mutate();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal memproses");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-4">
      <ConfigCard />

      <div className="flex items-center gap-3">
        <span className="text-sm text-muted-foreground">Filter status</span>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-56">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="awaiting_verification">Menunggu verifikasi</SelectItem>
            <SelectItem value="paid">Lunas</SelectItem>
            <SelectItem value="rejected">Ditolak</SelectItem>
            <SelectItem value="all">Semua</SelectItem>
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          {isLoading ? (
            <div className="p-6 text-sm text-muted-foreground">Memuat…</div>
          ) : items.length === 0 ? (
            <div className="p-6 text-center text-sm text-muted-foreground">
              Tidak ada tagihan langganan.
            </div>
          ) : (
            <div className="divide-y">
              {items.map((o) => {
                const meta = STATUS_META[o.status] || { label: o.status, variant: "outline" as const };
                return (
                  <div key={o.order_id} className="flex flex-wrap items-center gap-3 p-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold">{o.tenant_name || o.tenant_slug}</span>
                        <Badge variant={meta.variant}>{meta.label}</Badge>
                      </div>
                      <div className="text-xs text-muted-foreground">
                        {o.plan.toUpperCase()} · {o.billing_interval} · {formatDateTime(o.created_at)}
                      </div>
                      {o.payer_note ? (
                        <div className="mt-0.5 text-xs text-muted-foreground">Catatan: {o.payer_note}</div>
                      ) : null}
                    </div>
                    <div className="text-right font-semibold tabular-nums">{formatIDR(o.amount)}</div>
                    {o.proof_url ? (
                      <a
                        href={o.proof_url}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        <ExternalLink className="h-3.5 w-3.5" /> Bukti
                      </a>
                    ) : (
                      <span className="text-xs text-muted-foreground">Belum ada bukti</span>
                    )}
                    {o.status === "awaiting_verification" ? (
                      <div className="flex gap-2">
                        <Button size="sm" disabled={busy !== null} onClick={() => act(o, "approve")}>
                          {busy === o.order_id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          Verifikasi
                        </Button>
                        <Button
                          size="sm"
                          variant="destructive"
                          disabled={busy !== null}
                          onClick={() => act(o, "reject")}
                        >
                          <X className="h-4 w-4" /> Tolak
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
