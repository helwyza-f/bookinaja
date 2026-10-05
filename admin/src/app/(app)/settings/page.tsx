"use client";

import useSWR from "swr";
import { useState } from "react";
import { toast } from "sonner";
import { CheckCircle2, XCircle, Loader2 } from "lucide-react";
import {
  getPlatformPaymentGateway,
  updatePlatformPaymentGateway,
} from "@/lib/platform-admin";
import { formatDateTime } from "@/lib/format";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { AppVersionCard } from "@/components/app-version-card";
import { SupportSettingsCard } from "@/components/support-settings-card";
import { QrisBookinajaSettingsCard } from "@/components/qris-bookinaja-settings-card";
import { QrisTermsSettingsCard } from "@/components/qris-terms-settings-card";

const GATEWAYS: { value: "midtrans" | "xendit"; label: string }[] = [
  { value: "midtrans", label: "Midtrans" },
  { value: "xendit", label: "Xendit" },
];

export default function SettingsPage() {
  const { data, isLoading, mutate } = useSWR(
    "payment-gateway",
    getPlatformPaymentGateway,
  );
  const [saving, setSaving] = useState<string | null>(null);

  async function choose(gw: "midtrans" | "xendit") {
    if (gw === data?.active_gateway) return;
    setSaving(gw);
    try {
      await updatePlatformPaymentGateway(gw);
      toast.success(`Gateway langganan diubah ke ${gw}`);
      mutate();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal mengubah gateway";
      toast.error(msg);
    } finally {
      setSaving(null);
    }
  }

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <Card>
        <CardHeader>
          <CardTitle>Gateway Pembayaran Langganan</CardTitle>
          <CardDescription>
            Gateway yang dipakai tenant saat membayar langganan (subscription)
            Bookinaja. Aktif:{" "}
            <span className="font-medium capitalize text-foreground">
              {data?.active_gateway || "-"}
            </span>
          </CardDescription>
        </CardHeader>
        <CardContent className="grid gap-3 sm:grid-cols-2">
          {GATEWAYS.map((g) => {
            const active = data?.active_gateway === g.value;
            const configured =
              g.value === "midtrans"
                ? data?.midtrans_configured
                : data?.xendit_configured;
            return (
              <button
                key={g.value}
                disabled={isLoading || saving !== null}
                onClick={() => choose(g.value)}
                className={cn(
                  "flex flex-col items-start gap-2 rounded-lg border p-4 text-left transition-colors",
                  active
                    ? "border-primary bg-primary/5"
                    : "hover:bg-accent",
                )}
              >
                <div className="flex w-full items-center justify-between">
                  <span className="font-semibold">{g.label}</span>
                  {saving === g.value ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : active ? (
                    <CheckCircle2 className="h-4 w-4 text-primary" />
                  ) : null}
                </div>
                <span
                  className={cn(
                    "inline-flex items-center gap-1 text-xs",
                    configured ? "text-emerald-600" : "text-muted-foreground",
                  )}
                >
                  {configured ? (
                    <>
                      <CheckCircle2 className="h-3 w-3" /> Terkonfigurasi
                    </>
                  ) : (
                    <>
                      <XCircle className="h-3 w-3" /> Key belum di-set di server
                    </>
                  )}
                </span>
              </button>
            );
          })}
        </CardContent>
      </Card>

      {data?.updated_at && (
        <p className="text-xs text-muted-foreground">
          Gateway terakhir diperbarui: {formatDateTime(data.updated_at)}
        </p>
      )}

      <QrisBookinajaSettingsCard />

      <QrisTermsSettingsCard />

      <AppVersionCard />

      <SupportSettingsCard />
    </div>
  );
}
