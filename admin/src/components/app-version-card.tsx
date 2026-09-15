"use client";

import useSWR from "swr";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Save, Loader2, Smartphone, Apple } from "lucide-react";
import {
  getAppVersion,
  updateAppVersion,
  type AppVersionConfig,
  type AppPlatformVersion,
} from "@/lib/platform-admin";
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

const EMPTY: AppVersionConfig = {
  android: { latest_build: 0, min_build: 0, store_url: "" },
  ios: { latest_build: 0, min_build: 0, store_url: "" },
  message: "",
};

export function AppVersionCard() {
  const { data, isLoading, mutate } = useSWR("app-version", getAppVersion);
  const [draft, setDraft] = useState<AppVersionConfig>(EMPTY);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setDraft(data);
  }, [data]);

  function setPlat(
    plat: "android" | "ios",
    key: keyof AppPlatformVersion,
    value: string,
  ) {
    setDraft((d) => ({
      ...d,
      [plat]: {
        ...d[plat],
        [key]:
          key === "store_url" ? value : Math.max(0, Math.round(Number(value) || 0)),
      },
    }));
  }

  async function save() {
    if (draft.android.min_build > draft.android.latest_build && draft.android.latest_build > 0) {
      toast.error("Android: build minimum > build terbaru");
      return;
    }
    setSaving(true);
    try {
      await updateAppVersion(draft);
      toast.success("Kontrol update disimpan");
      mutate();
    } catch {
      toast.error("Gagal menyimpan");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Kontrol Update Aplikasi</CardTitle>
        <CardDescription>
          App membandingkan <b>build number</b>-nya: di bawah <b>minimum</b> →
          update <b>wajib</b> (blokir); di bawah <b>terbaru</b> → update{" "}
          <b>tersedia</b> (bisa ditutup).
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <PlatformFields
          icon={Smartphone}
          label="Android"
          value={draft.android}
          onChange={(k, v) => setPlat("android", k, v)}
        />
        <PlatformFields
          icon={Apple}
          label="iOS"
          value={draft.ios}
          onChange={(k, v) => setPlat("ios", k, v)}
        />
        <div className="space-y-1.5">
          <Label>Pesan update (opsional)</Label>
          <Input
            value={draft.message}
            onChange={(e) => setDraft((d) => ({ ...d, message: e.target.value }))}
            placeholder="Versi baru tersedia dengan perbaikan & fitur."
          />
        </div>
        <div className="flex justify-end">
          <Button onClick={save} disabled={saving || isLoading}>
            {saving ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <Save className="h-4 w-4" />
            )}
            Simpan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}

function PlatformFields({
  icon: Icon,
  label,
  value,
  onChange,
}: {
  icon: React.ElementType;
  label: string;
  value: AppPlatformVersion;
  onChange: (key: keyof AppPlatformVersion, value: string) => void;
}) {
  return (
    <div className="rounded-lg border p-4">
      <div className="mb-3 flex items-center gap-2 font-medium">
        <Icon className="h-4 w-4" /> {label}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label>Build terbaru</Label>
          <Input
            type="number"
            min={0}
            value={value.latest_build}
            onChange={(e) => onChange("latest_build", e.target.value)}
          />
        </div>
        <div className="space-y-1.5">
          <Label>Build minimum (wajib)</Label>
          <Input
            type="number"
            min={0}
            value={value.min_build}
            onChange={(e) => onChange("min_build", e.target.value)}
          />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>URL toko</Label>
          <Input
            value={value.store_url}
            onChange={(e) => onChange("store_url", e.target.value)}
            placeholder="https://play.google.com/store/apps/details?id=…"
          />
        </div>
      </div>
    </div>
  );
}
