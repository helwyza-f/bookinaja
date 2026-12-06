"use client";

// Kartu langganan tenant di detail tenant admin: status + paket + masa berlaku,
// ubah paket, ubah/perpanjang tanggal berakhir, dan riwayat (order langganan +
// perubahan manual admin).

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import {
  getPlatformTenantSubscriptions,
  setPlatformTenantPeriodEnd,
  setPlatformTenantPlan,
  type PlatformTenant,
} from "@/lib/platform-admin";
import { formatDate, formatDateTime, formatIDR } from "@/lib/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

// "lifetime" = Pro tanpa tanggal berakhir (dijual manual via konsultasi).
const PLANS = ["free", "trial", "starter", "pro", "lifetime"] as const;

type Sub = Pick<
  PlatformTenant,
  "plan" | "subscription_status" | "subscription_current_period_start" | "subscription_current_period_end" | "lifetime_deal"
>;

function planValue(x?: Sub) {
  if (!x?.plan) return "";
  if (x.plan !== "free" && x.lifetime_deal) return "lifetime";
  if (x.subscription_status === "active" && !x.subscription_current_period_end) return "lifetime";
  if (x.subscription_status === "trial") return "trial";
  return x.plan;
}

function subState(x?: Sub): { label: string; tone: "ok" | "warn" | "bad" | "muted"; daysLeft: number | null } {
  if (!x?.plan) return { label: "-", tone: "muted", daysLeft: null };
  if (x.plan === "free") return { label: "Free", tone: "muted", daysLeft: null };
  if (x.subscription_status === "suspended") return { label: "Suspended", tone: "bad", daysLeft: null };
  const end = x.subscription_current_period_end;
  if (!end) return x.subscription_status === "active" ? { label: "Lifetime", tone: "ok", daysLeft: null } : { label: "Tidak aktif", tone: "bad", daysLeft: null };
  const daysLeft = Math.ceil((new Date(end).getTime() - Date.now()) / 86_400_000);
  if (x.lifetime_deal) {
    // Lifetime dengan batas pelunasan: lewat tenggat → grace biasa.
    if (daysLeft < 0) return { label: "Lifetime · lewat tenggat", tone: "bad", daysLeft };
    return { label: "Lifetime · belum lunas", tone: daysLeft <= 7 ? "warn" : "ok", daysLeft };
  }
  if (daysLeft < 0) return { label: "Kedaluwarsa", tone: "bad", daysLeft };
  const trial = x.subscription_status === "trial";
  return { label: trial ? "Trial" : "Aktif", tone: daysLeft <= 7 ? "warn" : "ok", daysLeft };
}

const TONE: Record<string, string> = {
  ok: "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400",
  warn: "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400",
  bad: "border-rose-500/40 bg-rose-500/10 text-rose-700 dark:text-rose-400",
  muted: "",
};

const ORDER_STATUS: Record<string, string> = {
  paid: "Lunas",
  settlement: "Lunas",
  capture: "Lunas",
  pending: "Menunggu",
  expired: "Kedaluwarsa",
  cancelled: "Dibatalkan",
  denied: "Ditolak",
  failed: "Gagal",
};

function toDateInput(iso?: string | null) {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  // Tanggal kalender WIB.
  return new Date(d.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

function addDays(base: string, days: number) {
  const from = base && new Date(base) > new Date() ? new Date(base) : new Date();
  return toDateInput(new Date(from.getTime() + days * 86_400_000).toISOString());
}

export function TenantSubscriptionCard({ tenantId, sub, onChanged }: { tenantId: string; sub?: Sub; onChanged: () => void }) {
  const { data: history, mutate: mutateHistory } = useSWR(["tenant-subscriptions", tenantId], () =>
    getPlatformTenantSubscriptions(tenantId),
  );
  const [saving, setSaving] = useState(false);
  const [endDraft, setEndDraft] = useState<string | null>(null);
  const state = subState(sub);
  const isFree = sub?.plan === "free";
  const isLifetime = planValue(sub) === "lifetime";
  // Lifetime + tanggal = batas pelunasan; Lifetime tanpa tanggal = lunas.
  const lifetimePending = isLifetime && Boolean(sub?.subscription_current_period_end);
  const endValue = endDraft ?? toDateInput(sub?.subscription_current_period_end);

  async function refresh() {
    onChanged();
    await mutateHistory();
  }

  async function changePlan(plan: string) {
    setSaving(true);
    try {
      await setPlatformTenantPlan(tenantId, plan as (typeof PLANS)[number]);
      toast.success(`Paket diubah ke ${plan}`);
      setEndDraft(null);
      await refresh();
    } catch {
      toast.error("Gagal mengubah paket");
    } finally {
      setSaving(false);
    }
  }

  async function saveEnd(value: string) {
    if (!value) return;
    setSaving(true);
    try {
      await setPlatformTenantPeriodEnd(tenantId, value);
      toast.success(`Berlaku sampai ${formatDate(value)}`);
      setEndDraft(null);
      await refresh();
    } catch (e) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(msg || "Gagal mengubah tanggal");
    } finally {
      setSaving(false);
    }
  }

  const orders = history?.orders ?? [];
  const changes = history?.admin_changes ?? [];

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-base">Langganan</CardTitle>
        <CardDescription>Status, masa berlaku, dan riwayat langganan tenant. Perubahan di sini tercatat.</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6 text-sm">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <Field label="Status">
            <Badge variant="outline" className={TONE[state.tone]}>
              {state.label}
            </Badge>
          </Field>
          <Field label="Paket">
            <Select value={planValue(sub) || undefined} onValueChange={changePlan} disabled={saving}>
              <SelectTrigger className="h-9 w-full capitalize">
                <SelectValue placeholder="Pilih paket" />
              </SelectTrigger>
              <SelectContent>
                {PLANS.map((p) => (
                  <SelectItem key={p} value={p} className="capitalize">
                    {p}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Mulai">
            <span className="font-medium">{formatDate(sub?.subscription_current_period_start)}</span>
          </Field>
          <Field label={lifetimePending ? "Batas pelunasan" : "Berakhir"}>
            <span className="font-medium">
              {isLifetime && !lifetimePending ? "Tanpa batas" : formatDate(sub?.subscription_current_period_end)}
            </span>
            {state.daysLeft != null && (
              <span className={state.daysLeft < 0 ? "text-rose-600" : "text-muted-foreground"}>
                {state.daysLeft < 0 ? `lewat ${-state.daysLeft} hari` : `sisa ${state.daysLeft} hari`}
              </span>
            )}
          </Field>
        </div>

        <div className="space-y-2 rounded-lg border p-4">
          <div className="font-medium">{isLifetime ? "Batas pelunasan Lifetime" : "Ubah tanggal berakhir"}</div>
          {isFree ? (
            <p className="text-muted-foreground">Paket Free tak punya masa berlaku - ubah paket dulu.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Input
                type="date"
                value={endValue}
                onChange={(e) => setEndDraft(e.target.value)}
                className="h-9 w-44"
                disabled={saving}
              />
              <Button size="sm" onClick={() => void saveEnd(endValue)} disabled={saving || !endDraft}>
                Simpan
              </Button>
              <span className="mx-1 text-muted-foreground">atau perpanjang</span>
              {[
                ...(isLifetime
                  ? [
                      ["+30 hari", 30],
                      ["+60 hari", 60],
                      ["+90 hari", 90],
                    ]
                  : [
                      ["+7 hari", 7],
                      ["+30 hari", 30],
                      ["+1 tahun", 365],
                    ]),
              ].map(([label, days]) => (
                <Button
                  key={label}
                  size="sm"
                  variant="outline"
                  disabled={saving}
                  onClick={() => void saveEnd(addDays(sub?.subscription_current_period_end || "", Number(days)))}
                >
                  {label}
                </Button>
              ))}
            </div>
          )}
          {isLifetime && !isFree && (
            <div className="flex flex-wrap items-center gap-2">
              <p className="text-xs text-muted-foreground">
                {lifetimePending
                  ? "Tenant tampil Lifetime. Lewat tanggal ini & belum lunas → masuk masa tenggang biasa."
                  : "Lunas - tanpa batas. Isi tanggal bila Lifetime dibayar cicil (batas pelunasan)."}
              </p>
              {lifetimePending && (
                <Button size="sm" variant="outline" disabled={saving} onClick={() => void changePlan("lifetime")}>
                  Tandai lunas
                </Button>
              )}
            </div>
          )}
        </div>

        <div className="space-y-2">
          <div className="font-medium">Riwayat pembayaran langganan</div>
          <div className="overflow-x-auto rounded-lg border">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tanggal</TableHead>
                  <TableHead>Paket</TableHead>
                  <TableHead>Metode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {orders.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">
                      {history ? "Belum ada pembayaran langganan." : "Memuat…"}
                    </TableCell>
                  </TableRow>
                ) : (
                  orders.map((o) => (
                    <TableRow key={o.order_id}>
                      <TableCell className="whitespace-nowrap">{formatDateTime(o.created_at)}</TableCell>
                      <TableCell className="capitalize">
                        {o.plan} · {o.billing_interval === "annual" ? "tahunan" : "bulanan"}
                      </TableCell>
                      <TableCell>{o.payment_method === "manual_qris" ? "QRIS manual" : o.payment_type || "Gateway"}</TableCell>
                      <TableCell>{ORDER_STATUS[o.status] ?? o.status}</TableCell>
                      <TableCell className="text-right tabular-nums">{formatIDR(o.amount)}</TableCell>
                    </TableRow>
                  ))
                )}
              </TableBody>
            </Table>
          </div>
        </div>

        {changes.length > 0 && (
          <div className="space-y-2">
            <div className="font-medium">Perubahan oleh admin</div>
            <ul className="space-y-1.5">
              {changes.map((c, i) => (
                <li key={i} className="flex flex-wrap justify-between gap-2 border-b pb-1.5 last:border-0">
                  <span>
                    {c.action === "platform_subscription_plan"
                      ? `Paket diubah ke ${String(c.metadata?.plan ?? "-")}`
                      : `Berakhir diubah ke ${formatDate(String(c.metadata?.period_end ?? ""))}`}
                  </span>
                  <span className="text-muted-foreground">{formatDateTime(c.created_at)}</span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-1.5">
      <span className="text-xs text-muted-foreground">{label}</span>
      {children}
    </div>
  );
}
