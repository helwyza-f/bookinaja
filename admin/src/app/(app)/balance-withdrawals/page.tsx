"use client";

import { useState } from "react";
import useSWR from "swr";
import { ChevronLeft, ChevronRight, Wallet, Clock } from "lucide-react";
import {
  getBalanceWithdrawals,
  type BalanceWithdrawal,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import {
  WithdrawalDetailSheet,
  WithdrawalStatus,
} from "@/components/withdrawal-detail-sheet";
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

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: "pending", label: "Menunggu" },
  { value: "processing", label: "Diproses" },
  { value: "paid_out", label: "Sudah dibayar" },
  { value: "rejected", label: "Ditolak" },
  { value: "cancelled", label: "Dibatalkan" },
  { value: "all", label: "Semua" },
];

export default function BalanceWithdrawalsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("pending");
  const [selected, setSelected] = useState<BalanceWithdrawal | null>(null);

  const { data, isLoading, mutate } = useSWR(
    ["balance-wd", page, status],
    () => getBalanceWithdrawals({ page, pageSize: PAGE_SIZE, status }),
    { refreshInterval: 5000, revalidateOnFocus: true },
  );

  const items = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const totalAmount = items.reduce((s, r) => s + r.amount, 0);

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard
          title="Permintaan (halaman ini)"
          value={items.length}
          icon={Clock}
          loading={isLoading}
        />
        <StatCard
          title="Total Nominal (halaman ini)"
          value={formatIDR(totalAmount)}
          icon={Wallet}
          loading={isLoading}
        />
      </div>

      <div className="flex items-center gap-2">
        <span className="text-sm text-muted-foreground">Filter status</span>
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-44">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {STATUS_OPTIONS.map((o) => (
              <SelectItem key={o.value} value={o.value}>
                {o.label}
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
                  <TableHead>Status</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Rekening</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead className="text-right">Diajukan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={5}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  items.map((w) => (
                    <TableRow
                      key={w.id}
                      className="cursor-pointer"
                      onClick={() => setSelected(w)}
                    >
                      <TableCell>
                        <WithdrawalStatus status={w.status} />
                      </TableCell>
                      <TableCell className="text-sm font-medium">
                        {w.tenant_name || w.tenant_slug || "-"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {w.bank_name} · {w.account_name}
                      </TableCell>
                      <TableCell className="text-right font-medium tabular-nums">
                        {formatIDR(w.amount)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDateTime(w.requested_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && items.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={5}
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

      <div className="flex items-center justify-between">
        <span className="text-sm text-muted-foreground">
          Halaman {page} dari {totalPages} · {total} item
        </span>
        <div className="flex gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            disabled={page <= 1}
          >
            <ChevronLeft className="h-4 w-4" /> Sebelumnya
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
            disabled={page >= totalPages}
          >
            Berikutnya <ChevronRight className="h-4 w-4" />
          </Button>
        </div>
      </div>

      <WithdrawalDetailSheet
        item={selected}
        onClose={() => setSelected(null)}
        onDone={() => mutate()}
      />
    </div>
  );
}
