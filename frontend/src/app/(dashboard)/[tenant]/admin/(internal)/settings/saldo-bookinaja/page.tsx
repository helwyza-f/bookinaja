"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  ArrowDownToLine,
  Clock,
  Loader2,
  Settings2,
  Wallet,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  WITHDRAWAL_STATUS_LABEL,
  cancelBookinajaWithdrawal,
  fetchBookinajaBalance,
  fetchBookinajaBalanceTransactions,
  fetchBookinajaWithdrawals,
  requestBookinajaWithdrawal,
  type BookinajaBalance,
  type BookinajaBalanceTransaction,
  type BookinajaWithdrawal,
} from "@/lib/qris-bookinaja";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { tenantFinanceChannel } from "@/lib/realtime/channels";

const errMsg = (error: unknown, fallback: string) =>
  (error as AxiosError<{ error?: string }>)?.response?.data?.error || fallback;

const STATUS_TONE: Record<BookinajaWithdrawal["status"], string> = {
  pending: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-200",
  processing: "bg-blue-50 text-blue-700 dark:bg-blue-500/10 dark:text-blue-200",
  paid_out: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200",
  rejected: "bg-rose-50 text-rose-700 dark:bg-rose-500/10 dark:text-rose-200",
  cancelled: "bg-slate-100 text-slate-600 dark:bg-white/10 dark:text-slate-300",
};

const fmtDateTime = (iso: string) =>
  new Date(iso).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

export default function SaldoBookinajaPage() {
	const { user } = useAdminSession();
	const tenantId = user?.tenant_id || "";
  const [loading, setLoading] = useState(true);
  const [balance, setBalance] = useState<BookinajaBalance | null>(null);
  const [withdrawals, setWithdrawals] = useState<BookinajaWithdrawal[]>([]);
  const [transactions, setTransactions] = useState<BookinajaBalanceTransaction[]>([]);
  const [amount, setAmount] = useState("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [cancellingId, setCancellingId] = useState<string | null>(null);

  const load = useCallback(async (showLoading = true) => {
    if (showLoading) setLoading(true);
    try {
      const [bal, list, transactionList] = await Promise.all([
        fetchBookinajaBalance(),
        fetchBookinajaWithdrawals(),
        fetchBookinajaBalanceTransactions(),
      ]);
      setBalance(bal);
      setWithdrawals(list);
      setTransactions(transactionList);
    } catch {
      toast.error("Gagal memuat saldo Bookinaja");
    } finally {
      if (showLoading) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useRealtime({
    enabled: Boolean(tenantId),
    channels: tenantId ? [tenantFinanceChannel(tenantId)] : [],
    onEvent: () => void load(false),
    onReconnect: () => void load(false),
  });

  const available = balance?.available ?? 0;
  const parsedAmount = useMemo(() => {
    const n = Number(amount.replace(/[^\d]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }, [amount]);

  const submitWithdrawal = async () => {
    if (parsedAmount <= 0) {
      toast.error("Masukkan nominal penarikan.");
      return;
    }
    if (parsedAmount > available) {
      toast.error("Nominal melebihi saldo tersedia.");
      return;
    }
    setSubmitting(true);
    try {
      await requestBookinajaWithdrawal(parsedAmount, note.trim());
      toast.success("Pengajuan penarikan dikirim");
      setAmount("");
      setNote("");
      await load();
    } catch (error) {
      toast.error(errMsg(error, "Gagal mengajukan penarikan"));
    } finally {
      setSubmitting(false);
    }
  };

  const cancel = async (id: string) => {
    setCancellingId(id);
    try {
      await cancelBookinajaWithdrawal(id);
      toast.success("Penarikan dibatalkan");
      await load();
    } catch (error) {
      toast.error(errMsg(error, "Gagal membatalkan penarikan"));
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 pb-16">
      <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
              <Wallet className="h-5 w-5" />
            </div>
            <div className="min-w-0">
              <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
                Saldo Bookinaja
              </h1>
              <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                Saldo hasil pembayaran QRIS Bookinaja setelah MDR provider. Ajukan
                penarikan ke rekening payout Anda; payout diproses maksimal H+1 hari
                kerja.
              </p>
            </div>
          </div>
          <Link
            href="/admin/settings/qris-bookinaja"
            className="hidden shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 px-3 py-2 text-xs font-medium text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5 sm:inline-flex"
          >
            <Settings2 className="h-3.5 w-3.5" /> Pengaturan
          </Link>
        </div>
      </Card>

      {loading ? (
        <Card className="flex items-center justify-center rounded-2xl border-slate-200 bg-white p-10 dark:border-white/10 dark:bg-white/[0.03]">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </Card>
      ) : (
        <>
          {/* Ringkasan saldo */}
          <div className="grid gap-3 sm:grid-cols-3">
            <BalanceStat
              label="Saldo tersedia"
              value={available}
              tone="emerald"
              hint="Bisa ditarik"
            />
            <BalanceStat
              label="Dalam proses penarikan"
              value={balance?.reserved ?? 0}
              tone="amber"
              hint="Pending / diproses"
            />
            <BalanceStat
              label="Total sudah dibayarkan"
              value={balance?.total_paid_out ?? 0}
              tone="slate"
              hint="Akumulasi payout"
            />
          </div>

          {/* Ajukan penarikan */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <ArrowDownToLine className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Ajukan penarikan
              </h2>
            </div>
            <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-end">
              <div className="space-y-2">
                <Label>Nominal (Rp)</Label>
                <Input
                  value={amount ? formatIDR(parsedAmount) : ""}
                  onChange={(e) => setAmount(e.target.value)}
                  inputMode="numeric"
                  placeholder="0"
                  disabled={submitting || available <= 0}
                />
              </div>
              <Button
                type="button"
                onClick={() => setAmount(String(available))}
                variant="outline"
                disabled={submitting || available <= 0}
                className="h-11 rounded-lg"
              >
                Tarik semua
              </Button>
            </div>
            <div className="mt-3 space-y-2">
              <Label>Catatan (opsional)</Label>
              <Textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                rows={2}
                disabled={submitting}
                placeholder="Catatan untuk tim Bookinaja"
              />
            </div>
            <div className="mt-3 flex items-center justify-between gap-2">
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Saldo tersedia:{" "}
                <span className="font-semibold text-slate-700 dark:text-slate-200">
                  Rp{formatIDR(available)}
                </span>
              </p>
              <Button
                type="button"
                onClick={() => void submitWithdrawal()}
                disabled={submitting || available <= 0 || parsedAmount <= 0}
                className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
              >
                {submitting ? "Mengirim..." : "Ajukan penarikan"}
              </Button>
            </div>
          </Card>

          {/* Riwayat penarikan */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <Wallet className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Transaksi saldo
              </h2>
            </div>
            {transactions.length === 0 ? (
              <p className="text-sm text-slate-500">Belum ada pembayaran QRIS terverifikasi.</p>
            ) : (
              <ul className="divide-y divide-slate-100 dark:divide-white/10">
                {transactions.map((item) => (
                  <li key={item.id} className="flex items-start justify-between gap-3 py-3">
                    <div>
                      <p className="font-mono text-xs text-slate-700 dark:text-slate-200">{item.reference_code}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        Bruto Rp{formatIDR(item.gross_amount)} · MDR Rp{formatIDR(item.provider_fee)}
                      </p>
                      {(item.reserved_amount > 0 || item.paid_out_amount > 0) && (
                        <p className="mt-1 text-xs text-slate-500">
                          Ditahan Rp{formatIDR(item.reserved_amount)} · dibayar Rp{formatIDR(item.paid_out_amount)}
                        </p>
                      )}
                    </div>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-300">
                      +Rp{formatIDR(item.net_amount)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          {/* Riwayat penarikan */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <Clock className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Riwayat penarikan
              </h2>
            </div>
            {withdrawals.length === 0 ? (
              <p className="rounded-lg border border-dashed border-slate-200 px-3 py-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                Belum ada pengajuan penarikan.
              </p>
            ) : (
              <ul className="space-y-2">
                {withdrawals.map((w) => (
                  <li
                    key={w.id}
                    className="rounded-xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-white/[0.03]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold text-slate-950 dark:text-white">
                            Rp{formatIDR(w.amount)}
                          </span>
                          <span
                            className={cn(
                              "rounded-md px-2 py-0.5 text-[11px] font-medium",
                              STATUS_TONE[w.status],
                            )}
                          >
                            {WITHDRAWAL_STATUS_LABEL[w.status]}
                          </span>
                        </div>
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          {w.bank_name} · {w.account_number} · {w.account_name}
                        </p>
                        <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">
                          Diajukan {fmtDateTime(w.requested_at)}
                          {w.paid_out_at ? ` · dibayar ${fmtDateTime(w.paid_out_at)}` : ""}
                        </p>
                        {w.admin_note ? (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Catatan admin: {w.admin_note}
                          </p>
                        ) : null}
                        {w.payout_reference ? (
                          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                            Ref payout: {w.payout_reference}
                          </p>
                        ) : null}
                      </div>
                      {w.status === "pending" ? (
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => void cancel(w.id)}
                          disabled={cancellingId === w.id}
                          className="h-9 shrink-0 rounded-lg px-2.5 text-xs text-rose-600 hover:text-rose-700"
                        >
                          <X className="mr-1 h-3.5 w-3.5" />
                          {cancellingId === w.id ? "..." : "Batalkan"}
                        </Button>
                      ) : null}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

function BalanceStat({
  label,
  value,
  tone,
  hint,
}: {
  label: string;
  value: number;
  tone: "emerald" | "amber" | "slate";
  hint: string;
}) {
  const tones = {
    emerald: "text-emerald-600 dark:text-emerald-300",
    amber: "text-amber-600 dark:text-amber-300",
    slate: "text-slate-900 dark:text-white",
  };
  return (
    <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
      <p className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-400">
        {label}
      </p>
      <p className={cn("mt-1 text-2xl font-black tracking-tight", tones[tone])}>
        Rp{formatIDR(value)}
      </p>
      <p className="mt-0.5 text-xs text-slate-400 dark:text-slate-500">{hint}</p>
    </Card>
  );
}
