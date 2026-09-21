"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import type { AxiosError } from "axios";
import {
  BadgeCheck,
  CheckCircle2,
  ExternalLink,
  FileText,
  Landmark,
  Loader2,
  QrCode,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { formatIDR } from "@/lib/pricing";
import {
  BOOKINAJA_QRIS_PROVIDER,
  BOOKINAJA_MDR_BPS,
  acceptActiveQRISTerms,
  estimateNetAmount,
  fetchActiveQRISTerms,
  fetchBookinajaPayoutAccount,
  fetchTenantPaymentMethods,
  setBookinajaQRISActive,
  updateBookinajaPayoutAccount,
  type BookinajaPayoutAccount,
  type QRISServiceTerms,
} from "@/lib/qris-bookinaja";

const errMsg = (error: unknown, fallback: string) =>
  (error as AxiosError<{ error?: string }>)?.response?.data?.error || fallback;

export default function QRISBookinajaSettingsPage() {
  const [loading, setLoading] = useState(true);
  const [active, setActive] = useState(false);
  const [terms, setTerms] = useState<QRISServiceTerms | null>(null);
  const [account, setAccount] = useState<BookinajaPayoutAccount>({
    payout_bank_name: "",
    payout_account_name: "",
    payout_account_number: "",
  });
  const [savingAccount, setSavingAccount] = useState(false);
  const [acceptChecked, setAcceptChecked] = useState(false);
  const [acceptingTerms, setAcceptingTerms] = useState(false);
  const [toggling, setToggling] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [methods, termsData, acc] = await Promise.all([
        fetchTenantPaymentMethods().catch(() => []),
        fetchActiveQRISTerms().catch(() => null),
        fetchBookinajaPayoutAccount().catch(() => null),
      ]);
      setActive(
        methods.some((m) => m.provider === BOOKINAJA_QRIS_PROVIDER && m.is_active),
      );
      setTerms(termsData);
      if (acc) {
        setAccount({
          payout_bank_name: acc.payout_bank_name || "",
          payout_account_name: acc.payout_account_name || "",
          payout_account_number: acc.payout_account_number || "",
        });
      }
    } catch {
      toast.error("Gagal memuat pengaturan QRIS Bookinaja");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const accountComplete = useMemo(
    () =>
      Boolean(
        account.payout_bank_name.trim() &&
          account.payout_account_name.trim() &&
          account.payout_account_number.trim(),
      ),
    [account],
  );
  const consented = Boolean(terms?.accepted);
  const canActivate = accountComplete && consented;

  const saveAccount = async () => {
    setSavingAccount(true);
    try {
      const saved = await updateBookinajaPayoutAccount({
        payout_bank_name: account.payout_bank_name.trim(),
        payout_account_name: account.payout_account_name.trim(),
        payout_account_number: account.payout_account_number.trim(),
      });
      setAccount({
        payout_bank_name: saved.payout_bank_name || "",
        payout_account_name: saved.payout_account_name || "",
        payout_account_number: saved.payout_account_number || "",
      });
      toast.success("Rekening payout tersimpan");
    } catch (error) {
      toast.error(errMsg(error, "Gagal menyimpan rekening payout"));
    } finally {
      setSavingAccount(false);
    }
  };

  const acceptTerms = async () => {
    if (!terms) return;
    setAcceptingTerms(true);
    try {
      const updated = await acceptActiveQRISTerms(
        `Menyetujui ${terms.title} versi ${terms.version}`,
      );
      setTerms(updated);
      setAcceptChecked(false);
      toast.success("Terms & Conditions disetujui");
    } catch (error) {
      toast.error(errMsg(error, "Gagal menyimpan persetujuan"));
    } finally {
      setAcceptingTerms(false);
    }
  };

  const toggleActive = async (checked: boolean) => {
    if (checked && !canActivate) {
      toast.error("Lengkapi rekening payout dan setujui Terms & Conditions dulu.");
      return;
    }
    setToggling(true);
    try {
      await setBookinajaQRISActive(checked);
      setActive(checked);
      toast.success(
        checked ? "QRIS Bookinaja diaktifkan" : "QRIS Bookinaja dinonaktifkan",
      );
    } catch (error) {
      toast.error(errMsg(error, "Gagal mengubah status QRIS Bookinaja"));
    } finally {
      setToggling(false);
    }
  };

  const sampleGross = 100000;

  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 pb-16">
      {/* Header */}
      <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-[rgba(74,141,255,0.12)] dark:text-[var(--bookinaja-200)]">
            <QrCode className="h-5 w-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-xl font-semibold tracking-tight text-slate-950 dark:text-white">
                QRIS Bookinaja
              </h1>
              <span
                className={cn(
                  "rounded-md px-2.5 py-1 text-[11px] font-medium",
                  active
                    ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-200"
                    : "bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300",
                )}
              >
                {active ? "Aktif" : "Nonaktif"}
              </span>
            </div>
            <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
              QR dan identitas provider dikelola Bookinaja. Pembayaran diverifikasi
              manual oleh tim Bookinaja, saldo masuk ke dompet Bookinaja Anda, lalu
              dapat ditarik ke rekening payout.
            </p>
          </div>
        </div>
      </Card>

      {loading ? (
        <Card className="flex items-center justify-center rounded-2xl border-slate-200 bg-white p-10 dark:border-white/10 dark:bg-white/[0.03]">
          <Loader2 className="h-5 w-5 animate-spin text-slate-400" />
        </Card>
      ) : (
        <>
          {/* Ringkasan biaya */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <Wallet className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Ringkasan biaya (pilot)
              </h2>
            </div>
            <ul className="space-y-2 text-sm text-slate-600 dark:text-slate-300">
              <li className="flex items-center justify-between gap-2">
                <span>MDR provider</span>
                <span className="font-semibold">{(BOOKINAJA_MDR_BPS / 100).toFixed(2)}%</span>
              </li>
              <li className="flex items-center justify-between gap-2">
                <span>Platform fee Bookinaja</span>
                <span className="font-semibold text-emerald-600 dark:text-emerald-300">Rp0</span>
              </li>
              <li className="flex items-center justify-between gap-2 border-t border-slate-100 pt-2 dark:border-white/10">
                <span>
                  Contoh: pembayaran Rp{formatIDR(sampleGross)} → saldo diterima
                </span>
                <span className="font-semibold">Rp{formatIDR(estimateNetAmount(sampleGross))}</span>
              </li>
            </ul>
            <p className="mt-3 text-xs leading-5 text-slate-500 dark:text-slate-400">
              Saldo yang Anda terima adalah nominal bersih setelah MDR provider.
              Biaya settlement provider ditanggung Bookinaja selama masa pilot.
              Payout diproses maksimal H+1 hari kerja setelah penarikan valid.
            </p>
          </Card>

          {/* Rekening payout */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <Landmark className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Rekening payout
              </h2>
              {accountComplete ? (
                <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                  <CheckCircle2 className="h-3.5 w-3.5" /> Lengkap
                </span>
              ) : (
                <span className="ml-auto text-xs font-medium text-amber-600 dark:text-amber-300">
                  Wajib untuk aktivasi
                </span>
              )}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-2">
                <Label>Nama bank</Label>
                <Input
                  value={account.payout_bank_name}
                  onChange={(e) =>
                    setAccount((a) => ({ ...a, payout_bank_name: e.target.value }))
                  }
                  disabled={savingAccount}
                  placeholder="Contoh: BCA"
                />
              </div>
              <div className="space-y-2">
                <Label>Atas nama</Label>
                <Input
                  value={account.payout_account_name}
                  onChange={(e) =>
                    setAccount((a) => ({ ...a, payout_account_name: e.target.value }))
                  }
                  disabled={savingAccount}
                  placeholder="Nama pemilik rekening"
                />
              </div>
              <div className="space-y-2 sm:col-span-2">
                <Label>Nomor rekening</Label>
                <Input
                  value={account.payout_account_number}
                  onChange={(e) =>
                    setAccount((a) => ({ ...a, payout_account_number: e.target.value }))
                  }
                  disabled={savingAccount}
                  inputMode="numeric"
                  placeholder="Nomor rekening tujuan payout"
                />
              </div>
            </div>
            <div className="mt-3 flex justify-end">
              <Button
                type="button"
                onClick={() => void saveAccount()}
                disabled={savingAccount}
                className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
              >
                {savingAccount ? "Menyimpan..." : "Simpan rekening"}
              </Button>
            </div>
          </Card>

          {/* Terms & Conditions */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="mb-3 flex items-center gap-2">
              <FileText className="h-4 w-4 text-slate-500" />
              <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                Terms &amp; Conditions
              </h2>
              {consented ? (
                <span className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-300">
                  <ShieldCheck className="h-3.5 w-3.5" /> Disetujui
                </span>
              ) : null}
            </div>

            {!terms ? (
              <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-3 text-sm leading-6 text-amber-800 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-100">
                Terms &amp; Conditions QRIS Bookinaja belum diterbitkan. Aktivasi akan
                tersedia setelah dokumen diterbitkan oleh tim Bookinaja.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                  <span>
                    Versi <span className="font-semibold text-slate-700 dark:text-slate-200">{terms.version}</span>
                  </span>
                  <span>
                    Berlaku sejak{" "}
                    <span className="font-semibold text-slate-700 dark:text-slate-200">
                      {new Date(terms.effective_at).toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </span>
                  </span>
                  {consented && terms.accepted_at ? (
                    <span>
                      Disetujui{" "}
                      {new Date(terms.accepted_at).toLocaleDateString("id-ID", {
                        day: "numeric",
                        month: "long",
                        year: "numeric",
                      })}
                    </span>
                  ) : null}
                </div>

                <p className="text-sm font-medium text-slate-800 dark:text-slate-100">
                  {terms.title}
                </p>

                {terms.content_text ? (
                  <div className="max-h-72 overflow-y-auto whitespace-pre-wrap rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 text-sm leading-6 text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
                    {terms.content_text}
                  </div>
                ) : null}

                {terms.content_url ? (
                  <a
                    href={terms.content_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-2 text-sm font-medium text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-200)]"
                  >
                    <ExternalLink className="h-4 w-4" /> Dokumen pendukung
                  </a>
                ) : null}

                {!consented ? (
                  <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.03]">
                    <label className="flex cursor-pointer items-start gap-3">
                      <input
                        type="checkbox"
                        checked={acceptChecked}
                        onChange={(e) => setAcceptChecked(e.target.checked)}
                        disabled={acceptingTerms}
                        className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-[var(--bookinaja-600)] focus:ring-[var(--bookinaja-500)]"
                      />
                      <span className="text-sm leading-6 text-slate-600 dark:text-slate-300">
                        Saya membaca dan menyetujui Terms &amp; Conditions QRIS
                        Bookinaja versi {terms.version} atas nama tenant ini.
                      </span>
                    </label>
                    <div className="mt-3 flex justify-end">
                      <Button
                        type="button"
                        onClick={() => void acceptTerms()}
                        disabled={!acceptChecked || acceptingTerms}
                        className="h-10 rounded-lg bg-[var(--bookinaja-600)] text-white hover:bg-[var(--bookinaja-700)]"
                      >
                        {acceptingTerms ? "Menyimpan..." : "Setujui"}
                      </Button>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </Card>

          {/* Aktivasi */}
          <Card className="rounded-2xl border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-white/[0.03]">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <BadgeCheck className="h-4 w-4 text-slate-500" />
                  <h2 className="text-sm font-semibold text-slate-950 dark:text-white">
                    Aktivasi metode
                  </h2>
                </div>
                <p className="mt-1 text-sm leading-6 text-slate-500 dark:text-slate-400">
                  {canActivate
                    ? "Semua syarat terpenuhi. Aktifkan untuk menampilkan QRIS Bookinaja ke customer."
                    : "Lengkapi rekening payout dan setujui Terms & Conditions untuk mengaktifkan."}
                </p>
              </div>
              <Switch
                checked={active}
                disabled={toggling || (!active && !canActivate)}
                onCheckedChange={(checked) => void toggleActive(checked)}
              />
            </div>
            <div className="mt-3 flex flex-wrap gap-2">
              <StepChip label="Rekening payout" done={accountComplete} />
              <StepChip label="Terms & Conditions" done={consented} />
              <StepChip label="Aktif untuk customer" done={active} />
            </div>
          </Card>

          <div className="flex justify-center">
            <Link
              href="/admin/settings/saldo-bookinaja"
              className="inline-flex items-center gap-2 text-sm font-medium text-[var(--bookinaja-600)] hover:underline dark:text-[var(--bookinaja-200)]"
            >
              <Wallet className="h-4 w-4" /> Lihat Saldo Bookinaja &amp; penarikan
            </Link>
          </div>
        </>
      )}
    </div>
  );
}

function StepChip({ label, done }: { label: string; done: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium",
        done
          ? "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/20 dark:bg-emerald-500/10 dark:text-emerald-200"
          : "border-slate-200 bg-white text-slate-500 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-400",
      )}
    >
      {done ? <CheckCircle2 className="h-3.5 w-3.5" /> : null}
      {label}
    </span>
  );
}
