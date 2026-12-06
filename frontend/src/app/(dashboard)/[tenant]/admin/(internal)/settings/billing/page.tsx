"use client";

// Layar Billing - mirror SubscriptionScreen mobile: papan paket (BillingPlanBoard)
// + baris menuju Riwayat pembayaran (layar terpisah). Riwayat & detail pembayaran
// kini halaman sendiri (settings/billing/history), bukan kartu inline.
import { useEffect, useState } from "react";
import Link from "next/link";
import { ChevronRight, History } from "lucide-react";
import { toast } from "sonner";
import { Card } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import api from "@/lib/api";
import {
  applyPlanPricing,
  BILLING_PLANS,
  parsePlanPricing,
  type BillingPlanDefinition,
} from "@/lib/pricing";
import { isOwner } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  BillingPlanBoard,
  type BillingPlanBoardSubscription,
} from "@/components/dashboard/billing-plan-board";

type SubscriptionInfo = BillingPlanBoardSubscription;

export default function SettingsBillingPage() {
  const { user } = useAdminSession();
  const canManage = isOwner(user);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [plans, setPlans] = useState<BillingPlanDefinition[]>([...BILLING_PLANS]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    const load = async () => {
      setLoading(true);
      try {
        const [subRes, plansRes] = await Promise.all([
          api.get("/billing/subscription"),
          api.get("/billing/plans").catch(() => null),
        ]);
        if (!mounted) return;
        setSub(subRes.data || null);
        if (plansRes?.data) setPlans(applyPlanPricing(parsePlanPricing(plansRes.data)));
      } catch {
        toast.error("Gagal memuat billing.");
      } finally {
        if (mounted) setLoading(false);
      }
    };
    void load();
    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <div className="space-y-5">
        <Skeleton className="h-[640px] rounded-2xl bg-slate-100 dark:bg-white/5" />
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-20">
      <BillingPlanBoard sub={sub} canManage={canManage} plans={plans} />

      {/* Riwayat pembayaran - layar terpisah (mirror link mobile) */}
      <Card className="overflow-hidden rounded-2xl border border-slate-200 bg-white p-0 shadow-sm dark:border-white/10 dark:bg-[#0f1117]">
        <Link
          href="/admin/settings/billing/history"
          className="flex items-center gap-3 p-4 transition hover:bg-slate-50 dark:hover:bg-white/[0.03]"
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300">
            <History className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <div className="text-sm font-bold text-slate-900 dark:text-white">Riwayat pembayaran</div>
            <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Lihat status pembayaran dan verifikasi
            </div>
          </div>
          <ChevronRight className="h-5 w-5 shrink-0 text-slate-300 dark:text-slate-600" />
        </Link>
      </Card>
    </div>
  );
}
