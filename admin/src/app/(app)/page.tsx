"use client";

import useSWR from "swr";
import Link from "next/link";
import { Building2, Users, Receipt, TrendingUp, CheckCircle2 } from "lucide-react";
import { getPlatformSummary } from "@/lib/platform-admin";
import { StatCard } from "@/components/stat-card";
import { formatIDR, formatNumber, formatDate } from "@/lib/format";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { statusVariant } from "@/components/status-badge";

export default function OverviewPage() {
  const { data, isLoading } = useSWR("platform-summary", getPlatformSummary);
  const totals = data?.totals;
  const tenants = data?.tenants ?? [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Tenant"
          value={formatNumber(totals?.tenants)}
          icon={Building2}
          hint={`${formatNumber(totals?.activeTenants)} aktif`}
          loading={isLoading}
        />
        <StatCard
          title="Pelanggan"
          value={formatNumber(totals?.customers)}
          icon={Users}
          loading={isLoading}
        />
        <StatCard
          title="Transaksi"
          value={formatNumber(totals?.transactions)}
          icon={Receipt}
          loading={isLoading}
        />
        <StatCard
          title="Estimasi Revenue"
          value={formatIDR(totals?.revenue)}
          icon={TrendingUp}
          loading={isLoading}
        />
      </div>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <div>
            <CardTitle>Tenant Terbaru</CardTitle>
            <CardDescription>Aktivitas & status berlangganan</CardDescription>
          </div>
          <Link
            href="/tenants"
            className="text-sm font-medium text-primary hover:underline"
          >
            Lihat semua
          </Link>
        </CardHeader>
        <CardContent>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Pelanggan</TableHead>
                  <TableHead className="text-right">Transaksi</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                  <TableHead className="text-right">Aktivitas</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {tenants.slice(0, 8).map((t) => (
                  <TableRow key={t.id}>
                    <TableCell>
                      <Link
                        href={`/tenants/${t.id}`}
                        className="font-medium hover:underline"
                      >
                        {t.name}
                      </Link>
                      <div className="text-xs text-muted-foreground">
                        {t.slug}
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={statusVariant(t.status)}>
                        {t.status || "-"}
                      </Badge>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(t.customers_count)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(t.transactions_count)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatIDR(t.revenue)}
                    </TableCell>
                    <TableCell className="text-right text-xs text-muted-foreground">
                      {t.last_activity || formatDate(t.last_activity)}
                    </TableCell>
                  </TableRow>
                ))}
                {!isLoading && tenants.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-8 text-center text-sm text-muted-foreground"
                    >
                      <CheckCircle2 className="mx-auto mb-2 h-5 w-5" />
                      Belum ada data tenant.
                    </TableCell>
                  </TableRow>
                )}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
