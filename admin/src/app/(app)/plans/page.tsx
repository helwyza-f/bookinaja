"use client";

import { Fragment, useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Save, Loader2, Check } from "lucide-react";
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

  const counts = useMemo(() => {
    const m = buildMatrixFromUnlock(unlock);
    return {
      free: m.free.length,
      starter: m.starter.length,
      pro: m.pro.length,
      scale: m.scale.length,
      trial: m.trial.length,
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
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-sm text-muted-foreground">
          Klik sel <b>tier awal</b> tiap fitur — kolom di kanannya ikut aktif
          (tangga). Klik sel aktif lagi untuk menonaktifkan.{" "}
          <span className="font-medium text-foreground">Trial = Pro.</span>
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

      <div className="overflow-x-auto rounded-lg border bg-card">
        <table className="w-full min-w-[640px] border-collapse text-sm">
          <thead>
            <tr className="border-b bg-muted/40">
              <th className="px-4 py-2.5 text-left font-medium">Fitur</th>
              {TIER_ORDER.map((t) => (
                <th
                  key={t}
                  className="w-24 px-2 py-2.5 text-center font-medium"
                >
                  <div>{TIER_LABEL[t]}</div>
                  <div className="text-[10px] font-normal text-muted-foreground">
                    {counts[t]} fitur
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {FEATURE_CATALOG.map((group) => (
              <Fragment key={group.category}>
                <tr className="bg-muted/20">
                  <td
                    colSpan={1 + TIER_ORDER.length}
                    className="px-4 py-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground"
                  >
                    {group.category}
                  </td>
                </tr>
                {group.features.map((feat) => {
                  const u = unlock[feat.key] ?? "off";
                  const uIdx = u === "off" ? -1 : TIER_ORDER.indexOf(u);
                  return (
                    <tr key={feat.key} className="border-t">
                      <td className="px-4 py-2 align-middle">
                        <div className="font-medium leading-tight">
                          {feat.label}
                        </div>
                        <div className="text-xs text-muted-foreground">
                          {feat.description}
                        </div>
                        <code className="text-[10px] text-muted-foreground/50">
                          {feat.key}
                        </code>
                      </td>
                      {TIER_ORDER.map((t, tIdx) => {
                        const included = u !== "off" && tIdx >= uIdx;
                        const isEntry = u === t;
                        return (
                          <td key={t} className="px-2 py-2 text-center">
                            <button
                              type="button"
                              title={
                                isEntry
                                  ? "Nonaktifkan"
                                  : `Buka mulai ${TIER_LABEL[t]}`
                              }
                              onClick={() =>
                                setUnlock((s) => ({
                                  ...s,
                                  [feat.key]: isEntry ? "off" : t,
                                }))
                              }
                              className={
                                "mx-auto grid h-7 w-7 place-items-center rounded-full transition-colors " +
                                (isEntry
                                  ? "bg-primary text-primary-foreground"
                                  : included
                                    ? "text-primary hover:bg-muted"
                                    : "text-muted-foreground/25 hover:bg-muted hover:text-primary")
                              }
                            >
                              {included ? (
                                <Check className="h-4 w-4" strokeWidth={3} />
                              ) : (
                                <span className="text-xs">–</span>
                              )}
                            </button>
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </Fragment>
            ))}
          </tbody>
        </table>
      </div>

      <p className="text-xs text-muted-foreground">
        Sel penuh = tier awal fitur. Perubahan aktif setelah disimpan.
        Tangga: {TIER_ORDER.map((t) => TIER_LABEL[t]).join(" → ")}.
      </p>
    </div>
  );
}
