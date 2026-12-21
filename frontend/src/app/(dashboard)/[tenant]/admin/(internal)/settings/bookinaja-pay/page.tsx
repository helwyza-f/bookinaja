"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  ArrowUpRight,
  CalendarCheck,
  Store,
  BookOpen,
  ChevronRight,
  CalendarClock,
  Check,
  Clock,
  Download,
  Landmark,
  Loader2,
  QrCode,
  ReceiptText,
  RotateCcw,
  ShieldAlert,
  Smartphone,
  Wallet,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  acceptBPayTerms,
  BANKS,
  EWALLETS,
  downloadBPayLedgerCSV,
  getBPayOverview,
  listBPayLedger,
  listBPayPayoutTransactions,
  listBPayWithdrawals,
  maskedDest,
  requestBPayWithdrawal,
  pct,
  saveBPayAccount,
  setBPayChannels,
  type BPayLedgerItem,
  type BPayOverview,
  type BPaySaveInput,
  type BPayWithdrawal,
} from "@/lib/bookinaja-pay";

type ApiErr = { response?: { data?: { error?: string } } };

const fmtDate = (s?: string) =>
  s ? new Date(s).toLocaleString("id-ID", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }) : "-";

// Bookinaja Pay (QiosPay): pelanggan bayar QRIS, lunas otomatis; uang dicairkan
// ke tujuan tenant H+1 ≤ 12.00 WIB. Layar: Kenalan → Tujuan cair → Beranda
// (saldo, transaksi, pencairan) → Detail pencairan. Tenant hanya melihat
// nominal pesanan, biaya 0,7%, dan yang diterima.
export default function BookinajaPayPage() {
  const [ov, setOv] = useState<BPayOverview | null>(null);
  const [ledger, setLedger] = useState<BPayLedgerItem[]>([]);
  const [payouts, setPayouts] = useState<BPayWithdrawal[]>([]);
  const [step, setStep] = useState<"intro" | "form" | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, l, w] = await Promise.all([
        getBPayOverview(),
        listBPayLedger(100).catch(() => [] as BPayLedgerItem[]),
        listBPayWithdrawals().catch(() => [] as BPayWithdrawal[]),
      ]);
      setOv(o);
      setLedger(l);
      setPayouts(w);
    } catch {
      toast.error("Gagal memuat Bookinaja Pay");
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (!ov) {
    return (
      <div className="mx-auto max-w-3xl space-y-3 p-4">
        <Skeleton className="h-28 w-full rounded-2xl" />
        <Skeleton className="h-64 w-full rounded-2xl" />
      </div>
    );
  }

  const st = ov.account.status;
  const registered = st === "submitted" || st === "verified" || st === "suspended";
  const screen = step ?? (registered ? "home" : "intro");

  return (
    <div className="mx-auto max-w-3xl space-y-4 p-4 pb-20">
      <div className="flex items-start gap-3">
        <Button variant="ghost" size="icon" className="mt-0.5 shrink-0" asChild>
          <Link href="/admin/settings/pembayaran" title="Kembali">
            <ArrowLeft className="h-5 w-5" />
          </Link>
        </Button>
        <div className="min-w-0 flex-1">
          <h1 className="text-lg font-semibold leading-tight">Bookinaja Pay</h1>
          <p className="text-xs text-muted-foreground">QRIS otomatis · lunas tercatat sendiri · cair setiap hari</p>
        </div>
      </div>

      {/* Program dinonaktifkan platform sesudah tenant terdaftar: pembayaran
          baru berhenti, tapi saldo/pencairan/riwayat tetap jalan. */}
      {!ov.program_enabled && registered ? (
        <Card className="flex items-start gap-3 border-amber-200 bg-amber-50 p-4 dark:border-amber-500/30 dark:bg-amber-500/10">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
          <div className="text-sm">
            <div className="font-semibold">Bookinaja Pay sedang dinonaktifkan</div>
            <p className="text-muted-foreground">
              Untuk sementara pembayaran baru lewat Bookinaja Pay belum bisa diterima, jadi opsi ini disembunyikan
              dari kasir dan halaman pesan. Saldo dan pencairanmu tetap aman dan berjalan seperti biasa.
            </p>
          </div>
        </Card>
      ) : null}

      {!ov.program_enabled && !registered ? (
        <Card className="flex items-start gap-3 p-4">
          <Clock className="mt-0.5 h-5 w-5 shrink-0 text-amber-500" />
          <div className="text-sm">
            <div className="font-semibold">Belum tersedia untuk bisnismu</div>
            <p className="text-muted-foreground">
              Bookinaja Pay sedang dibuka bertahap. Hubungi tim Bookinaja kalau ingin ikut lebih awal.
            </p>
          </div>
        </Card>
      ) : screen === "intro" ? (
        <Intro ov={ov} onStart={() => setStep("form")} />
      ) : screen === "form" ? (
        <PayoutForm
          ov={ov}
          onCancel={() => setStep(registered ? null : "intro")}
          onSaved={async () => {
            setStep(null);
            await load();
          }}
        />
      ) : (
        <Home
          ov={ov}
          ledger={ledger}
          payouts={payouts}
          onChange={setOv}
          onEditDest={() => setStep("form")}
          onReload={load}
        />
      )}
    </div>
  );
}

// ---------- Layar 1: Kenalan ----------

function Intro({ ov, onStart }: { ov: BPayOverview; onStart: () => void }) {
  const feeBps = ov.mdr_bps + ov.fee_bps;
  const example = 100000;
  const fee = Math.ceil((example * feeBps) / 10000);
  const rejected = ov.account.status === "rejected";
  return (
    <div className="space-y-3">
      {rejected ? (
        <Card className="flex items-start gap-3 border-red-200 bg-red-50 p-4 dark:border-red-500/30 dark:bg-red-500/10">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div className="text-sm">
            <div className="font-semibold text-red-700 dark:text-red-300">Tujuan cair belum bisa disetujui</div>
            <p className="text-red-700/80 dark:text-red-300/80">{ov.account.rejection_reason || "Periksa lagi nomornya."}</p>
          </div>
        </Card>
      ) : null}
      <Card className="space-y-4 p-5">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-blue-50 text-blue-600 dark:bg-blue-500/10">
            <QrCode className="h-6 w-6" />
          </span>
          <div>
            <div className="text-base font-bold">Terima QRIS, lunas otomatis</div>
            <div className="text-xs text-muted-foreground">Tanpa cek mutasi, tanpa bukti transfer.</div>
          </div>
        </div>
        <ol className="space-y-3">
          {[
            ["Pelanggan scan & bayar", "QRIS muncul di HP pelanggan atau layar kasir. Pesanan langsung tercatat lunas."],
            [`Biaya ${pct(feeBps)} per transaksi`, "Tanpa biaya daftar, bulanan, atau pencairan."],
            ["Cair H+1, atau tarik kapan saja", "H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke rekening/e-wallet kamu besok, paling lambat pukul 12.00 WIB. Butuh lebih cepat? Tarik saldo kapan saja, gratis (minimal Rp10.000)."],
          ].map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-bold dark:bg-white/10">
                {i + 1}
              </span>
              <span className="text-sm">
                <span className="block font-semibold">{t}</span>
                <span className="block text-muted-foreground">{d}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5">
          <div className="mb-1.5 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Contoh</div>
          <Row k="Pelanggan bayar pesanan" v={formatIDR(example)} />
          <Row k={`Biaya Bookinaja Pay (${pct(feeBps)})`} v={`− ${formatIDR(fee)}`} />
          <Row k="Kamu terima" v={formatIDR(example - fee)} strong />
        </div>
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-xs leading-relaxed text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
          <b>Kalau pesanan dibatalkan:</b> kembalikan uang langsung ke pelanggan (tunai/transfer) dari kasir. Uang yang sudah masuk
          tetap dicairkan ke kamu, dan biaya {pct(feeBps)} tidak dikembalikan.
        </div>
        <Button className="w-full" onClick={onStart}>
          {rejected ? "Perbaiki tujuan cair" : "Aktifkan Bookinaja Pay"}
        </Button>
      </Card>
    </div>
  );
}

// ---------- Layar 2: Tujuan cair ----------

function PayoutForm({ ov, onCancel, onSaved }: { ov: BPayOverview; onCancel: () => void; onSaved: () => Promise<void> }) {
  const a = ov.account;
  const [f, setF] = useState<Omit<BPaySaveInput, "accept_terms">>({
    payout_type: a.pending_change?.payout_type || a.payout_type || "bank",
    bank_name: a.pending_change?.bank_name || a.bank_name || "",
    bank_account_number: a.pending_change?.account_number || a.bank_account_number || "",
  });
  const [agree, setAgree] = useState(a.terms_current);
  const [busy, setBusy] = useState(false);
  const ewallet = f.payout_type === "ewallet";
  const options = ewallet ? EWALLETS : BANKS;
  const verified = a.status === "verified";

  const submit = async () => {
    setBusy(true);
    try {
      await saveBPayAccount({ ...f, accept_terms: agree && !a.terms_current });
      toast.success(verified ? "Ganti tujuan cair diajukan" : "Terkirim, tim Bookinaja akan memverifikasi");
      await onSaved();
    } catch (e) {
      toast.error((e as ApiErr).response?.data?.error || "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="space-y-4 p-5">
      <div>
        <div className="text-base font-bold">Uang dicairkan ke mana?</div>
        <p className="text-xs text-muted-foreground">Cukup nomor tujuan. Kami tidak meminta nama lengkap atau NIK.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        {(
          [
            ["bank", "Rekening bank", Landmark],
            ["ewallet", "E-wallet", Smartphone],
          ] as const
        ).map(([v, label, Icon]) => (
          <button
            key={v}
            type="button"
            onClick={() => setF((x) => ({ ...x, payout_type: v, bank_name: "" }))}
            className={cn(
              "flex items-center gap-2 rounded-xl border p-3 text-sm font-semibold transition",
              f.payout_type === v ? "border-blue-500 bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-300" : "border-slate-200 dark:border-white/10",
            )}
          >
            <Icon className="h-4 w-4" />
            {label}
          </button>
        ))}
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-muted-foreground">{ewallet ? "E-wallet" : "Bank"}</label>
        <div className="flex flex-wrap gap-1.5">
          {options.map((b) => (
            <button
              key={b}
              type="button"
              onClick={() => setF((x) => ({ ...x, bank_name: b }))}
              className={cn(
                "rounded-full border px-3 py-1.5 text-xs font-semibold transition",
                f.bank_name === b ? "border-blue-500 bg-blue-600 text-white" : "border-slate-200 dark:border-white/10",
              )}
            >
              {b}
            </button>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <label className="text-xs font-semibold text-muted-foreground">{ewallet ? "Nomor HP e-wallet" : "Nomor rekening"}</label>
        <Input
          inputMode="numeric"
          value={f.bank_account_number}
          onChange={(e) => setF((x) => ({ ...x, bank_account_number: e.target.value.replace(/\D/g, "") }))}
          placeholder={ewallet ? "08xxxxxxxxxx" : "1234567890"}
        />
        <p className="text-[11px] text-muted-foreground">
          Tim Bookinaja mengecek nomor ini sebelum aktif. Nama penerima akan tampil tersamar supaya kamu bisa memastikan
          nomornya benar.
        </p>
      </div>
      {verified ? (
        <div className="rounded-xl bg-slate-50 p-3 text-xs text-muted-foreground dark:bg-white/5">
          QRIS tetap berjalan. Pencairan ditahan sebentar sampai nomor baru selesai dicek.
        </div>
      ) : null}
      {!a.terms_current ? (
        <label className="flex cursor-pointer items-start gap-2 rounded-xl border p-3 text-xs dark:border-white/10">
          <input type="checkbox" className="mt-0.5" checked={agree} onChange={(e) => setAgree(e.target.checked)} />
          <span>
            Saya setuju dengan ketentuan Bookinaja Pay:
            <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
              {ov.terms.map((t) => (
                <li key={t}>{t}</li>
              ))}
            </ul>
          </span>
        </label>
      ) : null}
      <div className="flex gap-2">
        <Button variant="outline" className="flex-1" onClick={onCancel} disabled={busy}>
          Batal
        </Button>
        <Button className="flex-1" onClick={submit} disabled={busy || !f.bank_name || f.bank_account_number.length < 6 || !agree}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : verified ? "Ajukan ganti" : "Simpan"}
        </Button>
      </div>
    </Card>
  );
}

// ---------- Layar 3: Beranda ----------

function Home({
  ov,
  ledger,
  payouts,
  onChange,
  onEditDest,
  onReload,
}: {
  ov: BPayOverview;
  ledger: BPayLedgerItem[];
  payouts: BPayWithdrawal[];
  onChange: (o: BPayOverview) => void;
  onEditDest: () => void;
  onReload: () => Promise<void>;
}) {
  const a = ov.account;
  const [filter, setFilter] = useState<"all" | "in" | "out" | "refund">("all");
  const [detail, setDetail] = useState<BPayWithdrawal | null>(null);
  const [detailOf, setDetailOf] = useState<BPayLedgerItem | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
  const [acceptingTerms, setAcceptingTerms] = useState(false);
  const router = useRouter();
  // Transaksi pesanan (atau refund-nya) → buka detail pesanan; refund &
  // pembatalan diurus di sana. Booking → rincian ringkas.
  const openTx = (l: BPayLedgerItem) => {
    if ((l.source_type === "bpay_order" || l.source_type === "bpay_refund") && l.source_id) {
      router.push(`/admin/kasir/pesanan/${l.source_id}`);
      return;
    }
    setDetailOf(l);
  };
  const st = ov.stats;
  // Satu daftar aktivitas: pemasukan, refund, & pencairan - urut waktu, per tanggal.
  type Act = { t: Date; kind: "in" | "out" | "refund"; key: string; net: number; node: React.ReactNode };
  const acts: Act[] = [];
  for (const l of ledger) {
    if (l.direction === "credit")
      acts.push({ t: new Date(l.created_at), kind: "in", key: l.id, net: l.net, node: <TxRow l={l} onOpen={() => openTx(l)} /> });
    else if (l.source_type === "bpay_refund")
      acts.push({ t: new Date(l.created_at), kind: "refund", key: l.id, net: 0, node: <RefundRow l={l} onOpen={() => openTx(l)} /> });
  }
  for (const w of payouts) {
    if (w.status !== "paid" && w.status !== "requested" && w.status !== "approved") continue;
    const at = w.processed_at || w.requested_at;
    if (!at) continue;
    acts.push({ t: new Date(at), kind: "out", key: w.id, net: 0, node: <PayoutRow w={w} onOpen={() => setDetail(w)} /> });
  }
  acts.sort((x, y) => y.t.getTime() - x.t.getTime());
  const groups = new Map<string, Act[]>();
  for (const x of acts) {
    if (filter !== "all" && x.kind !== filter) continue;
    const k = dayLabel(x.t);
    groups.set(k, [...(groups.get(k) || []), x]);
  }
  // Dana QRIS langsung masuk rekening platform → bisa ditarik kapan saja
  // (minimal Rp10.000). Saldo sudah dikurangi penarikan yang diproses.
  const total = ov.balance.available + ov.balance.pending;
  const minPay = ov.min_withdraw > 0 ? ov.min_withdraw : 10000;
  const belowMin = total > 0 && total < minPay;
  const activeReq = payouts.find((p) => p.status === "requested" || p.status === "approved");
  const scheduled = belowMin
    ? [{ label: "Belum cair", when: `Menunggu saldo minimal ${formatIDR(minPay)}`, amount: total }]
    : [
        ...(ov.balance.available > 0 ? [{ label: "Terjadwal", when: "Hari ini, sebelum 12.00", amount: ov.balance.available }] : []),
        ...(ov.balance.pending > 0 ? [{ label: "Terjadwal", when: "Besok, sebelum 12.00", amount: ov.balance.pending }] : []),
      ];
  const dest = maskedDest(a.bank_name, a.bank_account_number);
  const canWithdraw = !activeReq && total >= minPay && a.status === "verified" && !a.pending_change;
  const statusLine = activeReq
    ? { icon: <Loader2 className="h-4 w-4 shrink-0" />, text: `${formatIDR(activeReq.amount)} sedang ditransfer ke ${dest}` }
    : a.pending_change
      ? { icon: <ShieldAlert className="h-4 w-4 shrink-0" />, text: "Pencairan ditahan, nomor baru sedang dicek" }
      : total <= 0
        ? {
            icon: <Check className="h-4 w-4 shrink-0" />,
            text: payouts.some((p) => p.status === "paid") ? "Semua dana sudah dicairkan" : "Belum ada saldo",
          }
        : belowMin
          ? { icon: <Clock className="h-4 w-4 shrink-0" />, text: `Dicairkan setelah saldo minimal ${formatIDR(minPay)}` }
          : {
              icon: <CalendarClock className="h-4 w-4 shrink-0" />,
              text: `Cair otomatis ${ov.balance.available > 0 ? "hari ini" : "besok"} sebelum 12.00 ke ${dest}`,
            };
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [withdrawing, setWithdrawing] = useState(false);
  const [amountStr, setAmountStr] = useState("");
  const amount = Number(amountStr) || 0;
  const amountErr =
    amount <= 0 ? "Isi nominal penarikan" : amount < minPay ? `Minimal ${formatIDR(minPay)}` : amount > total ? `Melebihi saldo ${formatIDR(total)}` : "";
  const withdrawNow = async () => {
    setWithdrawing(true);
    try {
      await requestBPayWithdrawal(amount);
      toast.success("Penarikan diajukan");
      setConfirmOpen(false);
      await onReload();
    } catch (e) {
      toast.error((e as ApiErr).response?.data?.error || "Gagal mengajukan penarikan");
    } finally {
      setWithdrawing(false);
    }
  };

  if (a.status === "submitted") {
    return (
      <Card className="space-y-3 p-5 text-center">
        <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10">
          <Clock className="h-6 w-6" />
        </span>
        <div>
          <div className="text-base font-bold">Sedang diverifikasi</div>
          <p className="text-sm text-muted-foreground">
            Tim Bookinaja sedang mengecek {maskedDest(a.bank_name, a.bank_account_number)}. Biasanya selesai di hari yang sama;
            kamu dapat notifikasi saat aktif.
          </p>
        </div>
        <Button variant="outline" size="sm" onClick={onEditDest}>
          Ubah nomor
        </Button>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      {a.status === "verified" && !a.terms_current ? (
        <Card className="space-y-3 border-blue-200 bg-blue-50 p-4 dark:border-blue-500/30 dark:bg-blue-500/10">
          <div className="flex items-start gap-3">
            <BookOpen className="mt-0.5 h-5 w-5 shrink-0 text-blue-600" />
            <div className="text-sm">
              <div className="font-semibold">Syarat Bookinaja Pay diperbarui</div>
              <p className="text-muted-foreground">
                Kini saldo bisa ditarik kapan saja, dengan minimal pencairan Rp10.000. Baca dan setujui untuk melanjutkan.
              </p>
            </div>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setTermsOpen(true)}>
              Baca
            </Button>
            <Button
              size="sm"
              disabled={acceptingTerms}
              onClick={async () => {
                setAcceptingTerms(true);
                try {
                  await acceptBPayTerms();
                  toast.success("Syarat baru disetujui");
                  await onReload();
                } catch (e) {
                  toast.error((e as ApiErr).response?.data?.error || "Gagal menyimpan");
                } finally {
                  setAcceptingTerms(false);
                }
              }}
            >
              {acceptingTerms ? "Menyimpan..." : "Setujui"}
            </Button>
          </div>
        </Card>
      ) : null}
      {a.status === "suspended" ? (
        <Card className="flex items-start gap-3 border-red-200 bg-red-50 p-4 text-sm dark:border-red-500/30 dark:bg-red-500/10">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <div className="font-semibold">Bookinaja Pay ditangguhkan</div>
            <p className="text-muted-foreground">{a.rejection_reason || "Hubungi tim Bookinaja."}</p>
          </div>
        </Card>
      ) : null}

      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#1C47C9] to-[#12224A] p-5 text-white shadow-lg shadow-blue-950/20">
        <div className="pointer-events-none absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/10" />
        <div className="pointer-events-none absolute -bottom-16 right-16 h-32 w-32 rounded-full bg-white/5" />
        <div className="relative">
          <div className="flex items-center gap-1.5 text-sm font-medium text-white/85">
            <Wallet className="h-4 w-4" />
            <span className="flex-1">Saldo Bookinaja Pay</span>
            {ov.active ? (
              <span className="flex items-center gap-1.5 rounded-full bg-white/15 px-2 py-0.5 text-[11px] font-bold">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                Aktif
              </span>
            ) : null}
          </div>
          <div className="mt-2 text-4xl font-black tabular-nums tracking-tight">{formatIDR(total)}</div>
          <div className="mt-3 flex items-center gap-2 rounded-xl bg-white/15 px-3 py-2 text-sm">
            {statusLine.icon}
            <span className="min-w-0 flex-1">{statusLine.text}</span>
          </div>
          {st?.last_payout_at ? (
            <div className="mt-2 text-xs text-white/75">
              Terakhir dicairkan {formatIDR(st.last_payout_amount)} · {fmtDate(st.last_payout_at)}
            </div>
          ) : null}
          {canWithdraw ? (
            <Button
              className="mt-4 w-full bg-white font-semibold text-[#1C47C9] hover:bg-white/90 sm:w-auto sm:px-6"
              onClick={() => {
                setAmountStr(String(total));
                setConfirmOpen(true);
              }}
            >
              <ArrowUpRight className="mr-1.5 h-4 w-4" />
              Tarik sekarang
            </Button>
          ) : null}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-2 sm:gap-3">
        <Stat label="Masuk hari ini" value={st?.today_net ?? 0} sub={`${st?.today_count ?? 0} transaksi`} />
        <Stat label="Bulan ini" value={st?.month_net ?? 0} sub={`biaya ${formatIDR(st?.month_fee ?? 0)}`} />
        <Stat label="Dicairkan" value={st?.month_paid_out ?? 0} sub="bulan ini" />
      </div>

      <section className="space-y-3">
        <div className="flex items-center gap-2 px-1">
          <h2 className="flex-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Aktivitas</h2>
          <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs" onClick={() => void downloadBPayLedgerCSV()}>
            <Download className="h-3.5 w-3.5" />
            CSV
          </Button>
        </div>
        <div className="flex gap-2 overflow-x-auto">
          {(
            [
              ["all", "Semua"],
              ["in", "Pemasukan"],
              ["out", "Pencairan"],
              ["refund", "Refund"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              className={cn(
                "shrink-0 rounded-full border px-4 py-1.5 text-sm font-semibold transition",
                filter === k
                  ? "border-slate-900 bg-slate-900 text-white dark:border-white dark:bg-white dark:text-slate-900"
                  : "bg-card text-muted-foreground hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5",
              )}
            >
              {label}
            </button>
          ))}
        </div>
        {(filter === "all" || filter === "out") && scheduled.length && !activeReq ? (
          <ActGroup title="Akan dicairkan">
            {scheduled.map((sc) => (
              <ActRow
                key={sc.when}
                icon={<Clock className="h-4 w-4" />}
                tone="amber"
                title={sc.label}
                sub={sc.when}
                amount={formatIDR(sc.amount)}
              />
            ))}
          </ActGroup>
        ) : null}
        {[...groups.entries()].map(([day, items]) => {
          const inSum = items.reduce((n, x) => n + x.net, 0);
          return (
            <ActGroup key={day} title={day} total={inSum > 0 ? `+${formatIDR(inSum)}` : undefined}>
              {items.map((x) => (
                <li key={x.key}>{x.node}</li>
              ))}
            </ActGroup>
          );
        })}
        {!groups.size && !((filter === "all" || filter === "out") && scheduled.length && !activeReq) ? (
          <Card className="p-0">
            <Empty
              icon={<ReceiptText className="h-5 w-5" />}
              text={filter === "all" ? "Belum ada aktivitas. Pembayaran QRIS yang lunas muncul di sini otomatis." : "Belum ada aktivitas di kategori ini."}
            />
          </Card>
        ) : null}
      </section>

      <section className="space-y-3">
        <h2 className="px-1 text-xs font-bold uppercase tracking-wider text-muted-foreground">Pengaturan</h2>
        <Card className="divide-y p-0 dark:divide-white/10">
          <button type="button" onClick={onEditDest} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
            <IconDot>{a.payout_type === "ewallet" ? <Smartphone className="h-4 w-4" /> : <Landmark className="h-4 w-4" />}</IconDot>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">
                {maskedDest(a.bank_name, a.bank_account_number)}
                {a.masked_name ? <span className="font-normal text-muted-foreground"> a.n. {a.masked_name}</span> : null}
              </span>
              {a.pending_change ? (
                <span className="block text-xs text-amber-600">
                  Ganti ke {maskedDest(a.pending_change.bank_name, a.pending_change.account_number)} sedang dicek - pencairan ditahan
                </span>
              ) : (
                <span className="block text-xs text-muted-foreground">Tujuan cair · klik untuk ganti</span>
              )}
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
          {ov.active ? <ChannelToggles ov={ov} onChange={onChange} /> : null}
          <button type="button" onClick={() => setTermsOpen(true)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
            <IconDot>
              <BookOpen className="h-4 w-4" />
            </IconDot>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-semibold">Cara kerja & ketentuan</span>
              <span className="block text-xs text-muted-foreground">Alur dana, biaya, pencairan, refund & S&K</span>
            </span>
            <ChevronRight className="h-4 w-4 text-muted-foreground" />
          </button>
        </Card>
      </section>

      <p className="px-1 text-center text-[11px] text-muted-foreground">
        Biaya {pct(ov.mdr_bps + ov.fee_bps)} per transaksi, tanpa biaya lain. Pencairan gratis, minimal {formatIDR(minPay)}.
      </p>

      <PayoutDetail w={detail} onClose={() => setDetail(null)} />
      <Dialog open={confirmOpen} onOpenChange={(o) => !withdrawing && setConfirmOpen(o)}>
        <DialogContent className="sm:max-w-sm">
          <DialogHeader>
            <DialogTitle>Tarik saldo</DialogTitle>
            <DialogDescription>Saldo tersedia {formatIDR(total)}</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="text-center">
              <div className="text-xs text-muted-foreground">Nominal penarikan</div>
              <div className="mt-1 flex items-baseline justify-center gap-1.5">
                <span className="text-lg font-bold text-muted-foreground">Rp</span>
                <input
                  inputMode="numeric"
                  autoFocus
                  value={amountStr ? Number(amountStr).toLocaleString("id-ID") : ""}
                  onChange={(e) => setAmountStr(e.target.value.replace(/\D/g, ""))}
                  placeholder="0"
                  className={cn(
                    "w-48 bg-transparent text-center text-4xl font-black tabular-nums outline-none",
                    amountStr && amountErr ? "text-rose-600" : "text-slate-950 dark:text-white",
                  )}
                />
              </div>
              <div className={cn("mt-1 text-xs", amountStr && amountErr ? "text-rose-600" : "text-muted-foreground")}>
                {amountStr && amountErr ? amountErr : `Gratis · minimal ${formatIDR(minPay)}`}
              </div>
            </div>
            <div className="flex justify-center gap-2">
              {(
                [
                  ["Semua", total],
                  ["Setengah", Math.floor(total / 2)],
                ] as const
              )
                .filter(([, n]) => n >= minPay)
                .map(([label, n]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => setAmountStr(String(n))}
                    className={cn(
                      "rounded-full border px-4 py-1.5 text-sm font-semibold",
                      amount === n
                        ? "border-blue-500 bg-blue-50 text-blue-600 dark:bg-blue-500/15"
                        : "text-muted-foreground hover:bg-slate-50 dark:hover:bg-white/5",
                    )}
                  >
                    {label}
                  </button>
                ))}
            </div>
            <div className="flex items-center gap-3 rounded-xl border bg-slate-50 p-3 dark:border-white/10 dark:bg-white/5">
              <Landmark className="h-5 w-5 shrink-0 text-muted-foreground" />
              <div className="min-w-0 text-sm">
                <div className="font-semibold">
                  {maskedDest(a.bank_name, a.bank_account_number)}
                  {a.masked_name ? ` a.n. ${a.masked_name}` : ""}
                </div>
                <div className="text-xs text-muted-foreground">Dikirim tim Bookinaja. Sisa saldo ikut pencairan otomatis.</div>
              </div>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <Button className="w-full" onClick={() => void withdrawNow()} disabled={withdrawing || !!amountErr}>
              {withdrawing ? "Mengajukan..." : amountErr ? "Tarik" : `Tarik ${formatIDR(amount)}`}
            </Button>
            <Button variant="ghost" className="w-full" onClick={() => setConfirmOpen(false)} disabled={withdrawing}>
              Batal
            </Button>
          </div>
        </DialogContent>
      </Dialog>
      <TxDetailDialog l={detailOf} onClose={() => setDetailOf(null)} />
      <TermsDialog ov={ov} open={termsOpen} onClose={() => setTermsOpen(false)} />
    </div>
  );
}

const TONES = {
  blue: "bg-blue-50 text-blue-600 dark:bg-blue-500/10",
  green: "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10",
  amber: "bg-amber-50 text-amber-600 dark:bg-amber-500/10",
  red: "bg-rose-50 text-rose-600 dark:bg-rose-500/10",
} as const;

const timeOf = (s?: string) => (s ? new Date(s).toLocaleTimeString("id-ID", { hour: "2-digit", minute: "2-digit" }) : "");

function dayLabel(t: Date) {
  const start = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const diff = Math.round((start(new Date()) - start(t)) / 86400000);
  if (diff === 0) return "Hari ini";
  if (diff === 1) return "Kemarin";
  return t.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: t.getFullYear() !== new Date().getFullYear() ? "numeric" : undefined });
}

function IconDot({ children, tone }: { children: React.ReactNode; tone?: keyof typeof TONES }) {
  return (
    <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-full", tone ? TONES[tone] : "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300")}>
      {children}
    </span>
  );
}

function Pill({ tone, children }: { tone: keyof typeof TONES; children: React.ReactNode }) {
  return <span className={cn("rounded-full px-2 py-0.5 text-[10.5px] font-bold", TONES[tone])}>{children}</span>;
}

function Stat({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <Card className="min-w-0 p-3 sm:p-4">
      <div className="truncate text-[11px] font-medium text-muted-foreground sm:text-xs">{label}</div>
      <div className="mt-1 truncate text-sm font-extrabold tabular-nums sm:text-lg">{formatIDR(value)}</div>
      <div className="truncate text-[11px] text-muted-foreground">{sub}</div>
    </Card>
  );
}

function ActGroup({ title, total, children }: { title: string; total?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center px-1 text-sm">
        <span className="flex-1 font-semibold text-slate-600 dark:text-slate-300">{title}</span>
        {total ? <span className="text-xs font-semibold text-emerald-600">{total}</span> : null}
      </div>
      <Card className="p-0">
        <ul className="divide-y py-0.5 dark:divide-white/10">{children}</ul>
      </Card>
    </div>
  );
}

function ActRow({
  icon,
  tone,
  title,
  sub,
  amount,
  amountClass,
  pill,
  onOpen,
}: {
  icon: React.ReactNode;
  tone: keyof typeof TONES;
  title: string;
  sub: React.ReactNode;
  amount: string;
  amountClass?: string;
  pill?: React.ReactNode;
  onOpen?: () => void;
}) {
  const body = (
    <>
      <IconDot tone={tone}>{icon}</IconDot>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{title}</span>
        <span className="block truncate text-xs text-muted-foreground">{sub}</span>
      </span>
      <span className="flex shrink-0 flex-col items-end gap-1">
        <span className={cn("text-sm font-bold tabular-nums", amountClass)}>{amount}</span>
        {pill}
      </span>
    </>
  );
  return onOpen ? (
    <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
      {body}
    </button>
  ) : (
    <div className="flex items-center gap-3 px-4 py-3">{body}</div>
  );
}

const SETTLE: Record<string, [keyof typeof TONES, string]> = {
  paid: ["green", "Cair"],
  processing: ["blue", "Ditransfer"],
  pending: ["amber", "Menunggu cair"],
};

function TxRow({ l, onOpen }: { l: BPayLedgerItem; onOpen?: () => void }) {
  const s = l.settlement ? SETTLE[l.settlement] : undefined;
  return (
    <ActRow
      icon={l.source_type === "bpay_order" ? <ReceiptText className="h-4 w-4" /> : <CalendarCheck className="h-4 w-4" />}
      tone="blue"
      title={l.label || "Pembayaran QRIS"}
      sub={
        <>
          {timeOf(l.created_at)} · dibayar {formatIDR(l.gross)} · biaya {formatIDR(l.mdr + l.fee)}
          {l.refunded > 0 ? <span className="text-amber-600"> · refund {formatIDR(l.refunded)}</span> : null}
        </>
      }
      amount={`+${formatIDR(l.net)}`}
      amountClass="text-emerald-600"
      pill={s ? <Pill tone={s[0]}>{s[1]}</Pill> : null}
      onOpen={onOpen}
    />
  );
}

function RefundRow({ l, onOpen }: { l: BPayLedgerItem; onOpen?: () => void }) {
  return (
    <ActRow
      icon={<RotateCcw className="h-4 w-4" />}
      tone="red"
      title={l.label || "Refund"}
      sub={timeOf(l.created_at)}
      amount={`−${formatIDR(l.net)}`}
      amountClass="text-rose-600"
      onOpen={onOpen}
    />
  );
}

function PayoutRow({ w, onOpen }: { w: BPayWithdrawal; onOpen?: () => void }) {
  const paid = w.status === "paid";
  return (
    <ActRow
      icon={<ArrowUpRight className="h-4 w-4" />}
      tone={paid ? "green" : "blue"}
      title={paid ? "Dicairkan" : "Penarikan diminta"}
      sub={`${timeOf(w.processed_at || w.requested_at)} · ${maskedDest(w.bank_name, w.bank_account_number)}${w.kind === "manual" ? " · tarik manual" : ""}`}
      amount={`−${formatIDR(w.amount)}`}
      pill={<Pill tone={paid ? "green" : "blue"}>{paid ? "Terkirim" : "Menunggu transfer"}</Pill>}
      onOpen={onOpen}
    />
  );
}

// Rincian satu transaksi; "Catat refund" hanya di sini (jarang dipakai).
function TxDetailDialog({ l, onClose }: { l: BPayLedgerItem | null; onClose: () => void }) {
  return (
    <Dialog open={!!l} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-md">
        {l ? (
          <>
            <DialogHeader>
              <DialogTitle>{l.label || "Pembayaran QRIS"}</DialogTitle>
              <DialogDescription>{fmtDate(l.created_at)}</DialogDescription>
            </DialogHeader>
            <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5">
              <Row k="Dibayar pelanggan" v={formatIDR(l.gross)} />
              <Row k="Biaya" v={`− ${formatIDR(l.mdr + l.fee)}`} />
              {l.refunded > 0 ? <Row k="Sudah dikembalikan" v={formatIDR(l.refunded)} /> : null}
              <Row k="Masuk saldo" v={formatIDR(l.net)} strong />
              {l.settlement ? (
                <Row k="Status" v={l.settlement === "paid" ? "Sudah dicairkan" : l.settlement === "processing" ? "Sedang ditransfer" : "Menunggu cair"} />
              ) : null}
              {l.settlement === "pending" && l.available_at ? <Row k="Bisa dicairkan" v={fmtDate(l.available_at)} /> : null}
              {l.reference ? <Row k="Referensi" v={l.reference} /> : null}
            </div>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

// ---------- Layar 4: Detail pencairan ----------

function PayoutDetail({ w, onClose }: { w: BPayWithdrawal | null; onClose: () => void }) {
  const [items, setItems] = useState<BPayLedgerItem[] | null>(null);
  useEffect(() => {
    if (!w) return;
    let alive = true;
    setItems(null);
    listBPayPayoutTransactions(w.id)
      .then((r) => alive && setItems(r))
      .catch(() => alive && setItems([]));
    return () => {
      alive = false;
    };
  }, [w]);
  const gross = (items || []).reduce((s, l) => s + l.gross, 0);
  const fee = (items || []).reduce((s, l) => s + l.mdr + l.fee, 0);
  return (
    <Dialog open={!!w} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Pencairan {w ? formatIDR(w.amount) : ""}</DialogTitle>
          <DialogDescription>
            {w?.status === "paid" ? `Terkirim ${fmtDate(w?.processed_at)}` : "Sedang diproses"} ke{" "}
            {w ? maskedDest(w.bank_name, w.bank_account_number) : ""}
          </DialogDescription>
        </DialogHeader>
        {items == null ? (
          <Skeleton className="h-32 w-full" />
        ) : (
          <div className="space-y-3">
            {items.length ? (
              <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5">
                <Row k={`Penjualan (${items.length} transaksi)`} v={formatIDR(gross)} />
                <Row k="Biaya Bookinaja Pay" v={`− ${formatIDR(fee)}`} />
                <Row k="Dikirim" v={formatIDR(w?.amount || 0)} strong />
              </div>
            ) : null}
            {w?.proof_url ? (
              <a
                href={w.proof_url}
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-xl border bg-slate-50 p-2 hover:bg-slate-100 dark:border-white/10 dark:bg-white/5"
              >
                {new URL(w.proof_url).pathname.toLowerCase().endsWith(".pdf") ? (
                  <span className="flex h-12 w-12 items-center justify-center rounded-lg bg-rose-50 text-rose-600">
                    <ReceiptText className="h-5 w-5" />
                  </span>
                ) : (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={w.proof_url} alt="Bukti transfer" className="h-12 w-12 rounded-lg object-cover" />
                )}
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">Bukti transfer</span>
                  <span className="block text-xs text-muted-foreground">Klik untuk buka</span>
                </span>
                <ArrowUpRight className="h-4 w-4 text-muted-foreground" />
              </a>
            ) : null}
            {w?.transfer_ref ? <div className="text-xs text-muted-foreground">Ref. transfer: {w.transfer_ref}</div> : null}
            <ul className="divide-y rounded-xl border dark:divide-white/10 dark:border-white/10">
              {items.map((l) => (
                <TxRow key={l.id} l={l} />
              ))}
            </ul>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

// Cara kerja + S&K yang sudah disetujui - bisa dibaca ulang kapan saja.
function TermsDialog({ ov, open, onClose }: { ov: BPayOverview; open: boolean; onClose: () => void }) {
  const bps = ov.mdr_bps + ov.fee_bps;
  const example = 100000;
  const fee = Math.ceil((example * bps) / 10000);
  const steps: [string, string][] = [
    ["Pelanggan scan & bayar", "QRIS muncul di HP pelanggan atau layar kasir. Pesanan langsung tercatat lunas, tanpa cek mutasi."],
    ["Uang masuk saldo", `Dana diterima di rekening Bookinaja lalu dicatat sebagai saldo bisnismu, dipotong biaya ${pct(bps)}.`],
    ["Cair otomatis H+1", "H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke tujuan cairmu besok, paling lambat 12.00 WIB. Butuh lebih cepat? Tarik saldo kapan saja, gratis (minimal Rp10.000)."],
    [
      "Kalau perlu refund",
      "Kembalikan uang langsung ke pelanggan (tunai/transfer), lalu catat dari detail pesanan: Batalkan & refund, atau kembalikan kelebihan bayar. Biaya transaksi tidak dikembalikan.",
    ],
  ];
  const a = ov.account;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Cara kerja</DialogTitle>
          <DialogDescription>Pembayaran QRIS otomatis</DialogDescription>
        </DialogHeader>
        <ol className="space-y-3">
          {steps.map(([t, d], i) => (
            <li key={t} className="flex gap-3">
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-50 text-xs font-bold text-blue-600 dark:bg-blue-500/10">
                {i + 1}
              </span>
              <span>
                <span className="block text-sm font-semibold">{t}</span>
                <span className="block text-xs text-muted-foreground">{d}</span>
              </span>
            </li>
          ))}
        </ol>
        <div className="rounded-xl bg-slate-50 p-3 text-sm dark:bg-white/5">
          <Row k="Pelanggan bayar" v={formatIDR(example)} />
          <Row k={`Biaya (${pct(bps)})`} v={`− ${formatIDR(fee)}`} />
          <Row k="Kamu terima" v={formatIDR(example - fee)} strong />
        </div>
        <div>
          <div className="mb-2 text-sm font-bold">Syarat & ketentuan</div>
          <ul className="list-disc space-y-1.5 pl-5 text-xs text-muted-foreground">
            {ov.terms.map((t) => (
              <li key={t}>{t}</li>
            ))}
          </ul>
          {a.terms_accepted_at ? (
            <p className="mt-3 text-[11px] text-muted-foreground">
              Disetujui {fmtDate(a.terms_accepted_at)}
              {a.terms_version ? ` · versi ${a.terms_version}` : ""}
            </p>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ---------- Kecil-kecil ----------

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
    ["Bayar online pelanggan", "QRIS muncul saat pelanggan bayar booking/pesanan dari HP.", ov.online_enabled, (v) => save(v, ov.kasir_enabled)],
    ["Kasir", "QRIS tampil di layar kasir, pelanggan scan di tempat.", ov.kasir_enabled, (v) => save(ov.online_enabled, v)],
  ];
  return (
    <>
      {rows.map(([title, sub, on, set], i) => (
        <label key={title} className="flex cursor-pointer items-center justify-between gap-3 px-4 py-3">
          <IconDot>{i === 0 ? <Smartphone className="h-4 w-4" /> : <Store className="h-4 w-4" />}</IconDot>
          <span className="min-w-0 flex-1">
            <span className="block text-sm font-medium">{title}</span>
            <span className="block text-xs text-muted-foreground">{sub}</span>
          </span>
          <Switch checked={on} disabled={busy} onCheckedChange={set} />
        </label>
      ))}
    </>
  );
}

function Row({ k, v, strong }: { k: string; v: string; strong?: boolean }) {
  return (
    <div className={cn("flex items-center justify-between py-0.5", strong && "mt-1 border-t pt-1.5 font-bold dark:border-white/10")}>
      <span className={strong ? "" : "text-muted-foreground"}>{k}</span>
      <span className="tabular-nums">{v}</span>
    </div>
  );
}

function Empty({ icon, text }: { icon: React.ReactNode; text: string }) {
  return (
    <div className="flex flex-col items-center gap-2 px-6 py-10 text-center text-sm text-muted-foreground">
      <span className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 dark:bg-white/5">{icon}</span>
      {text}
    </div>
  );
}
