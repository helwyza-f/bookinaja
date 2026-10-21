"use client";

import { useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Building2, CheckCircle2, ImageIcon, Loader2, Megaphone, Send, Upload, UserRound, Users, X } from "lucide-react";
import { broadcastNotification, getPlatformTenantCustomers, getPlatformTenants, uploadPlatformImage, type BroadcastTarget } from "@/lib/platform-admin";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";

const TARGETS: Array<{ value: BroadcastTarget; label: string; hint: string; icon: typeof Users }> = [
  { value: "all_staff", label: "Semua staff", hint: "Seluruh tenant aktif", icon: Users },
  { value: "tenant_staff", label: "Staff tenant", hint: "Satu tenant tertentu", icon: Building2 },
  { value: "tenant_customers", label: "Customer tenant", hint: "Semua customer satu tenant", icon: Users },
  { value: "customer", label: "Satu customer", hint: "Pilih berdasarkan nama", icon: UserRound },
];

type Destination =
  | "none"
  | "tenant"
  | "staff_home"
  | "staff_bookings"
  | "staff_operations"
  | "staff_reports"
  | "customer_discover"
  | "customer_activity"
  | "customer_favorites"
  | "custom";

export default function BroadcastPage() {
  const { data: tenants, isLoading: loadingTenants } = useSWR("platform-tenants", getPlatformTenants);
  const [target, setTarget] = useState<BroadcastTarget>("all_staff");
  const [tenantId, setTenantId] = useState("");
  const [customerId, setCustomerId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [destination, setDestination] = useState<Destination>("none");
  const [customUrl, setCustomUrl] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const tenantList = Array.isArray(tenants) ? tenants : [];
  const selectedTenant = tenantList.find((item) => item.id === tenantId);
  const needsTenant = target !== "all_staff";
  const needsCustomer = target === "customer";
  const { data: tenantCustomers, isLoading: loadingCustomers } = useSWR(
    needsCustomer && tenantId ? ["broadcast-customers", tenantId] : null,
    () => getPlatformTenantCustomers(tenantId),
  );
  const customerList = Array.isArray(tenantCustomers) ? tenantCustomers : [];
  const selectedCustomer = customerList.find((item) => item.id === customerId);

  const link = useMemo(() => {
    if (destination === "tenant" && selectedTenant) return `bookinaja://tenant/${selectedTenant.slug}`;
    if (destination === "staff_home") return "bookinaja://home";
    if (destination === "staff_bookings") return "bookinaja://staff/bookings";
    if (destination === "staff_operations") return "bookinaja://staff/operations";
    if (destination === "staff_reports") return "bookinaja://staff/reports";
    if (destination === "customer_discover") return "bookinaja://customer/discover";
    if (destination === "customer_activity") return "bookinaja://customer/activity";
    if (destination === "customer_favorites") return "bookinaja://customer/favorites";
    if (destination === "custom") return customUrl.trim();
    return "";
  }, [customUrl, destination, selectedTenant]);

  const audienceLabel = target === "all_staff"
    ? "staff seluruh tenant aktif"
    : target === "tenant_staff"
      ? `staff ${selectedTenant?.name || "tenant terpilih"}`
      : target === "tenant_customers"
        ? `seluruh customer ${selectedTenant?.name || "tenant terpilih"}`
        : selectedCustomer?.name || "customer terpilih";
  const staffAudience = target === "all_staff" || target === "tenant_staff";

  function chooseTarget(value: BroadcastTarget) {
    setTarget(value);
    setTenantId("");
    setCustomerId("");
    setDestination("none");
  }

  async function handleImage(file?: File) {
    if (!file) return;
    if (!file.type.startsWith("image/")) return toast.error("Pilih file gambar JPG, PNG, WEBP, atau GIF");
    if (file.size > 5 * 1024 * 1024) return toast.error("Ukuran gambar maksimal 5 MB");
    setUploading(true);
    try {
      const url = await uploadPlatformImage(file);
      if (!url) throw new Error("URL upload kosong");
      setImageUrl(url);
      toast.success("Gambar berhasil diunggah");
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Gagal mengunggah gambar");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function validate() {
    if (!title.trim()) return "Judul wajib diisi";
    if (!body.trim()) return "Isi pesan wajib diisi";
    if (needsTenant && !tenantId) return "Pilih tenant terlebih dahulu";
    if (needsCustomer && !customerId) return "Pilih customer terlebih dahulu";
    if (destination === "tenant" && !selectedTenant) return "Pilih tenant untuk membuat link tujuan";
    if (destination === "custom") {
      try {
        const parsed = new URL(customUrl);
        if (!["http:", "https:"].includes(parsed.protocol)) throw new Error();
      } catch {
        return "Link website harus berupa URL http/https yang valid";
      }
    }
    if (uploading) return "Tunggu upload gambar selesai";
    return "";
  }

  function requestConfirmation() {
    const error = validate();
    if (error) return toast.error(error);
    setConfirming(true);
  }

  async function send() {
    setSending(true);
    try {
      const res = await broadcastNotification({
        target,
        title: title.trim(),
        body: body.trim(),
        tenant_id: needsTenant ? tenantId : undefined,
        customer_id: needsCustomer ? customerId : undefined,
        link: link || undefined,
        image_url: imageUrl || undefined,
      });
      toast.success(`Notifikasi masuk antrean untuk ${res.data?.queued ?? 0} penerima`);
      setTitle(""); setBody(""); setImageUrl(""); setDestination("none"); setCustomUrl(""); setConfirming(false);
    } catch (err: unknown) {
      const message = (err as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error(message || "Gagal mengirim broadcast");
    } finally {
      setSending(false);
    }
  }

  return (
    <div className="grid max-w-6xl gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2"><Megaphone className="h-5 w-5" /> Kirim notifikasi</CardTitle>
          <CardDescription>Pilih penerima dan tujuan. Sistem membuat link serta mengunggah gambar secara otomatis.</CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <section className="space-y-2">
            <Label>1. Siapa yang menerima?</Label>
            <div className="grid gap-2 sm:grid-cols-2">
              {TARGETS.map((item) => (
                <button key={item.value} type="button" onClick={() => chooseTarget(item.value)} className={cn("flex items-center gap-3 rounded-lg border p-3 text-left transition hover:border-primary/50", target === item.value && "border-primary bg-primary/5 ring-1 ring-primary")}>
                  <item.icon className="h-5 w-5 text-primary"/><span><span className="block text-sm font-medium">{item.label}</span><span className="text-xs text-muted-foreground">{item.hint}</span></span>{target === item.value && <CheckCircle2 className="ml-auto h-4 w-4 text-primary"/>}
                </button>
              ))}
            </div>
          </section>

          {needsTenant && <section className="space-y-2">
            <Label>Tenant</Label>
            <Select value={tenantId} onValueChange={(value) => { setTenantId(value); setCustomerId(""); }} disabled={loadingTenants}>
              <SelectTrigger><SelectValue placeholder={loadingTenants ? "Memuat tenant…" : "Pilih tenant berdasarkan nama"}/></SelectTrigger>
              <SelectContent>{tenantList.map((item) => <SelectItem key={item.id} value={item.id}>{item.name} · {item.slug}</SelectItem>)}</SelectContent>
            </Select>
          </section>}

          {needsCustomer && tenantId && <section className="space-y-2">
            <Label>Customer</Label>
            <Select value={customerId} onValueChange={setCustomerId} disabled={loadingCustomers}>
              <SelectTrigger><SelectValue placeholder={loadingCustomers ? "Memuat customer…" : "Pilih nama customer"}/></SelectTrigger>
              <SelectContent>{customerList.map((item) => <SelectItem key={item.id} value={item.id}>{item.name || "Tanpa nama"}{item.phone ? ` · ${item.phone}` : ""}</SelectItem>)}</SelectContent>
            </Select>
            {!loadingCustomers && customerList.length === 0 && <p className="text-xs text-amber-600">Tenant ini belum memiliki customer.</p>}
          </section>}

          <section className="space-y-4 border-t pt-5">
            <div className="space-y-2"><div className="flex justify-between"><Label htmlFor="broadcast-title">2. Judul</Label><span className="text-xs text-muted-foreground">{title.length}/120</span></div><Input id="broadcast-title" placeholder="Contoh: Promo spesial akhir pekan" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120}/></div>
            <div className="space-y-2"><div className="flex justify-between"><Label htmlFor="broadcast-body">Isi pesan</Label><span className="text-xs text-muted-foreground">{body.length}/500</span></div><textarea id="broadcast-body" className="min-h-32 w-full resize-y rounded-md border border-input bg-transparent p-3 text-sm shadow-xs outline-none focus-visible:ring-2 focus-visible:ring-ring" placeholder="Sampaikan informasi utama dan tindakan yang perlu dilakukan penerima…" value={body} onChange={(event) => setBody(event.target.value)} maxLength={500}/></div>
          </section>

          <section className="space-y-2 border-t pt-5">
            <Label>3. Saat notifikasi dibuka</Label>
            <Select value={destination} onValueChange={(value) => setDestination(value as Destination)}>
              <SelectTrigger><SelectValue/></SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Tampilkan detail notifikasi</SelectItem>
                {staffAudience ? <>
                  <SelectItem value="staff_home">Buka dashboard</SelectItem>
                  <SelectItem value="staff_bookings">Buka daftar booking</SelectItem>
                  <SelectItem value="staff_operations">Buka operasional / POS</SelectItem>
                  <SelectItem value="staff_reports">Buka laporan</SelectItem>
                </> : <>
                  {selectedTenant && <SelectItem value="tenant">Buka profil {selectedTenant.name}</SelectItem>}
                  <SelectItem value="customer_discover">Buka halaman Jelajah</SelectItem>
                  <SelectItem value="customer_activity">Buka Aktivitas Saya</SelectItem>
                  <SelectItem value="customer_favorites">Buka Favorit Saya</SelectItem>
                </>}
                <SelectItem value="custom">Buka website lain…</SelectItem>
              </SelectContent>
            </Select>
            {destination === "custom" && <Input type="url" placeholder="https://contoh.com/halaman" value={customUrl} onChange={(event) => setCustomUrl(event.target.value)}/>}
            <p className="text-xs text-muted-foreground">Link aplikasi dibuat otomatis dari pilihan di atas.</p>
          </section>

          <section className="space-y-2 border-t pt-5">
            <Label>4. Gambar <span className="font-normal text-muted-foreground">(opsional)</span></Label>
            {imageUrl ? <div className="relative overflow-hidden rounded-xl border"><div className="h-48 bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(imageUrl).slice(1, -1)})` }}/><Button type="button" size="icon" variant="secondary" className="absolute right-2 top-2" onClick={() => setImageUrl("")}><X className="h-4 w-4"/><span className="sr-only">Hapus gambar</span></Button></div> : <button type="button" className="flex w-full flex-col items-center justify-center rounded-xl border border-dashed p-8 text-center transition hover:border-primary/50 hover:bg-muted/30" onClick={() => fileRef.current?.click()} disabled={uploading}>{uploading ? <Loader2 className="mb-2 h-7 w-7 animate-spin text-primary"/> : <Upload className="mb-2 h-7 w-7 text-muted-foreground"/>}<span className="text-sm font-medium">{uploading ? "Mengunggah gambar…" : "Pilih gambar dari perangkat"}</span><span className="mt-1 text-xs text-muted-foreground">JPG, PNG, WEBP, atau GIF · maksimal 5 MB</span></button>}
            <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp,image/gif" className="hidden" onChange={(event) => handleImage(event.target.files?.[0])}/>
          </section>

          <div className="flex justify-end border-t pt-5"><Button onClick={requestConfirmation} disabled={sending || uploading}><Send className="h-4 w-4"/> Tinjau & kirim</Button></div>
        </CardContent>
      </Card>

      <Card className="h-fit xl:sticky xl:top-5">
        <CardHeader><CardTitle className="text-base">Preview notifikasi</CardTitle><CardDescription>Perkiraan tampilan yang diterima pengguna.</CardDescription></CardHeader>
        <CardContent><div className="overflow-hidden rounded-2xl border bg-background shadow-sm">{imageUrl ? <div className="h-36 bg-cover bg-center" style={{ backgroundImage: `url(${JSON.stringify(imageUrl).slice(1, -1)})` }}/> : <div className="flex h-28 items-center justify-center bg-muted/50"><ImageIcon className="h-8 w-8 text-muted-foreground/50"/></div>}<div className="space-y-2 p-4"><div className="flex items-center gap-2"><div className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground"><Megaphone className="h-4 w-4"/></div><div><p className="text-xs font-medium">Bookinaja</p><p className="text-[11px] text-muted-foreground">baru saja</p></div></div><p className="font-semibold">{title || "Judul notifikasi"}</p><p className="whitespace-pre-wrap text-sm text-muted-foreground">{body || "Isi pesan akan tampil di sini."}</p>{link && <p className="text-xs font-medium text-primary">Ketuk untuk membuka tujuan →</p>}</div></div><div className="mt-4 rounded-lg bg-muted/50 p-3 text-xs text-muted-foreground"><span className="font-medium text-foreground">Penerima:</span> {audienceLabel}</div></CardContent>
      </Card>

      <AlertDialog open={confirming} onOpenChange={(open) => !sending && setConfirming(open)}>
        <AlertDialogContent>
          <AlertDialogHeader><AlertDialogTitle>Kirim notifikasi sekarang?</AlertDialogTitle><AlertDialogDescription>Notifikasi akan dikirim ke <strong className="text-foreground">{audienceLabel}</strong>. Pengiriman broadcast tidak dapat dibatalkan setelah masuk antrean.</AlertDialogDescription></AlertDialogHeader>
          <div className="rounded-lg border bg-muted/30 p-3"><p className="font-medium">{title}</p><p className="mt-1 line-clamp-3 text-sm text-muted-foreground">{body}</p></div>
          <AlertDialogFooter><AlertDialogCancel disabled={sending}>Periksa lagi</AlertDialogCancel><AlertDialogAction onClick={(event) => { event.preventDefault(); void send(); }} disabled={sending}>{sending ? <Loader2 className="h-4 w-4 animate-spin"/> : <Send className="h-4 w-4"/>}{sending ? "Mengirim…" : "Ya, kirim"}</AlertDialogAction></AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
