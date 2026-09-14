"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Search } from "lucide-react";
import { getPlatformCustomers } from "@/lib/platform-admin";
import { formatIDR, formatNumber, formatDate } from "@/lib/format";
import { Card, CardContent } from "@/components/ui/card";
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

export default function CustomersPage() {
  const { data, isLoading } = useSWR("platform-customers", getPlatformCustomers);
  const [q, setQ] = useState("");

  const rows = useMemo(() => {
    const list = Array.isArray(data) ? data : [];
    if (!q) return list;
    const k = q.toLowerCase();
    return list.filter(
      (c) =>
        c.name?.toLowerCase().includes(k) ||
        c.phone?.toLowerCase().includes(k) ||
        c.email?.toLowerCase().includes(k) ||
        c.tenant_name?.toLowerCase().includes(k) ||
        c.tenant_slug?.toLowerCase().includes(k),
    );
  }, [data, q]);

  return (
    <div className="flex flex-col gap-4">
      <div className="relative max-w-md">
        <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          placeholder="Cari pelanggan atau tenant…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="pl-9"
        />
      </div>
      <Card>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama</TableHead>
                  <TableHead>Kontak</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead className="text-right">Kunjungan</TableHead>
                  <TableHead className="text-right">Belanja</TableHead>
                  <TableHead className="text-right">Terakhir</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {isLoading &&
                  Array.from({ length: 6 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading &&
                  rows.map((c) => (
                    <TableRow key={c.id}>
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {c.phone || c.email || "-"}
                      </TableCell>
                      <TableCell className="text-sm">
                        {c.tenant_name || c.tenant_slug || "-"}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(c.visits ?? c.total_visits)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(c.spend ?? c.total_spent)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDate(c.last_visit || c.last_booking)}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={6}
                      className="py-10 text-center text-sm text-muted-foreground"
                    >
                      Tidak ada pelanggan.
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
