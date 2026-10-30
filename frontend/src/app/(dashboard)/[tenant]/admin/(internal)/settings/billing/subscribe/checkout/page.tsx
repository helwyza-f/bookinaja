"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import { toast } from "sonner";
import { QRCodeSVG } from "qrcode.react";
import { ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck, Sparkles } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import api from "@/lib/api";
import { formatPlanLabel, resolvePlanState } from "@/lib/plan-access";
import { isOwner } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  annualMonthlyEquivalent,
  applyPlanPricing,
  BILLING_PLANS,
  formatIDR,
  getBillingPlan,
  parsePlanPricing,
  type BillingPlanDefinition,
} from "@/lib/pricing";

type SubscriptionInfo = {
  plan?: string;
  status?: string;
  current_period_end?: string | null;
  plan_features?: string[];
};

const formatDate = (value?: string | null) => {
  if (!value) return "-";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "-";
  return format(parsed, "dd MMM yyyy");
};

export default function SettingsBillingCheckoutPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const selectedPlanParam = (searchParams.get("plan") || "").toLowerCase();
  const selectedIntervalParam = (searchParams.get("interval") || "").toLowerCase();
  const selectedPlan = selectedPlanParam === "pro" ? "pro" : "starter";
  const isAnnual = selectedIntervalParam !== "monthly";
  const { user } = useAdminSession();
  const canManage = isOwner(user);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [plans, setPlans] = useState<BillingPlanDefinition[]>([...BILLING_PLANS]);
  const [checkingMidtrans, setCheckingMidtrans] = useState(false);
  // QRIS Core API: setelah checkout, tampilkan QR untuk discan (ganti Snap).
  const [qr, setQr] = useState<{ qrString: string; qrURL: string; expiry: string } | null>(null);
  const [paid, setPaid] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    api
      .get("/billing/subscription")
      .then((res) => setSub(res.data || null))
      .catch(() => {});
    api
      .get("/billing/plans")
      .then((res) => {
        if (res?.data) setPlans(applyPlanPricing(parsePlanPricing(res.data)));
      })
      .catch(() => {});
  }, []);

  // Poll status langganan setelah QR tampil → deteksi pembayaran (webhook
  // Midtrans yang menandai order lunas), lalu arahkan balik.
  useEffect(() => {
    if (!qr) return;
    pollRef.current = setInterval(async () => {
      try {
        const res = await api.get("/billing/subscription");
        const s = res.data as SubscriptionInfo | null;
        const active = (s?.status || "").toLowerCase() === "active";
        if (active && (s?.plan || "").toLowerCase() === selectedPlan) {
          setPaid(true);
          if (pollRef.current) clearInterval(pollRef.current);
          toast.success("Pembayaran berhasil, langganan aktif.");
          setTimeout(() => router.push("/admin/settings/billing"), 1200);
        }
      } catch {
        /* diamkan — lanjut polling */
      }
    }, 4000);
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, [qr, selectedPlan, router]);

  const planState = resolvePlanState({
    plan: sub?.plan,
    subscription_status: sub?.status,
    current_period_end: sub?.current_period_end,
  });

  const selectedPlanDef = getBillingPlan(selectedPlan, plans);
  const selectedPlanLabel = selectedPlanDef?.name || "Starter";
  const currentPlanKey = planState.rawPlan;
  const chosenMonthlyEquivalent = selectedPlanDef
    ? isAnnual
      ? annualMonthlyEquivalent(selectedPlanDef.annualTotal)
      : selectedPlanDef.monthly
    : 0;
  const chargeToday = selectedPlanDef
    ? isAnnual
      ? selectedPlanDef.annualTotal
      : selectedPlanDef.monthly
    : 0;
  const chosenBillingLine = selectedPlanDef
    ? isAnnual
      ? `Ditagih Rp ${formatIDR(selectedPlanDef.annualTotal)}/tahun`
      : `Ditagih Rp ${formatIDR(selectedPlanDef.monthly)}/bulan`
    : "-";

  const comparisonFeatures = useMemo(() => {
    const current = getBillingPlan(currentPlanKey)?.adminFeatures || [];
    const selected = selectedPlanDef?.adminFeatures || [];
    return selected.filter((feature) => !current.includes(feature));
  }, [currentPlanKey, selectedPlanDef]);

  const checkoutHighlights = planState.isTrial
    ? [
        "Langganan aktif mengikuti paket yang kamu pilih.",
        `Paket yang dipilih: ${selectedPlanLabel}.`,
        "Pembayaran diproses lewat gateway pembayaran.",
      ]
    : [
        `Plan sekarang: ${formatPlanLabel(currentPlanKey)}.`,
        `Kamu memilih upgrade ke ${selectedPlanLabel}.`,
        "Pembayaran diproses lewat gateway pembayaran.",
      ];

  const checkout = async () => {
    if (!canManage) {
      toast.error("Hanya owner workspace yang bisa mengubah langganan.");
      return;
    }
    setCheckingMidtrans(true);
    try {
      // Langganan ditagih via Core API QRIS (akun platform) — render QR langsung.
      const res = await api.post("/billing/checkout", {
        plan: selectedPlan,
        interval: isAnnual ? "annual" : "monthly",
      });

      if (res.data?.qr_string) {
        setQr({
          qrString: res.data.qr_string,
          qrURL: res.data.qr_url || "",
          expiry: res.data.expiry_time || "",
        });
        return;
      }
      // Fallback gateway redirect (mis. Xendit invoice).
      if (res.data?.redirect_url) {
        window.location.assign(res.data.redirect_url);
        return;
      }
      toast.error("Gateway belum mengembalikan QR. Coba lagi.");
    } catch (error) {
      const message =
        typeof error === "object" &&
        error !== null &&
        "response" in error &&
        typeof (error as { response?: { data?: { error?: string } } }).response?.data?.error === "string"
          ? (error as { response?: { data?: { error?: string } } }).response?.data?.error
          : "Gagal checkout";
      toast.error(message);
    } finally {
      setCheckingMidtrans(false);
    }
  };

  return (
    <div className="space-y-5 p-4 pb-20 sm:space-y-6 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <Button
          variant="ghost"
          onClick={() => router.push("/admin/settings/billing/subscribe")}
          className="rounded-lg"
        >
          <ArrowLeft className="mr-1 h-4 w-4" />
          Kembali pilih paket
        </Button>
        <Badge className="border-none bg-blue-500/10 text-blue-600 dark:text-blue-300">
          Checkout
        </Badge>
      </div>

      <section className="space-y-3">
        <Badge
          variant="outline"
          className="w-fit border-blue-500/15 bg-blue-500/5 text-[10px] font-bold uppercase tracking-[0.18em] text-blue-600"
        >
          Checkout paket
        </Badge>
        <div className="space-y-2">
          <h1 className="text-3xl font-black tracking-tight text-slate-950 dark:text-white">
            Satu langkah lagi untuk aktif
          </h1>
          <p className="max-w-3xl text-sm leading-6 text-slate-500 dark:text-slate-400">
            Kamu memilih {selectedPlanLabel}. Periksa tagihan dan ringkasan singkatnya di sini, lalu lanjutkan ke pembayaran saat sudah siap.
          </p>
        </div>
      </section>

      <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
        <Card className="rounded-xl border-slate-200/80 bg-white/96 p-5 shadow-sm dark:border-white/10 dark:bg-[#0f1117]/96 sm:p-6">
          <div className="space-y-2">
            <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
              Ringkasan checkout
            </div>
            <h2 className="text-2xl font-black tracking-tight text-slate-950 dark:text-white">
              {selectedPlanLabel}
            </h2>
            <p className="text-sm leading-6 text-slate-500 dark:text-slate-400">
              {chosenBillingLine}
            </p>
          </div>

          <div className="mt-5 rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 dark:border-white/10 dark:bg-white/[0.04]">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  Tagihan sekarang
                </div>
                <div className="mt-2 text-3xl font-black tracking-tight text-slate-950 dark:text-white">
                  Rp {formatIDR(chargeToday)}
                </div>
              </div>
              <div className="text-right">
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  Setara
                </div>
                <div className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
                  Rp {formatIDR(chosenMonthlyEquivalent)}/bln
                </div>
              </div>
            </div>

            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <SummaryCell label="Plan sekarang" value={formatPlanLabel(currentPlanKey)} />
              <SummaryCell label="Paket dipilih" value={selectedPlanLabel} />
              <SummaryCell label="Periode" value={isAnnual ? "Tahunan" : "Bulanan"} />
              <SummaryCell label="Aktif sampai" value={formatDate(sub?.current_period_end)} />
            </div>
          </div>

          <div className="mt-4 space-y-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-4 text-sm text-slate-600 dark:border-white/10 dark:bg-white/[0.04] dark:text-slate-300">
            {checkoutHighlights.map((line) => (
              <div key={line} className="flex items-start gap-2">
                <span className="mt-1 h-2 w-2 rounded-full bg-blue-500" />
                {line}
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4 xl:sticky xl:top-6">
          <Card className="rounded-xl border-slate-200/80 bg-white/96 p-5 shadow-sm dark:border-white/10 dark:bg-[#0f1117]/96 sm:p-6">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
              <Sparkles className="h-4 w-4 text-blue-600" />
              Yang kamu dapat
            </div>
            <div className="mt-3 grid gap-2">
              {(comparisonFeatures.length > 0
                ? comparisonFeatures
                : selectedPlanDef?.adminFeatures.slice(0, 3) || []
              ).slice(0, 4).map((feature) => (
                <div
                  key={feature}
                  className="flex items-center gap-2 text-sm text-slate-600 dark:text-slate-300"
                >
                  <Check className="h-4 w-4 text-blue-600" />
                  {feature}
                </div>
              ))}
            </div>
          </Card>

          <Card className="rounded-xl border-slate-200/80 bg-white/96 p-5 shadow-sm dark:border-white/10 dark:bg-[#0f1117]/96 sm:p-6">
            {qr ? (
              <div className="flex flex-col items-center text-center">
                <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                  Scan QRIS untuk bayar
                </div>
                <div className="mt-3 rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10">
                  <QRCodeSVG value={qr.qrString} size={220} level="M" includeMargin />
                </div>
                <div className="mt-3 text-2xl font-black tracking-tight text-slate-950 dark:text-white">
                  Rp {formatIDR(chargeToday)}
                </div>
                <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                  Scan pakai aplikasi e-wallet / m-banking apa saja (GoPay, OVO, Dana, BCA, dll.).
                </p>
                {qr.expiry ? (
                  <p className="mt-1 text-xs text-slate-400">Berlaku s/d {qr.expiry}</p>
                ) : null}
                {/* Tes sandbox: simulator Midtrans minta URL gambar QR, bukan
                    scan. Tombol ini hanya muncul di mode sandbox. */}
                {qr.qrURL && (process.env.NEXT_PUBLIC_MIDTRANS_IS_PRODUCTION || "").toLowerCase() !== "true" ? (
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(qr.qrURL);
                      toast.success("URL gambar QR disalin (untuk simulator sandbox).");
                    }}
                    className="mt-2 text-xs font-medium text-blue-600 underline-offset-4 hover:underline dark:text-blue-300"
                  >
                    Salin URL gambar QR (tes sandbox)
                  </button>
                ) : null}
                <div className="mt-4 flex items-center gap-2 text-sm font-medium text-blue-600 dark:text-blue-300">
                  {paid ? (
                    <>
                      <Check className="h-4 w-4" /> Pembayaran diterima
                    </>
                  ) : (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Menunggu pembayaran…
                    </>
                  )}
                </div>
                <Button
                  variant="outline"
                  onClick={() => setQr(null)}
                  className="mt-4 w-full rounded-lg bg-white dark:bg-transparent"
                >
                  Batalkan
                </Button>
              </div>
            ) : (
              <>
                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
                    Lanjutkan pembayaran
                  </div>
                  <p className="text-sm leading-6 text-slate-500 dark:text-slate-400">
                    Kalau paket dan tagihannya sudah sesuai, lanjutkan untuk menampilkan QRIS pembayaran.
                  </p>
                </div>

                <Button
                  onClick={checkout}
                  disabled={checkingMidtrans || !canManage}
                  className="mt-5 h-12 w-full rounded-lg bg-slate-950 text-white hover:bg-slate-800 dark:bg-white dark:text-slate-950"
                >
                  {checkingMidtrans ? "Menyiapkan QRIS..." : "Lanjut ke pembayaran"}
                  <ArrowRight className="ml-2 h-4 w-4" />
                </Button>

                {!canManage ? (
                  <p className="mt-3 text-xs leading-5 text-amber-700 dark:text-amber-300">
                    Hanya owner workspace yang bisa menyelesaikan pembayaran langganan.
                  </p>
                ) : null}

                <div className="mt-3 flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                  <ShieldCheck className="h-4 w-4" />
                  Pembayaran QRIS diproses lewat gateway pembayaran aktif.
                </div>
              </>
            )}

            <div className="mt-4 grid gap-2">
              <Button asChild variant="outline" className="w-full rounded-lg bg-white dark:bg-transparent">
                <Link href={`/pricing/${selectedPlan}`} target="_blank">
                  Baca detail paket lagi
                </Link>
              </Button>
              <Button asChild variant="ghost" className="w-full rounded-lg text-slate-600 hover:bg-slate-50 hover:text-slate-950 dark:text-slate-300 dark:hover:bg-white/[0.04] dark:hover:text-white">
                <Link href={`/admin/settings/billing/subscribe?interval=${isAnnual ? "annual" : "monthly"}`}>
                  Ganti pilihan paket
                </Link>
              </Button>
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}

function SummaryCell({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-slate-400">
        {label}
      </div>
      <div className="mt-1 text-sm font-semibold text-slate-950 dark:text-white">
        {value}
      </div>
    </div>
  );
}
