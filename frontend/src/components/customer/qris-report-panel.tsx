"use client";

// "Sudah bayar tapi belum terkonfirmasi?" utk pesanan menu - pelanggan LAPOR ke
// kasir (bukan klaim): pesanan belum dianggap lunas; kasir dapat notifikasi,
// mengecek bukti/mutasi, lalu mencatat klaim. Bukti opsional.

import { useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { rupiah } from "@/components/customer/customer-kit";

export function QrisReportPanel({
  endpoint,
  uploadEndpoint,
  payAmount,
  onReported,
  onClose,
}: {
  endpoint: string;
  uploadEndpoint?: string;
  payAmount: number;
  onReported: () => void;
  onClose: () => void;
}) {
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
    if (!uploadEndpoint) return;
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran bukti maksimal 5MB");
      return;
    }
    const fd = new FormData();
    fd.append("image", file);
    setUploading(true);
    try {
      const res = await api.post(uploadEndpoint, fd, { headers: { "Content-Type": "multipart/form-data" } });
      setProofUrl(res.data?.url || "");
    } catch {
      toast.error("Gagal mengunggah bukti");
    } finally {
      setUploading(false);
    }
  };

  const submit = async () => {
    setBusy(true);
    try {
      await api.post(endpoint, { proof_url: proofUrl });
      onReported();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error("Gagal melapor", { description: msg || "Coba lagi, atau langsung ke kasir." });
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[15px] font-bold text-slate-900 dark:text-white">Sudah bayar, belum terkonfirmasi?</div>
        <div className="text-[12px] leading-5 text-[#8A93A8]">
          Pastikan transaksi {rupiah(payAmount)} di aplikasi pembayaranmu BERHASIL. Kasir akan mengecek lalu
          mengonfirmasi pesananmu.
        </div>
      </div>
      {uploadEndpoint ? (
        <label className="flex cursor-pointer items-center gap-3 rounded-xl border border-dashed border-[#C9D2E3] px-3 py-3 text-[13px] text-slate-600 dark:border-white/15 dark:text-slate-300">
          {uploading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          <span className="flex-1">{proofUrl ? "Bukti terlampir ✓ (ketuk untuk ganti)" : "Lampirkan bukti bayar (opsional)"}</span>
          <input
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void upload(f);
            }}
          />
        </label>
      ) : null}
      <button
        type="button"
        disabled={busy || uploading}
        onClick={submit}
        className="flex w-full items-center justify-center gap-2 rounded-xl bg-[#2F6BFF] py-3 text-[14px] font-bold text-white disabled:opacity-60"
      >
        {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        Lapor ke kasir
      </button>
      <button type="button" onClick={onClose} className="mx-auto block text-[12px] text-[#8A93A8] underline">
        Kembali ke QRIS
      </button>
    </div>
  );
}
