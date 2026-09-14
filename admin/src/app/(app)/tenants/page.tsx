"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import Link from "next/link";
import { Search } from "lucide-react";
import { getPlatformTenants } from "@/lib/platform-admin";
import { formatIDR, formatNumber } from "@/lib/format";
import { appModeLabel, APP_MODES } from "@/lib/app-mode";
import { StatusBadge } from "@/components/status-badge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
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

const STATUSES = ["all", "active", "trial", "suspended", "inactive"];

export default function TenantsPage() {
  const { data, isLoading } = useSWR("platform-tenants", getPlatformTenants);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState("all");
  const [mode, setMode] = useState("all");

  const rows = useMemo(() => {
    const list = Array.isArray(data) ? data : [];
    return list.filter((t) => {
      const matchQ =
        !q ||
        t.name?.toLowerCase().includes(q.toLowerCase()) ||
        t.slug?.toLowerCase().includes(q.toLowerCase()) ||
        t.owner_email?.toLowerCase().includes(q.toLowerCase());
      const matchStatus = status === "all" || t.status === status;
      const matchMode = mode === "all" || t.app_mode === mode;
      return matchQ && matchStatus && matchMode;
    });
  }, [data, q, status, mode]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            placeholder="Cari nama, slug, atau email owner…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            className="pl-9"
          />
        </div>
        <Select value={mode} onValueChange={setMode}>
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {APP_MODES.map((m) => (
              <SelectItem key={m.value} value={m.value}>
                {m.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <div className="flex flex-wrap gap-1">
          {STATUSES.map((s) => (
            <button
              key={s}
              onClick={() => setStatus(s)}
              className={`rounded-md px-3 py-1.5 text-sm capitalize transition-colors ${
                status === s
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground hover:bg-accent"
              }`}
            >
              {s === "all" ? "Semua" : s}
            </button>
          ))}
        </div>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Owner</TableHead>
                  <TableHead>Tipe</TableHead>
                  <TableHead>Paket</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Pelanggan</TableHead>
                  <TableHead className="text-right">Revenue</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={7}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  rows.map((t) => (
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
                      <TableCell className="text-sm">
                        {t.owner_name || "-"}
                        <div className="text-xs text-muted-foreground">
                          {t.owner_email}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge variant="outline">{appModeLabel(t.app_mode)}</Badge>
                          {t.fnb_published && (
                            <Badge variant="secondary">F&B</Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell className="text-sm capitalize">
                        {t.plan || "-"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={t.status} />
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(t.customers_count)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(t.revenue)}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada tenant yang cocok.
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
