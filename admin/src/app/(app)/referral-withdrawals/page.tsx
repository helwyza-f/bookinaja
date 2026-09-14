"use client";

import { useState } from "react";
import useSWR from "swr";
import { Check, X, BadgeCheck } from "lucide-react";
import { toast } from "sonner";
import {
  getReferralWithdrawals,
  updateReferralWithdrawal,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { StatusBadge } from "@/components/status-badge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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
import { Wallet } from "lucide-react";

export default function ReferralWithdrawalsPage() {
  const [status, setStatus] = useState("pending");
  const { data, isLoading, mutate } = useSWR(["referral-wd", status], () =>
    getReferralWithdrawals(status),
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const rows = Array.isArray(data) ? data : [];
  const totalAmount = rows.reduce((s, r) => s + Number(r.amount || 0), 0);

  async function update(id: string, next: string) {
    setBusyId(id);
    try {
      await updateReferralWithdrawal(id, next);
      toast.success(`Ditandai ${next}`);
      mutate();
    } catch {
      toast.error("Gagal memperbarui status");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <StatCard
          title="Jumlah Permintaan"
          value={rows.length}
          icon={Wallet}
          loading={isLoading}
        />
        <StatCard
          title="Total Nominal"
          value={formatIDR(totalAmount)}
          icon={Wallet}
          loading={isLoading}
          className="lg:col-span-2"
        />
      </div>

      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Filter status</span>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-40 capitalize">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {["pending", "approved", "paid", "rejected"].map((s) => (
              <SelectItem key={s} value={s} className="capitalize">
                {s}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Catatan</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead className="text-right">Tanggal</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 4 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  rows.map((r) => (
                    <TableRow key={r.id}>
                      <TableCell className="font-medium">
                        {r.tenant_name || r.tenant_slug || "-"}
                      </TableCell>
                      <TableCell className="max-w-xs truncate text-sm text-muted-foreground">
                        {r.note || "-"}
                      </TableCell>
                      <TableCell>
                        <StatusBadge status={r.status} />
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatIDR(r.amount)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDateTime(r.created_at)}
                      </TableCell>
                      <TableCell className="text-right">
                        {r.status === "pending" && r.id ? (
                          <div className="flex justify-end gap-1">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === r.id}
                              onClick={() => update(r.id!, "approved")}
                            >
                              <Check className="h-4 w-4" />
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={busyId === r.id}
                              onClick={() => update(r.id!, "rejected")}
                            >
                              <X className="h-4 w-4" />
                            </Button>
                          </div>
                        ) : r.status === "approved" && r.id ? (
                          <Button
                            size="sm"
                            disabled={busyId === r.id}
                            onClick={() => update(r.id!, "paid")}
                          >
                            <BadgeCheck className="h-4 w-4" /> Tandai Dibayar
                          </Button>
                        ) : (
                          <span className="text-xs text-muted-foreground">-</span>
                        )}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada permintaan penarikan.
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
