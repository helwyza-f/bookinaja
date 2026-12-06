"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, KeyRound, ShieldAlert } from "lucide-react";
import {
  getPlatformMasterKey,
  setPlatformMasterKey,
  disablePlatformMasterKey,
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

// Master key (kunci total): dipakai pemilik platform untuk login sebagai tenant
// mana pun tanpa tahu password mereka - cukup login biasa pakai email tenant +
// master key sebagai password. Disimpan ter-hash di server; nilainya tidak
// pernah ditampilkan balik. Rotate = isi key baru lalu Simpan.
export function MasterKeyCard() {
  const { data, isLoading, mutate } = useSWR(
    "platform-master-key",
    getPlatformMasterKey,
  );
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [disabling, setDisabling] = useState(false);

  const enabled = !!data?.enabled;

  async function onSave() {
    if (key.trim().length < 10) {
      toast.error("Master key minimal 10 karakter");
      return;
    }
    setSaving(true);
    try {
      await setPlatformMasterKey(key.trim());
      setKey("");
      await mutate();
      toast.success("Master key diperbarui");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menyimpan master key";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  async function onDisable() {
    if (!confirm("Nonaktifkan master key? Login bypass akan mati total.")) return;
    setDisabling(true);
    try {
      await disablePlatformMasterKey();
      await mutate();
      toast.success("Master key dinonaktifkan");
    } catch {
      toast.error("Gagal menonaktifkan master key");
    } finally {
      setDisabling(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <KeyRound className="h-4 w-4" />
          Master Key (Kunci Total)
        </CardTitle>
        <CardDescription>
          Untuk masuk sebagai tenant mana pun: login biasa pakai email tenant,
          isi master key ini sebagai password. Tersimpan ter-hash &amp; tak pernah
          ditampilkan balik. Jika bocor, cukup isi key baru di sini untuk rotate.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex items-center gap-2 text-sm">
          <span className="text-muted-foreground">Status:</span>
          {isLoading ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : enabled ? (
            <span className="font-medium text-emerald-600">Aktif</span>
          ) : (
            <span className="font-medium text-muted-foreground">
              Tidak aktif
            </span>
          )}
        </div>

        <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-800">
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" />
          <span>
            Kunci ini melewati password tenant. Jaga kerahasiaannya dan rotate
            bila ragu sudah bocor. Setiap pemakaian tercatat di log server.
          </span>
        </div>

        <div className="flex flex-col gap-2">
          <Label htmlFor="master-key">
            {enabled ? "Master key baru (rotate)" : "Master key baru"}
          </Label>
          <Input
            id="master-key"
            type="password"
            autoComplete="new-password"
            placeholder="Minimal 10 karakter"
            value={key}
            onChange={(e) => setKey(e.target.value)}
            disabled={isLoading}
          />
        </div>

        <div className="flex justify-between">
          {enabled ? (
            <Button
              variant="outline"
              onClick={onDisable}
              disabled={disabling || saving}
            >
              {disabling ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : null}
              Nonaktifkan
            </Button>
          ) : (
            <span />
          )}
          <Button onClick={onSave} disabled={saving || isLoading}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            {enabled ? "Rotate" : "Simpan"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
