"use client";

// Lampiran foto bukti bayar (opsional) saat admin mencatat pembayaran non-tunai
// - paritas tombol "Lampirkan bukti (opsional)" sheet catat DP mobile. Upload ke
// POST /bookings/:id/upload-proof (field "image") → URL disimpan sbg proof_url.

import { useRef, useState } from "react";
import { Camera, Loader2, X } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { cn } from "@/lib/utils";
import { prepareImageForUpload } from "@/lib/image-upload-prep";

export function ProofAttach({
  bookingId,
  value,
  onChange,
}: {
  bookingId: string;
  value: string;
  onChange: (url: string) => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);

  const pick = async (file?: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast.error("Pilih file gambar");
      return;
    }
    setUploading(true);
    try {
      // Kompres dulu (paritas panel bayar customer) - foto HP sering > 5MB.
      let prepared = await prepareImageForUpload(file, "default").catch(() => null);
      if (!prepared) prepared = await prepareImageForUpload(file, "thumbnail").catch(() => file);
      if (prepared.size > 5 * 1024 * 1024) {
        toast.error("Bukti bayar masih terlalu besar (maks 5MB)");
        return;
      }
      const form = new FormData();
      form.append("image", prepared);
      const res = await api.post(`/bookings/${bookingId}/upload-proof`, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      const url = String(res.data?.url || "");
      if (!url) throw new Error("Respons upload tidak valid");
      onChange(url);
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } }; message?: string };
      toast.error("Gagal mengunggah bukti", { description: err.response?.data?.error || err.message });
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => void pick(e.target.files?.[0])}
      />
      {value ? (
        <div className="flex items-center gap-3 rounded-2xl border border-slate-200 p-2 dark:border-white/10">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={value} alt="Bukti bayar" className="h-14 w-14 rounded-xl object-cover" />
          <p className="min-w-0 flex-1 text-sm font-semibold text-slate-700 dark:text-slate-200">Bukti terlampir</p>
          <button
            type="button"
            onClick={() => onChange("")}
            aria-label="Hapus bukti"
            className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-400 hover:bg-slate-100 hover:text-rose-600 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : (
        <button
          type="button"
          disabled={uploading}
          onClick={() => inputRef.current?.click()}
          className={cn(
            "flex h-11 w-full items-center justify-center gap-2 rounded-2xl border border-slate-200 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-white/10 dark:text-slate-200 dark:hover:bg-white/5",
            uploading && "opacity-60",
          )}
        >
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {uploading ? "Mengunggah…" : "Lampirkan bukti (opsional)"}
        </button>
      )}
    </div>
  );
}
