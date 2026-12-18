"use client";

// QRIS dinamis "Bookinaja Pay" (akun platform, QiosPay): QR nominal pas +
// kode unik verifikasi, lunas OTOMATIS via webhook - tanpa unggah bukti. Komponen ini cukup
// polling detail order/booking sampai pembayaran tercatat, lalu onPaid().

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { QRCodeCanvas } from "qrcode.react";
import { cn } from "@/lib/utils";
import { Check, CheckCircle2, Clock, Download, Loader2, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { rupiah } from "./customer-kit";
import { QrisClaimPanel } from "@/components/pos/qris-claim-panel";
import { QrisReportPanel } from "@/components/customer/qris-report-panel";

export type DynamicQris = {
  qr_string: string;
  qr_url?: string;
  expiry_time?: string;
  order_id?: string;
  /** Nominal yang dibayar pelanggan (tagihan + kode verifikasi). */
  pay_amount?: number;
  unique_code?: number;
};

type DetailLike = { balance_due?: number; payment_status?: string; paid_amount?: number };

// Lunas bila sisa tagihan turun / dibayar bertambah / status jadi lunas.
function settledSince(base: DetailLike | null, now: DetailLike, fullPayment = false): boolean {
  // Pesanan: lunas hanya bila sisa tagihan 0 - QR lama yg dibayar sebagian
  // (sebelum tambah item) tak boleh dianggap lunas.
  if (fullPayment) {
    const st = String(now.payment_status || "").toLowerCase();
    return typeof now.balance_due === "number" && now.balance_due <= 0 && ["paid", "settled", "lunas"].includes(st);
  }
  const st = String(now.payment_status || "").toLowerCase();
  if (["paid", "settled", "lunas"].includes(st) && String(base?.payment_status || "").toLowerCase() !== st) return true;
  if (base == null) return false;
  if (typeof base.paid_amount === "number" && typeof now.paid_amount === "number" && now.paid_amount > base.paid_amount) return true;
  if (typeof base.balance_due === "number" && typeof now.balance_due === "number" && now.balance_due < base.balance_due) return true;
  return false;
}

function parseExpiry(raw?: string): number | null {
  if (!raw) return null;
  // Midtrans: "2026-11-05 10:30:00" (WIB) - tanpa zona.
  const iso = raw.includes("T") ? raw : raw.replace(" ", "T") + "+07:00";
  const t = Date.parse(iso);
  return Number.isFinite(t) ? t : null;
}

export function DynamicQrisView({
  qris,
  amount,
  detailEndpoint,
  onPaid,
  onRegenerate,
  onCancel,
  kasirMode = false,
  fullPayment = false,
  claimOrderId,
  claim,
  report,
}: {
  /** Pesanan menu: pelanggan LAPOR ke kasir (bukan klaim) bila belum terdeteksi. */
  report?: { endpoint: string; uploadEndpoint?: string };
  /** Klaim di luar kasir (booking / pelanggan). */
  claim?: { endpoint: string; uploadEndpoint?: string; customer?: boolean };
  /** Kasir: tampilkan "sudah bayar tapi belum terdeteksi" utk pesanan ini. */
  claimOrderId?: string;
  qris: DynamicQris;
  amount: number;
  /** Pesanan (bukan DP booking): lunas hanya bila sisa tagihan 0. */
  fullPayment?: boolean;
  /** Endpoint detail order/booking untuk polling status. */
  detailEndpoint: string;
  onPaid: () => void;
  /** Buat QR baru saat kedaluwarsa. */
  onRegenerate: () => Promise<void>;
  onCancel: () => void;
  /** Mode kasir: QR & nominal besar, tanpa langkah pelanggan/Simpan QR, tombol Batal. */
  kasirMode?: boolean;
}) {
  const canvasWrap = useRef<HTMLDivElement>(null);
  const baseline = useRef<DetailLike | null>(null);
  const doneRef = useRef(false);
  const [claiming, setClaiming] = useState(false);
  const [reporting, setReporting] = useState(false);
  const [reported, setReported] = useState(false);
  const mountedAt = useRef(Date.now());
  const checkNowRef = useRef<(() => Promise<void>) | null>(null);
  const [checking, setChecking] = useState(false);
  const onPaidRef = useRef(onPaid);
  const [now, setNow] = useState(() => Date.now());
  const [paid, setPaid] = useState(false);
  const [regenerating, setRegenerating] = useState(false);

  useEffect(() => {
    onPaidRef.current = onPaid;
  }, [onPaid]);

  const expiresAt = parseExpiry(qris.expiry_time);
  const remaining = expiresAt ? Math.max(0, expiresAt - now) : null;
  const expired = remaining === 0;

  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);

  // Polling status (tiap 4 dtk) - berhenti saat lunas / kedaluwarsa.
  useEffect(() => {
    if (!detailEndpoint || expired) return;
    let alive = true;
    const tick = async () => {
      try {
        const res = await api.get(detailEndpoint);
        if (!alive || doneRef.current) return;
        const d = (res.data || {}) as DetailLike;
        if (baseline.current == null) {
          baseline.current = d;
          return;
        }
        if (settledSince(baseline.current, d, fullPayment)) {
          doneRef.current = true;
          // Overlay "Lunas" di atas QR (ukuran kartu tetap) lalu lanjut ke
          // layar sukses pemanggil - tanpa toast tambahan.
          setPaid(true);
          setTimeout(() => onPaidRef.current(), 1400);
        }
      } catch {
        /* jaringan putus sesaat - coba lagi di tick berikutnya */
      }
    };
    checkNowRef.current = tick;
    void tick();
    const t = setInterval(() => void tick(), 4000);
    return () => {
      alive = false;
      checkNowRef.current = null;
      clearInterval(t);
    };
  }, [detailEndpoint, expired, qris.order_id, fullPayment]);

  const save = () => {
    const canvas = canvasWrap.current?.querySelector("canvas");
    if (!canvas) return;
    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `qris-${qris.order_id || "pembayaran"}.png`;
    a.click();
  };

  const regen = async () => {
    setRegenerating(true);
    try {
      baseline.current = null;
      await onRegenerate();
    } finally {
      setRegenerating(false);
    }
  };

  // Nominal di QR = tagihan + kode verifikasi (QiosPay). Tagihan tetap tercatat
  // sesuai pesanan; kode kecil ini hanya untuk mencocokkan pembayaran.
  const payAmount = qris.pay_amount && qris.pay_amount > 0 ? qris.pay_amount : amount;
  const code = qris.unique_code && qris.unique_code > 0 ? qris.unique_code : 0;

  const mm = remaining != null ? Math.floor(remaining / 60000) : 0;
  const ss = remaining != null ? Math.floor((remaining % 60000) / 1000) : 0;

  if (reporting && report) {
    return (
      <QrisReportPanel
        endpoint={report.endpoint}
        uploadEndpoint={report.uploadEndpoint}
        payAmount={payAmount}
        onClose={() => setReporting(false)}
        onReported={() => {
          setReported(true);
          setReporting(false);
        }}
      />
    );
  }

  if (claiming && (claimOrderId || claim)) {
    return (
      <QrisClaimPanel
        orderId={claimOrderId}
        claimEndpoint={claim?.endpoint}
        uploadEndpoint={claim?.uploadEndpoint}
        customer={claim?.customer}
        payAmount={payAmount}
        billAmount={amount}
        onClose={() => setClaiming(false)}
        onClaimed={() => {
          doneRef.current = true;
          onPaidRef.current();
        }}
      />
    );
  }

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-[1rem] border border-[#E2E6EE] dark:border-white/10">
        <div
          className={cn(
            "flex items-center justify-between bg-gradient-to-r px-4 py-2.5 text-white transition-colors duration-500",
            paid ? "from-emerald-700 to-emerald-500" : "from-[#1b2b5a] to-[#2F6BFF]",
          )}
        >
          <span className="rounded-md bg-white px-2 py-1">
            <Image src="/payment/qris_standard_logo.webp" alt="QRIS" width={64} height={24} className="h-4 w-auto" />
          </span>
          <span className="text-right leading-tight">
            <span className={kasirMode ? "block text-[22px] font-black" : "block text-[14px] font-extrabold"}>{rupiah(payAmount)}</span>
            {code > 0 ? <span className="block text-[10.5px] font-semibold text-white/80">termasuk kode verifikasi {rupiah(code)}</span> : null}
          </span>
        </div>
        <div className="relative flex justify-center bg-white p-4" ref={canvasWrap}>
          <QRCodeCanvas
            value={qris.qr_string}
            size={kasirMode ? 280 : 232}
            level="M"
            includeMargin
            className={cn("transition duration-500", paid && "scale-95 opacity-10 blur-[2px]")}
          />
          {paid ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-center">
              <span className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-500 shadow-lg shadow-emerald-500/30 animate-in zoom-in-50 fade-in duration-300">
                <Check className="h-11 w-11 text-white animate-in zoom-in-0 fade-in delay-150 duration-300 fill-mode-both" strokeWidth={3} />
              </span>
              <span className="mt-1 text-[18px] font-black text-emerald-600 animate-in fade-in slide-in-from-bottom-1 delay-200 duration-300 fill-mode-both">
                Lunas
              </span>
              <span className="text-[13px] font-semibold text-[#475069] animate-in fade-in delay-300 duration-300 fill-mode-both">
                {rupiah(payAmount)} diterima
              </span>
            </div>
          ) : expired ? (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-white/90">
              <span className="text-[13px] font-bold text-[#0D1526]">QR kedaluwarsa</span>
              <button
                type="button"
                onClick={() => void regen()}
                disabled={regenerating}
                className="flex h-10 items-center gap-2 rounded-[0.8rem] bg-[#2F6BFF] px-4 text-[13px] font-bold text-white disabled:opacity-60"
              >
                {regenerating ? <Loader2 className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
                Buat QR baru
              </button>
            </div>
          ) : null}
        </div>
        <div className="flex items-center justify-between border-t border-[#E2E6EE] px-4 py-2.5 text-[12px] dark:border-white/10">
          {paid ? (
            <span className="flex items-center gap-1.5 font-bold text-emerald-600">
              <CheckCircle2 className="h-3.5 w-3.5" />
              Pembayaran diterima · tercatat otomatis
            </span>
          ) : expired ? (
            <span className="flex items-center gap-1.5 font-semibold text-[#8A93A8]">
              <Clock className="h-3.5 w-3.5" />
              QR tidak berlaku lagi
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-[#475069] dark:text-slate-300">
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[#2F6BFF]" />
              Menunggu pembayaran…
            </span>
          )}
          {remaining != null && !expired && !paid ? (
            <span className="flex items-center gap-1 font-bold tabular-nums text-[#0D1526] dark:text-white">
              <Clock className="h-3.5 w-3.5" />
              {String(mm).padStart(2, "0")}:{String(ss).padStart(2, "0")}
            </span>
          ) : null}
        </div>
      </div>

      {paid ? null : (
      <>
      {!expired ? (
        <button
          type="button"
          disabled={checking}
          onClick={async () => {
            if (!checkNowRef.current) return;
            setChecking(true);
            await checkNowRef.current();
            setChecking(false);
            if (!doneRef.current) toast.info("Belum ada pembayaran masuk", { description: "Coba lagi beberapa detik lagi." });
          }}
          className="mx-auto flex items-center gap-1.5 text-[12.5px] font-bold text-[#2F6BFF] disabled:opacity-60"
        >
          {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          Cek pembayaran
        </button>
      ) : null}

      {kasirMode && claimOrderId ? (
        <button
          type="button"
          onClick={() => setClaiming(true)}
          className="mx-auto block text-[12px] text-[#8A93A8] underline"
        >
          Pelanggan sudah bayar, tapi belum terdeteksi?
        </button>
      ) : null}

      {kasirMode ? (
        <button
          type="button"
          onClick={onCancel}
          className="flex h-11 w-full items-center justify-center rounded-[0.9rem] border border-[#E2E6EE] text-[13px] font-bold text-[#475069] transition hover:border-slate-300 dark:border-white/10 dark:text-slate-300"
        >
          Batal · pilih metode lain
        </button>
      ) : (
      <>
      {report && reported ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2.5 text-[12px] leading-5 text-amber-800 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-200">
          Laporan terkirim. Kasir sedang mengecek pembayaranmu - halaman ini otomatis berubah setelah dikonfirmasi.
          Bila perlu, tunjukkan bukti bayar ke kasir.
        </div>
      ) : report && now - mountedAt.current >= 60_000 ? (
        <button
          type="button"
          onClick={() => setReporting(true)}
          className="mx-auto block text-[12px] text-[#8A93A8] underline"
        >
          Sudah bayar, tapi belum terkonfirmasi?
        </button>
      ) : null}
      {claim ? (
        <button
          type="button"
          onClick={() => setClaiming(true)}
          className="mx-auto block text-[12px] text-[#8A93A8] underline"
        >
          Sudah bayar, tapi status belum berubah?
        </button>
      ) : null}
      <ol className="space-y-1.5 text-[12px] leading-snug text-[#475069] dark:text-slate-300">
        <li>1. Buka aplikasi e-wallet atau m-banking yang mendukung QRIS.</li>
        <li>2. Scan QR di atas, nominal sudah terisi otomatis.{code > 0 ? " Bayar persis sesuai nominal agar langsung terverifikasi." : ""}</li>
        <li>3. Selesaikan pembayaran. Status di halaman ini berubah lunas sendiri.</li>
      </ol>

      <div className="grid grid-cols-2 gap-2">
        <button
          type="button"
          onClick={save}
          disabled={expired}
          className="flex h-11 items-center justify-center gap-2 rounded-[0.9rem] border border-[#E2E6EE] text-[13px] font-bold text-[#475069] transition hover:border-slate-300 disabled:opacity-40 dark:border-white/10 dark:text-slate-300"
        >
          <Download className="h-4 w-4" />
          Simpan QR
        </button>
        <button
          type="button"
          onClick={onCancel}
          className="flex h-11 items-center justify-center rounded-[0.9rem] border border-[#E2E6EE] text-[13px] font-bold text-[#8A93A8] transition hover:border-slate-300 dark:border-white/10"
        >
          Ganti metode
        </button>
      </div>
      </>
      )}
      </>
      )}
      {qris.qr_url && qris.qr_url.includes("sandbox") ? (
        <button
          type="button"
          onClick={() => {
            void navigator.clipboard?.writeText(qris.qr_url || "");
            toast.success("URL QR (sandbox) disalin, tempel di simulator Midtrans");
          }}
          className="w-full text-center text-[11px] font-semibold text-[#2F6BFF] underline"
        >
          Salin URL QR (sandbox)
        </button>
      ) : null}
    </div>
  );
}
