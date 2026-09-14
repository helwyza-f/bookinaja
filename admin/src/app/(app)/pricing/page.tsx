"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Save, Loader2, Plus } from "lucide-react";
import {
  getPlanPricing,
  updatePlanPricing,
  type PlanPricingEntry,
} from "@/lib/platform-admin";
import { formatIDR } from "@/lib/format";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const KNOWN_PLANS = ["starter", "pro", "scale"];

export default function PricingPage() {
  const { data, isLoading, mutate } = useSWR("plan-pricing", getPlanPricing);
  const [draft, setDraft] = useState<Record<string, PlanPricingEntry>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data?.plans) setDraft(data.plans);
  }, [data]);

  const plans = Array.from(
    new Set([...KNOWN_PLANS, ...Object.keys(draft)]),
  ).filter((p) => draft[p] || KNOWN_PLANS.includes(p));

  function setVal(plan: string, key: keyof PlanPricingEntry, val: string) {
    const n = Math.max(0, Math.round(Number(val) || 0));
    setDraft((d) => ({
      ...d,
      [plan]: { ...{ monthly: 0, annual: 0 }, ...d[plan], [key]: n },
    }));
  }

  async function save() {
    setSaving(true);
    try {
      await updatePlanPricing(draft);
      toast.success("Harga langganan disimpan");
      mutate();
    } catch {
      toast.error("Gagal menyimpan harga");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Harga dalam Rupiah penuh. Berlaku untuk checkout langganan baru setelah
          disimpan.
        </p>
        <Button onClick={save} disabled={saving || isLoading}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Simpan
        </Button>
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {plans.map((plan) => {
          const entry = draft[plan] ?? { monthly: 0, annual: 0 };
          return (
            <Card key={plan}>
              <CardHeader>
                <CardTitle className="capitalize">{plan}</CardTitle>
                <CardDescription>
                  {formatIDR(entry.monthly)}/bln · {formatIDR(entry.annual)}/thn
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="space-y-1.5">
                  <Label>Per bulan (Rp)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={entry.monthly}
                    onChange={(e) => setVal(plan, "monthly", e.target.value)}
                  />
                </div>
                <div className="space-y-1.5">
                  <Label>Per tahun (Rp)</Label>
                  <Input
                    type="number"
                    min={0}
                    value={entry.annual}
                    onChange={(e) => setVal(plan, "annual", e.target.value)}
                  />
                  {entry.monthly > 0 && entry.annual > 0 && (
                    <p className="text-xs text-muted-foreground">
                      Hemat{" "}
                      {Math.round(
                        (1 - entry.annual / (entry.monthly * 12)) * 100,
                      )}
                      % vs bulanan
                    </p>
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>

      <p className="text-xs text-muted-foreground">
        <Plus className="mr-1 inline h-3 w-3" />
        Paket di luar daftar akan otomatis muncul di sini jika sudah pernah
        di-set.
      </p>
    </div>
  );
}
