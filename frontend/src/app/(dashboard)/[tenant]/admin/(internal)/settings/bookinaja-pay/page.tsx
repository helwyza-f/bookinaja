"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  BadgeCheck,
  Check,
  Clock,
  Download,
  Loader2,
  QrCode,
  ReceiptText,
  ShieldAlert,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  BANKS,
  BPAY_STATUS_META,
  WITHDRAWAL_STATUS,
  cancelBPayWithdrawal,
  listBPayWithdrawals,
  refundBPay,
  requestBPayWithdrawal,
  type BPayWithdrawal,
  downloadBPayLedgerCSV,
  getBPayOverview,
  listBPayLedger,
  pct,
  saveBPayAccount,
  setBPayChannels,
  type BPayLedgerItem,
  type BPayOverview,
  type BPaySaveInput,
} from "@/lib/bookinaja-pay";

type ApiErr = { response?: { data?: { error?: string } } };

const fmtDate = (s?: string) =>
  s ? new Date(s).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";

// Bookinaja Pay: pelanggan bayar QRIS (lunas otomatis), dana jadi saldo tenant.
// Halaman = status + saldo + riwayat (bila sudah terdaftar) & formulir daftar.
export default function BookinajaPayPage() {
  const [ov, setOv] = useState<BPayOverview | null>(null);
  const [ledger, setLedger] = useState<BPayLedgerItem[]>([]);
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      const [o, l] = await Promise.all([getBPayOverview(), listBPayLedger(50).catch(() => [])]);
      setOv(o);
      setLedger(l);
    } catch {
      toast.error("Gagal memuat Bookinaja Pay");
    }
  }, []);

  useEffect(() => {
    let alive = true;
    Promise.all([getBPayOverview(), listBPayLedger(50).catch(() => [] as BPayLedgerItem[])])
      .then(([o, l]) => {
        if (!alive) return;
        setOv(o);
        setLedger(l);
      })
      .catch(() => toast.error("Gagal memuat Bookinaja Pay"));
    return () => {
      alive = false;
    };
  }, []);

  if (!ov) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const st = ov.account.status;
  const showForm = editing || st === "none" || st === "draft" || st === "rejected";
  const totalFee = ov.mdr_bps + ov.fee_bps;

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-20">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="mt-0.5 shrink-0" asChild>
          <Link href="/admin/settings/pembayaran" title="Kembali">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-tight">QRIS otomatis · Bookinaja Pay</h1>
          <p className="text-xs text-muted-foreground">
            Pelanggan bayar QRIS dari HP, status lunas otomatis. Dana masuk ke saldo bisnismu.
          </p>
        </div>
      </div>

      <StatusCard ov={ov} totalFee={totalFee} />
      {ov.active ? <ChannelToggles ov={ov} onChange={setOv} /> : null}

      {(st === "verified" || ov.balance.tx_count > 0) && !editing ? (
        <>
          <WithdrawPanel ov={ov} onChange={load} />
          <LedgerList items={ledger} settleDays={ov.settle_days} onRefunded={load} />
        </>
      ) : null}

      {showForm ? (
        <AccountForm
          ov={ov}
          onCancel={editing ? () => setEditing(false) : undefined}
          onSaved={async () => {
            setEditing(false);
            await load();
          }}
        />
      ) : (
        <AccountSummary ov={ov} onEdit={() => setEditing(true)} />
      )}
    </div>
  );
}

// Toggle tenant: di mana QRIS otomatis ditampilkan (default dua-duanya nyala).
function ChannelToggles({ ov, onChange }: { ov: BPayOverview; onChange: (o: BPayOverview) => void }) {
  const [busy, setBusy] = useState(false);
  const save = async (online: boolean, kasir: boolean) => {
    const prev = ov;
    onChange({ ...ov, online_enabled: online, kasir_enabled: kasir });
    setBusy(true);
    try {
      await setBPayChannels(online, kasir);
      toast.success("Setelan QRIS disimpan");
    } catch {
      onChange(prev);
      toast.error("Gagal menyimpan setelan");
    } finally {
      setBusy(false);
    }
  };
  const rows: [string, string, boolean, (v: boolean) => void][] = [
    ["Pembayaran online pelanggan", "Opsi QRIS saat pelanggan bayar booking/pesanan dari HP.", ov.online_enabled, (v) => save(v, ov.kasir_enabled)],
    ["Kasir", "Opsi QRIS otomatis di sheet pembayaran kasir - QR tampil di layar.", ov.kasir_enabled, (v) => save(ov.online_enabled, v)],
  ];
  return (
    <Card className="divide-y p-0">
      <div className="px-4 py-3 text-sm font-semibold">Tampilkan QRIS otomatis di</div>
      {rows.map(([title, sub, on, set]) => (
        <label key={title} className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
          <span className="min-w-0">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-xs text-muted-foreground">{sub}</span>
          </span>
          <Switch checked={on} disabled={busy} onCheckedChange={set} />
        </label>
      ))}
    </Card>
  );
}

function StatusCard({ ov, totalFee }: { ov: BPayOverview; totalFee: number }) {
  const st = ov.account.status;
  const baseMeta = BPAY_STATUS_META[st];
  const meta =
    st === "verified"
      ? ov.active
        ? { ...baseMeta, label: "Aktif", tone: "ok" as const }
        : { ...baseMeta, label: "Belum aktif", tone: "warn" as const }
      : baseMeta;
  const icon =
    st === "verified" ? (
      <ShieldCheck className="h-5 w-5" />
    ) : st === "rejected" || st === "suspended" ? (
      <ShieldAlert className="h-5 w-5" />
    ) : st === "submitted" ? (
      <Clock className="h-5 w-5" />
    ) : (
      <QrCode className="h-5 w-5" />
    );
  const tone = {
    ok: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
    info: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
    bad: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
    muted: "bg-primary/10 text-primary",
    warn: "bg-amber-500/10 text-amber-700 dark:text-amber-300",
  }[meta.tone as "ok" | "info" | "bad" | "muted" | "warn"];

  let headline = "Terima pembayaran QRIS otomatis";
  let body = `Biaya ${pct(totalFee)} per transaksi (${pct(ov.mdr_bps)} QRIS sesuai aturan BI + ${pct(
    ov.fee_bps,
  )} layanan Bookinaja). Saldo bisa ditarik H+${ov.settle_days}.`;
  if (st === "submitted") {
    headline = "Data sedang diverifikasi";
    body = "Tim Bookinaja memeriksa data & rekeningmu (biasanya 1–2 hari kerja). Kami kabari setelah selesai.";
  } else if (st === "verified") {
    headline = ov.active ? "QRIS otomatis aktif" : "Terverifikasi - menunggu aktivasi";
    body = ov.active
      ? !ov.online_enabled && !ov.kasir_enabled
        ? "QRIS sedang kamu matikan di semua tempat. Saldo & penarikan tetap berjalan."
        : `QRIS tampil di ${[ov.online_enabled && "pembayaran online pelanggan", ov.kasir_enabled && "kasir"].filter(Boolean).join(" & ")}. Pembayaran tercatat otomatis.`
      : "Datamu sudah lolos verifikasi. Tinggal menunggu tim Bookinaja mengaktifkan QRIS untuk bisnismu - kamu akan dikabari.";
  } else if (st === "rejected") {
    headline = "Data perlu diperbaiki";
    body = ov.account.rejection_reason || "Periksa kembali data di bawah lalu ajukan ulang.";
  } else if (st === "suspended") {
    headline = "Bookinaja Pay ditangguhkan";
    body = ov.account.rejection_reason || "Hubungi tim Bookinaja untuk informasi lebih lanjut.";
  }

  return (
    <Card className="flex items-start gap-3 p-4">
      <span className={cn("flex h-10 w-10 shrink-0 items-center justify-center rounded-xl", tone)}>{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-semibold">{headline}</span>
          <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", tone)}>{meta.label}</span>
        </div>
        <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
        {!ov.active ? <ActivationStepper ov={ov} /> : null}
        {st === "verified" ? (
          <p className="mt-2 text-[11px] text-muted-foreground">
            Biaya {pct(totalFee)} per transaksi ({pct(ov.mdr_bps)} QRIS + {pct(ov.fee_bps)} layanan) · dana tersedia H+
            {ov.settle_days}
          </p>
        ) : null}
      </div>
    </Card>
  );
}

// Progres aktivasi: Daftar → Diverifikasi → Aktif.
function ActivationStepper({ ov }: { ov: BPayOverview }) {
  const st = ov.account.status;
  const steps: [string, boolean][] = [
    ["Daftar", st !== "none" && st !== "draft"],
    ["Diverifikasi", st === "verified"],
    ["Aktif", ov.active],
  ];
  const current = steps.findIndex(([, done]) => !done);
  return (
    <div className="mt-3 flex max-w-sm items-start">
      {steps.map(([label, done], i) => (
        <div key={label} className={cn("flex items-start", i > 0 && "flex-1")}>
          {i > 0 ? (
            <div className={cn("mt-[10px] h-0.5 flex-1", steps[i - 1][1] ? "bg-emerald-500" : "bg-border")} />
          ) : null}
          <div className="flex w-16 flex-col items-center">
            <span
              className={cn(
                "flex h-[22px] w-[22px] items-center justify-center rounded-full border text-[11px] font-bold",
                done
                  ? "border-emerald-500 bg-emerald-500 text-white"
                  : i === current
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border text-muted-foreground",
              )}
            >
              {done ? <Check className="h-3 w-3" /> : i + 1}
            </span>
            <span className={cn("mt-1 text-[11px] font-semibold", done || i === current ? "" : "text-muted-foreground")}>
              {label}
            </span>
          </div>
        </div>
      ))}
    </div>
  );
}

// Kartu dompet: saldo tersedia (hero) + Tarik, lalu tertahan & total diterima.
function BalanceCards({ ov, canWithdraw, onWithdraw }: { ov: BPayOverview; canWithdraw: boolean; onWithdraw: () => void }) {
  const b = ov.balance;
  const avail = Math.max(b.available, 0);
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-end justify-between gap-3 bg-primary/[0.06] px-5 py-5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
            <Wallet className="h-3.5 w-3.5 text-primary" /> Saldo tersedia
          </div>
          <div className="mt-1 text-3xl font-black tabular-nums tracking-tight">{formatIDR(avail)}</div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            {canWithdraw
              ? `${b.reserved > 0 ? `${formatIDR(b.reserved)} sedang diproses · ` : ""}Siap ditarik ke rekeningmu`
              : `Bisa ditarik mulai ${formatIDR(ov.min_withdraw)}`}
          </div>
        </div>
        <Button disabled={!canWithdraw} onClick={onWithdraw}>
          <ArrowUpRight className="mr-1.5 h-4 w-4" /> Tarik saldo
        </Button>
      </div>
      <div className="grid grid-cols-2 divide-x">
        <div className="px-5 py-3.5">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
            <Clock className="h-3 w-3" /> Tertahan (H+{ov.settle_days})
          </div>
          <div className="mt-0.5 text-lg font-bold tabular-nums">{formatIDR(b.pending)}</div>
          <div className="text-[11px] text-muted-foreground">Masuk saldo setelah settlement</div>
        </div>
        <div className="px-5 py-3.5">
          <div className="text-[11px] font-semibold text-muted-foreground">Total diterima</div>
          <div className="mt-0.5 text-lg font-bold tabular-nums">{formatIDR(b.total_net)}</div>
          <div className="truncate text-[11px] text-muted-foreground">
            {b.tx_count} transaksi · biaya {formatIDR(b.total_mdr + b.total_fee)}
          </div>
        </div>
      </div>
    </Card>
  );
}

function LedgerList({
  items,
  settleDays,
  onRefunded,
}: {
  items: BPayLedgerItem[];
  settleDays: number;
  onRefunded: () => Promise<void>;
}) {
  const [now] = useState(() => Date.now());
  const [refundItem, setRefundItem] = useState<BPayLedgerItem | null>(null);
  return (
    <Card className="overflow-hidden p-0">
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="text-sm font-semibold">Riwayat saldo</div>
        <Button
          size="sm"
          variant="outline"
          disabled={items.length === 0}
          onClick={() => void downloadBPayLedgerCSV().catch(() => toast.error("Gagal mengunduh"))}
        >
          <Download className="mr-1.5 h-3.5 w-3.5" /> CSV
        </Button>
      </div>
      {items.length === 0 ? (
        <div className="flex flex-col items-center px-4 py-10 text-center">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
            <ReceiptText className="h-5 w-5" />
          </span>
          <div className="mt-2.5 text-sm font-semibold">Belum ada transaksi</div>
          <div className="text-xs text-muted-foreground">Pembayaran QRIS pelanggan akan muncul di sini.</div>
        </div>
      ) : (
        <div className="divide-y">
          {items.map((it) => {
            const held = it.direction === "credit" && new Date(it.available_at).getTime() > now;
            return (
              <div key={it.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{it.label}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {fmtDate(it.created_at)}
                    {it.direction === "credit"
                      ? ` · dibayar ${formatIDR(it.gross)} · biaya ${formatIDR(it.mdr + it.fee)}`
                      : ""}
                  </div>
                </div>
                <div className="text-right">
                  <div
                    className={cn(
                      "text-sm font-semibold tabular-nums",
                      it.direction === "credit" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600",
                    )}
                  >
                    {it.direction === "credit" ? "+" : "−"}
                    {formatIDR(it.net)}
                  </div>
                  {held ? (
                    <div className="text-[10px] text-muted-foreground">tersedia {fmtDate(it.available_at)}</div>
                  ) : null}
                  {it.direction === "credit" && it.refunded > 0 ? (
                    <div className="text-[10px] text-rose-600">di-refund {formatIDR(it.refunded)}</div>
                  ) : null}
                  {it.direction === "credit" && it.gross - (it.refunded || 0) > 0 ? (
                    <button
                      type="button"
                      onClick={() => setRefundItem(it)}
                      className="text-[11px] font-semibold text-primary hover:underline"
                    >
                      Refund
                    </button>
                  ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}
      <div className="border-t px-4 py-2 text-[11px] text-muted-foreground">
        Dana tiap transaksi tersedia H+{settleDays} setelah dibayar.
      </div>
      {refundItem ? (
        <RefundDialog
          item={refundItem}
          onClose={() => setRefundItem(null)}
          onDone={async () => {
            setRefundItem(null);
            await onRefunded();
          }}
        />
      ) : null}
    </Card>
  );
}

function AccountSummary({ ov, onEdit }: { ov: BPayOverview; onEdit: () => void }) {
  const a = ov.account;
  const rows: [string, string][] = [
    ["Pemilik", `${a.owner_name} · NIK ••••${a.owner_nik_last4}`],
    ["Usaha", [a.business_name, a.business_nib ? `NIB ${a.business_nib}` : ""].filter(Boolean).join(" · ")],
    ["Rekening pencairan", `${a.bank_name} ${a.bank_account_number} · a.n. ${a.bank_account_name}`],
    ["Diajukan", fmtDate(a.submitted_at)],
  ];
  if (a.verified_at) rows.push(["Terverifikasi", fmtDate(a.verified_at)]);
  return (
    <Card className="p-4">
      <div className="mb-2 flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-sm font-semibold">
          <BadgeCheck className="h-4 w-4 text-primary" /> Data penerima dana
        </div>
        <Button size="sm" variant="outline" onClick={onEdit}>
          Ubah data
        </Button>
      </div>
      <dl className="space-y-1.5 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="flex gap-3">
            <dt className="w-36 shrink-0 text-muted-foreground">{k}</dt>
            <dd className="min-w-0 flex-1 break-words">{v || "-"}</dd>
          </div>
        ))}
      </dl>
      {a.status === "verified" ? (
        <p className="mt-3 text-[11px] text-muted-foreground">
          Mengubah pemilik atau rekening akan menonaktifkan QRIS sementara sampai diverifikasi ulang.
        </p>
      ) : null}
    </Card>
  );
}

function Field({
  label,
  required,
  hint,
  children,
}: {
  label: string;
  required?: boolean;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-xs font-semibold">
        {label}{" "}
        {required ? (
          <span className="text-rose-600">*</span>
        ) : (
          <span className="font-normal text-muted-foreground">(opsional)</span>
        )}
      </div>
      {children}
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}

function AccountForm({
  ov,
  onSaved,
  onCancel,
}: {
  ov: BPayOverview;
  onSaved: () => Promise<void>;
  onCancel?: () => void;
}) {
  const a = ov.account;
  const [f, setF] = useState<Omit<BPaySaveInput, "accept_terms" | "submit">>({
    owner_name: a.owner_name,
    owner_nik: "",
    owner_phone: a.owner_phone,
    business_name: a.business_name,
    business_nib: a.business_nib,
    business_address: a.business_address,
    bank_name: a.bank_name,
    bank_account_number: a.bank_account_number,
    bank_account_name: a.bank_account_name,
  });
  const [accept, setAccept] = useState(a.terms_current);
  const [busy, setBusy] = useState<"draft" | "submit" | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const nameMismatch = useMemo(() => {
    const n = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
    return (
      f.bank_account_name.trim() !== "" &&
      n(f.bank_account_name) !== n(f.owner_name) &&
      n(f.bank_account_name) !== n(f.business_name)
    );
  }, [f.bank_account_name, f.owner_name, f.business_name]);

  async function save(submit: boolean) {
    setBusy(submit ? "submit" : "draft");
    try {
      await saveBPayAccount({ ...f, accept_terms: accept, submit });
      toast.success(submit ? "Data diajukan untuk verifikasi" : "Draf tersimpan");
      await onSaved();
    } catch (err) {
      toast.error((err as ApiErr).response?.data?.error || "Gagal menyimpan");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Card className="space-y-5 p-4">
      <div>
        <div className="text-sm font-semibold">Data penerima dana</div>
        <p className="text-xs text-muted-foreground">
          Dipakai untuk verifikasi & mencairkan saldo. Rekening sebaiknya atas nama pemilik atau usaha.
        </p>
      </div>

      <section className="space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Pemilik</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama sesuai KTP" required>
            <Input value={f.owner_name} onChange={(e) => set("owner_name")(e.target.value)} placeholder="Nama lengkap" />
          </Field>
          <Field
            label="NIK"
            required
            hint={a.owner_nik_last4 ? `Tersimpan ••••${a.owner_nik_last4}. Kosongkan bila tidak berubah.` : "16 digit, disimpan terenkripsi."}
          >
            <Input
              inputMode="numeric"
              maxLength={20}
              value={f.owner_nik}
              onChange={(e) => set("owner_nik")(e.target.value)}
              placeholder={a.owner_nik_last4 ? `••••••••••••${a.owner_nik_last4}` : "3201xxxxxxxxxxxx"}
            />
          </Field>
          <Field label="No. HP / WhatsApp" required>
            <Input inputMode="tel" value={f.owner_phone} onChange={(e) => set("owner_phone")(e.target.value)} placeholder="08xxxxxxxxxx" />
          </Field>
        </div>
      </section>

      <section className="space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Usaha</div>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nama usaha" required>
            <Input value={f.business_name} onChange={(e) => set("business_name")(e.target.value)} placeholder="mis. Kopi Mandiri" />
          </Field>
          <Field label="NIB" hint="Nomor Induk Berusaha, bila ada.">
            <Input inputMode="numeric" value={f.business_nib} onChange={(e) => set("business_nib")(e.target.value)} placeholder="13 digit" />
          </Field>
        </div>
        <Field label="Alamat usaha">
          <Textarea rows={2} value={f.business_address} onChange={(e) => set("business_address")(e.target.value)} />
        </Field>
      </section>

      <section className="space-y-3">
        <div className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Rekening pencairan</div>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Bank" required>
            <select
              value={f.bank_name}
              onChange={(e) => set("bank_name")(e.target.value)}
              className="h-9 w-full rounded-md border bg-background px-2 text-sm"
            >
              <option value="">Pilih bank</option>
              {BANKS.map((b) => (
                <option key={b} value={b}>
                  {b}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Nomor rekening" required>
            <Input inputMode="numeric" value={f.bank_account_number} onChange={(e) => set("bank_account_number")(e.target.value)} />
          </Field>
          <Field label="Atas nama" required>
            <Input value={f.bank_account_name} onChange={(e) => set("bank_account_name")(e.target.value)} />
          </Field>
        </div>
        {nameMismatch ? (
          <p className="text-[11px] font-medium text-amber-700 dark:text-amber-300">
            Nama pemilik rekening berbeda dari nama pemilik/usaha - verifikasi bisa lebih lama.
          </p>
        ) : null}
      </section>

      <section className="space-y-2 rounded-xl border bg-muted/30 p-3">
        <div className="text-xs font-semibold">Syarat & ketentuan Bookinaja Pay</div>
        <ol className="list-decimal space-y-1 pl-4 text-xs text-muted-foreground">
          {ov.terms.map((t) => (
            <li key={t}>{t}</li>
          ))}
        </ol>
        <label className="flex cursor-pointer items-start gap-2 pt-1 text-sm">
          <input type="checkbox" className="mt-0.5 h-4 w-4" checked={accept} onChange={(e) => setAccept(e.target.checked)} />
          <span>Saya sudah membaca dan menyetujui syarat & ketentuan di atas.</span>
        </label>
      </section>

      <div className="flex flex-wrap justify-end gap-2">
        {onCancel ? (
          <Button variant="ghost" onClick={onCancel} disabled={busy != null}>
            Batal
          </Button>
        ) : null}
        <Button variant="outline" onClick={() => void save(false)} disabled={busy != null}>
          {busy === "draft" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
          Simpan draf
        </Button>
        <Button onClick={() => void save(true)} disabled={busy != null || !accept}>
          {busy === "submit" ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
          Ajukan verifikasi
        </Button>
      </div>
    </Card>
  );
}

const W_TONE = {
  ok: "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300",
  info: "bg-sky-500/10 text-sky-700 dark:text-sky-300",
  bad: "bg-rose-500/10 text-rose-700 dark:text-rose-300",
  muted: "bg-muted text-muted-foreground",
};

// Tarik saldo ke rekening terverifikasi + riwayat penarikan.
function WithdrawPanel({ ov, onChange }: { ov: BPayOverview; onChange: () => Promise<void> }) {
  const [items, setItems] = useState<BPayWithdrawal[] | null>(null);
  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [busy, setBusy] = useState(false);
  const a = ov.account;
  const avail = Math.max(ov.balance.available, 0);
  const canWithdraw = a.status === "verified" && avail >= ov.min_withdraw;

  const reload = useCallback(async () => {
    setItems(await listBPayWithdrawals().catch(() => []));
  }, []);

  useEffect(() => {
    let alive = true;
    listBPayWithdrawals()
      .catch(() => [] as BPayWithdrawal[])
      .then((l) => alive && setItems(l));
    return () => {
      alive = false;
    };
  }, []);

  const n = Number(amount.replace(/\D/g, "")) || 0;

  async function submit() {
    setBusy(true);
    try {
      await requestBPayWithdrawal(n);
      toast.success("Penarikan diajukan", { description: "Dana ditransfer setelah diproses tim Bookinaja." });
      setOpen(false);
      setAmount("");
      await Promise.all([reload(), onChange()]);
    } catch (err) {
      toast.error((err as ApiErr).response?.data?.error || "Gagal mengajukan penarikan");
    } finally {
      setBusy(false);
    }
  }

  async function cancel(id: string) {
    try {
      await cancelBPayWithdrawal(id);
      toast.success("Penarikan dibatalkan");
      await Promise.all([reload(), onChange()]);
    } catch (err) {
      toast.error((err as ApiErr).response?.data?.error || "Gagal membatalkan");
    }
  }

  return (
    <>
    <BalanceCards ov={ov} canWithdraw={canWithdraw} onWithdraw={() => setOpen(true)} />
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
        <div>
          <div className="text-sm font-semibold">Penarikan</div>
          <div className="text-[11px] text-muted-foreground">
            Ke {a.bank_name} {a.bank_account_number} a.n. {a.bank_account_name}
          </div>
        </div>
      </div>
      {items == null ? (
        <Skeleton className="m-4 h-10" />
      ) : items.length === 0 ? (
        <p className="px-4 py-6 text-center text-sm text-muted-foreground">Belum ada penarikan.</p>
      ) : (
        <div className="divide-y">
          {items.map((w) => {
            const meta = WITHDRAWAL_STATUS[w.status];
            return (
              <div key={w.id} className="flex items-center gap-3 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold tabular-nums">{formatIDR(w.amount)}</div>
                  <div className="text-[11px] text-muted-foreground">
                    {fmtDate(w.requested_at)}
                    {w.transfer_ref ? ` · ref ${w.transfer_ref}` : ""}
                    {w.reason ? ` · ${w.reason}` : ""}
                  </div>
                </div>
                {w.proof_url ? (
                  <a href={w.proof_url} target="_blank" rel="noreferrer" className="text-[11px] text-primary underline">
                    Bukti
                  </a>
                ) : null}
                <span className={cn("rounded-full px-2 py-0.5 text-[11px] font-semibold", W_TONE[meta.tone])}>
                  {meta.label}
                </span>
                {w.status === "requested" ? (
                  <Button size="sm" variant="ghost" onClick={() => void cancel(w.id)}>
                    Batal
                  </Button>
                ) : null}
              </div>
            );
          })}
        </div>
      )}

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Tarik saldo</DialogTitle>
            <DialogDescription>
              Tersedia {formatIDR(avail)} · ke {a.bank_name} {a.bank_account_number}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2">
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
              <Input
                autoFocus
                inputMode="numeric"
                className="h-11 pl-9 text-lg font-semibold"
                value={n ? n.toLocaleString("id-ID") : ""}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="0"
              />
            </div>
            <div className="flex flex-wrap gap-1.5">
              <Button size="sm" variant="outline" onClick={() => setAmount(String(avail))}>
                Semua
              </Button>
              {[100000, 500000, 1000000].filter((v) => v <= avail).map((v) => (
                <Button key={v} size="sm" variant="outline" onClick={() => setAmount(String(v))}>
                  {formatIDR(v)}
                </Button>
              ))}
            </div>
            {n > 0 && n < ov.min_withdraw ? (
              <p className="text-[11px] text-rose-600">Minimal {formatIDR(ov.min_withdraw)}</p>
            ) : n > avail ? (
              <p className="text-[11px] text-rose-600">Melebihi saldo tersedia</p>
            ) : null}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)} disabled={busy}>
              Batal
            </Button>
            <Button onClick={() => void submit()} disabled={busy || n < ov.min_withdraw || n > avail}>
              {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              Ajukan {n ? formatIDR(n) : ""}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
    </>
  );
}

// Refund ke pelanggan: dana kembali ke e-wallet/m-banking pelanggan via
// Midtrans, saldo bisnis berkurang sebesar nominal refund.
function RefundDialog({
  item,
  onClose,
  onDone,
}: {
  item: BPayLedgerItem;
  onClose: () => void;
  onDone: () => Promise<void>;
}) {
  const max = item.gross - (item.refunded || 0);
  const [amount, setAmount] = useState(String(max));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(amount.replace(/\D/g, "")) || 0;

  async function submit() {
    setBusy(true);
    try {
      await refundBPay({ ledger_id: item.id, amount: n, reason: reason.trim() });
      toast.success("Refund diproses", { description: "Dana dikembalikan ke pelanggan melalui Midtrans." });
      await onDone();
    } catch (err) {
      toast.error((err as ApiErr).response?.data?.error || "Refund gagal");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Refund ke pelanggan</DialogTitle>
          <DialogDescription>
            {item.label} · dibayar {formatIDR(item.gross)}
            {item.refunded > 0 ? ` · sudah di-refund ${formatIDR(item.refunded)}` : ""}
          </DialogDescription>
        </DialogHeader>
        <div className="space-y-3">
          <div className="space-y-1.5">
            <div className="text-xs font-semibold">
              Nominal <span className="text-rose-600">*</span>
            </div>
            <div className="relative">
              <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-muted-foreground">Rp</span>
              <Input
                inputMode="numeric"
                className="pl-9"
                value={n ? n.toLocaleString("id-ID") : ""}
                onChange={(e) => setAmount(e.target.value)}
              />
            </div>
            {n > max ? <p className="text-[11px] text-rose-600">Maksimal {formatIDR(max)}</p> : null}
          </div>
          <div className="space-y-1.5">
            <div className="text-xs font-semibold">
              Alasan <span className="text-rose-600">*</span>
            </div>
            <Input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="mis. pesanan dibatalkan" />
          </div>
          <p className="text-[11px] text-muted-foreground">
            Saldo bisnismu berkurang {formatIDR(n)}. Biaya QRIS transaksi awal tidak dikembalikan. Status
            booking/pesanan tidak berubah otomatis.
          </p>
        </div>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            Batal
          </Button>
          <Button variant="destructive" onClick={() => void submit()} disabled={busy || n <= 0 || n > max || !reason.trim()}>
            {busy ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Refund {n ? formatIDR(n) : ""}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
