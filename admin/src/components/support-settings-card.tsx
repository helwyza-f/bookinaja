"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2, MessageCircle } from "lucide-react";
import {
  getPlatformSupportSetting,
  updatePlatformSupportSetting,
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

// Nomor WhatsApp support (chat admin Bookinaja) yg dipakai tombol "Bantuan" di
// app customer & admin. Diubah runtime (app baca via GET /public/app-config),
// tanpa rebuild app.
export function SupportSettingsCard() {
  const { data, isLoading, mutate } = useSWR(
    "platform-support-setting",
    getPlatformSupportSetting,
  );
  const [wa, setWa] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (data) setWa(data.support_whatsapp || "");
  }, [data]);

  async function onSave() {
    setSaving(true);
    try {
      const res = await updatePlatformSupportSetting(wa);
      setWa(res.support_whatsapp || "");
      await mutate();
      toast.success("Nomor WhatsApp support disimpan");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menyimpan nomor support";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  const sanitized = wa.replace(/\D/g, "");

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <MessageCircle className="h-4 w-4" />
          WhatsApp Support
        </CardTitle>
        <CardDescription>
          Nomor yang dibuka tombol &quot;Bantuan&quot; di aplikasi (customer &amp;
          admin). Format internasional tanpa +, mis. 6282164630383. Kosongkan
          untuk menyembunyikan tombol bantuan.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-2">
          <Label htmlFor="support-wa">Nomor WhatsApp</Label>
          <Input
            id="support-wa"
            inputMode="numeric"
            placeholder="6282164630383"
            value={wa}
            onChange={(e) => setWa(e.target.value)}
            disabled={isLoading}
          />
          {sanitized && sanitized !== wa ? (
            <p className="text-xs text-muted-foreground">
              Akan disimpan sebagai: {sanitized}
            </p>
          ) : null}
        </div>
        <div className="flex justify-end">
          <Button onClick={onSave} disabled={saving || isLoading}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Simpan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
