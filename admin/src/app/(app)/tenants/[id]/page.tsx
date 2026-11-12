"use client";

import { use, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Trash2 } from "lucide-react";
import { deletePlatformTenant } from "@/lib/platform-admin";
import { ConfirmDeleteDialog } from "@/components/confirm-delete-dialog";
import { TenantStaffTab } from "@/components/tenant-staff-tab";
import useSWR from "swr";
import Link from "next/link";
import { Activity, ArrowLeft, Building2, CalendarDays, Receipt, UserRoundPlus, Users, Wallet } from "lucide-react";
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import {
  getPlatformTenantDetail,
  getPlatformTenantDailyActivity,
  getPlatformTenantCustomers,
  getPlatformTenantTransactionsPage,
  getPlatformTenantNotificationsPage,
} from "@/lib/platform-admin";
import { TenantSubscriptionCard } from "@/components/tenant-subscription-card";
import { formatIDR, formatNumber, formatDate, formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { appModeLabel } from "@/lib/app-mode";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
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


export default function TenantDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const [activityDays, setActivityDays] = useState<30 | 90>(30);
  const [deleting, setDeleting] = useState(false);
  const router = useRouter();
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
  const { data: dailyActivity, isLoading: activityLoading } = useSWR(
    ["tenant-daily-activity", id, activityDays],
    () => getPlatformTenantDailyActivity(id, activityDays),
  );
  const activityRows = Array.isArray(dailyActivity) ? dailyActivity : [];
  const activitySummary = useMemo(
    () => activityRows.reduce(
      (sum, row) => ({
        transactions: sum.transactions + Number(row.transactions_count || 0),
        revenue: sum.revenue + Number(row.revenue || 0),
        customers: sum.customers + Number(row.new_customers || 0),
        activeDays: sum.activeDays + (Number(row.transactions_count || 0) > 0 ? 1 : 0),
      }),
      { transactions: 0, revenue: 0, customers: 0, activeDays: 0 },
    ),
    [activityRows],
  );
  const chartRows = useMemo(() => [...activityRows].reverse(), [activityRows]);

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
              {t?.slug} ·{" "}
              <Link href={`/owners?q=${encodeURIComponent(t?.owner_email || "")}`} className="hover:underline">
                {t?.owner_email}
              </Link>
            </div>
          </div>
        </div>
        <Button
          variant="outline"
          size="sm"
          className="text-destructive hover:text-destructive"
          disabled={!t?.slug}
          onClick={() => setDeleting(true)}
        >
          <Trash2 className="h-4 w-4" />
          Hapus tenant
        </Button>
      </div>

      <ConfirmDeleteDialog
        open={deleting}
        onOpenChange={setDeleting}
        title={`Hapus tenant ${t?.name || t?.slug || ""}?`}
        confirmText={t?.slug || ""}
        confirmLabel="Hapus permanen"
        description={
          <>
            <p>
              Tenant dan SEMUA datanya dihapus permanen: booking, pesanan, menu, resource, pelanggan tenant,
              laporan, staff. Tidak bisa dipulihkan.
            </p>
            <p>Akun owner tetap ada (bisa dihapus terpisah di Akun Owner).</p>
            {t?.status === "active" && (
              <p className="font-medium text-destructive">Tenant ini masih punya langganan aktif.</p>
            )}
          </>
        }
        onConfirm={async (typed) => {
          try {
            await deletePlatformTenant(id, typed);
            toast.success("Tenant dihapus permanen");
            setDeleting(false);
            router.push("/tenants");
          } catch (e) {
            const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
            toast.error(msg || "Gagal menghapus tenant");
          }
        }}
      />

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

      <Tabs defaultValue="overview">
        <TabsList>
          <TabsTrigger value="overview">Profil & Aktivitas</TabsTrigger>
          <TabsTrigger value="staff">Staff</TabsTrigger>
          <TabsTrigger value="customers">Pelanggan</TabsTrigger>
          <TabsTrigger value="transactions">Transaksi</TabsTrigger>
          <TabsTrigger value="notifications">Notifikasi pembayaran</TabsTrigger>
        </TabsList>

        <TabsContent value="overview" className="space-y-4">
          <TenantSubscriptionCard tenantId={id} sub={t} onChanged={() => void mutate()} />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Identitas tenant & owner</CardTitle>
                <CardDescription>Informasi akun dan bisnis yang terdaftar.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <TimelineItem label="Nama owner" value={t?.owner_name || "-"} />
                <TimelineItem label="Email owner" value={t?.owner_email || "-"} />
                <TimelineItem label="Kategori bisnis" value={t?.business_category || t?.business_type || "-"} />
                <TimelineItem label="WhatsApp" value={t?.whatsapp_number || "-"} />
                <TimelineItem label="Alamat" value={t?.address || "-"} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">Riwayat tenant</CardTitle>
                <CardDescription>Tanggal registrasi dan aktivitas operasional.</CardDescription>
              </CardHeader>
              <CardContent className="space-y-4 text-sm">
                <TimelineItem label="Tenant didaftarkan" value={formatDateTime(t?.created_at)} />
                <TimelineItem label="Akun owner dibuat" value={formatDateTime(t?.owner_registered_at)} />
                <TimelineItem label="Transaksi pertama" value={formatDateTime(t?.first_activity_at)} />
                <TimelineItem label="Aktivitas terakhir" value={formatDateTime(t?.last_activity_at)} />
              </CardContent>
            </Card>
            <div className="grid gap-4 sm:grid-cols-2 lg:col-span-2 lg:grid-cols-4">
              <StatCard title={`Transaksi ${activityDays} hari`} value={formatNumber(activitySummary.transactions)} icon={Activity} loading={activityLoading} />
              <StatCard title={`Omzet diterima ${activityDays} hari`} value={formatIDR(activitySummary.revenue)} icon={Receipt} loading={activityLoading} />
              <StatCard title="Hari aktif" value={`${activitySummary.activeDays}/${activityDays}`} icon={CalendarDays} loading={activityLoading} />
              <StatCard title="Customer baru" value={formatNumber(activitySummary.customers)} icon={UserRoundPlus} loading={activityLoading} />
            </div>
          </div>

          <Card>
            <CardHeader className="flex-row items-center justify-between gap-3">
              <div>
                <CardTitle>Aktivitas harian</CardTitle>
                <CardDescription>Gabungan transaksi booking dan POS; omzet berdasarkan nominal yang sudah dibayar.</CardDescription>
              </div>
              <Select value={String(activityDays)} onValueChange={(value) => setActivityDays(Number(value) as 30 | 90)}>
                <SelectTrigger className="w-36"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="30">30 hari</SelectItem>
                  <SelectItem value="90">90 hari</SelectItem>
                </SelectContent>
              </Select>
            </CardHeader>
            <CardContent>
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart data={chartRows} margin={{ left: -18, right: 8 }}>
                    <defs>
                      <linearGradient id="tenantActivityFill" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor="var(--primary)" stopOpacity={0.35} />
                        <stop offset="95%" stopColor="var(--primary)" stopOpacity={0.02} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} />
                    <XAxis dataKey="date" tickFormatter={(value) => formatDate(value)} minTickGap={32} tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} />
                    <Tooltip labelFormatter={(value) => formatDate(String(value))} formatter={(value) => [formatNumber(Number(value)), "Transaksi"]} />
                    <Area type="monotone" dataKey="transactions_count" name="Transaksi" stroke="var(--primary)" fill="url(#tenantActivityFill)" strokeWidth={2} />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </CardContent>
          </Card>

          <Card>
            <CardContent className="overflow-x-auto p-0">
              <Table>
                <TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead className="text-right">Booking</TableHead><TableHead className="text-right">POS</TableHead><TableHead className="text-right">Total transaksi</TableHead><TableHead className="text-right">Customer baru</TableHead><TableHead className="text-right">Omzet diterima</TableHead></TableRow></TableHeader>
                <TableBody>
                  {activityRows.map((row) => <TableRow key={row.date}><TableCell>{formatDate(row.date)}</TableCell><TableCell className="text-right tabular-nums">{formatNumber(row.bookings_count)}</TableCell><TableCell className="text-right tabular-nums">{formatNumber(row.pos_orders_count)}</TableCell><TableCell className="text-right font-medium tabular-nums">{formatNumber(row.transactions_count)}</TableCell><TableCell className="text-right tabular-nums">{formatNumber(row.new_customers)}</TableCell><TableCell className="text-right font-medium tabular-nums">{formatIDR(row.revenue)}</TableCell></TableRow>)}
                  {!activityLoading && activityRows.length === 0 && <EmptyRow cols={6} />}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="staff">
          <TenantStaffTab tenantId={id} />
        </TabsContent>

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
                    <TableHead className="text-right">Terdaftar</TableHead>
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
                      <TableCell className="text-right text-sm text-muted-foreground">{formatDate(c.created_at)}</TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDate(c.last_visit || c.last_booking)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {(Array.isArray(customers) ? customers : []).length === 0 && (
                    <EmptyRow cols={6} />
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

function TimelineItem({ label, value }: { label: string; value: string }) {
  return <div className="flex items-start justify-between gap-4 border-b pb-3 last:border-0 last:pb-0"><span className="text-muted-foreground">{label}</span><span className="text-right font-medium">{value}</span></div>;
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
