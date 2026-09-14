"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Save, Loader2 } from "lucide-react";
import {
  getPlatformPlanFeatures,
  updatePlatformPlanFeatures,
} from "@/lib/platform-admin";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";

const PLAN_ORDER = ["trial", "starter", "pro", "scale"];

export default function PlansPage() {
  const { data, isLoading, mutate } = useSWR(
    "plan-features",
    getPlatformPlanFeatures,
  );
  const [draft, setDraft] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data?.plans) return;
    const next: Record<string, string> = {};
    for (const [plan, features] of Object.entries(data.plans)) {
      next[plan] = (features || []).join("\n");
    }
    setDraft(next);
  }, [data]);

  const plans = Array.from(
    new Set([...PLAN_ORDER, ...Object.keys(data?.plans ?? {})]),
  );

  async function save() {
    setSaving(true);
    try {
      const payload: Record<string, string[]> = {};
      for (const [plan, text] of Object.entries(draft)) {
        payload[plan] = text
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean);
      }
      await updatePlatformPlanFeatures(payload);
      toast.success("Matriks paket disimpan");
      mutate();
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <p className="text-sm text-muted-foreground">
          Satu fitur per baris. Perubahan aktif setelah disimpan.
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

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {plans.map((plan) => (
          <Card key={plan}>
            <CardHeader>
              <CardTitle className="capitalize">{plan}</CardTitle>
              <CardDescription>
                {(draft[plan]?.split("\n").filter(Boolean).length ?? 0)} fitur
              </CardDescription>
            </CardHeader>
            <CardContent>
              <textarea
                className="min-h-64 w-full resize-y rounded-md border border-input bg-transparent p-3 font-mono text-xs shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
                value={draft[plan] ?? ""}
                onChange={(e) =>
                  setDraft((d) => ({ ...d, [plan]: e.target.value }))
                }
                placeholder="feature_key_1&#10;feature_key_2"
                spellCheck={false}
              />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
