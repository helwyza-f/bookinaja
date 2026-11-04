"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AlertTriangle, ArrowLeft, Loader2, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import api from "@/lib/api";
import { isOwner } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  applyPlanPricing,
  BILLING_PLANS,
  getBillingPlan,
  parsePlanPricing,
  type BillingPlanDefinition,
} from "@/lib/pricing";
import { QrisPayment, type QrisCharge } from "./qris-payment";

// Checkout langganan: begitu dibuka langsung membuat tagihan QRIS dan
// menampilkan QR (paritas mobile) — tanpa halaman ringkasan perantara.
export default function SettingsBillingCheckoutPage() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const plan = (searchParams.get("plan") || "").toLowerCase() === "pro" ? "pro" : "starter";
  const isAnnual = (searchParams.get("interval") || "").toLowerCase() !== "monthly";
  const interval = isAnnual ? "annual" : "monthly";
  const { user } = useAdminSession();
  const canManage = isOwner(user);

  const [plans, setPlans] = useState<BillingPlanDefinition[]>([...BILLING_PLANS]);
  const [charge, setCharge] = useState<
    (QrisCharge & { amount: number; baseAmount: number; credit: number; creditDays: number }) | null
  >(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const started = useRef(false);

  const planDef = getBillingPlan(plan, plans);
  const planLabel = planDef?.name || (plan === "pro" ? "Pro" : "Starter");
  const fallbackAmount = planDef ? (isAnnual ? planDef.annualTotal : planDef.monthly) : 0;
  const backHref = `/admin/settings/billing/subscribe?interval=${interval}`;

  useEffect(() => {
    api
      .get("/billing/plans")
      .then((res) => {
        if (res?.data) setPlans(applyPlanPricing(parsePlanPricing(res.data)));
      })
      .catch(() => {});
  }, []);

  const createCharge = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.post("/billing/checkout", { plan, interval, method: "qris" });
      const d = res.data || {};
      if (d.qr_string) {
        setCharge({
          orderId: d.order_id || "",
          qrString: d.qr_string,
          qrURL: d.qr_url || "",
          expiry: d.expiry_time || "",
          amount: Number(d.amount) || 0,
          baseAmount: Number(d.base_amount) || 0,
          credit: Number(d.proration_credit) || 0,
          creditDays: Number(d.credit_days) || 0,
        });
        return;
      }
      if (d.redirect_url) {
        window.location.assign(d.redirect_url);
        return;
      }
      setError("Gateway belum mengembalikan kode QR. Coba lagi sebentar.");
    } catch (err) {
      const msg = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      setError(typeof msg === "string" && msg ? msg : "Gagal menyiapkan pembayaran.");
    } finally {
      setLoading(false);
    }
  }, [plan, interval]);

  useEffect(() => {
    if (!user || !canManage || started.current) return;
    started.current = true;
    void createCharge();
  }, [user, canManage, createCharge]);

  if (charge) {
    return (
      <QrisPayment
        charge={charge}
        amount={charge.amount || fallbackAmount}
        baseAmount={charge.baseAmount}
        credit={charge.credit}
        creditDays={charge.creditDays}
        planLabel={planLabel}
        periodLabel={isAnnual ? "Tahunan" : "Bulanan"}
        regenerating={loading}
        onRegenerate={createCharge}
        onCancel={() => router.push(backHref)}
        onDone={() => router.push("/admin/settings/billing")}
      />
    );
  }

  const blocked = user && !canManage;

  return (
    <div className="mx-auto w-full max-w-md p-4 pb-20 sm:p-6">
      <Button variant="ghost" onClick={() => router.push(backHref)} className="rounded-lg">
        <ArrowLeft className="mr-1 h-4 w-4" />
        Ganti paket
      </Button>

      <div className="mt-4 flex flex-col items-center rounded-2xl border border-slate-200/80 bg-white px-6 py-12 text-center shadow-sm dark:border-white/10 dark:bg-[#0f1117]">
        {blocked ? (
          <>
            <AlertTriangle className="h-8 w-8 text-amber-500" />
            <h2 className="mt-4 text-lg font-bold text-slate-950 dark:text-white">Perlu owner</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Hanya owner workspace yang bisa membayar langganan.
            </p>
          </>
        ) : error ? (
          <>
            <AlertTriangle className="h-8 w-8 text-amber-500" />
            <h2 className="mt-4 text-lg font-bold text-slate-950 dark:text-white">
              Pembayaran belum bisa disiapkan
            </h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{error}</p>
            <Button onClick={createCharge} disabled={loading} className="mt-6 rounded-lg">
              {loading ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <RefreshCw className="mr-2 h-4 w-4" />}
              Coba lagi
            </Button>
          </>
        ) : (
          <>
            <Loader2 className="h-8 w-8 animate-spin text-blue-600" />
            <h2 className="mt-4 text-lg font-bold text-slate-950 dark:text-white">Menyiapkan QRIS…</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
              Paket {planLabel} · {isAnnual ? "Tahunan" : "Bulanan"}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
