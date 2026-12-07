"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Gift, Link2, Loader2, Search, Settings2, Users } from "lucide-react";
import {
  assignPlatformReferral,
  getPlatformReferrals,
  getPlatformTenants,
  updateReferralProgramSettings,
  type PlatformReferralItem,
  type ReferralProgramSettings,
} from "@/lib/platform-admin";
import { formatDateTime } from "@/lib/format";
import { StatCard } from "@/components/stat-card";
import { Card, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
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

const sourceLabel: Record<string, string> = {
  signup: "Saat daftar",
  claim: "Isi kode di app",
  admin: "Dipasangkan admin",
};

const errorMessage = (err: unknown, fallback: string) =>
  (err as { response?: { data?: { error?: string } } })?.response?.data?.error || fallback;

function CreditBadge({ item }: { item: PlatformReferralItem }) {
  const m = item.credit_months || 1;
  switch (item.credit_status) {
    case "applied":
      return <Badge className="bg-emerald-100 text-emerald-800 hover:bg-emerald-100">+{m} bln diterapkan</Badge>;
    case "pending":
      return <Badge className="bg-amber-100 text-amber-800 hover:bg-amber-100">+{m} bln pending</Badge>;
    case "capped":
      return <Badge variant="secondary">Kuota penuh</Badge>;
    case "repeat":
      return <Badge variant="secondary">Bisnis tambahan (tanpa bonus pengajak)</Badge>;
    default:
      return (
        <Badge variant="outline">{item.subscription_status === "trial" ? "Trial, belum bayar" : "Belum bayar"}</Badge>
      );
  }
}

export default function ReferralPage() {
  const [q, setQ] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const { data, isLoading, mutate } = useSWR(["platform-referrals", query, status], () =>
    getPlatformReferrals(query, status === "all" ? "" : status),
  );
  const [assignOpen, setAssignOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setQuery(q.trim()), 350);
    return () => window.clearTimeout(t);
  }, [q]);

  const rows = data?.items ?? [];
  const stats = data?.stats;
  const settings = data?.settings;

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard title="Tenant ter-refer" value={String(stats?.attributed ?? 0)} icon={Users} />
        <StatCard title="Sudah bayar (hadiah keluar)" value={String(stats?.paid ?? 0)} icon={Gift} />
        <StatCard title="Bulan diterapkan ke pengajak" value={String(stats?.months_applied ?? 0)} icon={Gift} />
        <StatCard title="Bulan pending" value={String(stats?.months_pending ?? 0)} icon={Gift} />
      </div>

      <Card>
        <CardContent className="flex flex-col gap-3 pt-6">
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div className="text-sm text-muted-foreground">
              Program:{" "}
              {settings ? (
                <span className="font-medium text-foreground">
                  {settings.enabled ? "Aktif" : "Dijeda"} · pengajak +{settings.referrer_months} bln · yang diajak +
                  {settings.referred_months} bln · maks {settings.yearly_cap} bln/12 bln
                </span>
              ) : (
                "-"
              )}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setSettingsOpen(true)} disabled={!settings}>
                <Settings2 className="mr-1.5 h-4 w-4" /> Setelan
              </Button>
              <Button size="sm" onClick={() => setAssignOpen(true)}>
                <Link2 className="mr-1.5 h-4 w-4" /> Pasangkan pengajak
              </Button>
            </div>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" />
              <Input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Cari nama bisnis atau kode pengajak"
                className="pl-8"
              />
            </div>
            <Select value={status} onValueChange={setStatus}>
              <SelectTrigger className="sm:w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">Semua</SelectItem>
                <SelectItem value="unpaid">Belum bayar</SelectItem>
                <SelectItem value="paid">Sudah bayar</SelectItem>
                <SelectItem value="pending">Kredit pending</SelectItem>
                <SelectItem value="capped">Kuota penuh</SelectItem>
                <SelectItem value="repeat">Bisnis tambahan</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {isLoading ? (
            <Skeleton className="h-40 w-full" />
          ) : rows.length === 0 ? (
            <p className="py-10 text-center text-sm text-muted-foreground">Belum ada referral.</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Bisnis diajak</TableHead>
                    <TableHead>Pengajak</TableHead>
                    <TableHead>Jalur</TableHead>
                    <TableHead>Tanggal</TableHead>
                    <TableHead>Hadiah</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((r) => (
                    <TableRow key={r.referred_id}>
                      <TableCell>
                        <div className="font-medium">{r.referred_name}</div>
                        <div className="text-xs text-muted-foreground">{r.referred_slug}</div>
                      </TableCell>
                      <TableCell>
                        <div className="font-medium">{r.referrer_name}</div>
                        <div className="font-mono text-xs text-muted-foreground">{r.referrer_code || "-"}</div>
                      </TableCell>
                      <TableCell className="text-sm">{sourceLabel[r.source] || r.source}</TableCell>
                      <TableCell className="text-sm">{formatDateTime(r.created_at)}</TableCell>
                      <TableCell>
                        <CreditBadge item={r} />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      <AssignDialog open={assignOpen} onOpenChange={setAssignOpen} onDone={() => void mutate()} />
      {settings ? (
        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          initial={settings}
          onDone={() => void mutate()}
        />
      ) : null}
    </div>
  );
}

function AssignDialog({
  open,
  onOpenChange,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onDone: () => void;
}) {
  const { data: tenants } = useSWR("platform-tenants-for-referral", getPlatformTenants, { revalidateOnFocus: false });
  const [search, setSearch] = useState("");
  const [tenantId, setTenantId] = useState("");
  const [code, setCode] = useState("");
  const [saving, setSaving] = useState(false);

  const matches = useMemo(() => {
    const list = Array.isArray(tenants) ? tenants : [];
    const s = search.trim().toLowerCase();
    if (!s) return list.slice(0, 8);
    return list
      .filter((t) => t.name?.toLowerCase().includes(s) || t.slug?.toLowerCase().includes(s))
      .slice(0, 8);
  }, [tenants, search]);
  const picked = (Array.isArray(tenants) ? tenants : []).find((t) => t.id === tenantId);

  const submit = async () => {
    setSaving(true);
    try {
      await assignPlatformReferral(tenantId, code);
      toast.success("Pengajak dipasangkan");
      onOpenChange(false);
      setTenantId("");
      setCode("");
      setSearch("");
      onDone();
    } catch (err) {
      toast.error(errorMessage(err, "Gagal memasangkan"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Pasangkan pengajak</DialogTitle>
          <DialogDescription>
            Untuk pelanggan yang minta dibantu. Pengajak bisa diganti selama hadiah belum diberikan. Bonus berlaku di
            pembayaran langganan berikutnya.
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <Label>Bisnis yang diajak</Label>
            {picked ? (
              <div className="flex items-center justify-between rounded-md border px-3 py-2 text-sm">
                <span>
                  <b>{picked.name}</b> <span className="text-muted-foreground">({picked.slug})</span>
                </span>
                <Button variant="ghost" size="sm" onClick={() => setTenantId("")}>
                  Ganti
                </Button>
              </div>
            ) : (
              <>
                <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari nama / slug" />
                <div className="max-h-48 overflow-y-auto rounded-md border">
                  {!tenants ? (
                    <div className="p-3 text-sm text-muted-foreground">Memuat...</div>
                  ) : matches.length === 0 ? (
                    <div className="p-3 text-sm text-muted-foreground">Tidak ditemukan</div>
                  ) : (
                    matches.map((t) => (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => setTenantId(t.id)}
                        className="block w-full px-3 py-2 text-left text-sm hover:bg-muted"
                      >
                        {t.name} <span className="text-muted-foreground">({t.slug})</span>
                      </button>
                    ))
                  )}
                </div>
              </>
            )}
          </div>
          <div className="space-y-1.5">
            <Label>Kode pengajak</Label>
            <Input
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 16))}
              placeholder="Contoh: WHITEBOX"
              className="font-mono"
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button disabled={!tenantId || code.length < 4 || saving} onClick={() => void submit()}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Pasangkan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({
  open,
  onOpenChange,
  initial,
  onDone,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  initial: ReferralProgramSettings;
  onDone: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    if (open) setForm(initial);
  }, [open, initial]);

  const num = (key: keyof ReferralProgramSettings) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: Number(e.target.value || 0) }));

  const save = async () => {
    setSaving(true);
    try {
      await updateReferralProgramSettings(form);
      toast.success("Setelan referral disimpan");
      onOpenChange(false);
      onDone();
    } catch (err) {
      toast.error(errorMessage(err, "Gagal menyimpan"));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Setelan program referral</DialogTitle>
          <DialogDescription>Berlaku untuk hadiah baru; hadiah yang sudah tercatat tidak berubah.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.enabled}
              onChange={(e) => setForm((f) => ({ ...f, enabled: e.target.checked }))}
            />
            Program aktif
          </label>
          <div className="grid grid-cols-3 gap-3">
            <div className="space-y-1.5">
              <Label>Bonus pengajak (bln)</Label>
              <Input type="number" min={0} max={12} value={form.referrer_months} onChange={num("referrer_months")} />
            </div>
            <div className="space-y-1.5">
              <Label>Bonus diajak (bln)</Label>
              <Input type="number" min={0} max={12} value={form.referred_months} onChange={num("referred_months")} />
            </div>
            <div className="space-y-1.5">
              <Label>Maks/12 bln</Label>
              <Input type="number" min={0} max={120} value={form.yearly_cap} onChange={num("yearly_cap")} />
            </div>
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Batal
          </Button>
          <Button disabled={saving} onClick={() => void save()}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Simpan
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
