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
  android: { latest_version: "", min_version: "", latest_build: 0, min_build: 0, store_url: "" },
  ios: { latest_version: "", min_version: "", latest_build: 0, min_build: 0, store_url: "" },
  message: "",
};

function cmpVersion(a: string, b: string): number {
  const pa = a.split(".").map((s) => parseInt(s, 10) || 0);
  const pb = b.split(".").map((s) => parseInt(s, 10) || 0);
  const n = Math.max(pa.length, pb.length);
  for (let i = 0; i < n; i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

const VERSION_RE = /^\d+(\.\d+){0,3}$/;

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
          key === "latest_build" || key === "min_build"
            ? Math.max(0, Math.round(Number(value) || 0))
            : value,
      },
    }));
  }

  function validate(): string | null {
    for (const p of ["android", "ios"] as const) {
      const v = draft[p];
      const name = p === "android" ? "Android" : "iOS";
      for (const [k, val] of [
        ["versi terbaru", v.latest_version],
        ["versi minimum", v.min_version],
      ] as const) {
        if (val && !VERSION_RE.test(val.trim()))
          return `${name}: ${k} "${val}" bukan format versi (mis. 1.0.2)`;
      }
      if (v.latest_version && v.min_version && cmpVersion(v.min_version, v.latest_version) > 0)
        return `${name}: versi minimum > versi terbaru`;
      if (v.latest_build > 0 && v.min_build > v.latest_build)
        return `${name}: build minimum > build terbaru`;
    }
    return null;
  }

  async function save() {
    const err = validate();
    if (err) return toast.error(err);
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
          App membandingkan <b>versi</b> dulu, lalu <b>build number</b> bila versi
          sama. Isi <b>build</b> saja (versi dibiarkan) untuk memaksa update
          walau versi tetap <code>1.0.1</code> — cocok untuk Android sekarang.
          Di bawah <b>minimum</b> → wajib (blokir); di bawah <b>terbaru</b> →
          tersedia. Kosong/0 = diabaikan.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <PlatformFields icon={Smartphone} label="Android" value={draft.android}
          onChange={(k, v) => setPlat("android", k, v)} />
        <PlatformFields icon={Apple} label="iOS" value={draft.ios}
          onChange={(k, v) => setPlat("ios", k, v)} />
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
            {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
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
          <Label>Versi terbaru</Label>
          <Input inputMode="decimal" value={value.latest_version}
            onChange={(e) => onChange("latest_version", e.target.value)} placeholder="1.0.1" />
        </div>
        <div className="space-y-1.5">
          <Label>Versi minimum (wajib)</Label>
          <Input inputMode="decimal" value={value.min_version}
            onChange={(e) => onChange("min_version", e.target.value)} placeholder="kosong = abaikan" />
        </div>
        <div className="space-y-1.5">
          <Label>Build terbaru</Label>
          <Input type="number" min={0} value={value.latest_build}
            onChange={(e) => onChange("latest_build", e.target.value)} placeholder="0 = abaikan" />
        </div>
        <div className="space-y-1.5">
          <Label>Build minimum (wajib)</Label>
          <Input type="number" min={0} value={value.min_build}
            onChange={(e) => onChange("min_build", e.target.value)} placeholder="0 = abaikan" />
        </div>
        <div className="space-y-1.5 sm:col-span-2">
          <Label>URL toko</Label>
          <Input value={value.store_url} onChange={(e) => onChange("store_url", e.target.value)}
            placeholder={label === "iOS"
              ? "https://apps.apple.com/app/id…"
              : "https://play.google.com/store/apps/details?id=…"} />
        </div>
      </div>
    </div>
  );
}
