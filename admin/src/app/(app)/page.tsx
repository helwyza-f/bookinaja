"use client";

import Link from "next/link";
import useSWR from "swr";
import { Activity, AlertTriangle, ArrowRight, Building2, CreditCard, PhoneCall, Receipt, RefreshCw, TrendingUp } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getPlatformSummary } from "@/lib/platform-admin";
import { formatDate, formatDateTime, formatIDR, formatNumber } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const HEALTH = {
  healthy: { label: "Sehat", className: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" },
  attention: { label: "Perlu perhatian", className: "bg-amber-100 text-amber-700 dark:bg-amber-950 dark:text-amber-300" },
  inactive: { label: "Tidak aktif", className: "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" },
  not_started: { label: "Belum mulai", className: "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300" },
} as const;

export default function OverviewPage() {
  const { data, error, isLoading, mutate } = useSWR("platform-operational-summary", getPlatformSummary, { refreshInterval: 60_000 });
  if (error) return <ErrorState onRetry={() => mutate()} />;
  const kpi = data?.kpis;
  const growth = Number(kpi?.previous_gmv_30d || 0) > 0 ? ((Number(kpi?.gmv_30d || 0) - Number(kpi?.previous_gmv_30d || 0)) / Number(kpi?.previous_gmv_30d || 1)) * 100 : null;
  const actions = data ? [
    { label: "Follow-up CRM jatuh tempo", value: data.actions.follow_up_due, href: "/leads?follow_up=due", icon: PhoneCall },
    { label: "Trial berakhir ≤3 hari", value: data.actions.trials_ending, href: "/lifecycle", icon: AlertTriangle },
    { label: "Tenant tidak aktif 7 hari", value: data.actions.inactive_tenants, href: "/tenants", icon: Building2 },
    { label: "Pembayaran pending", value: data.actions.pending_payments, href: "/subscription-payments", icon: CreditCard },
    { label: "Penarikan menunggu", value: data.actions.pending_withdrawals, href: "/referral-withdrawals", icon: Receipt },
  ].filter((item) => Number(item.value) > 0) : [];

  return <div className="space-y-6">
    <section>
      <div className="mb-3 flex items-center justify-between"><div><h2 className="text-lg font-semibold">Perlu tindakan hari ini</h2><p className="text-sm text-muted-foreground">Prioritas operasional yang membutuhkan keputusan.</p></div></div>
      {isLoading ? <Skeleton className="h-24 w-full" /> : actions.length ? <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">{actions.map((item) => <Link key={item.label} href={item.href} className="group flex items-center gap-3 rounded-xl border bg-card p-4 transition hover:border-primary/40"><span className="rounded-lg bg-amber-100 p-2 text-amber-700 dark:bg-amber-950 dark:text-amber-300"><item.icon className="h-4 w-4" /></span><div className="min-w-0 flex-1"><div className="text-2xl font-semibold tabular-nums">{formatNumber(item.value)}</div><div className="truncate text-sm text-muted-foreground">{item.label}</div></div><ArrowRight className="h-4 w-4 text-muted-foreground transition group-hover:translate-x-0.5" /></Link>)}</div> : <div className="rounded-xl border border-dashed bg-card p-5 text-sm text-muted-foreground">Tidak ada tindakan mendesak. Operasional dalam kondisi terkendali.</div>}
    </section>

    <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      <StatCard title="Tenant aktif 7 hari" value={formatNumber(kpi?.active_tenants_7d)} icon={Activity} hint="Memiliki booking atau transaksi POS" loading={isLoading} />
      <StatCard title="Tenant berbayar" value={formatNumber(kpi?.paying_tenants)} icon={Building2} hint="Langganan aktif dan belum berakhir" loading={isLoading} />
      <StatCard title="Pendapatan langganan bulan ini" value={formatIDR(kpi?.mrr_month)} icon={TrendingUp} hint="Pembayaran subscription berhasil" loading={isLoading} />
      <StatCard title="GMV 30 hari" value={formatIDR(kpi?.gmv_30d)} icon={Receipt} hint={growth === null ? "Belum ada pembanding periode lalu" : `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}% vs 30 hari sebelumnya`} loading={isLoading} />
    </section>

    <section className="grid gap-4 xl:grid-cols-[1fr_320px]">
      <Card><CardHeader><CardTitle>Tren operasional 30 hari</CardTitle><CardDescription>Jumlah transaksi booking dan POS harian.</CardDescription></CardHeader><CardContent>{isLoading ? <Skeleton className="h-64 w-full" /> : <div className="h-64"><ResponsiveContainer width="100%" height="100%"><AreaChart data={data?.daily ?? []} margin={{ left: -18, right: 8 }}><defs><linearGradient id="overviewActivity" x1="0" y1="0" x2="0" y2="1"><stop offset="5%" stopColor="var(--primary)" stopOpacity={0.35}/><stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02}/></linearGradient></defs><CartesianGrid strokeDasharray="3 3" vertical={false}/><XAxis dataKey="date" tickFormatter={formatDate} minTickGap={28} tick={{ fontSize: 11 }}/><YAxis allowDecimals={false} tick={{ fontSize: 11 }}/><Tooltip labelFormatter={(value) => formatDate(String(value))} formatter={(value) => [formatNumber(Number(value)), "Transaksi"]}/><Area type="monotone" dataKey="transactions" stroke="var(--primary)" fill="url(#overviewActivity)" strokeWidth={2}/></AreaChart></ResponsiveContainer></div>}</CardContent></Card>
      <Card><CardHeader><CardTitle>Sales & CRM</CardTitle><CardDescription>Aktivitas pipeline bulan berjalan.</CardDescription></CardHeader><CardContent className="space-y-3"><MiniMetric label="Lead baru" value={data?.crm.new_leads} /><MiniMetric label="Dihubungi hari ini" value={data?.crm.contacted_today} /><MiniMetric label="Tahap demo" value={data?.crm.demos} /><MiniMetric label="Menang bulan ini" value={data?.crm.won_this_month} /><Button asChild className="mt-2 w-full"><Link href="/leads"><PhoneCall className="mr-2 h-4 w-4"/>Mulai cold calling</Link></Button></CardContent></Card>
    </section>

    <Card>
      <CardHeader className="flex-row items-center justify-between">
        <div><CardTitle>Kesehatan tenant</CardTitle><CardDescription>Tenant bermasalah ditampilkan lebih dahulu.</CardDescription></div>
        <Button variant="outline" size="sm" asChild><Link href="/tenants">Semua tenant</Link></Button>
      </CardHeader>
      <CardContent className="p-0"><div className="overflow-x-auto"><Table>
        <TableHeader><TableRow><TableHead>Tenant</TableHead><TableHead>Kondisi</TableHead><TableHead className="text-right">Skor</TableHead><TableHead className="text-right">Transaksi 7h</TableHead><TableHead className="text-right">GMV 30h</TableHead><TableHead className="text-right">Customer aktif 30h</TableHead><TableHead className="text-right">Terakhir aktif</TableHead></TableRow></TableHeader>
        <TableBody>
          {isLoading && Array.from({ length: 5 }).map((_, i) => <TableRow key={i}><TableCell colSpan={7}><Skeleton className="h-6 w-full"/></TableCell></TableRow>)}
          {data?.tenant_health.map((tenant) => { const health=HEALTH[tenant.health]; return <TableRow key={tenant.id}><TableCell><Link href={`/tenants/${tenant.id}`} className="font-medium hover:underline">{tenant.name}</Link><div className="text-xs text-muted-foreground">{tenant.plan || "-"} · {tenant.subscription_status || "-"}</div></TableCell><TableCell><Badge className={health.className}>{health.label}</Badge></TableCell><TableCell className="text-right font-medium tabular-nums">{formatNumber(tenant.health_score)}/100</TableCell><TableCell className="text-right tabular-nums">{formatNumber(tenant.transactions_7d)}</TableCell><TableCell className="text-right tabular-nums">{formatIDR(tenant.gmv_30d)}</TableCell><TableCell className="text-right tabular-nums">{formatNumber(tenant.customers_30d)}</TableCell><TableCell className="text-right text-xs text-muted-foreground">{tenant.last_activity_at ? formatDateTime(tenant.last_activity_at) : "Belum pernah"}</TableCell></TableRow>})}
          {!isLoading && !data?.tenant_health.length && <TableRow><TableCell colSpan={7} className="py-10 text-center text-muted-foreground">Belum ada tenant.</TableCell></TableRow>}
        </TableBody>
      </Table></div></CardContent>
    </Card>
  </div>;
}

function MiniMetric({ label, value }: { label: string; value?: number }) { return <div className="flex items-center justify-between border-b pb-3 last:border-0"><span className="text-sm text-muted-foreground">{label}</span><span className="text-lg font-semibold tabular-nums">{formatNumber(value)}</span></div>; }
function ErrorState({ onRetry }: { onRetry: () => void }) { return <div className="flex min-h-[420px] flex-col items-center justify-center rounded-xl border border-dashed text-center"><AlertTriangle className="mb-3 h-8 w-8 text-amber-500"/><h2 className="font-semibold">Dashboard gagal dimuat</h2><p className="mt-1 max-w-sm text-sm text-muted-foreground">Data operasional tidak ditampilkan agar tidak memberikan angka yang menyesatkan.</p><Button className="mt-4" variant="outline" onClick={onRetry}><RefreshCw className="mr-2 h-4 w-4"/>Coba lagi</Button></div>; }
