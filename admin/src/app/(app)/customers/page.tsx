"use client";

import { useMemo, useState } from "react";
import useSWR from "swr";
import { Search, UserRound, Store, Receipt, Heart } from "lucide-react";
import { getPlatformCustomerDetail, getPlatformCustomers, type PlatformCustomer } from "@/lib/platform-admin";
import { formatIDR, formatNumber, formatDate, formatDateTime } from "@/lib/format";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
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
  const [selected, setSelected] = useState<PlatformCustomer | null>(null);
  const { data: detail, isLoading: detailLoading } = useSWR(
    selected ? ["platform-customer", selected.id] : null,
    () => getPlatformCustomerDetail(selected!.id),
  );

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
                  <TableHead>Lokasi & minat</TableHead>
                  <TableHead className="text-right">Tenant</TableHead>
                  <TableHead className="text-right">Transaksi</TableHead>
                  <TableHead className="text-right">Belanja</TableHead>
                  <TableHead className="text-right">Registrasi</TableHead>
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
                  rows.map((c) => (
                    <TableRow key={c.id} className="cursor-pointer" onClick={() => setSelected(c)}>
                      <TableCell><div className="font-medium">{c.name}</div><div className="text-xs text-muted-foreground">Terakhir aktif {formatDate(c.last_visit)}</div></TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        <div>{c.phone || "-"}</div><div className="text-xs">{c.email || ""}</div>
                      </TableCell>
                      <TableCell className="text-sm"><div>{[c.city, c.province].filter(Boolean).join(", ") || "-"}</div><div className="mt-1 flex flex-wrap gap-1">{(Array.isArray(c.interests) ? c.interests : []).slice(0, 2).map((interest) => <Badge key={interest} variant="outline" className="text-[10px]">{interest}</Badge>)}</div></TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(c.tenant_count)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatNumber(c.visits ?? c.total_visits)}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {formatIDR(c.spend ?? c.total_spent)}
                      </TableCell>
                      <TableCell className="text-right text-sm text-muted-foreground">
                        {formatDate(c.created_at)}
                      </TableCell>
                    </TableRow>
                  ))}
                {!isLoading && rows.length === 0 && (
                  <TableRow>
                    <TableCell
                      colSpan={7}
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
      <Dialog open={Boolean(selected)} onOpenChange={(open) => { if (!open) setSelected(null); }}>
        <DialogContent className="max-h-[92vh] overflow-y-auto sm:max-w-4xl">
          <DialogHeader>
            <DialogTitle>{detail?.customer.name || selected?.name || "Customer"}</DialogTitle>
            <DialogDescription>{detail?.customer.phone || selected?.phone || "Tanpa nomor"} · Customer 360 lintas tenant</DialogDescription>
          </DialogHeader>
          {detailLoading ? <Skeleton className="h-80 w-full" /> : detail && <Customer360 detail={detail} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Customer360({ detail }: { detail: Awaited<ReturnType<typeof getPlatformCustomerDetail>> }) {
  const c = detail.customer;
  const totalPaid = detail.transactions.reduce((sum, tx) => sum + Number(tx.paid_amount || 0), 0);
  return <div className="space-y-4">
    <div className="grid gap-3 sm:grid-cols-4">
      <Metric icon={Store} label="Tenant" value={formatNumber(detail.tenants.length)} />
      <Metric icon={Receipt} label="Transaksi" value={formatNumber(detail.transactions.length)} />
      <Metric icon={Receipt} label="Total dibayar" value={formatIDR(totalPaid)} />
      <Metric icon={Heart} label="Favorit" value={formatNumber(c.favorites_count)} />
    </div>
    <Tabs defaultValue="profile">
      <TabsList><TabsTrigger value="profile">Profil</TabsTrigger><TabsTrigger value="tenants">Tenant & minat</TabsTrigger><TabsTrigger value="transactions">Transaksi</TabsTrigger></TabsList>
      <TabsContent value="profile">
        <Card><CardContent className="grid gap-x-8 gap-y-3 p-5 sm:grid-cols-2">
          <Info label="Nama" value={c.name} /><Info label="Telepon" value={c.phone} /><Info label="Email" value={c.email} />
          <Info label="Lokasi" value={[c.city, c.province, c.country_code].filter(Boolean).join(", ")} />
          <Info label="Terdaftar" value={formatDateTime(c.created_at)} /><Info label="Login terakhir" value={formatDateTime(c.last_login_at)} />
          <Info label="Sumber registrasi" value={c.registration_source} /><Info label="Metode login" value={c.last_login_method} />
          <Info label="Status akun" value={`${c.account_status || "-"} / ${c.account_stage || "-"}`} /><Info label="Profil lengkap" value={formatDateTime(c.profile_completed_at)} />
          <Info label="Telepon terverifikasi" value={formatDateTime(c.phone_verified_at)} /><Info label="Email terverifikasi" value={formatDateTime(c.email_verified_at)} />
          <Info label="Gender" value={c.gender} /><Info label="Tanggal lahir" value={formatDate(c.birth_date)} />
          <Info label="Izin marketing" value={c.marketing_opt_in ? "Ya" : "Tidak"} />
        </CardContent></Card>
      </TabsContent>
      <TabsContent value="tenants">
        <Card><CardHeader><CardTitle className="text-base">Jejak tenant dan minat</CardTitle></CardHeader><CardContent className="space-y-3">{detail.tenants.map((tenant) => <div key={tenant.id} className="flex items-center justify-between gap-4 border-b pb-3 last:border-0"><div><div className="font-medium">{tenant.name}</div><div className="text-xs text-muted-foreground">{tenant.business_category || "Tanpa kategori"} · {tenant.relationship}</div></div><div className="text-right text-xs text-muted-foreground">{formatDate(tenant.last_activity)}</div></div>)}{detail.tenants.length === 0 && <p className="text-sm text-muted-foreground">Belum ada interaksi tenant.</p>}</CardContent></Card>
      </TabsContent>
      <TabsContent value="transactions">
        <Card><CardContent className="overflow-x-auto p-0"><Table><TableHeader><TableRow><TableHead>Tanggal</TableHead><TableHead>Tenant</TableHead><TableHead>Jenis</TableHead><TableHead>Status</TableHead><TableHead className="text-right">Tagihan</TableHead><TableHead className="text-right">Dibayar</TableHead></TableRow></TableHeader><TableBody>{detail.transactions.map((tx) => <TableRow key={`${tx.type}-${tx.id}`}><TableCell>{formatDateTime(tx.created_at)}</TableCell><TableCell>{tx.tenant_name}</TableCell><TableCell className="uppercase">{tx.type}</TableCell><TableCell>{tx.status} · {tx.payment_status}</TableCell><TableCell className="text-right">{formatIDR(tx.amount)}</TableCell><TableCell className="text-right font-medium">{formatIDR(tx.paid_amount)}</TableCell></TableRow>)}{detail.transactions.length === 0 && <TableRow><TableCell colSpan={6} className="py-8 text-center text-muted-foreground">Belum ada transaksi.</TableCell></TableRow>}</TableBody></Table></CardContent></Card>
      </TabsContent>
    </Tabs>
  </div>;
}

function Metric({ icon: Icon, label, value }: { icon: React.ElementType; label: string; value: string }) {
  return <Card><CardContent className="flex items-center gap-3 p-4"><span className="rounded-lg bg-primary/10 p-2 text-primary"><Icon className="h-4 w-4" /></span><div><div className="text-xs text-muted-foreground">{label}</div><div className="font-semibold tabular-nums">{value}</div></div></CardContent></Card>;
}

function Info({ label, value }: { label: string; value?: string | null }) {
  return <div><div className="text-xs text-muted-foreground">{label}</div><div className="text-sm font-medium">{value || "-"}</div></div>;
}
