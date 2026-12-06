"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { BadgeCheck, Banknote, Clock, Landmark, Loader2, ShieldAlert, Wallet } from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { formatDateTime, formatIDR } from "@/lib/format";
import { getPlatformTenants, uploadPlatformImage } from "@/lib/platform-admin";
import {
  ACCOUNT_STATUS_LABEL,
  RECONCILE_RESULT_LABEL,
  getLastReconcile,
  runReconcile,
  type ReconcileReport,
  WITHDRAWAL_STATUS_LABEL,
  bpayAccountAction,
  bpayWithdrawalAction,
  getBPayAccount,
  getBPayAudit,
  getBPayConfig,
  getBPaySummary,
  listBPayAccounts,
  listBPayWithdrawals,
  saveBPayConfig,
  type BPayConfig,
  type BPayWithdrawal,
} from "@/lib/bookinaja-pay";

type ApiErr = { response?: { data?: { error?: string } } };
const errMsg = (e: unknown, f: string) => (e as ApiErr).response?.data?.error || f;

function tone(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (["verified", "paid"].includes(status)) return "default";
  if (["submitted", "requested", "approved"].includes(status)) return "secondary";
  if (["rejected", "suspended"].includes(status)) return "destructive";
  return "outline";
}

export default function BookinajaPayAdminPage() {
  const { data: sum, isLoading, mutate: refreshSum } = useSWR("bpay-summary", getBPaySummary);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title="Utang ke tenant"
          value={formatIDR(sum?.owed_to_tenants)}
          hint="Total net tenant − sudah ditransfer"
          icon={Landmark}
          loading={isLoading}
        />
        <StatCard
          title="Antrean penarikan"
          value={formatIDR(sum?.pending_withdrawal)}
          hint={`${sum?.pending_count ?? 0} permintaan`}
          icon={Clock}
          loading={isLoading}
        />
        <StatCard
          title="Fee Bookinaja"
          value={formatIDR(sum?.total_fee)}
          hint={`Dari ${formatIDR(sum?.total_gross)} transaksi`}
          icon={Wallet}
          loading={isLoading}
        />
        <StatCard
          title="Menunggu verifikasi"
          value={sum?.accounts_to_verify ?? 0}
          hint={`MDR QRIS: ${formatIDR(sum?.total_mdr)}`}
          icon={ShieldAlert}
          loading={isLoading}
        />
      </div>

      <Tabs defaultValue="withdrawals">
        <TabsList>
          <TabsTrigger value="withdrawals">Penarikan</TabsTrigger>
          <TabsTrigger value="accounts">Verifikasi tenant</TabsTrigger>
          <TabsTrigger value="reconcile">Rekonsiliasi</TabsTrigger>
          <TabsTrigger value="settings">Setelan</TabsTrigger>
        </TabsList>
        <TabsContent value="withdrawals">
          <WithdrawalsTab onChange={() => void refreshSum()} />
        </TabsContent>
        <TabsContent value="accounts">
          <AccountsTab onChange={() => void refreshSum()} />
        </TabsContent>
        <TabsContent value="reconcile">
          <ReconcileTab onChange={() => void refreshSum()} />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------- Penarikan ----------------

function WithdrawalsTab({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState("requested");
  const { data, isLoading, mutate } = useSWR(["bpay-wd", status], () =>
    listBPayWithdrawals(status === "all" ? "" : status),
  );
  const [dialog, setDialog] = useState<{ w: BPayWithdrawal; action: "paid" | "reject" } | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const rows = data ?? [];

  async function approve(w: BPayWithdrawal) {
    setBusy(w.id);
    try {
      await bpayWithdrawalAction(w.id, "approve");
      toast.success("Penarikan disetujui");
      await mutate();
      onChange();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyetujui"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap gap-1.5">
          {["requested", "approved", "paid", "rejected", "cancelled", "all"].map((s) => (
            <Button key={s} size="sm" variant={status === s ? "default" : "outline"} onClick={() => setStatus(s)}>
              {s === "all" ? "Semua" : WITHDRAWAL_STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tenant</TableHead>
                <TableHead>Rekening tujuan</TableHead>
                <TableHead className="text-right">Nominal</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Diajukan</TableHead>
                <TableHead className="text-right">Aksi</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading
                ? Array.from({ length: 3 }).map((_, i) => (
                    <TableRow key={i}>
                      <TableCell colSpan={6}>
                        <Skeleton className="h-6 w-full" />
                      </TableCell>
                    </TableRow>
                  ))
                : null}
              {!isLoading && rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                    Tidak ada penarikan.
                  </TableCell>
                </TableRow>
              ) : null}
              {rows.map((w) => (
                <TableRow key={w.id}>
                  <TableCell className="font-medium">{w.tenant_name || w.tenant_slug}</TableCell>
                  <TableCell className="text-sm">
                    <div>
                      {w.bank_name} {w.bank_account_number}
                    </div>
                    <div className="text-xs text-muted-foreground">a.n. {w.bank_account_name}</div>
                  </TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{formatIDR(w.amount)}</TableCell>
                  <TableCell>
                    <Badge variant={tone(w.status)}>{WITHDRAWAL_STATUS_LABEL[w.status] || w.status}</Badge>
                    {w.transfer_ref ? <div className="mt-1 text-xs text-muted-foreground">Ref {w.transfer_ref}</div> : null}
                    {w.proof_url ? (
                      <a href={w.proof_url} target="_blank" rel="noreferrer" className="text-xs text-primary underline">
                        Bukti
                      </a>
                    ) : null}
                    {w.reason ? <div className="mt-1 text-xs text-destructive">{w.reason}</div> : null}
                  </TableCell>
                  <TableCell className="text-sm text-muted-foreground">{formatDateTime(w.requested_at)}</TableCell>
                  <TableCell className="text-right">
                    {w.status === "requested" || w.status === "approved" ? (
                      <div className="flex justify-end gap-1">
                        {w.status === "requested" ? (
                          <Button size="sm" variant="outline" disabled={busy === w.id} onClick={() => void approve(w)}>
                            Setujui
                          </Button>
                        ) : null}
                        <Button size="sm" onClick={() => setDialog({ w, action: "paid" })}>
                          <Banknote className="mr-1 h-3.5 w-3.5" /> Tandai ditransfer
                        </Button>
                        <Button size="sm" variant="ghost" onClick={() => setDialog({ w, action: "reject" })}>
                          Tolak
                        </Button>
                      </div>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
      {dialog ? (
        <ProcessDialog
          w={dialog.w}
          action={dialog.action}
          onClose={() => setDialog(null)}
          onDone={async () => {
            setDialog(null);
            await mutate();
            onChange();
          }}
        />
      ) : null}
    </Card>
  );
}

function ProcessDialog({
  w,
  action,
  onClose,
  onDone,
}: {
  w: BPayWithdrawal;
  action: "paid" | "reject";
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const [ref, setRef] = useState("");
  const [proof, setProof] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  async function submit() {
    setBusy(true);
    try {
      await bpayWithdrawalAction(w.id, action, action === "paid" ? { transfer_ref: ref, proof_url: proof } : { reason });
      toast.success(action === "paid" ? "Ditandai sudah ditransfer" : "Penarikan ditolak, saldo kembali ke tenant");
      await onDone();
    } catch (e) {
      toast.error(errMsg(e, "Gagal memproses"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{action === "paid" ? "Tandai sudah ditransfer" : "Tolak penarikan"}</DialogTitle>
          <DialogDescription>
            {w.tenant_name} · {formatIDR(w.amount)} ke {w.bank_name} {w.bank_account_number} a.n. {w.bank_account_name}
          </DialogDescription>
        </DialogHeader>
        {action === "paid" ? (
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>No. referensi transfer</Label>
              <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="mis. BCA 0123456789" />
            </div>
            <div className="space-y-1.5">
              <Label>Bukti transfer (opsional bila ada referensi)</Label>
              <Input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setUploading(true);
                  try {
                    setProof(await uploadPlatformImage(f));
                  } catch {
                    toast.error("Gagal mengunggah bukti");
                  } finally {
                    setUploading(false);
                  }
                }}
              />
              {uploading ? <p className="text-xs text-muted-foreground">Mengunggah…</p> : null}
              {proof ? <p className="text-xs text-emerald-600">Bukti terunggah</p> : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Pastikan dana sudah benar-benar ditransfer. Saldo tenant akan dikurangi permanen.
            </p>
          </div>
        ) : (
          <div className="space-y-1.5">
            <Label>Alasan (dilihat tenant)</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. rekening tidak aktif" />
          </div>
        )}
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button
            variant={action === "reject" ? "destructive" : "default"}
            onClick={() => void submit()}
            disabled={busy || uploading || (action === "paid" ? !ref.trim() && !proof : !reason.trim())}
          >
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            {action === "paid" ? "Konfirmasi transfer" : "Tolak"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Verifikasi tenant ----------------

function AccountsTab({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState("submitted");
  const { data, isLoading, mutate } = useSWR(["bpay-acc", status], () =>
    listBPayAccounts(status === "all" ? "" : status),
  );
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = data ?? [];
  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap gap-1.5">
          {["submitted", "verified", "rejected", "suspended", "draft", "all"].map((s) => (
            <Button key={s} size="sm" variant={status === s ? "default" : "outline"} onClick={() => setStatus(s)}>
              {s === "all" ? "Semua" : ACCOUNT_STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tenant</TableHead>
              <TableHead>Pemilik</TableHead>
              <TableHead>Rekening</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Saldo</TableHead>
              <TableHead />
            </TableRow>
          </TableHeader>
          <TableBody>
            {isLoading ? (
              <TableRow>
                <TableCell colSpan={6}>
                  <Skeleton className="h-6 w-full" />
                </TableCell>
              </TableRow>
            ) : null}
            {!isLoading && rows.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-sm text-muted-foreground">
                  Tidak ada data.
                </TableCell>
              </TableRow>
            ) : null}
            {rows.map((r) => (
              <TableRow key={r.tenant_id}>
                <TableCell>
                  <div className="font-medium">{r.tenant_name}</div>
                  <div className="text-xs text-muted-foreground">{r.tenant_slug}</div>
                </TableCell>
                <TableCell className="text-sm">
                  {r.account.owner_name}
                  <div className="text-xs text-muted-foreground">NIK ••••{r.account.owner_nik_last4}</div>
                </TableCell>
                <TableCell className="text-sm">
                  {r.account.bank_name} {r.account.bank_account_number}
                  <div className="text-xs text-muted-foreground">a.n. {r.account.bank_account_name}</div>
                </TableCell>
                <TableCell>
                  <Badge variant={tone(r.account.status)}>
                    {ACCOUNT_STATUS_LABEL[r.account.status] || r.account.status}
                  </Badge>
                </TableCell>
                <TableCell className="text-right tabular-nums">{formatIDR(r.balance.available)}</TableCell>
                <TableCell className="text-right">
                  <Button size="sm" variant="outline" onClick={() => setOpenId(r.tenant_id)}>
                    Detail
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </CardContent>
      {openId ? (
        <AccountDialog
          tenantId={openId}
          onClose={() => setOpenId(null)}
          onDone={async () => {
            setOpenId(null);
            await mutate();
            onChange();
          }}
        />
      ) : null}
    </Card>
  );
}

function AccountDialog({
  tenantId,
  onClose,
  onDone,
}: {
  tenantId: string;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const { data: acc } = useSWR(["bpay-acc-detail", tenantId], () => getBPayAccount(tenantId));
  const { data: audit } = useSWR(["bpay-audit", tenantId], () => getBPayAudit(tenantId));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function act(action: "verify" | "reject" | "suspend") {
    if ((action === "reject" || action === "suspend") && !reason.trim()) {
      toast.error("Isi alasan dulu");
      return;
    }
    setBusy(action);
    try {
      await bpayAccountAction(tenantId, action, reason);
      toast.success(action === "verify" ? "Tenant terverifikasi" : action === "reject" ? "Pengajuan ditolak" : "Akun ditangguhkan");
      await onDone();
    } catch (e) {
      toast.error(errMsg(e, "Gagal memperbarui"));
    } finally {
      setBusy(null);
    }
  }

  const a = acc?.account;
  const rows: [string, string][] = a
    ? [
        ["Pemilik", a.owner_name],
        ["NIK", acc?.owner_nik || `••••${a.owner_nik_last4}`],
        ["No. HP", a.owner_phone],
        ["Usaha", [a.business_name, a.business_nib ? `NIB ${a.business_nib}` : ""].filter(Boolean).join(" · ")],
        ["Alamat", a.business_address],
        ["Rekening", `${a.bank_name} ${a.bank_account_number} a.n. ${a.bank_account_name}`],
        ["S&K", `${a.terms_version} · ${formatDateTime(a.terms_accepted_at)}`],
        ["Diajukan", formatDateTime(a.submitted_at)],
        ["Saldo", `tersedia ${formatIDR(acc?.balance.available)} · tertahan ${formatIDR(acc?.balance.pending)}`],
      ]
    : [];

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>{acc?.tenant_name || "Memuat…"}</DialogTitle>
          <DialogDescription>
            {a ? ACCOUNT_STATUS_LABEL[a.status] || a.status : ""}
            {a?.rejection_reason ? ` - ${a.rejection_reason}` : ""}
          </DialogDescription>
        </DialogHeader>
        {!acc ? (
          <Skeleton className="h-40 w-full" />
        ) : (
          <div className="space-y-4">
            <dl className="space-y-1.5 text-sm">
              {rows.map(([k, v]) => (
                <div key={k} className="flex gap-3">
                  <dt className="w-24 shrink-0 text-muted-foreground">{k}</dt>
                  <dd className="min-w-0 flex-1 break-words">{v || "-"}</dd>
                </div>
              ))}
            </dl>
            <div className="space-y-1.5">
              <Label>Alasan (untuk tolak / tangguhkan)</Label>
              <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. nama rekening tidak sesuai KTP" />
            </div>
            <Card>
              <CardHeader className="py-3">
                <CardTitle className="text-sm">Jejak audit</CardTitle>
              </CardHeader>
              <CardContent className="max-h-48 space-y-1.5 overflow-y-auto pb-3 text-xs">
                {(audit ?? []).length === 0 ? <p className="text-muted-foreground">Belum ada.</p> : null}
                {(audit ?? []).map((e) => (
                  <div key={e.id} className="flex gap-2">
                    <span className="w-28 shrink-0 text-muted-foreground">{formatDateTime(e.created_at)}</span>
                    <span className="font-medium">{e.action}</span>
                    <span className="truncate text-muted-foreground">{e.actor}</span>
                  </div>
                ))}
              </CardContent>
            </Card>
          </div>
        )}
        <DialogFooter className="gap-2">
          {a && (a.status === "submitted" || a.status === "suspended") ? (
            <Button onClick={() => void act("verify")} disabled={busy != null}>
              {busy === "verify" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BadgeCheck className="mr-1.5 h-4 w-4" />}
              Verifikasi
            </Button>
          ) : null}
          {a && a.status === "submitted" ? (
            <Button variant="outline" onClick={() => void act("reject")} disabled={busy != null}>
              Tolak
            </Button>
          ) : null}
          {a && a.status === "verified" ? (
            <Button variant="destructive" onClick={() => void act("suspend")} disabled={busy != null}>
              Tangguhkan
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Setelan ----------------

function SettingsTab() {
  const { data, mutate } = useSWR("bpay-config", getBPayConfig);
  return data ? <SettingsForm key={JSON.stringify(data)} initial={data} onSaved={() => void mutate()} /> : <Skeleton className="mt-3 h-60 w-full" />;
}

function SettingsForm({ initial, onSaved }: { initial: BPayConfig; onSaved: () => void }) {
  const [cfg, setCfg] = useState<BPayConfig>({ ...initial, tenant_ids: initial.tenant_ids ?? [] });
  const [ids, setIds] = useState<string[]>(initial.tenant_ids ?? []);
  const [busy, setBusy] = useState(false);
  const num = (k: keyof BPayConfig) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setCfg((c) => ({ ...c, [k]: Number(e.target.value || 0) }));

  async function save() {
    setBusy(true);
    try {
      await saveBPayConfig({
        ...cfg,
        tenant_ids: ids,
      });
      toast.success("Setelan disimpan");
      onSaved();
    } catch (e) {
      toast.error(errMsg(e, "Gagal menyimpan"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-3">
      <CardContent className="space-y-4 pt-6">
        <label className="flex items-center gap-2 text-sm font-medium">
          <input type="checkbox" checked={cfg.enabled} onChange={(e) => setCfg({ ...cfg, enabled: e.target.checked })} />
          Program Bookinaja Pay menyala
        </label>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={cfg.all_tenants}
            onChange={(e) => setCfg({ ...cfg, all_tenants: e.target.checked })}
          />
          Buka untuk semua tenant (tetap wajib terverifikasi)
        </label>
        {!cfg.all_tenants ? (
          <div className="space-y-1.5">
            <Label>Tenant yang diizinkan</Label>
            <TenantPicker value={ids} onChange={setIds} />
            <p className="text-xs text-muted-foreground">
              Tenant yang diverifikasi otomatis ditambahkan ke daftar ini.
            </p>
          </div>
        ) : null}
        <div className="grid gap-3 sm:grid-cols-4">
          <div className="space-y-1.5">
            <Label>MDR (bps)</Label>
            <Input type="number" value={cfg.mdr_bps} onChange={num("mdr_bps")} />
          </div>
          <div className="space-y-1.5">
            <Label>Fee Bookinaja (bps, -1 = gratis)</Label>
            <Input type="number" value={cfg.fee_bps} onChange={num("fee_bps")} />
          </div>
          <div className="space-y-1.5">
            <Label>Settlement (hari)</Label>
            <Input type="number" value={cfg.settle_days} onChange={num("settle_days")} />
          </div>
          <div className="space-y-1.5">
            <Label>Min. tarik (Rp)</Label>
            <Input type="number" value={cfg.min_withdraw} onChange={num("min_withdraw")} />
          </div>
        </div>
        <p className="text-xs text-muted-foreground">
          100 bps = 1%. Perubahan biaya berlaku untuk transaksi berikutnya; transaksi lama tidak berubah.
        </p>
        <div className="flex justify-end">
          <Button onClick={() => void save()} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Simpan setelan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

// Pemilih tenant: cari nama/slug, klik untuk menambah; chip untuk menghapus.
function TenantPicker({ value, onChange }: { value: string[]; onChange: (ids: string[]) => void }) {
  const { data: tenants } = useSWR("platform-tenants-all", getPlatformTenants);
  const [q, setQ] = useState("");
  const byId = new Map((tenants ?? []).map((t) => [t.id, t]));
  const query = q.trim().toLowerCase();
  const results = query
    ? (tenants ?? [])
        .filter((t) => !value.includes(t.id))
        .filter((t) => `${t.name} ${t.slug}`.toLowerCase().includes(query))
        .slice(0, 8)
    : [];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-1.5">
        {value.length === 0 ? <span className="text-xs text-muted-foreground">Belum ada tenant.</span> : null}
        {value.map((id) => {
          const t = byId.get(id);
          return (
            <span key={id} className="inline-flex items-center gap-1 rounded-full border bg-muted/50 py-0.5 pl-2.5 pr-1 text-xs">
              <span className="font-medium">{t?.name ?? id.slice(0, 8)}</span>
              {t ? <span className="text-muted-foreground">{t.slug}</span> : null}
              <button
                type="button"
                aria-label="Hapus"
                onClick={() => onChange(value.filter((x) => x !== id))}
                className="ml-0.5 rounded-full px-1.5 text-muted-foreground hover:bg-muted hover:text-foreground"
              >
                ×
              </button>
            </span>
          );
        })}
      </div>
      <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Cari tenant (nama / slug)…" />
      {results.length ? (
        <div className="divide-y rounded-md border">
          {results.map((t) => (
            <button
              key={t.id}
              type="button"
              onClick={() => {
                onChange([...value, t.id]);
                setQ("");
              }}
              className="flex w-full items-center justify-between px-3 py-2 text-left text-sm hover:bg-muted/50"
            >
              <span>
                <span className="font-medium">{t.name}</span> <span className="text-muted-foreground">{t.slug}</span>
              </span>
              <span className="text-xs text-primary">Tambah</span>
            </button>
          ))}
        </div>
      ) : query ? (
        <p className="text-xs text-muted-foreground">Tidak ada tenant cocok.</p>
      ) : null}
    </div>
  );
}

// ---------------- Rekonsiliasi ----------------

function ReconcileTab({ onChange }: { onChange: () => void }) {
  const { data: last, mutate } = useSWR("bpay-reconcile-last", getLastReconcile);
  const [days, setDays] = useState(3);
  const [busy, setBusy] = useState(false);
  const [report, setReport] = useState<ReconcileReport | null>(null);
  const rep = report ?? last ?? null;

  async function run() {
    setBusy(true);
    try {
      const r = await runReconcile(days);
      setReport(r);
      await mutate();
      onChange();
      toast.success(
        r.recovered > 0
          ? `${r.recovered} transaksi dipulihkan`
          : r.mismatch > 0
            ? `${r.mismatch} selisih ditemukan`
            : "Semua transaksi cocok",
      );
    } catch (e) {
      toast.error(errMsg(e, "Rekonsiliasi gagal"));
    } finally {
      setBusy(false);
    }
  }

  const resultTone = (r: string): "default" | "secondary" | "destructive" | "outline" =>
    r === "ok" ? "outline" : r === "recovered" ? "default" : r === "mismatch" || r === "error" ? "destructive" : "secondary";

  return (
    <Card className="mt-3">
      <CardContent className="space-y-4 pt-6">
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1.5">
            <Label>Periode (hari ke belakang)</Label>
            <Input type="number" min={1} max={31} className="w-28" value={days} onChange={(e) => setDays(Number(e.target.value || 3))} />
          </div>
          <Button onClick={() => void run()} disabled={busy}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Jalankan rekonsiliasi
          </Button>
          <p className="text-xs text-muted-foreground">
            Mencocokkan transaksi QRIS dengan status di Midtrans. Otomatis tiap 30 menit (2 hari terakhir).
            Pembayaran lunas yang terlewat webhook-nya akan dicatat ulang.
          </p>
        </div>
        {!rep ? (
          <p className="text-sm text-muted-foreground">Belum ada laporan sejak server terakhir dijalankan.</p>
        ) : (
          <>
            <div className="grid gap-2 sm:grid-cols-5">
              {[
                ["Dicek", rep.checked],
                ["Cocok", rep.ok],
                ["Dipulihkan", rep.recovered],
                ["Selisih", rep.mismatch],
                ["Gagal cek", rep.errors],
              ].map(([k, v]) => (
                <div key={String(k)} className="rounded-lg border p-3">
                  <div className="text-xs text-muted-foreground">{k}</div>
                  <div className="text-xl font-semibold tabular-nums">{v}</div>
                </div>
              ))}
            </div>
            <p className="text-xs text-muted-foreground">
              Terakhir {formatDateTime(rep.ran_at)} · {rep.days} hari
            </p>
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Order</TableHead>
                  <TableHead>Tenant</TableHead>
                  <TableHead>Midtrans</TableHead>
                  <TableHead className="text-right">Nominal</TableHead>
                  <TableHead className="text-right">Tercatat</TableHead>
                  <TableHead>Hasil</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {rep.items.length === 0 ? (
                  <TableRow>
                    <TableCell colSpan={6} className="py-8 text-center text-sm text-muted-foreground">
                      Tidak ada transaksi lunas di periode ini.
                    </TableCell>
                  </TableRow>
                ) : null}
                {rep.items.map((it) => (
                  <TableRow key={it.order_id}>
                    <TableCell className="font-mono text-xs">{it.order_id}</TableCell>
                    <TableCell className="text-sm">{it.tenant_name}</TableCell>
                    <TableCell className="text-sm">{it.midtrans_status || "-"}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(it.midtrans_amount || it.amount)}</TableCell>
                    <TableCell className="text-right tabular-nums">{formatIDR(it.ledger_gross)}</TableCell>
                    <TableCell>
                      <Badge variant={resultTone(it.result)}>{RECONCILE_RESULT_LABEL[it.result] || it.result}</Badge>
                      {it.note ? <div className="mt-1 text-xs text-muted-foreground">{it.note}</div> : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </>
        )}
      </CardContent>
    </Card>
  );
}
