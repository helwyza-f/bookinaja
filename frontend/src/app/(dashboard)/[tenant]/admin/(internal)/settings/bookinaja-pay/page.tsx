"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import {
  ArrowLeft,
  BadgeCheck,
  BookOpen,
  ChevronRight,
  Banknote,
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
            ["Uang cair H+1, sebelum 12.00", "H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke rekening/e-wallet kamu besok, paling lambat pukul 12.00 WIB."],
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
  const [tab, setTab] = useState<"tx" | "payout">("tx");
  const [detail, setDetail] = useState<BPayWithdrawal | null>(null);
  const [detailOf, setDetailOf] = useState<BPayLedgerItem | null>(null);
  const [termsOpen, setTermsOpen] = useState(false);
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
  const credits = ledger.filter((l) => l.direction === "credit" && l.source_type !== "bpay_refund");
  const shown = payouts.filter((p) => p.status === "paid" || p.status === "requested" || p.status === "approved");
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
      {a.status === "suspended" ? (
        <Card className="flex items-start gap-3 border-red-200 bg-red-50 p-4 text-sm dark:border-red-500/30 dark:bg-red-500/10">
          <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
          <div>
            <div className="font-semibold">Bookinaja Pay ditangguhkan</div>
            <p className="text-muted-foreground">{a.rejection_reason || "Hubungi tim Bookinaja."}</p>
          </div>
        </Card>
      ) : null}

      <Card className="overflow-hidden p-0">
        <div className="bg-gradient-to-br from-[#1b2b5a] to-[#2F6BFF] p-5 text-white">
          <div className="flex items-center gap-1.5 text-xs font-semibold text-white/80">
            <CalendarClock className="h-3.5 w-3.5" />
            Saldo Bookinaja Pay
          </div>
          <div className="mt-1 text-3xl font-black tabular-nums">{formatIDR(total)}</div>
          <div className="mt-1 text-xs text-white/80">
            {activeReq
              ? `${formatIDR(activeReq.amount)} sedang ditarik, menunggu transfer`
              : belowMin
                ? `Bisa dicairkan setelah saldo minimal ${formatIDR(minPay)}`
                : "Otomatis dicairkan setiap hari sebelum 12.00, atau tarik kapan saja"}
          </div>
          {!activeReq && total >= minPay && a.status === "verified" ? (
            <Button
              size="sm"
              className="mt-3 bg-white text-[#2F6BFF] hover:bg-white/90"
              onClick={() => {
                setAmountStr(String(total));
                setConfirmOpen(true);
              }}
            >
              Tarik sekarang
            </Button>
          ) : null}
        </div>
        <button type="button" onClick={onEditDest} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-slate-50 dark:hover:bg-white/5">
          {a.payout_type === "ewallet" ? <Smartphone className="h-4 w-4 text-muted-foreground" /> : <Landmark className="h-4 w-4 text-muted-foreground" />}
          <span className="min-w-0 flex-1">
            <span className="block font-semibold">
              {maskedDest(a.bank_name, a.bank_account_number)}
              {a.masked_name ? <span className="font-normal text-muted-foreground"> a.n. {a.masked_name}</span> : null}
            </span>
            {a.pending_change ? (
              <span className="block text-xs text-amber-600">
                Ganti ke {maskedDest(a.pending_change.bank_name, a.pending_change.account_number)} sedang dicek - pencairan ditahan
              </span>
            ) : (
              <span className="block text-xs text-muted-foreground">Tujuan cair · ketuk untuk ganti</span>
            )}
          </span>
        </button>
      </Card>

      {ov.active ? <ChannelToggles ov={ov} onChange={onChange} /> : null}

      <Card className="p-0">
        <div className="flex items-center gap-1 border-b p-1.5 dark:border-white/10">
          {(
            [
              ["tx", "Transaksi"],
              ["payout", "Pencairan"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setTab(k)}
              className={cn(
                "flex-1 rounded-lg py-2 text-sm font-semibold transition",
                tab === k ? "bg-slate-100 dark:bg-white/10" : "text-muted-foreground",
              )}
            >
              {label}
            </button>
          ))}
          <Button variant="ghost" size="icon" title="Unduh CSV" onClick={() => void downloadBPayLedgerCSV()}>
            <Download className="h-4 w-4" />
          </Button>
        </div>
        {tab === "tx" ? (
          credits.length ? (
            <ul className="divide-y dark:divide-white/10">
              {credits.map((l) => (
                <TxRow key={l.id} l={l} onOpen={() => openTx(l)} />
              ))}
            </ul>
          ) : (
            <Empty icon={<ReceiptText className="h-5 w-5" />} text="Belum ada transaksi QRIS. Transaksi lunas muncul di sini otomatis." />
          )
        ) : shown.length || scheduled.length ? (
          <ul className="divide-y dark:divide-white/10">
            {scheduled.map((sc) => (
              <li key={sc.when} className="flex items-center gap-3 px-4 py-3">
                <span className="flex h-9 w-9 items-center justify-center rounded-full bg-amber-50 text-amber-600 dark:bg-amber-500/10">
                  <Clock className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-semibold">{formatIDR(sc.amount)}</span>
                  <span className="block text-xs text-muted-foreground">
                    {sc.label} · {sc.when}
                  </span>
                </span>
              </li>
            ))}
            {shown.map((w) => (
              <li key={w.id}>
                <button type="button" onClick={() => setDetail(w)} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
                  <span className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10">
                    <Banknote className="h-4 w-4" />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm font-semibold">{formatIDR(w.amount)}</span>
                    <span className="block text-xs text-muted-foreground">
                      {w.status === "paid" ? `Terkirim ${fmtDate(w.processed_at)}` : "Diminta, menunggu transfer"} · {maskedDest(w.bank_name, w.bank_account_number)}
                      {w.kind === "manual" ? " · di luar jadwal" : ""}
                    </span>
                  </span>
                  <BadgeCheck className={cn("h-4 w-4", w.status === "paid" ? "text-emerald-500" : "text-slate-300")} />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={<Wallet className="h-5 w-5" />} text="Belum ada pencairan. Saldo dicairkan otomatis setiap hari, atau tarik kapan saja." />
        )}
      </Card>

      <button
        type="button"
        onClick={() => setTermsOpen(true)}
        className="flex w-full items-center gap-3 rounded-xl border bg-card px-4 py-3 text-left hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/5"
      >
        <BookOpen className="h-5 w-5 text-muted-foreground" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-semibold">Cara kerja & ketentuan</span>
          <span className="block text-xs text-muted-foreground">Alur dana, biaya, pencairan, refund & S&K</span>
        </span>
        <ChevronRight className="h-4 w-4 text-muted-foreground" />
      </button>

      <p className="px-1 text-center text-[11px] text-muted-foreground">
        Angka penjualan di sini sama dengan Laporan & Z-Report. Biaya {pct(ov.mdr_bps + ov.fee_bps)} per transaksi, tanpa biaya lain.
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

function TxRow({ l, onOpen }: { l: BPayLedgerItem; onOpen?: () => void }) {
  const fee = l.mdr + l.fee;
  const body = (
    <>
      <span className="flex h-9 w-9 items-center justify-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-500/10">
        <QrCode className="h-4 w-4" />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-sm font-semibold">{l.label || "Pembayaran"}</span>
        <span className="block text-xs text-muted-foreground">
          {fmtDate(l.created_at)} · dibayar {formatIDR(l.gross)} · biaya {formatIDR(fee)}
          {l.refunded > 0 ? (
            <span className="text-amber-600">
              {" "}
              · <RotateCcw className="inline h-3 w-3" /> dikembalikan {formatIDR(l.refunded)}
            </span>
          ) : null}
        </span>
      </span>
      <span className="shrink-0 text-right text-sm font-bold tabular-nums">{formatIDR(l.net)}</span>
    </>
  );
  return (
    <li>
      {onOpen ? (
        <button type="button" onClick={onOpen} className="flex w-full items-center gap-3 px-4 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/5">
          {body}
        </button>
      ) : (
        <div className="flex items-center gap-3 px-4 py-3">{body}</div>
      )}
    </li>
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
              {l.available_at ? <Row k="Bisa dicairkan" v={fmtDate(l.available_at)} /> : null}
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
              <a href={w.proof_url} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-sm font-semibold text-blue-600">
                <Check className="h-4 w-4" /> Lihat bukti transfer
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
    ["Cair otomatis H+1", "H+1 = sehari setelah transaksi. Total transaksi hari ini dikirim ke tujuan cairmu besok, paling lambat 12.00 WIB."],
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
    <Card className="divide-y p-0 dark:divide-white/10">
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
