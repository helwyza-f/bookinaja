"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { BadgeCheck, Banknote, Clock, Landmark, Loader2, ShieldAlert, Wallet } from "lucide-react";
import { StatCard } from "@/components/stat-card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { listQrisClaims, reviewQrisClaim, type QrisClaim } from "@/lib/bookinaja-pay";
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
import { getPlatformTenants } from "@/lib/platform-admin";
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
  type BPaySummary,
  listBPayAccounts,
  listBPayWithdrawals,
  saveBPayConfig,
  type BPayConfig,
  type BPayWithdrawal,
  downloadCashbookCSV,
  getCashbook,
  getMoneyPosition,
  listPayoutsDue,
  markPayoutPaid,
  undoPayout,
  type PayoutDue,
  uploadBPayProof,
} from "@/lib/bookinaja-pay";

type ApiErr = { response?: { data?: { error?: string } } };
const errMsg = (e: unknown, f: string) => (e as ApiErr).response?.data?.error || f;

function tone(status: string): "default" | "secondary" | "destructive" | "outline" {
  if (["verified", "paid"].includes(status)) return "default";
  if (["submitted", "requested", "approved"].includes(status)) return "secondary";
  if (["rejected", "suspended"].includes(status)) return "destructive";
  return "outline";
}

// Nama rekening penampung dana QRIS (Setelan → "Rekening penampung"); dipakai
// di semua teks panduan agar tak terkunci ke satu bank. Berbagi cache SWR dgn
// SettingsTab sehingga langsung ikut berubah setelah disimpan.
function useAccountLabel() {
  const { data } = useSWR("bpay-config", getBPayConfig);
  return data?.account_label?.trim() || "Livin";
}

export default function BookinajaPayAdminPage() {
  const acct = useAccountLabel();
  const { data: claimsPending } = useSWR("bpay-claims-pending", () => listQrisClaims("pending"), { refreshInterval: 60_000 });
  const { data: pos, isLoading, mutate: refreshPos } = useSWR("bpay-position", getMoneyPosition);
  const refresh = () => void refreshPos();
  const low = pos?.qios_days_left != null && pos.qios_days_left < 3;
  const todo = (pos?.requested_count ?? 0) + (pos?.due_tenants ?? 0);
  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard
          title={`Uang di rekening (${acct})`}
          value={formatIDR(pos?.in_account)}
          hint="Total masuk QRIS − sudah dicairkan"
          icon={Landmark}
          loading={isLoading}
        />
        <StatCard
          title="Milik tenant (belum cair)"
          value={formatIDR(pos?.owed_to_tenants)}
          hint={`Perlu ditransfer ${formatIDR((pos?.due_today ?? 0) + (pos?.requested_total ?? 0))} · ${pos?.requested_count ?? 0} permintaan + ${pos?.due_tenants ?? 0} jadwal`}
          icon={Clock}
          loading={isLoading}
        />
        <StatCard
          title="Milikmu (fee + kode unik)"
          value={formatIDR(pos?.platform_revenue)}
          hint={`Bersih ±${formatIDR((pos?.platform_revenue ?? 0) - (pos?.qios_fee_total ?? 0))} setelah biaya QiosPay`}
          icon={Wallet}
          loading={isLoading}
        />
        <StatCard
          title="Saldo Aktif QiosPay"
          value={pos?.qios_balance != null ? formatIDR(pos.qios_balance) : "-"}
          hint={
            pos?.qios_balance == null
              ? "Tak terbaca - cek dashboard QiosPay"
              : pos.qios_days_left != null
                ? `${low ? "⚠️ " : ""}Cukup ±${pos.qios_days_left} hari`
                : "Belum ada pemakaian"
          }
          icon={ShieldAlert}
          loading={isLoading}
        />
      </div>

      <Tabs defaultValue="today" className="min-w-0">
        {/* 6 tab tak muat di layar sempit: geser horizontal di dalam bar, bukan melebarkan halaman. */}
        <TabsList className="max-w-full justify-start overflow-x-auto [scrollbar-width:none]">
          <TabsTrigger value="today">
            Perlu ditransfer{todo ? ` (${todo})` : ""}
          </TabsTrigger>
          <TabsTrigger value="accounts">
            Verifikasi{pos?.accounts_pending ? ` (${pos.accounts_pending})` : ""}
          </TabsTrigger>
          <TabsTrigger value="claims">
            QRIS manual{claimsPending?.length ? ` (${claimsPending.length})` : ""}
          </TabsTrigger>
          <TabsTrigger value="cashbook">Buku kas</TabsTrigger>
          <TabsTrigger value="withdrawals">Riwayat cair</TabsTrigger>
          <TabsTrigger value="settings">Setelan</TabsTrigger>
        </TabsList>
        <TabsContent value="today">
          <PayoutsTodayTab onChange={refresh} />
        </TabsContent>
        <TabsContent value="accounts">
          <AccountsTab onChange={refresh} />
        </TabsContent>
        <TabsContent value="claims">
          <QrisClaimsTab />
        </TabsContent>
        <TabsContent value="cashbook">
          <CashbookTab />
        </TabsContent>
        <TabsContent value="withdrawals">
          <WithdrawalsTab onChange={refresh} />
        </TabsContent>
        <TabsContent value="settings">
          <SettingsTab />
        </TabsContent>
      </Tabs>
    </div>
  );
}

// ---------------- Pencairan hari ini ----------------

function copy(text: string, label: string) {
  void navigator.clipboard?.writeText(text);
  toast.success(`${label} disalin`);
}

function PayoutsTodayTab({ onChange }: { onChange: () => void }) {
  const acct = useAccountLabel();
  const { data, isLoading, mutate } = useSWR("bpay-due", listPayoutsDue);
  const [dialog, setDialog] = useState<{ d: PayoutDue; kind: "scheduled" | "manual" } | null>(null);
  const { data: reqs, mutate: mutateReqs } = useSWR("bpay-requests", async () => [
    ...(await listBPayWithdrawals("requested")),
    ...(await listBPayWithdrawals("approved")),
  ]);
  const [reqDialog, setReqDialog] = useState<{ w: BPayWithdrawal; action: "paid" | "reject" } | null>(null);
  const requests = [...(reqs ?? [])].sort((a, b) => a.requested_at.localeCompare(b.requested_at));
  const rows = (data ?? []).filter((r) => r.due > 0 || r.processing > 0);
  const dueRows = rows.filter((r) => r.due > 0);
  const total = dueRows.reduce((s, r) => s + r.due, 0);
  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        {requests.length ? (
          <div className="space-y-2">
            <div className="text-sm font-semibold">
              Permintaan tarik tenant · {requests.length} · {formatIDR(requests.reduce((t, w) => t + w.amount, 0))}
              <span className="ml-1 font-normal text-muted-foreground">transfer segera</span>
            </div>
            {requests.map((w) => (
              <div key={w.id} className="flex flex-wrap items-center gap-3 rounded-lg border border-amber-300 bg-amber-50/60 p-3 dark:border-amber-500/30 dark:bg-amber-500/5">
                <div className="min-w-[180px] flex-1">
                  <div className="font-semibold">{w.tenant_name || w.tenant_slug}</div>
                  <div className="text-sm">
                    {w.bank_name} {w.bank_account_number}
                    <span className="text-muted-foreground"> a.n. {w.bank_account_name || "-"}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">Diminta {formatDateTime(w.requested_at)}</div>
                </div>
                <div className="text-lg font-bold tabular-nums">{formatIDR(w.amount)}</div>
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="outline" onClick={() => copy(w.bank_account_number, "Nomor")}>
                    Salin nomor
                  </Button>
                  <Button size="sm" variant="outline" onClick={() => copy(String(w.amount), "Nominal")}>
                    Salin nominal
                  </Button>
                  <Button size="sm" onClick={() => setReqDialog({ w, action: "paid" })}>
                    Tandai terkirim
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setReqDialog({ w, action: "reject" })}>
                    Tolak
                  </Button>
                </div>
              </div>
            ))}
          </div>
        ) : null}
        <div className="pt-1 text-sm font-semibold">Jadwal harian · sebelum 12.00 WIB</div>
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          <b>Rutinitas:</b> transfer dari {acct} ke tiap tenant di bawah (transaksi s.d. kemarin 23.59) sebelum <b>12.00 WIB</b>,
          pastikan nama penerima di m-banking sama, lalu klik <b>Tandai terkirim</b>. Tenant dapat notifikasi otomatis.
          {dueRows.length ? (
            <div className="mt-1 font-semibold">
              Total hari ini: {formatIDR(total)} · {dueRows.length} tenant
            </div>
          ) : null}
        </div>
        {isLoading ? <Skeleton className="h-24 w-full" /> : null}
        {!isLoading && rows.length === 0 ? (
          <p className="py-6 text-center text-sm text-muted-foreground">Tidak ada jadwal pencairan hari ini.</p>
        ) : null}
        <div className="space-y-2">
          {rows.map((d) => (
            <div key={d.tenant_id} className="flex flex-wrap items-center gap-3 rounded-lg border p-3">
              <div className="min-w-[180px] flex-1">
                <div className="font-semibold">{d.tenant_name}</div>
                <div className="text-sm">
                  {d.bank_name} {d.account_number}
                  <span className="text-muted-foreground"> a.n. {d.account_name || "-"}</span>
                </div>
                {d.hold ? <div className="text-xs font-medium text-destructive">⚠️ {d.hold_reason} - jangan transfer dulu</div> : null}
              </div>
              <div className="text-right">
                <div className="text-lg font-bold tabular-nums">{formatIDR(d.due)}</div>
                <div className="text-xs text-muted-foreground">
                  {d.due_tx_count} transaksi{d.processing > 0 ? ` · +${formatIDR(d.processing)} hari ini (cair H+1)` : ""}
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                <Button size="sm" variant="outline" onClick={() => copy(d.account_number, "Nomor")}>
                  Salin nomor
                </Button>
                <Button size="sm" variant="outline" disabled={d.due <= 0} onClick={() => copy(String(d.due), "Nominal")}>
                  Salin nominal
                </Button>
                <Button size="sm" disabled={d.hold || d.due <= 0} onClick={() => setDialog({ d, kind: "scheduled" })}>
                  Tandai terkirim
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={d.hold || d.due + d.processing <= 0}
                  onClick={() => setDialog({ d, kind: "manual" })}
                  title="Cairkan semua saldo termasuk transaksi hari ini"
                >
                  Cairkan sekarang
                </Button>
              </div>
            </div>
          ))}
        </div>
      </CardContent>
      {reqDialog ? (
        <ProcessDialog
          w={reqDialog.w}
          action={reqDialog.action}
          onClose={() => setReqDialog(null)}
          onDone={async () => {
            setReqDialog(null);
            await Promise.all([mutateReqs(), mutate()]);
            onChange();
          }}
        />
      ) : null}
      {dialog ? (
        <MarkPaidDialog
          d={dialog.d}
          kind={dialog.kind}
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

function MarkPaidDialog({
  d,
  kind,
  onClose,
  onDone,
}: {
  d: PayoutDue;
  kind: "scheduled" | "manual";
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const acct = useAccountLabel();
  const [ref, setRef] = useState("");
  const [proof, setProof] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const amount = kind === "manual" ? d.due + d.processing : d.due;
  async function submit() {
    setBusy(true);
    try {
      const w = await markPayoutPaid(d.tenant_id, { kind, transfer_ref: ref, proof_url: proof });
      toast.success(`${formatIDR(w.amount)} tercatat terkirim ke ${d.tenant_name}`, {
        action: { label: "Batalkan", onClick: () => void undoPayout(d.tenant_id, w.id).then(() => onDone()) },
      });
      await onDone();
    } catch (e) {
      toast.error(errMsg(e, "Gagal mencatat"));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{kind === "manual" ? "Cairkan di luar jadwal" : "Tandai sudah ditransfer"}</DialogTitle>
          <DialogDescription>
            {d.tenant_name} · <b>{formatIDR(amount)}</b> ke {d.bank_name} {d.account_number} a.n. {d.account_name || "-"}
            {kind === "manual" ? " (semua saldo termasuk transaksi hari ini)" : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <p className="text-sm text-muted-foreground">Transfer dulu dari {acct} dengan nominal persis di atas, baru simpan.</p>
          <div className="space-y-1.5">
            <Label>No. referensi (opsional)</Label>
            <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder={`mis. nomor referensi ${acct}`} />
          </div>
          <div className="space-y-1.5">
            <Label>Bukti transfer (dilihat tenant)</Label>
            <Input
              type="file"
              accept="image/*,application/pdf"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                if (!f) return;
                setUploading(true);
                try {
                  setProof(await uploadBPayProof(f));
                } catch {
                  toast.error("Gagal mengunggah bukti");
                } finally {
                  setUploading(false);
                }
              }}
            />
            {uploading ? <p className="text-xs text-muted-foreground">Mengunggah…</p> : null}
            {proof ? <p className="text-xs text-emerald-600">Bukti terunggah ✓</p> : null}
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>
            Batal
          </Button>
          <Button onClick={() => void submit()} disabled={busy || uploading}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Banknote className="mr-1.5 h-4 w-4" />}
            Sudah ditransfer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

// ---------------- Buku kas ----------------

function CashbookTab() {
  const acct = useAccountLabel();
  const [month, setMonth] = useState(() => new Date().toISOString().slice(0, 7));
  const { data, isLoading } = useSWR(["bpay-cashbook", month], () => getCashbook(month));
  const rows = data ?? [];
  const t = rows.reduce(
    (s, r) => ({
      qris_in: s.qris_in + r.qris_in,
      tx_count: s.tx_count + r.tx_count,
      paid_out: s.paid_out + r.paid_out,
      revenue: s.revenue + r.revenue,
      qios_fee: s.qios_fee + r.qios_fee,
      net_revenue: s.net_revenue + r.net_revenue,
    }),
    { qris_in: 0, tx_count: 0, paid_out: 0, revenue: 0, qios_fee: 0, net_revenue: 0 },
  );
  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          <Input type="month" value={month} onChange={(e) => setMonth(e.target.value)} className="w-44" />
          <Button variant="outline" size="sm" onClick={() => void downloadCashbookCSV(month)}>
            Unduh CSV
          </Button>
          <span className="text-xs text-muted-foreground">
            Cek harian: total &quot;Masuk QRIS&quot; harus sama dengan mutasi {acct} hari itu. Biaya QiosPay = perkiraan 0,3%.
          </span>
        </div>
        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Tanggal</TableHead>
                <TableHead className="text-right">Masuk QRIS</TableHead>
                <TableHead className="text-right">Transaksi</TableHead>
                <TableHead className="text-right">Cair ke tenant</TableHead>
                <TableHead className="text-right">Pendapatan</TableHead>
                <TableHead className="text-right">Biaya QiosPay</TableHead>
                <TableHead className="text-right">Bersih</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {isLoading ? (
                <TableRow>
                  <TableCell colSpan={7}>
                    <Skeleton className="h-6 w-full" />
                  </TableCell>
                </TableRow>
              ) : null}
              {!isLoading && rows.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={7} className="py-10 text-center text-sm text-muted-foreground">
                    Belum ada transaksi bulan ini.
                  </TableCell>
                </TableRow>
              ) : null}
              {rows.map((r) => (
                <TableRow key={r.date}>
                  <TableCell>{r.date}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(r.qris_in)}</TableCell>
                  <TableCell className="text-right tabular-nums">{r.tx_count}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(r.paid_out)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(r.revenue)}</TableCell>
                  <TableCell className="text-right tabular-nums text-muted-foreground">−{formatIDR(r.qios_fee)}</TableCell>
                  <TableCell className="text-right font-semibold tabular-nums">{formatIDR(r.net_revenue)}</TableCell>
                </TableRow>
              ))}
              {rows.length ? (
                <TableRow className="font-bold">
                  <TableCell>Total</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(t.qris_in)}</TableCell>
                  <TableCell className="text-right tabular-nums">{t.tx_count}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(t.paid_out)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(t.revenue)}</TableCell>
                  <TableCell className="text-right tabular-nums">−{formatIDR(t.qios_fee)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatIDR(t.net_revenue)}</TableCell>
                </TableRow>
              ) : null}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>
  );
}

// ---------------- Penarikan ----------------

function WithdrawalsTab({ onChange }: { onChange: () => void }) {
  const [status, setStatus] = useState("paid");
  const { data, isLoading, mutate } = useSWR(["bpay-wd", status], () =>
    listBPayWithdrawals(status === "all" ? "" : status),
  );
  const [busy, setBusy] = useState<string | null>(null);
  const rows = data ?? [];

  // Pencairan salah tandai bisa dibatalkan ≤ 24 jam (sama dgn aturan backend).
  function canUndo(w: BPayWithdrawal) {
    if (w.status !== "paid" || !w.processed_at) return false;
    return Date.now() - new Date(w.processed_at).getTime() < 24 * 60 * 60 * 1000;
  }

  async function undo(w: BPayWithdrawal) {
    const ok = window.confirm(
      `Batalkan pencairan Rp${w.amount.toLocaleString("id-ID")} ke ${w.tenant_name || "tenant"}?\n\nSaldo kembali ke tenant. Lakukan hanya bila transfer TIDAK jadi dikirim / salah tandai.`,
    );
    if (!ok) return;
    setBusy(w.id);
    try {
      await undoPayout(w.tenant_id, w.id);
      toast.success("Pencairan dibatalkan, saldo kembali ke tenant");
      await mutate();
      onChange();
    } catch (e) {
      toast.error(errMsg(e, "Gagal membatalkan pencairan"));
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap gap-1.5">
          {["paid", "rejected", "cancelled", "all"].map((s) => (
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
                      <span className="text-xs text-muted-foreground">Di tab Perlu ditransfer</span>
                    ) : canUndo(w) ? (
                      <Button size="sm" variant="outline" disabled={busy === w.id} onClick={() => void undo(w)}>
                        Batalkan
                      </Button>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </div>
      </CardContent>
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
              <Label>No. referensi (opsional)</Label>
              <Input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="mis. BCA 0123456789" />
            </div>
            <div className="space-y-1.5">
              <Label>Bukti transfer (dilihat tenant)</Label>
              <Input
                type="file"
                accept="image/*,application/pdf"
                onChange={async (e) => {
                  const f = e.target.files?.[0];
                  if (!f) return;
                  setUploading(true);
                  try {
                    setProof(await uploadBPayProof(f));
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
            disabled={busy || uploading || (action === "reject" && !reason.trim())}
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
  const [status, setStatus] = useState("todo");
  const { data, isLoading, mutate } = useSWR(["bpay-acc", status], async () => {
    if (status !== "todo") return listBPayAccounts(status === "all" ? "" : status);
    const all = await listBPayAccounts("");
    return all.filter((r) => r.account.status === "submitted" || !!r.account.pending_change);
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const rows = data ?? [];
  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="flex flex-wrap gap-1.5">
          {["todo", "verified", "rejected", "suspended", "all"].map((s) => (
            <Button key={s} size="sm" variant={status === s ? "default" : "outline"} onClick={() => setStatus(s)}>
              {s === "all" ? "Semua" : s === "todo" ? "Perlu dicek" : ACCOUNT_STATUS_LABEL[s]}
            </Button>
          ))}
        </div>
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Tenant</TableHead>
              <TableHead>Tujuan cair</TableHead>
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
                  {r.account.bank_name} {r.account.bank_account_number}
                  <div className="text-xs text-muted-foreground">a.n. {r.account.bank_account_name || "- (belum dicek)"}</div>
                  {r.account.pending_change ? (
                    <div className="text-xs font-medium text-amber-600">
                      Minta ganti → {r.account.pending_change.bank_name} {r.account.pending_change.account_number}
                    </div>
                  ) : null}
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
  const acct = useAccountLabel();
  const { data: acc } = useSWR(["bpay-acc-detail", tenantId], () => getBPayAccount(tenantId));
  const { data: audit } = useSWR(["bpay-audit", tenantId], () => getBPayAudit(tenantId));
  const [reason, setReason] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  async function act(action: "verify" | "reject" | "suspend") {
    if (action === "verify" && !name.trim() && (pending || !acc?.account.bank_account_name)) {
      toast.error("Isi nama penerima dari m-banking dulu");
      return;
    }
    if ((action === "reject" || action === "suspend") && !reason.trim()) {
      toast.error("Isi alasan dulu");
      return;
    }
    setBusy(action);
    try {
      await bpayAccountAction(tenantId, action, reason, name);
      toast.success(action === "verify" ? "Tenant terverifikasi" : action === "reject" ? "Pengajuan ditolak" : "Akun ditangguhkan");
      await onDone();
    } catch (e) {
      toast.error(errMsg(e, "Gagal memperbarui"));
    } finally {
      setBusy(null);
    }
  }

  const a = acc?.account;
  const pending = a?.pending_change;
  const checkNumber = pending ? `${pending.bank_name} ${pending.account_number}` : a ? `${a.bank_name} ${a.bank_account_number}` : "";
  const rows: [string, string][] = a
    ? [
        ["Tujuan cair", `${a.payout_type === "ewallet" ? "E-wallet" : "Bank"} · ${a.bank_name} ${a.bank_account_number}`],
        ["Nama penerima", a.bank_account_name || "- (belum dicek)"],
        ...(pending ? ([["Minta ganti ke", `${pending.bank_name} ${pending.account_number}`]] as [string, string][]) : []),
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
            {a?.rejection_reason ? `: ${a.rejection_reason}` : ""}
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
            {a && (a.status === "submitted" || a.status === "suspended" || pending) ? (
              <div className="space-y-1.5 rounded-lg border bg-muted/40 p-3">
                <Label>Nama penerima di m-banking</Label>
                <p className="text-xs text-muted-foreground">
                  Buka transfer di {acct} ke <b>{checkNumber}</b>, berhenti di layar konfirmasi, ketik nama yang muncul.
                </p>
                <div className="flex gap-2">
                  <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="mis. BUDI WICAKSONO" />
                  <Button variant="outline" onClick={() => void navigator.clipboard?.writeText(checkNumber.split(" ").pop() || "")}>
                    Salin nomor
                  </Button>
                </div>
              </div>
            ) : null}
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
          {a && (a.status === "submitted" || a.status === "suspended" || pending) ? (
            <Button onClick={() => void act("verify")} disabled={busy != null}>
              {busy === "verify" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BadgeCheck className="mr-1.5 h-4 w-4" />}
              {pending ? "Setujui nomor baru" : "Setujui"}
            </Button>
          ) : null}
          {a && (a.status === "submitted" || pending) ? (
            <Button variant="outline" onClick={() => void act("reject")} disabled={busy != null}>
              Tolak
            </Button>
          ) : null}
          {a && a.status === "verified" && !pending ? (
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
  // Konfirmasi dampak saat program dimatikan / tenant dikeluarkan.
  const [impact, setImpact] = useState<{ title: string; summary: BPaySummary | null } | null>(null);
  const num = (k: keyof BPayConfig) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setCfg((c) => ({ ...c, [k]: Number(e.target.value || 0) }));

  // Apa yang dinonaktifkan oleh perubahan ini (null = tidak ada).
  function turningOff(): string | null {
    if (initial.enabled && !cfg.enabled) return "Matikan program Bookinaja Pay?";
    if (!cfg.enabled) return null;
    if (initial.all_tenants && !cfg.all_tenants) return "Batasi Bookinaja Pay ke tenant terpilih saja?";
    if (!cfg.all_tenants) {
      const removed = (initial.tenant_ids ?? []).filter((id) => !ids.includes(id)).length;
      if (removed > 0) return `Keluarkan ${removed} tenant dari Bookinaja Pay?`;
    }
    return null;
  }

  async function save() {
    const off = turningOff();
    if (off) {
      setBusy(true);
      const summary = await getBPaySummary().catch(() => null);
      setBusy(false);
      setImpact({ title: off, summary });
      return;
    }
    await doSave();
  }

  async function doSave() {
    setImpact(null);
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
            <Label>MDR (bps, QiosPay = 0)</Label>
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
          <div className="space-y-1.5 sm:col-span-4">
            <Label>Rekening penampung QRIS</Label>
            <Input
              value={cfg.account_label ?? ""}
              maxLength={40}
              placeholder="Livin"
              onChange={(e) => setCfg({ ...cfg, account_label: e.target.value })}
            />
            <p className="text-xs text-muted-foreground">
              Nama rekening tempat dana QRIS masuk (mis. Livin, GoPay Merchant). Hanya label panduan &amp; pesan WA ops.
            </p>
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
      <Dialog open={impact !== null} onOpenChange={(o) => !o && setImpact(null)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{impact?.title}</DialogTitle>
            <DialogDescription>
              Pembayaran baru lewat Bookinaja Pay berhenti untuk tenant yang terdampak. Uang yang sudah masuk tetap
              milik tenant.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 text-sm">
            <div className="rounded-lg border p-3">
              <div className="mb-1.5 font-medium">Yang berhenti</div>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>Opsi Bookinaja Pay hilang dari kasir, landing, QR meja & booking.</li>
                <li>Tenant melihat banner &quot;Bookinaja Pay sedang dinonaktifkan&quot;.</li>
              </ul>
            </div>
            <div className="rounded-lg border p-3">
              <div className="mb-1.5 font-medium">Yang tetap jalan</div>
              <ul className="list-disc space-y-1 pl-5 text-muted-foreground">
                <li>QR yang sudah tampil masih bisa dibayar & tetap tercatat (rekonsiliasi tetap aktif).</li>
                <li>Saldo, pencairan H+1, tarik saldo, refund & riwayat tenant.</li>
              </ul>
            </div>
            {impact?.summary ? (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-muted p-2">
                  <div className="text-base font-semibold">{impact.summary.open_qr ?? 0}</div>
                  <div className="text-[11px] text-muted-foreground">QR masih terbuka</div>
                </div>
                <div className="rounded-lg bg-muted p-2">
                  <div className="text-base font-semibold">{impact.summary.active_tenants ?? 0}</div>
                  <div className="text-[11px] text-muted-foreground">Tenant terverifikasi</div>
                </div>
                <div className="rounded-lg bg-muted p-2">
                  <div className="text-base font-semibold">{formatIDR(impact.summary.owed_to_tenants)}</div>
                  <div className="text-[11px] text-muted-foreground">Saldo tenant belum cair</div>
                </div>
              </div>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setImpact(null)}>
              Batal
            </Button>
            <Button variant="destructive" onClick={() => void doSave()} disabled={busy}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Ya, simpan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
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
            Mencocokkan transaksi QRIS dengan status di QiosPay (atau Midtrans untuk transaksi lama). Otomatis tiap 30 menit (2 hari terakhir).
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
                  <TableHead>Status gateway</TableHead>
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

const CLAIM_STATUS: Record<string, { label: string; variant: "default" | "secondary" | "destructive" | "outline" }> = {
  pending: { label: "Perlu dicek", variant: "default" },
  approving: { label: "Sedang disetujui", variant: "outline" },
  approved: { label: "Disetujui", variant: "secondary" },
  rejected: { label: "Ditolak", variant: "destructive" },
};

function QrisClaimsTab() {
  const acct = useAccountLabel();
  const [status, setStatus] = useState("pending");
  const { data, isLoading, mutate } = useSWR(["bpay-claims", status], () => listQrisClaims(status));
  const [rejecting, setRejecting] = useState<QrisClaim | null>(null);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState("");
  const rows = data ?? [];

  const approve = async (c: QrisClaim) => {
    if (!confirm(`Setujui ${formatIDR(c.pay_amount)} dari ${c.tenant_name}? Pastikan dana SUDAH ada di mutasi ${acct}.`)) return;
    setBusy(c.id);
    try {
      await reviewQrisClaim(c.id, "approve");
      toast.success("Disetujui - saldo tenant bertambah");
      await mutate();
    } catch (e: unknown) {
      toast.error((e as { response?: { data?: { error?: string } } })?.response?.data?.error || "Gagal menyetujui");
    } finally {
      setBusy("");
    }
  };

  const reject = async () => {
    if (!rejecting) return;
    setBusy(rejecting.id);
    try {
      await reviewQrisClaim(rejecting.id, "reject", reason);
      toast.success("Ditolak - pesanan kembali belum lunas");
      setRejecting(null);
      setReason("");
      await mutate();
    } catch (e: unknown) {
      toast.error((e as { response?: { data?: { error?: string } } })?.response?.data?.error || "Gagal menolak");
    } finally {
      setBusy("");
    }
  };

  return (
    <Card className="mt-3">
      <CardContent className="space-y-3 pt-6">
        <div className="rounded-lg border bg-muted/40 p-3 text-sm">
          Kasir/pelanggan mencatat <b>sudah bayar QRIS tapi tidak terdeteksi</b> (mis. HP server QiosPay offline) - untuk
          pesanan kasir, DP, maupun pelunasan booking. Cari nominal
          <b> persis</b> (sudah termasuk kode unik) di mutasi {acct} sekitar jam klaim. Ada → <b>Setujui</b> (saldo tenant bertambah).
          Tidak ada → <b>Tolak</b> (pesanan/booking kembali ke status sebelum klaim, tenant dapat notifikasi). Bila webhook QiosPay menyusul, klaim
          disetujui otomatis.
        </div>
        <div className="flex gap-1.5">
          {["pending", "approved", "rejected", ""].map((s) => (
            <Button key={s || "all"} size="sm" variant={status === s ? "default" : "outline"} onClick={() => setStatus(s)}>
              {s ? CLAIM_STATUS[s].label : "Semua"}
            </Button>
          ))}
        </div>
        {isLoading ? <Skeleton className="h-24 w-full" /> : null}
        {!isLoading && rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-muted-foreground">Tidak ada klaim.</p>
        ) : null}
        <div className="space-y-2">
          {rows.map((c) => (
            <div key={c.id} className="flex flex-wrap items-start gap-3 rounded-lg border p-3">
              {c.proof_url ? (
                <a href={c.proof_url} target="_blank" rel="noreferrer" className="shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={c.proof_url} alt="Bukti" className="h-20 w-16 rounded object-cover" />
                </a>
              ) : null}
              <div className="min-w-[200px] flex-1 text-sm">
                <div className="flex items-center gap-2">
                  <span className="font-semibold">{c.tenant_name}</span>
                  <Badge variant="outline">{c.kind === "booking" ? "Booking" : "Pesanan"}</Badge>
                  <Badge variant={CLAIM_STATUS[c.status]?.variant ?? "outline"}>{CLAIM_STATUS[c.status]?.label ?? c.status}</Badge>
                </div>
                <div className="text-muted-foreground">
                  {c.order_number || "-"} · {formatDateTime(c.created_at)} · oleh {c.created_by_name || "kasir"}
                </div>
                {c.note ? <div className="mt-0.5">“{c.note}”</div> : null}
                <div className="font-mono text-xs text-muted-foreground">{c.gateway_order_id}</div>
                {c.status === "approving" ? (
                  <div className="text-xs text-muted-foreground">
                    Sedang diproses {c.reviewed_by} — bila tertahan &gt;5 menit, klaim kembali ke &quot;Perlu dicek&quot;.
                  </div>
                ) : null}
                {c.status !== "pending" && c.status !== "approving" ? (
                  <div className="text-xs text-muted-foreground">
                    {c.status === "rejected" ? `Alasan: ${c.reject_reason} · ` : ""}
                    {c.reviewed_by} {c.reviewed_at ? `· ${formatDateTime(c.reviewed_at)}` : ""}
                  </div>
                ) : null}
              </div>
              <div className="text-right">
                <div className="text-xs text-muted-foreground">Cari di mutasi</div>
                <div className="text-lg font-bold tabular-nums">{formatIDR(c.pay_amount)}</div>
                <div className="text-xs text-muted-foreground">tagihan {formatIDR(c.amount)}</div>
              </div>
              {c.status === "pending" ? (
                <div className="flex gap-1.5">
                  <Button size="sm" disabled={busy === c.id} onClick={() => void approve(c)}>
                    {busy === c.id ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                    Setujui
                  </Button>
                  <Button size="sm" variant="outline" disabled={busy === c.id} onClick={() => setRejecting(c)}>
                    Tolak
                  </Button>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </CardContent>
      <Dialog open={!!rejecting} onOpenChange={(o) => !o && setRejecting(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Tolak klaim QRIS</DialogTitle>
            <DialogDescription>
              Pesanan {rejecting?.order_number} kembali belum lunas ({formatIDR(rejecting?.amount ?? 0)}) dan tenant diminta menagih ulang.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Alasan</Label>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Mis. tidak ada dana Rp50.294 di mutasi 14.00-15.00" />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRejecting(null)}>
              Batal
            </Button>
            <Button variant="destructive" disabled={!reason.trim() || !!busy} onClick={() => void reject()}>
              Tolak klaim
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
