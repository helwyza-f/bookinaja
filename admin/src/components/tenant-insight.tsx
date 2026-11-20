"use client";

import useSWR from "swr";
import { getPlatformTenantInsight, type TenantInsightPeriod } from "@/lib/platform-admin";
import { formatDateTime, formatIDR, formatNumber } from "@/lib/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Trend } from "@/components/tenant-health";

const PERIODS: { key: "today" | "d7" | "prev7" | "d30"; label: string }[] = [
  { key: "today", label: "Hari ini" },
  { key: "d7", label: "7 hari terakhir" },
  { key: "prev7", label: "7 hari sebelumnya" },
  { key: "d30", label: "30 hari" },
];

const n = (v: unknown) => Number(v || 0);

export function TenantInsightPanel({ tenantId }: { tenantId: string }) {
  const { data, isLoading } = useSWR(["tenant-insight", tenantId], () => getPlatformTenantInsight(tenantId));
  const periods = data?.periods ?? {};
  const d7 = periods.d7;
  const prev7 = periods.prev7;
  const d30 = periods.d30;
  const online = n(data?.booking_sources?.online);
  const admin = n(data?.booking_sources?.admin);
  const unknown = n(data?.booking_sources?.unknown);
  const sourceTotal = online + admin;
  const cancel30 = n(d30?.bookings_cancelled) + n(d30?.bookings_deleted);
  const all30 = n(d30?.bookings) + n(d30?.bookings_deleted);
  const staff = data?.staff ?? [];
  const activeStaff7 = staff.filter((s) => n(s.actions_7d) > 0).length;

  return (
    <div className="grid gap-4 lg:grid-cols-3">
      <Card className="lg:col-span-2">
        <CardHeader>
          <CardTitle>Ringkasan periode</CardTitle>
          <CardDescription>
            Dihitung dari tanggal transaksi dibuat. Transaksi = booking + POS yang tidak batal/dihapus.
          </CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Periode</TableHead>
                <TableHead className="text-right">Transaksi</TableHead>
                <TableHead className="text-right">Booking</TableHead>
                <TableHead className="text-right">POS</TableHead>
                <TableHead className="text-right">Hari aktif</TableHead>
                <TableHead className="text-right">Pelanggan</TableHead>
                <TableHead className="text-right">Nilai booking</TableHead>
                <TableHead className="text-right">Uang diterima</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {PERIODS.map(({ key, label }) => {
                const p = periods[key] as TenantInsightPeriod | undefined;
                return (
                  <TableRow key={key}>
                    <TableCell className="font-medium">{label}</TableCell>
                    <TableCell className="text-right">
                      {isLoading ? (
                        <Skeleton className="ml-auto h-4 w-8" />
                      ) : (
                        <div className="flex items-center justify-end gap-2">
                          <span className="font-semibold tabular-nums">{formatNumber(n(p?.transactions))}</span>
                          {key === "d7" && <Trend now={n(d7?.transactions)} prev={n(prev7?.transactions)} />}
                        </div>
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(n(p?.bookings) - n(p?.bookings_cancelled))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(n(p?.pos_orders))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(n(p?.active_days))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatNumber(n(p?.customers))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(n(p?.booking_value))}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(n(p?.revenue_paid))}</TableCell>
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Booking 30 hari</CardTitle>
          <CardDescription>Jalur masuk & pembatalan.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4 text-sm">
          <div>
            <div className="mb-1 flex justify-between">
              <span className="text-muted-foreground">Dibuat pelanggan (online)</span>
              <span className="font-medium tabular-nums">{formatNumber(online)}</span>
            </div>
            <div className="mb-2 flex justify-between">
              <span className="text-muted-foreground">Diinput admin/staf</span>
              <span className="font-medium tabular-nums">{formatNumber(admin)}</span>
            </div>
            {unknown > 0 && (
              <div className="mb-2 flex justify-between">
                <span className="text-muted-foreground" title="Booking sebelum 18 Nov 2026 belum mencatat siapa pembuatnya">
                  Tidak tercatat (data lama)
                </span>
                <span className="font-medium tabular-nums text-muted-foreground">{formatNumber(unknown)}</span>
              </div>
            )}
            {sourceTotal > 0 && (
              <div className="flex h-2 overflow-hidden rounded-full bg-muted">
                <div className="bg-primary" style={{ width: `${(online / sourceTotal) * 100}%` }} />
              </div>
            )}
          </div>
          <div className="flex justify-between border-t pt-3">
            <span className="text-muted-foreground">Batal / dihapus</span>
            <span className="font-medium tabular-nums">
              {formatNumber(cancel30)}
              {all30 > 0 && <span className="text-muted-foreground"> ({Math.round((cancel30 / all30) * 100)}%)</span>}
            </span>
          </div>
          <div className="flex justify-between">
            <span className="text-muted-foreground">Staf aktif 7 hari</span>
            <span className="font-medium tabular-nums">
              {activeStaff7}/{staff.length}
            </span>
          </div>
        </CardContent>
      </Card>

      <Card className="lg:col-span-3">
        <CardHeader>
          <CardTitle>Aktivitas staf</CardTitle>
          <CardDescription>Jumlah aksi tercatat (booking, kasir, pengaturan) per akun.</CardDescription>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Nama</TableHead>
                <TableHead>Peran</TableHead>
                <TableHead className="text-right">Aksi 7 hari</TableHead>
                <TableHead className="text-right">Aksi 30 hari</TableHead>
                <TableHead>Terakhir aktif</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {!isLoading && staff.length === 0 && (
                <TableRow>
                  <TableCell colSpan={5} className="py-6 text-center text-muted-foreground">Belum ada akun.</TableCell>
                </TableRow>
              )}
              {staff.map((s) => (
                <TableRow key={s.id}>
                  <TableCell className="font-medium">{s.name}</TableCell>
                  <TableCell className="capitalize text-muted-foreground">{s.role}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(n(s.actions_7d))}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(n(s.actions_30d))}</TableCell>
                  <TableCell>{s.last_active_at ? formatDateTime(s.last_active_at) : "—"}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
