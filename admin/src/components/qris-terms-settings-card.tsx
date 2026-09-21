"use client";

import { useEffect, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import {
  getQRISTerms,
  publishQRISTerms,
  type QRISTermsVersion,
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
import { formatDateTime } from "@/lib/format";

// Template default T&C QRIS Bookinaja (pilot). Bisa diedit sebelum diterbitkan.
const DEFAULT_TERMS = `Syarat & Ketentuan Penggunaan QRIS Bookinaja (Pilot)

1. Metode QRIS Bookinaja adalah metode pembayaran statis milik dan dikelola oleh Bookinaja. Gambar QR dan identitas merchant disediakan oleh Bookinaja, bukan oleh tenant.

2. Setiap pembayaran customer melalui QRIS Bookinaja diverifikasi secara manual oleh tim Bookinaja. Jam operasional verifikasi 08.00–22.00 WIB setiap hari dengan target penyelesaian 15 menit pada jam operasional.

3. Saldo tenant dihitung dari nominal pembayaran yang telah diverifikasi, dikurangi MDR provider sebesar 0,70%. Selama masa pilot, platform fee Bookinaja adalah Rp0 dan biaya settlement provider ditanggung Bookinaja.

4. Saldo bersifat payable: tenant mengajukan penarikan (withdrawal) atas permintaan sendiri, bukan payout otomatis per transaksi. Penarikan diproses ke rekening payout yang terdaftar, maksimal H+1 hari kerja setelah penarikan valid.

5. Rekening payout wajib dilengkapi sebelum metode diaktifkan. Data rekening pada setiap penarikan disimpan sebagai snapshot dan dipakai untuk pembayaran.

6. Tenant wajib memastikan kesesuaian nominal dan menjaga bukti transaksi. Kode referensi dan bukti pembayaran diperlukan untuk pencocokan karena QR bersifat statis.

7. Bookinaja dapat menonaktifkan metode atau menahan pencairan bila terdapat indikasi penyalahgunaan, selisih, atau pelanggaran ketentuan.

8. Dengan mengaktifkan QRIS Bookinaja, tenant menyatakan telah membaca, memahami, dan menyetujui seluruh ketentuan di atas.`;

export function QrisTermsSettingsCard() {
  const { data, isLoading, mutate } = useSWR("qris-terms", getQRISTerms);
  const active = (data || []).find((t) => t.is_active);

  const [version, setVersion] = useState("");
  const [title, setTitle] = useState("Syarat & Ketentuan QRIS Bookinaja");
  const [contentUrl, setContentUrl] = useState("");
  const [text, setText] = useState(DEFAULT_TERMS);
  const [effectiveAt, setEffectiveAt] = useState("");
  const [saving, setSaving] = useState(false);
  const [prefilled, setPrefilled] = useState(false);

  // Prefill dari versi aktif sekali, agar admin mengedit lanjutan, bukan mulai
  // dari kosong. Versi dikosongkan supaya wajib diisi baru.
  useEffect(() => {
    if (prefilled || !active) return;
    setTitle(active.title || title);
    setContentUrl(active.content_url || "");
    if (active.content_text) setText(active.content_text);
    setPrefilled(true);
  }, [active, prefilled, title]);

  async function publish() {
    if (!version.trim()) {
      toast.error("Isi versi (mis. 1.0)");
      return;
    }
    if (!text.trim()) {
      toast.error("Isi Terms & Conditions tidak boleh kosong");
      return;
    }
    setSaving(true);
    try {
      await publishQRISTerms({
        version: version.trim(),
        title: title.trim(),
        content_url: contentUrl.trim(),
        content_text: text.trim(),
        effective_at: effectiveAt ? new Date(effectiveAt).toISOString() : null,
      });
      toast.success(`T&C versi ${version.trim()} diterbitkan & diaktifkan`);
      setVersion("");
      setEffectiveAt("");
      mutate();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menerbitkan T&C";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Terms &amp; Conditions QRIS Bookinaja</CardTitle>
        <CardDescription>
          Teks T&amp;C yang harus disetujui tenant sebelum mengaktifkan QRIS
          Bookinaja. Menerbitkan versi baru otomatis menonaktifkan versi lama;
          tenant perlu menyetujui ulang versi terbaru.
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="rounded-lg border bg-muted/20 px-3 py-2 text-sm">
          {isLoading ? (
            <span className="text-muted-foreground">Memuat…</span>
          ) : active ? (
            <span>
              Aktif:{" "}
              <span className="font-medium text-foreground">
                v{active.version} — {active.title}
              </span>{" "}
              <span className="text-muted-foreground">
                (berlaku {formatDateTime(active.effective_at)})
              </span>
            </span>
          ) : (
            <span className="text-amber-600">
              Belum ada T&amp;C aktif. Terbitkan versi pertama agar tenant bisa
              mengaktifkan QRIS Bookinaja.
            </span>
          )}
        </div>

        <div className="grid gap-3 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="terms-version">Versi</Label>
            <Input
              id="terms-version"
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              placeholder="1.0"
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="terms-title">Judul</Label>
            <Input
              id="terms-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="terms-effective">Berlaku sejak (opsional)</Label>
            <Input
              id="terms-effective"
              type="date"
              value={effectiveAt}
              onChange={(e) => setEffectiveAt(e.target.value)}
              disabled={saving}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="terms-url">Dokumen pendukung / URL (opsional)</Label>
            <Input
              id="terms-url"
              value={contentUrl}
              onChange={(e) => setContentUrl(e.target.value)}
              placeholder="https://... (opsional)"
              disabled={saving}
            />
          </div>
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="terms-text">Isi Terms &amp; Conditions</Label>
          <textarea
            id="terms-text"
            value={text}
            onChange={(e) => setText(e.target.value)}
            disabled={saving}
            rows={16}
            className="min-h-[280px] w-full resize-y rounded-md border bg-background px-3 py-2 text-sm leading-6 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <p className="text-xs text-muted-foreground">
            Teks ini ditampilkan penuh ke tenant. Edit sesuai kebutuhan sebelum
            menerbitkan.
          </p>
        </div>

        <div className="flex items-center justify-between gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => setText(DEFAULT_TERMS)}
            disabled={saving}
          >
            Muat template default
          </Button>
          <Button type="button" onClick={publish} disabled={saving}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Terbitkan &amp; aktifkan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
