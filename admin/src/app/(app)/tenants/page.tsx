"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import Link from "next/link";
import { Search } from "lucide-react";
import { DORMANT_DAYS, getPlatformTenants, tenantFlags, unarchivePlatformTenant } from "@/lib/platform-admin";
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

const STATUSES = ["all", "active", "trial", "suspended", "inactive", "dormant", "archived"];
const STATUS_LABEL: Record<string, string> = { all: "Semua", dormant: "Tidak aktif", archived: "Diarsipkan" };

export default function TenantsPage() {
  const { data, isLoading, mutate } = useSWR("platform-tenants", getPlatformTenants);
  const [restoring, setRestoring] = useState<string | null>(null);

  async function restore(id: string) {
    setRestoring(id);
    try {
      await unarchivePlatformTenant(id);
      toast.success("Workspace dipulihkan");
      await mutate();
    } catch {
      toast.error("Gagal memulihkan workspace");
    } finally {
      setRestoring(null);
    }
  }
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
      const f = tenantFlags(t);
      // Workspace diarsipkan hanya tampil di filter "Diarsipkan" agar daftar
      // utama tetap bersih (tetap bisa dipulihkan dari sana).
      if (f.archived && status !== "archived") return false;
      const matchStatus =
        status === "all" ||
        (status === "dormant" ? f.dormant : status === "archived" ? f.archived : t.status === status);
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
              {STATUS_LABEL[s] ?? s}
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
                  rows.map((t) => {
                    const f = tenantFlags(t);
                    return (
                    <TableRow key={t.id} className={f.archived ? "opacity-60" : undefined}>
                      <TableCell>
                        <Link
                          href={`/tenants/${t.id}`}
                          className="font-medium hover:underline"
                        >
                          {f.nameless ? <span className="italic text-muted-foreground">(tanpa nama)</span> : t.name}
                        </Link>
                        <div className="text-xs text-muted-foreground">
                          {t.slug}
                        </div>
                        {(f.archived || f.dormant || f.duplicateOwner) && (
                          <div className="mt-1 flex flex-wrap gap-1">
                            {f.archived && <Badge variant="secondary">Diarsipkan</Badge>}
                            {f.dormant && (
                              <Badge
                                variant="outline"
                                className="border-amber-500/40 text-amber-600"
                                title={`Belum publish & tanpa aktivitas ≥ ${DORMANT_DAYS} hari (atau tanpa nama)`}
                              >
                                Tidak aktif
                              </Badge>
                            )}
                            {f.duplicateOwner && (
                              <Badge variant="outline" title="Owner yang sama punya beberapa workspace">
                                Owner: {t.owner_workspace_count} workspace
                              </Badge>
                            )}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-sm">
                        {t.owner_name || "-"}
                        <Link
                          href={`/owners?q=${encodeURIComponent(t.owner_email || "")}`}
                          className="block text-xs text-muted-foreground hover:underline"
                        >
                          {t.owner_email}
                        </Link>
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
                        {f.archived && (
                          <button
                            type="button"
                            onClick={() => restore(t.id)}
                            disabled={restoring === t.id}
                            className="mt-1 block text-xs font-medium text-primary hover:underline disabled:opacity-50"
                          >
                            {restoring === t.id ? "Memulihkan…" : "Pulihkan"}
                          </button>
                        )}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(t.customers_count)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(t.revenue)}
                      </TableCell>
                    </TableRow>
                    );
                  })}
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
