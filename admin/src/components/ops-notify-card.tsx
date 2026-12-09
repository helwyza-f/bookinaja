"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { BellRing, Loader2, Send } from "lucide-react";
import {
  getOpsNotifySettings,
  testOpsNotify,
  updateOpsNotifySettings,
  type OpsNotifyEvent,
  type OpsNotifySettings,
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

const EVENTS: { key: OpsNotifyEvent; label: string; hint: string }[] = [
  { key: "register", label: "Registrasi baru", hint: "Akun owner baru daftar (email / Google)." },
  { key: "tenant", label: "Tenant baru", hint: "Workspace / bisnis baru dibuat." },
  { key: "waba_inbound", label: "Chat WABA masuk", hint: "Pesan masuk ke WhatsApp Business platform." },
  { key: "server_alert", label: "Peringatan server", hint: "RAM, disk, load, atau swap VPS melewati ambang (atur di menu Server)." },
  { key: "referral", label: "Referral berhasil", hint: "Tenant yang diajak membayar langganan pertama (bonus 1 bulan dua arah)." },
];

function errMsg(err: unknown, fallback: string) {
  return (
    (err as { response?: { data?: { error?: string } } })?.response?.data?.error ||
    fallback
  );
}

// Notif operasional ke grup WhatsApp tim lewat Fonnte. Nomor Fonnte harus
// sudah jadi anggota grup; ID grup berformat 1203…@g.us (lihat dashboard Fonnte).
export function OpsNotifyCard() {
  const { data, isLoading, mutate } = useSWR("platform-ops-notify", getOpsNotifySettings);
  const [form, setForm] = useState<OpsNotifySettings | null>(null);
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);

  useEffect(() => {
    if (data) setForm(data);
  }, [data]);

  const f = form;
  const groupValid = !f?.group_id || f.group_id.trim().endsWith("@g.us");

  async function onSave() {
    if (!f) return;
    if (f.enabled && !f.group_id.trim()) {
      toast.error("Isi ID grup dulu sebelum mengaktifkan");
      return;
    }
    setSaving(true);
    try {
      const res = await updateOpsNotifySettings(f);
      setForm(res.settings);
      await mutate(res.settings, false);
      toast.success("Setelan notifikasi grup disimpan");
    } catch (err) {
      toast.error(errMsg(err, "Gagal menyimpan setelan"));
    } finally {
      setSaving(false);
    }
  }

  async function onTest() {
    if (!f?.group_id.trim()) {
      toast.error("Isi ID grup dulu");
      return;
    }
    setTesting(true);
    try {
      await testOpsNotify(f.group_id.trim());
      toast.success("Pesan tes terkirim, cek grup WhatsApp");
    } catch (err) {
      toast.error(errMsg(err, "Gagal kirim tes"));
    } finally {
      setTesting(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <BellRing className="h-4 w-4" />
          Notifikasi Grup WhatsApp Tim
        </CardTitle>
        <CardDescription>
          Kirim kabar ke grup WhatsApp tim (via Fonnte) saat ada registrasi,
          tenant baru, atau chat WABA masuk. Nomor Fonnte harus sudah jadi
          anggota grup.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        {!f ? (
          <p className="text-sm text-muted-foreground">
            {isLoading ? "Memuat…" : "Gagal memuat setelan."}
          </p>
        ) : (
          <>
            <label className="flex items-center gap-3 text-sm font-medium">
              <input
                type="checkbox"
                className="h-4 w-4 accent-primary"
                checked={f.enabled}
                onChange={(e) => setForm({ ...f, enabled: e.target.checked })}
              />
              Aktifkan notifikasi grup
            </label>

            <div className="flex flex-col gap-2">
              <Label htmlFor="ops-group">ID grup WhatsApp</Label>
              <div className="flex gap-2">
                <Input
                  id="ops-group"
                  placeholder="120363xxxxxxxxxxxx@g.us"
                  value={f.group_id}
                  onChange={(e) => setForm({ ...f, group_id: e.target.value })}
                />
                <Button variant="outline" onClick={onTest} disabled={testing}>
                  {testing ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <Send className="mr-2 h-4 w-4" />
                  )}
                  Kirim tes
                </Button>
              </div>
              <p className={`text-xs ${groupValid ? "text-muted-foreground" : "text-destructive"}`}>
                {groupValid
                  ? "Ambil ID grup dari dashboard Fonnte (menu Group), formatnya diakhiri @g.us."
                  : "ID grup biasanya diakhiri @g.us, pastikan bukan nomor biasa."}
              </p>
            </div>

            <div className="flex flex-col gap-3">
              <Label>Event yang dikirim</Label>
              {EVENTS.map((ev) => (
                <label key={ev.key} className="flex items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    className="mt-0.5 h-4 w-4 accent-primary"
                    checked={!!f.events?.[ev.key]}
                    onChange={(e) =>
                      setForm({ ...f, events: { ...f.events, [ev.key]: e.target.checked } })
                    }
                  />
                  <span>
                    <span className="font-medium">{ev.label}</span>
                    <span className="block text-xs text-muted-foreground">{ev.hint}</span>
                  </span>
                </label>
              ))}
            </div>

            <div className="flex flex-col gap-2">
              <Label htmlFor="ops-cooldown">Jeda notif chat WABA per kontak (menit)</Label>
              <Input
                id="ops-cooldown"
                type="number"
                min={0}
                max={1440}
                className="w-32"
                value={f.waba_cooldown_minutes}
                onChange={(e) =>
                  setForm({ ...f, waba_cooldown_minutes: Number(e.target.value) || 0 })
                }
              />
              <p className="text-xs text-muted-foreground">
                Kontak yang sama baru dikabari lagi setelah jeda ini, supaya grup tak banjir. 0 = setiap pesan.
              </p>
            </div>

            <div className="flex justify-end">
              <Button onClick={onSave} disabled={saving}>
                {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Simpan
              </Button>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
