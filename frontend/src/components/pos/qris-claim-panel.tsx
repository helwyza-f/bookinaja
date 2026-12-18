"use client";

// "Pelanggan sudah bayar, tapi belum terdeteksi" - klaim QRIS Bookinaja Pay
// (HP server QRIS offline dll). Kasir lampirkan foto bukti → pesanan dianggap
// terbayar; saldo Bookinaja Pay bertambah setelah tim Bookinaja mencocokkan
// mutasi. Paritas mobile `showQrisClaimSheet`.

import { useState } from "react";
import { Camera, Loader2 } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { rupiah } from "@/components/customer/customer-kit";

export function QrisClaimPanel({
  orderId,
  claimEndpoint,
  uploadEndpoint = "/admin/upload",
  customer = false,
  payAmount,
  billAmount,
  onClaimed,
  onClose,
}: {
  orderId?: string;
  /** Override endpoint klaim (booking / pelanggan). Default pesanan kasir. */
  claimEndpoint?: string;
  uploadEndpoint?: string;
  /** Teks utk pelanggan (bukan kasir). */
  customer?: boolean;
  payAmount: number;
  /** Tagihan pesanan (hak tenant). Beda dgn payAmount = selisih kode unik. */
  billAmount?: number;
  onClaimed: () => void;
  onClose: () => void;
}) {
  const [proofUrl, setProofUrl] = useState("");
  const [note, setNote] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);

  const upload = async (file: File) => {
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
    if (!proofUrl) return;
    setBusy(true);
    try {
      await api.post(claimEndpoint || `/sales-orders/${orderId}/qris-claim`, { proof_url: proofUrl, note: note.trim() });
      toast.success("Tercatat sudah dibayar", {
        description: customer ? "Pembayaranmu sedang dicocokkan." : "Saldo menyusul setelah dicocokkan tim Bookinaja.",
      });
      onClaimed();
    } catch (e: unknown) {
      const msg = (e as { response?: { data?: { error?: string } } })?.response?.data?.error;
      toast.error("Gagal mencatat", { description: msg || "Coba lagi." });
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <div>
        <div className="text-[15px] font-bold text-slate-900 dark:text-white">Sudah bayar, belum terdeteksi</div>
        <div className="text-[12px] text-[#8A93A8]">
          {customer
            ? `Lampirkan bukti transaksi ${rupiah(payAmount)} yang BERHASIL dari aplikasi pembayaranmu.`
            : billAmount && billAmount !== payAmount
              ? `Tagihan ${rupiah(billAmount)} · pastikan di HP pelanggan transaksi ${rupiah(payAmount)} (termasuk kode unik) BERHASIL.`
              : `Pastikan di HP pelanggan transaksi ${rupiah(payAmount)} BERHASIL.`}
        </div>
      </div>
      <label className="flex h-40 cursor-pointer items-center justify-center overflow-hidden rounded-[0.9rem] border border-dashed border-[#E2E6EE] bg-[#F7F8FB] text-[12px] text-[#8A93A8] dark:border-white/10 dark:bg-white/5">
        {uploading ? (
          <Loader2 className="h-5 w-5 animate-spin" />
        ) : proofUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={proofUrl} alt="Bukti bayar" className="h-full w-full object-cover" />
        ) : (
          <span className="flex flex-col items-center gap-1">
            <Camera className="h-5 w-5" />
            {customer ? "Screenshot bukti pembayaran" : "Foto layar sukses di HP pelanggan"}
          </span>
        )}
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
      <input
        value={note}
        onChange={(e) => setNote(e.target.value)}
        placeholder="Catatan, mis. bayar pakai DANA jam 14.05"
        className="h-10 w-full rounded-[0.8rem] border border-[#E2E6EE] bg-white px-3 text-[13px] outline-none focus:border-[#2F6BFF] dark:border-white/10 dark:bg-transparent"
      />
      <p className="rounded-[0.8rem] bg-[#F7F8FB] p-3 text-[11.5px] leading-snug text-[#475069] dark:bg-white/5 dark:text-slate-300">
        {customer
          ? "Pembayaranmu langsung kami catat dan dicocokkan dengan dana masuk. Bila dana tidak ditemukan, status kembali belum dibayar."
          : "Pesanan langsung dianggap lunas. Saldo Bookinaja Pay bertambah setelah tim Bookinaja mencocokkan dana masuk. Bila dana tidak ditemukan, pesanan kembali belum lunas dan kamu dapat notifikasi."}
      </p>
      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={onClose}
          className="h-11 rounded-[0.9rem] border border-[#E2E6EE] text-[13px] font-bold text-[#475069] dark:border-white/10 dark:text-slate-300"
        >
          Kembali ke QR
        </button>
        <button
          type="button"
          disabled={!proofUrl || busy || uploading}
          onClick={() => void submit()}
          className="flex h-11 items-center justify-center gap-2 rounded-[0.9rem] bg-[#2F6BFF] text-[13px] font-bold text-white disabled:opacity-50"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          Catat sudah dibayar
        </button>
      </div>
    </div>
  );
}
