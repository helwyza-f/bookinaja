"use client";

import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { toast } from "sonner";
import { ImageIcon, Loader2, Upload } from "lucide-react";
import {
  getQRISPlatformSetting,
  updateQRISPlatformSetting,
  uploadPlatformImage,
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

// Konfigurasi QRIS Bookinaja platform-managed: satu gambar QR + nama merchant
// dipakai lintas tenant, menggantikan kebutuhan env BOOKINAJA_QRIS_IMAGE_URL.
export function QrisBookinajaSettingsCard() {
  const { data, isLoading, mutate } = useSWR(
    "qris-platform-setting",
    getQRISPlatformSetting,
  );
  const [imageUrl, setImageUrl] = useState("");
  const [merchantName, setMerchantName] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (data) {
      setImageUrl(data.image_url || "");
      setMerchantName(data.merchant_name || "");
    }
  }, [data]);

  async function onPickFile(file: File) {
    if (!file.type.startsWith("image/")) {
      toast.error("File harus berupa gambar");
      return;
    }
    setUploading(true);
    try {
      const url = await uploadPlatformImage(file);
      if (!url) throw new Error("URL tidak diterima");
      setImageUrl(url);
      toast.success("Gambar QRIS terunggah");
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal mengunggah gambar";
      toast.error(msg);
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function save() {
    setSaving(true);
    try {
      const saved = await updateQRISPlatformSetting({
        image_url: imageUrl.trim(),
        merchant_name: merchantName.trim(),
      });
      setImageUrl(saved?.image_url || "");
      setMerchantName(saved?.merchant_name || "");
      toast.success("QRIS Bookinaja disimpan");
      mutate();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { error?: string } } })?.response?.data
          ?.error || "Gagal menyimpan";
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>QRIS Bookinaja</CardTitle>
        <CardDescription>
          Gambar QRIS statis milik platform yang ditampilkan ke customer lintas
          tenant untuk metode <span className="font-medium">QRIS Bookinaja</span>.
          Diverifikasi manual oleh tim Bookinaja. Kosongkan untuk menonaktifkan
          (customer akan melihat &quot;QRIS belum tersedia&quot;).
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start">
          <div className="flex h-40 w-40 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-muted/30">
            {imageUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={imageUrl}
                alt="QRIS Bookinaja"
                className="h-full w-full object-contain"
              />
            ) : (
              <ImageIcon className="h-8 w-8 text-muted-foreground" />
            )}
          </div>
          <div className="flex flex-1 flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qris-merchant">Nama merchant</Label>
              <Input
                id="qris-merchant"
                value={merchantName}
                onChange={(e) => setMerchantName(e.target.value)}
                placeholder="Bookinaja"
                disabled={isLoading || saving}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="qris-url">URL gambar QRIS</Label>
              <Input
                id="qris-url"
                value={imageUrl}
                onChange={(e) => setImageUrl(e.target.value)}
                placeholder="https://... atau unggah di bawah"
                disabled={isLoading || saving}
              />
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void onPickFile(f);
                }}
              />
              <Button
                type="button"
                variant="outline"
                disabled={uploading || saving}
                onClick={() => fileRef.current?.click()}
              >
                {uploading ? (
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                ) : (
                  <Upload className="mr-2 h-4 w-4" />
                )}
                Unggah gambar
              </Button>
            </div>
          </div>
        </div>
        <div className="flex justify-end">
          <Button type="button" onClick={save} disabled={saving || uploading}>
            {saving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
            Simpan
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
