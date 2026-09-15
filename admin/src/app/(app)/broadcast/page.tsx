"use client";

import { useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Send, Loader2, Megaphone } from "lucide-react";
import {
  broadcastNotification,
  getPlatformTenants,
  type BroadcastTarget,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";

const TARGETS: { value: BroadcastTarget; label: string; hint: string }[] = [
  { value: "all_staff", label: "Semua tenant (staff)", hint: "Kirim ke inbox staff seluruh tenant aktif" },
  { value: "tenant_staff", label: "Staff 1 tenant", hint: "Kirim ke staff satu tenant" },
  { value: "tenant_customers", label: "Pelanggan 1 tenant", hint: "Kirim ke seluruh pelanggan satu tenant" },
  { value: "customer", label: "1 pelanggan", hint: "Kirim ke satu pelanggan (ID)" },
];

export default function BroadcastPage() {
  const { data: tenants } = useSWR("platform-tenants", getPlatformTenants);
  const [target, setTarget] = useState<BroadcastTarget>("all_staff");
  const [tenantId, setTenantId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [link, setLink] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [sending, setSending] = useState(false);

  const needTenant = target === "tenant_staff" || target === "tenant_customers";
  const needCustomer = target === "customer";
  const tenantList = Array.isArray(tenants) ? tenants : [];

  async function send() {
    if (!title.trim()) {
      toast.error("Judul wajib diisi");
      return;
    }
    if (needTenant && !tenantId) {
      toast.error("Pilih tenant dulu");
      return;
    }
    if (needCustomer && !customerId.trim()) {
      toast.error("Isi customer ID dulu");
      return;
    }
    setSending(true);
    try {
      const res = await broadcastNotification({
        target,
        title: title.trim(),
        body: body.trim(),
        tenant_id: needTenant ? tenantId : undefined,
        customer_id: needCustomer ? customerId.trim() : undefined,
        link: link.trim() || undefined,
        image_url: imageUrl.trim() || undefined,
      });
      const n = res.data?.queued ?? 0;
      toast.success(`Terkirim / antre untuk ${n} penerima`);
      setTitle("");
      setBody("");
      setLink("");
      setImageUrl("");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal mengirim broadcast";
      toast.error(msg);
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="max-w-2xl">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Megaphone className="h-5 w-5" /> Kirim Notifikasi
          </CardTitle>
          <CardDescription>
            Notifikasi masuk ke inbox in-app penerima + push (jika ada token).
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-1.5">
            <Label>Target</Label>
            <Select
              value={target}
              onValueChange={(v) => setTarget(v as BroadcastTarget)}
            >
              <SelectTrigger>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {TARGETS.map((t) => (
                  <SelectItem key={t.value} value={t.value}>
                    {t.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">
              {TARGETS.find((t) => t.value === target)?.hint}
            </p>
          </div>

          {needTenant && (
            <div className="space-y-1.5">
              <Label>Tenant</Label>
              <Select value={tenantId} onValueChange={setTenantId}>
                <SelectTrigger>
                  <SelectValue placeholder="Pilih tenant" />
                </SelectTrigger>
                <SelectContent>
                  {tenantList.map((t) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name} ({t.slug})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {needCustomer && (
            <div className="space-y-1.5">
              <Label>Customer ID</Label>
              <Input
                placeholder="UUID customer"
                value={customerId}
                onChange={(e) => setCustomerId(e.target.value)}
              />
            </div>
          )}

          <div className="space-y-1.5">
            <Label>Judul</Label>
            <Input
              placeholder="mis. Pemeliharaan sistem malam ini"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={120}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Isi pesan</Label>
            <textarea
              className="min-h-28 w-full resize-y rounded-md border border-input bg-transparent p-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring"
              placeholder="Tulis isi notifikasi…"
              value={body}
              onChange={(e) => setBody(e.target.value)}
            />
          </div>

          <div className="space-y-1.5">
            <Label>Link tujuan (opsional)</Label>
            <Input
              placeholder="bookinaja://tenant/slug  •  https://bookinaja.com/…  •  https://web-lain.com"
              value={link}
              onChange={(e) => setLink(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Deep-link internal (mis. <code>bookinaja://order/&lt;id&gt;</code>,{" "}
              <code>bookinaja://tenant/&lt;slug&gt;</code>) membuka layar terkait;
              URL web membuka browser. Kosongkan = buka detail notifikasi saja.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Gambar (URL, opsional)</Label>
            <Input
              placeholder="https://cdn.bookinaja.com/…"
              value={imageUrl}
              onChange={(e) => setImageUrl(e.target.value)}
            />
          </div>

          <div className="flex justify-end">
            <Button onClick={send} disabled={sending}>
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Kirim
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
