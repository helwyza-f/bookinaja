"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import useSWR from "swr";
import {
  getPlatformTenantHealth,
  type TenantHealthRow,
  type TenantHealthStatus,
} from "@/lib/platform-admin";
import { formatDateTime, formatNumber } from "@/lib/format";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { HEALTH_META, HEALTH_ORDER as ORDER, HealthBadge, Trend } from "@/components/tenant-health";

export default function TenantHealthPage() {
  const { data, isLoading } = useSWR("tenant-health", getPlatformTenantHealth);
  const rows = useMemo(() => (Array.isArray(data) ? data : []), [data]);
  const [filter, setFilter] = useState<TenantHealthStatus | "all">("all");
  const [q, setQ] = useState("");
  const [hideArchived, setHideArchived] = useState(true);

  const visibleBase = useMemo(
    () => rows.filter((r) => !(hideArchived && r.archived_at)),
    [rows, hideArchived],
  );
  const counts = useMemo(() => {
    const c = Object.fromEntries(ORDER.map((k) => [k, 0])) as Record<TenantHealthStatus, number>;
    visibleBase.forEach((r) => {
      c[r.health] = (c[r.health] ?? 0) + 1;
    });
    return c;
  }, [visibleBase]);
  const filtered = useMemo(() => {
    const term = q.trim().toLowerCase();
    return visibleBase.filter(
      (r) =>
        (filter === "all" || r.health === filter) &&
        (!term ||
          r.name?.toLowerCase().includes(term) ||
          r.slug?.toLowerCase().includes(term) ||
          r.owner_name?.toLowerCase().includes(term)),
    );
  }, [visibleBase, filter, q]);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h2 className="text-xl font-bold">Kesehatan Tenant</h2>
        <p className="text-sm text-muted-foreground">
          Seberapa rutin tiap tenant memakai Bookinaja. Transaksi = booking + order POS (tidak batal/dihapus), dihitung
          dari tanggal dibuat.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        {ORDER.map((key) => {
          const meta = HEALTH_META[key];
          const active = filter === key;
          return (
            <button
              key={key}
              type="button"
              onClick={() => setFilter(active ? "all" : key)}
              title={meta.hint}
              className={cn(
                "rounded-xl border bg-card p-3 text-left transition-colors hover:border-primary/40",
                active && "border-primary ring-1 ring-primary",
              )}
            >
              <HealthBadge status={key} />
              <div className="mt-2 text-2xl font-bold tabular-nums">
                {isLoading ? <Skeleton className="h-7 w-10" /> : counts[key]}
              </div>
              <div className="mt-0.5 line-clamp-2 text-[11px] text-muted-foreground">{meta.hint}</div>
            </button>
          );
        })}
      </div>

      <Card>
        <CardHeader className="gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <CardTitle>Daftar tenant</CardTitle>
            <CardDescription>
              {filter === "all" ? "Semua status" : HEALTH_META[filter].label} · {filtered.length} tenant
            </CardDescription>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" checked={hideArchived} onChange={(e) => setHideArchived(e.target.checked)} />
              Sembunyikan arsip
            </label>
            <Input placeholder="Cari tenant / owner…" value={q} onChange={(e) => setQ(e.target.value)} className="w-56" />
          </div>
        </CardHeader>
        <CardContent className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tenant</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Transaksi 7 hari</TableHead>
                <TableHead className="text-right">Minggu lalu</TableHead>
                <TableHead className="text-right">Hari aktif (14h)</TableHead>
                <TableHead className="text-right">Staf aktif 7h</TableHead>
                <TableHead>Terakhir transaksi</TableHead>
                <TableHead className="text-right">Umur</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading &&
                Array.from({ length: 6 }).map((_, i) => (
                  <TableRow key={i}>
                    <TableCell colSpan={8}><Skeleton className="h-6 w-full" /></TableCell>
                  </TableRow>
                ))}
              {!isLoading && filtered.length === 0 && (
                <TableRow>
                  <TableCell colSpan={8} className="py-8 text-center text-sm text-muted-foreground">
                    Tidak ada tenant.
                  </TableCell>
                </TableRow>
              )}
              {filtered.map((r: TenantHealthRow) => (
                <TableRow key={r.id}>
                  <TableCell>
                    <Link href={`/tenants/${r.id}`} className="font-medium hover:underline">
                      {r.name || r.slug}
                    </Link>
                    <div className="text-xs text-muted-foreground">
                      {r.slug}
                      {r.owner_name ? ` · ${r.owner_name}` : ""}
                      {r.archived_at ? " · diarsip" : ""}
                    </div>
                  </TableCell>
                  <TableCell><HealthBadge status={r.health} /></TableCell>
                  <TableCell className="text-right">
                    <div className="flex items-center justify-end gap-2">
                      <span className="font-medium tabular-nums">{formatNumber(r.tx_7d)}</span>
                      <Trend now={Number(r.tx_7d)} prev={Number(r.tx_prev_7d)} />
                    </div>
                  </TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">{formatNumber(r.tx_prev_7d)}</TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.active_days_14}/{r.window_days_14}
                  </TableCell>
                  <TableCell className="text-right tabular-nums">
                    {r.active_staff_7d}/{r.staff_count}
                  </TableCell>
                  <TableCell className="text-sm">{r.last_activity_at ? formatDateTime(r.last_activity_at) : "—"}</TableCell>
                  <TableCell className="text-right text-sm tabular-nums">{r.age_days} hari</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  );
}
