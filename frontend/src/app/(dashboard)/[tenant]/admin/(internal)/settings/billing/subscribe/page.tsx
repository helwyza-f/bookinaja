"use client";

import { useEffect, useState } from "react";
import api from "@/lib/api";
import { Skeleton } from "@/components/ui/skeleton";
import { isOwner } from "@/lib/admin-access";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import {
  applyPlanPricing,
  BILLING_PLANS,
  parsePlanPricing,
  type BillingPlanDefinition,
} from "@/lib/pricing";
import {
  BillingPlanBoard,
  type BillingPlanBoardSubscription,
} from "@/components/dashboard/billing-plan-board";

type SubscriptionInfo = BillingPlanBoardSubscription;

export default function SettingsBillingSubscribePage() {
  const { user } = useAdminSession();
  const canManage = isOwner(user);
  const [sub, setSub] = useState<SubscriptionInfo | null>(null);
  const [plans, setPlans] = useState<BillingPlanDefinition[]>([...BILLING_PLANS]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;
    Promise.all([
      api.get("/billing/subscription").catch(() => null),
      api.get("/billing/plans").catch(() => null),
    ])
      .then(([subRes, plansRes]) => {
        if (!mounted) return;
        setSub(subRes?.data || null);
        if (plansRes?.data) setPlans(applyPlanPricing(parsePlanPricing(plansRes.data)));
      })
      .finally(() => {
        if (mounted) setLoading(false);
      });

    return () => {
      mounted = false;
    };
  }, []);

  if (loading) {
    return (
      <Skeleton className="h-[760px] rounded-[1.75rem] bg-slate-100 dark:bg-white/5" />
    );
  }

  return (
    <div className="pb-20">
      <BillingPlanBoard
        sub={sub}
        showHeader
        backHref="/admin/settings/billing"
        canManage={canManage}
        plans={plans}
      />
    </div>
  );
}
