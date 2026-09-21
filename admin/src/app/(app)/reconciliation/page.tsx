"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import {
  ChevronLeft,
  ChevronRight,
  Download,
  Search,
  Clock,
  AlertTriangle,
  ImageIcon,
} from "lucide-react";
import {
  getPaymentReconciliation,
  getPaymentReconciliations,
  type PaymentReconciliation,
} from "@/lib/platform-admin";
import { formatIDR, formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { ReconciliationDetailSheet } from "@/components/reconciliation-detail-sheet";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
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

const PAGE_SIZE = 25;

const STATUS_OPTIONS = [
  { value: "all", label: "Semua status" },
  { value: "awaiting_platform_verification", label: "Menunggu verifikasi" },
  { value: "needs_review", label: "Perlu pemeriksaan" },
  { value: "verified", label: "Terverifikasi" },
  { value: "rejected", label: "Ditolak" },
];

const STATUS_META: Record<
  string,
  { label: string; variant: React.ComponentProps<typeof Badge>["variant"] }
> = {
  awaiting_platform_verification: { label: "Menunggu", variant: "secondary" },
  needs_review: { label: "Perlu periksa", variant: "outline" },
  verified: { label: "Terverifikasi", variant: "default" },
  rejected: { label: "Ditolak", variant: "destructive" },
};

const SETTLEMENT_META: Record<string, string> = {
  not_ready: "Belum siap",
  available: "Tersedia",
  held_for_withdrawal: "Ditahan (penarikan)",
  paid_out: "Sudah dibayar",
  cancelled: "Dibatalkan",
  not_applicable: "-",
  held: "Ditahan",
};

function ReconStatus({ status }: { status: string }) {
  const meta = STATUS_META[status] || { label: status, variant: "outline" as const };
  return <Badge variant={meta.variant}>{meta.label}</Badge>;
}

function waitingTime(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "-";
  const mins = Math.max(0, Math.floor((Date.now() - then) / 60000));
  if (mins < 60) return `${mins} mnt`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs} jam`;
  return `${Math.floor(hrs / 24)} hari`;
}

function toCSV(rows: PaymentReconciliation[]): string {
  const header = [
    "id",
    "status",
    "settlement_status",
    "reference_code",
    "tenant",
    "source_type",
    "source_id",
    "gross_amount",
    "provider_fee",
    "platform_fee",
    "net_amount",
    "created_at",
    "reviewed_by",
    "reviewed_at",
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? "");
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = rows.map((r) =>
    [
      r.id,
      r.status,
      r.settlement_status,
      r.reference_code,
      r.tenant_name || r.tenant_slug,
      r.source_type,
      r.source_id,
      r.gross_amount,
      r.provider_fee,
      r.platform_fee,
      r.net_amount,
      r.created_at,
      r.reviewed_by,
      r.reviewed_at ?? "",
    ]
      .map(esc)
      .join(","),
  );
  return [header.join(","), ...lines].join("\n");
}

export default function ReconciliationPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState("awaiting_platform_verification");
  const [search, setSearch] = useState("");
  const [selected, setSelected] = useState<PaymentReconciliation | null>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("id")?.trim();
    if (!id) return;

    let active = true;
    void getPaymentReconciliation(id).then((item) => {
      if (!active) return;
      if (item) {
        setSelected(item);
      } else {
        toast.error("Detail rekonsiliasi tidak ditemukan atau gagal dimuat.");
      }
    });

    return () => {
      active = false;
    };
  }, []);

  const { data, isLoading, mutate } = useSWR(
    ["recon", page, status],
    () => getPaymentReconciliations({ page, pageSize: PAGE_SIZE, status }),
    { refreshInterval: 5000, revalidateOnFocus: true },
  );

  const allItems = data?.items ?? [];
  const total = data?.total ?? 0;
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const items = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return allItems;
    return allItems.filter(
      (r) =>
        r.reference_code.toLowerCase().includes(q) ||
        (r.tenant_name || "").toLowerCase().includes(q) ||
        (r.tenant_slug || "").toLowerCase().includes(q) ||
        String(r.gross_amount).includes(q),
    );
  }, [allItems, search]);

  // Tandai kemungkinan duplikat: nominal gross yang muncul lebih dari sekali di
  // halaman ini. Peringatan bagi operator, bukan auto-reject.
  const dupAmounts = useMemo(() => {
    const count = new Map<number, number>();
    allItems.forEach((r) => count.set(r.gross_amount, (count.get(r.gross_amount) || 0) + 1));
    return new Set(
      [...count.entries()].filter(([, n]) => n > 1).map(([amt]) => amt),
    );
  }, [allItems]);

  const pendingCount = allItems.filter(
    (r) => r.status === "awaiting_platform_verification",
  ).length;
  const needsReviewCount = allItems.filter(
    (r) => r.status === "needs_review",
  ).length;
  const awaitingNet = allItems
    .filter((r) => r.status === "awaiting_platform_verification")
    .reduce((s, r) => s + r.net_amount, 0);

  function exportCSV() {
    const csv = toCSV(items);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `rekonsiliasi-qris-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard
          title="Menunggu Verifikasi (halaman ini)"
          value={pendingCount}
          icon={Clock}
          loading={isLoading}
        />
        <StatCard
          title="Perlu Pemeriksaan"
          value={needsReviewCount}
          icon={AlertTriangle}
          loading={isLoading}
        />
        <StatCard
          title="Net Menunggu (halaman ini)"
          value={formatIDR(awaitingNet)}
          icon={ImageIcon}
          loading={isLoading}
        />
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Select
          value={status}
          onValueChange={(v) => {
            setStatus(v);
            setPage(1);
          }}
        >
          <SelectTrigger className="w-52">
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

        <div className="relative flex-1 sm:max-w-xs">
          <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari referensi / tenant / nominal…"
            className="pl-8"
          />
        </div>

        <Button
          variant="outline"
          size="sm"
          onClick={exportCSV}
          disabled={items.length === 0}
          className="ml-auto"
        >
          <Download className="h-4 w-4" /> Export CSV
        </Button>
      </div>

      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Status</TableHead>
                  <TableHead>Referensi</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Sumber</TableHead>
                  <TableHead className="text-right">Net</TableHead>
                  <TableHead>Settlement</TableHead>
                  <TableHead className="text-right">Diajukan</TableHead>
                  <TableHead className="text-right">Tunggu</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 8 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={8}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  items.map((r) => (
                    <TableRow
                      key={r.id}
                      className="cursor-pointer"
                      onClick={() => setSelected(r)}
                    >
                      <TableCell>
                        <ReconStatus status={r.status} />
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {r.reference_code}
                      </TableCell>
                      <TableCell className="text-sm">
                        {r.tenant_name || r.tenant_slug || "-"}
                      </TableCell>
                      <TableCell className="text-sm capitalize">
                        {r.source_type === "sales_order" ? "order" : r.source_type}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        <div className="flex items-center justify-end gap-1">
                          {dupAmounts.has(r.gross_amount) && (
                            <AlertTriangle
                              className="h-3.5 w-3.5 text-amber-500"
                              aria-label="Nominal duplikat pada halaman ini"
                            />
                          )}
                          {formatIDR(r.net_amount)}
                        </div>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {SETTLEMENT_META[r.settlement_status] || r.settlement_status}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDateTime(r.created_at)}
                      </TableCell>
                      <TableCell className="text-right text-xs text-muted-foreground">
                        {r.status === "verified" || r.status === "rejected"
                          ? "-"
                          : waitingTime(r.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && items.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={8}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada rekonsiliasi.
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

      <ReconciliationDetailSheet
        item={selected}
        onClose={() => setSelected(null)}
        onDone={() => mutate()}
      />
    </div>
  );
}
