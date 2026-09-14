"use client";

import useSWR from "swr";
import { useState } from "react";
import { Download, TrendingUp, Clock, Receipt, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import {
  getPlatformRevenue,
  getPlatformRevenueBreakdown,
  getPlatformRevenueCSVUrl,
} from "@/lib/platform-admin";
import { formatIDR, formatNumber } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

export default function RevenuePage() {
  const { data: totals, isLoading } = useSWR("platform-revenue", () =>
    getPlatformRevenue(),
  );
  const { data: breakdown } = useSWR("platform-revenue-breakdown", () =>
    getPlatformRevenueBreakdown(),
  );
  const [downloading, setDownloading] = useState(false);

  async function exportCSV() {
    setDownloading(true);
    try {
      const res = await api.get(getPlatformRevenueCSVUrl(), {
        responseType: "blob",
      });
      const url = URL.createObjectURL(res.data as Blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `revenue-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast.error("Gagal mengunduh CSV");
    } finally {
      setDownloading(false);
    }
  }

  const rows = Array.isArray(breakdown) ? breakdown : [];

  return (
    <div className="flex flex-col gap-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Total Revenue"
          value={formatIDR(totals?.revenue)}
          icon={TrendingUp}
          loading={isLoading}
        />
        <StatCard
          title="Pending Cashflow"
          value={formatIDR(totals?.pending_cashflow)}
          icon={Clock}
          loading={isLoading}
        />
        <StatCard
          title="Transaksi Lunas"
          value={formatNumber(totals?.paid_transactions)}
          icon={CheckCircle2}
          loading={isLoading}
        />
        <StatCard
          title="Total Transaksi"
          value={formatNumber(totals?.transactions)}
          icon={Receipt}
          loading={isLoading}
        />
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="flex items-center justify-between border-b p-4">
            <h3 className="font-semibold">Breakdown per Tenant</h3>
            <Button
              variant="outline"
              size="sm"
              onClick={exportCSV}
              disabled={downloading}
            >
              <Download className="h-4 w-4" /> Export CSV
            </Button>
          </div>
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead className="text-right">Lunas</TableHead>
                  <TableHead className="text-right">Pending</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rows.map((r) => (
                  <TableRow key={r.tenant_id}>
                    <TableCell className="font-medium">
                      {r.tenant_name}
                      <div className="text-xs text-muted-foreground">
                        {r.tenant_slug}
                      </div>
                    </TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {r.owner_email || "-"}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(r.paid_orders)}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {formatNumber(r.pending_orders)}
                    </TableCell>
                    <TableCell className="text-right font-medium tabular-nums">
                      {formatIDR(r.revenue)}
                    </TableCell>
                  </TableRow>
                ))}
                {rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={5}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Belum ada data revenue.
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
