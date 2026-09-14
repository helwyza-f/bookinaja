"use client";

import { use, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { ArrowLeft, Building2, Wallet, Receipt, Users } from "lucide-react";
import { toast } from "sonner";
import {
  getPlatformTenantDetail,
  getPlatformTenantCustomers,
  getPlatformTenantTransactionsPage,
  getPlatformTenantNotificationsPage,
  setPlatformTenantPlan,
} from "@/lib/platform-admin";
import { formatIDR, formatNumber, formatDate, formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { appModeLabel } from "@/lib/app-mode";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Button } from "@/components/ui/button";

const PLANS = ["free", "trial", "starter", "pro", "scale"] as const;

export default function TenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const { data: t, isLoading, mutate } = useSWR(
    id ? ["tenant-detail", id] : null,
    () => getPlatformTenantDetail(id),
  );
  const { data: customers } = useSWR(["tenant-customers", id], () =>
    getPlatformTenantCustomers(id),
  );
  const { data: txns } = useSWR(["tenant-txns", id], () =>
    getPlatformTenantTransactionsPage(id, 1, 50),
  );
  const { data: notifs } = useSWR(["tenant-notifs", id], () =>
    getPlatformTenantNotificationsPage(id, 1, 50),
  );
  const [saving, setSaving] = useState(false);

  async function changePlan(plan: string) {
    setSaving(true);
    try {
      await setPlatformTenantPlan(id, plan as (typeof PLANS)[number]);
      toast.success(`Paket diubah ke ${plan}`);
      mutate();
    } catch {
      toast.error("Gagal mengubah paket");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" asChild>
            <Link href="/tenants">
              <ArrowLeft className="h-4 w-4" />
            </Link>
          </Button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold">
                {isLoading ? "Memuat…" : t?.name || "-"}
              </h2>
              <StatusBadge status={t?.status} />
              <Badge variant="outline">{appModeLabel(t?.app_mode)}</Badge>
              {t?.fnb_published && <Badge variant="secondary">F&B</Badge>}
            </div>
            <div className="text-sm text-muted-foreground">
              {t?.slug} · {t?.owner_email}
            </div>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-sm text-muted-foreground">Paket</span>
          <Select
            value={t?.plan || undefined}
            onValueChange={changePlan}
            disabled={saving}
          >
            <SelectTrigger className="w-36 capitalize">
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
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Saldo Booking"
          value={formatIDR(t?.booking_revenue)}
          icon={Wallet}
          loading={isLoading}
        />
        <StatCard
          title="Revenue Subscription"
          value={formatIDR(t?.subscription_revenue)}
          icon={Receipt}
          loading={isLoading}
        />
        <StatCard
          title="Booking"
          value={formatNumber(t?.bookings_count)}
          icon={Building2}
          loading={isLoading}
        />
        <StatCard
          title="Pelanggan"
          value={formatNumber(t?.customers_count)}
          icon={Users}
          loading={isLoading}
        />
      </div>

      <Tabs defaultValue="customers">
        <TabsList>
          <TabsTrigger value="customers">Pelanggan</TabsTrigger>
          <TabsTrigger value="transactions">Transaksi</TabsTrigger>
          <TabsTrigger value="notifications">Notif Midtrans</TabsTrigger>
        </TabsList>

        <TabsContent value="customers">
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama</TableHead>
                    <TableHead>Kontak</TableHead>
                    <TableHead className="text-right">Kunjungan</TableHead>
                    <TableHead className="text-right">Belanja</TableHead>
                    <TableHead className="text-right">Terakhir</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(Array.isArray(customers) ? customers : []).map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {c.phone || c.email || "-"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(c.visits ?? c.total_visits)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(c.spend ?? c.total_spent)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDate(c.last_visit || c.last_booking)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(Array.isArray(customers) ? customers : []).length === 0 && (
                    <EmptyRow cols={5} />
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="transactions">
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Kode</TableHead>
                    <TableHead>Sumber</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Nominal</TableHead>
                    <TableHead className="text-right">Tanggal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(txns?.items ?? []).map((tx) => (
                    <TableRow key={tx.id}>
                      <TableCell className="font-mono text-xs">
                        {tx.code || tx.order_id || tx.id}
                      </TableCell>
                      <TableCell className="text-sm capitalize">
                        {tx.source_type || "-"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={tx.status || tx.transaction_status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(tx.amount)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDateTime(tx.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(txns?.items ?? []).length === 0 && <EmptyRow cols={5} />}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="notifications">
          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Order ID</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Proses</TableHead>
                    <TableHead className="text-right">Nominal</TableHead>
                    <TableHead className="text-right">Diterima</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {(notifs?.items ?? []).map((n) => (
                    <TableRow key={n.id}>
                      <TableCell className="font-mono text-xs">
                        {n.order_id}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={n.transaction_status} />
                      </TableCell>
                      <TableCell className="text-sm">
                        {n.processing_status}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(n.gross_amount)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDateTime(n.received_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(notifs?.items ?? []).length === 0 && <EmptyRow cols={5} />}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>
      </Tabs>
    </div>
  );
}

function EmptyRow({ cols }: { cols: number }) {
  return (
    <TableRow>
      <TableCell
        colSpan={cols}
        className="py-10 text-center text-sm text-muted-foreground"
      >
        Belum ada data.
      </TableCell>
    </TableRow>
  );
}
