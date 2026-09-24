"use client";

import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Save, Loader2 } from "lucide-react";
import {
  getPlatformPlanFeatures,
  updatePlatformPlanFeatures,
} from "@/lib/platform-admin";
import {
  buildMatrixFromUnlock,
  deriveUnlockTiers,
  FEATURE_CATALOG,
  TIER_LABEL,
  TIER_ORDER,
  type UnlockTier,
} from "@/lib/plan-catalog";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const UNLOCK_OPTIONS: { value: UnlockTier; label: string }[] = [
  { value: "off", label: "Nonaktif" },
  { value: "free", label: "Free ke atas" },
  { value: "starter", label: "Starter ke atas" },
  { value: "pro", label: "Pro ke atas" },
  { value: "scale", label: "Scale saja" },
];

export default function PlansPage() {
  const { data, isLoading, mutate } = useSWR(
    "plan-features",
    getPlatformPlanFeatures,
  );
  const [unlock, setUnlock] = useState<Record<string, UnlockTier>>({});
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!data?.plans) return;
    setUnlock(deriveUnlockTiers(data.plans));
  }, [data]);

  // Ringkasan jumlah fitur per plan (diturunkan dari pilihan unlock).
  const counts = useMemo(() => {
    const matrix = buildMatrixFromUnlock(unlock);
    return {
      free: matrix.free.length,
      starter: matrix.starter.length,
      pro: matrix.pro.length,
      scale: matrix.scale.length,
      trial: matrix.trial.length,
    };
  }, [unlock]);

  async function save() {
    setSaving(true);
    try {
      await updatePlatformPlanFeatures(buildMatrixFromUnlock(unlock));
      toast.success("Matriks paket disimpan");
      mutate();
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-sm text-muted-foreground">
            Pilih mulai tier mana tiap fitur aktif. Tangga otomatis: fitur di
            tier bawah ikut aktif di tier atasnya.{" "}
            <span className="font-medium text-foreground">Trial = Pro.</span>
          </p>
        </div>
        <Button onClick={save} disabled={saving || isLoading}>
          {saving ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <Save className="h-4 w-4" />
          )}
          Simpan
        </Button>
      </div>

      {/* Ringkasan jumlah fitur per plan */}
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
        {(["free", "starter", "pro", "scale"] as const).map((tier) => (
          <div
            key={tier}
            className="rounded-lg border bg-card px-3 py-2 text-center"
          >
            <div className="text-lg font-semibold">{counts[tier]}</div>
            <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
              {TIER_LABEL[tier]}
            </div>
          </div>
        ))}
        <div className="rounded-lg border bg-card px-3 py-2 text-center">
          <div className="text-lg font-semibold">{counts.trial}</div>
          <div className="text-[11px] uppercase tracking-wide text-muted-foreground">
            Trial (=Pro)
          </div>
        </div>
      </div>

      {/* Editor per kategori */}
      <div className="flex flex-col gap-6">
        {FEATURE_CATALOG.map((group) => (
          <div key={group.category} className="flex flex-col gap-2">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
              {group.category}
            </h3>
            <div className="divide-y rounded-lg border bg-card">
              {group.features.map((feat) => (
                <div
                  key={feat.key}
                  className="flex items-center gap-4 px-4 py-3"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-sm font-medium">{feat.label}</div>
                    <div className="text-xs text-muted-foreground">
                      {feat.description}
                    </div>
                    <code className="text-[10px] text-muted-foreground/60">
                      {feat.key}
                    </code>
                  </div>
                  <Select
                    value={unlock[feat.key] ?? "off"}
                    onValueChange={(v) =>
                      setUnlock((u) => ({ ...u, [feat.key]: v as UnlockTier }))
                    }
                  >
                    <SelectTrigger className="w-40 shrink-0">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {UNLOCK_OPTIONS.map((opt) => (
                        <SelectItem key={opt.value} value={opt.value}>
                          {opt.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        Perubahan aktif setelah disimpan. Tier: {TIER_ORDER.map((t) => TIER_LABEL[t]).join(" → ")}.
      </p>
    </div>
  );
}
