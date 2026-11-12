"use client";

import { memo, useCallback, useEffect, useRef, useState } from "react";
import { QRCodeCanvas } from "qrcode.react";
import { toast } from "sonner";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Smartphone,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import api from "@/lib/api";
import { useAdminSession } from "@/components/dashboard/admin-session-context";
import { useRealtime } from "@/lib/realtime/use-realtime";
import { tenantDashboardChannel } from "@/lib/realtime/channels";
import { refreshAdminSession } from "@/components/dashboard/use-admin-bootstrap";
import { formatIDR } from "@/lib/pricing";

export type QrisCharge = {
  orderId: string;
  qrString: string;
  qrURL: string;
  expiry: string;
};

type Phase = "waiting" | "paid" | "expired" | "failed";

// Lunas ditandai webhook → server publish `subscription.order.updated` lewat
// websocket → cek status seketika. Polling hanya cadangan (socket putus).
const POLL_MS = 20000;

// QR di-memo: hitung mundur re-render tiap detik tak boleh menggambar ulang QR.
const QrCanvas = memo(function QrCanvas({ value }: { value: string }) {
  return <QRCodeCanvas value={value} size={232} level="M" marginSize={2} />;
});
const TERMINAL_FAIL = ["expired", "cancelled", "denied", "failed"];

const STEPS = [
  "Buka aplikasi e-wallet atau m-banking (GoPay, OVO, DANA, ShopeePay, BCA, dll.).",
  "Pilih menu Scan / QRIS, lalu arahkan kamera ke kode QR ini.",
  "Pastikan nama merchant & nominal sesuai, lalu konfirmasi pembayaran.",
  "Halaman ini akan memperbarui otomatis setelah pembayaran diterima.",
];

function parseExpiry(value: string): number | null {
  if (!value) return null;
  const t = new Date(value).getTime();
  return Number.isNaN(t) ? null : t;
}

function formatCountdown(ms: number) {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function QrisPayment({
  charge,
  amount,
  baseAmount = 0,
  credit = 0,
  creditDays = 0,
  planLabel,
  periodLabel,
  regenerating,
  onRegenerate,
  onCancel,
  onDone,
}: {
  charge: QrisCharge;
  amount: number;
  baseAmount?: number;
  credit?: number;
  creditDays?: number;
  planLabel: string;
  periodLabel: string;
  regenerating: boolean;
  onRegenerate: () => void;
  onCancel: () => void;
  onDone: () => void;
}) {
  const [phase, setPhase] = useState<Phase>("waiting");
  const [now, setNow] = useState(() => Date.now());
  const [cancelling, setCancelling] = useState(false);
  const canvasWrap = useRef<HTMLDivElement>(null);
  const expiresAt = parseExpiry(charge.expiry);
  const remaining = expiresAt ? expiresAt - now : null;
  // Mode sandbox/prod diatur di admin panel → deteksi dari URL QR Midtrans.
  const isSandbox = charge.qrURL.includes("sandbox");

  // Reset saat QR baru dibuat.
  useEffect(() => {
    setPhase("waiting");
  }, [charge.orderId]);

  // Hitung mundur.
  useEffect(() => {
    if (phase !== "waiting") return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [phase]);

  useEffect(() => {
    if (phase === "waiting" && remaining !== null && remaining <= 0) setPhase("expired");
  }, [phase, remaining]);

  const check = useCallback(async () => {
    try {
      const res = await api.get(`/billing/orders/${encodeURIComponent(charge.orderId)}/status`);
      const status = String(res.data?.status || "").toLowerCase();
      if (status === "paid" || status === "settled") {
        setPhase("paid");
      } else if (status === "expired") {
        setPhase("expired");
      } else if (TERMINAL_FAIL.includes(status)) {
        setPhase("failed");
      }
    } catch {
      /* jaringan putus sesaat — lanjut polling */
    }
  }, [charge.orderId]);

  // Realtime: event dari webhook → cek status seketika (paritas mobile).
  const { user: sessionUser } = useAdminSession();
  const tenantId = sessionUser?.tenant_id || "";
  useRealtime({
    enabled: Boolean(tenantId) && phase === "waiting",
    channels: tenantId ? [tenantDashboardChannel(tenantId)] : [],
    onEvent: (event) => {
      if (event.type === "subscription.order.updated" && event.entity_id === charge.orderId) void check();
    },
    onReconnect: () => void check(),
  });

  // Polling cadangan + cek ulang saat tab kembali aktif.
  useEffect(() => {
    if (phase !== "waiting") return;
    const id = setInterval(check, POLL_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [phase, check]);

  // onDone dari parent dibuat ulang tiap render (dan refreshAdminSession memicu
  // render) → simpan di ref supaya efek "lunas" hanya jalan SEKALI per fase.
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    if (phase !== "paid") return;
    toast.success("Pembayaran berhasil, langganan aktif.", { id: `paid-${charge.orderId}` });
    refreshAdminSession();
    const id = setTimeout(() => onDoneRef.current(), 2500);
    return () => clearTimeout(id);
  }, [phase, charge.orderId]);

  const downloadQr = () => {
    const canvas = canvasWrap.current?.querySelector("canvas");
    if (!canvas) return;
    const link = document.createElement("a");
    link.href = canvas.toDataURL("image/png");
    link.download = `qris-bookinaja-${charge.orderId}.png`;
    link.click();
  };

  const cancel = async () => {
    setCancelling(true);
    try {
      await api.post(`/billing/orders/${encodeURIComponent(charge.orderId)}/cancel`);
    } catch {
      /* tetap kembali — order pending akan kedaluwarsa sendiri */
    } finally {
      setCancelling(false);
      onCancel();
    }
  };

  // Saat masih menunggu bayar, minta konfirmasi dulu (paritas mobile).
  const [confirmCancel, setConfirmCancel] = useState(false);
  const requestCancel = () => {
    if (phase === "waiting") setConfirmCancel(true);
    else void cancel();
  };

  const lowTime = remaining !== null && remaining < 5 * 60 * 1000;

  return (
    <div className="mx-auto w-full max-w-5xl space-y-5 p-4 pb-20 sm:p-6">
      <Button
        variant="ghost"
        onClick={requestCancel}
        disabled={cancelling || phase === "paid"}
        className="rounded-lg"
      >
        <ArrowLeft className="mr-1 h-4 w-4" />
        Ganti paket
      </Button>

      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <Card className="overflow-hidden rounded-xl border-slate-200/80 bg-white p-0 shadow-sm dark:border-white/10 dark:bg-[#0f1117]">
          <div className="flex items-end justify-between gap-3 bg-gradient-to-br from-blue-600 to-indigo-800 px-6 py-5 text-white">
            <div>
              <div className="text-[10px] font-bold uppercase tracking-[0.18em] text-white/70">
                Total pembayaran
              </div>
              <div className="mt-1 text-3xl font-black tracking-tight">Rp {formatIDR(amount)}</div>
              {credit > 0 ? (
                <div className="mt-1.5 space-y-0.5 text-xs text-white/80">
                  <div>
                    Harga Pro <span className="line-through">Rp {formatIDR(baseAmount)}</span>
                  </div>
                  <div>
                    Potongan sisa Starter ({creditDays} hari): −Rp {formatIDR(credit)}
                  </div>
                </div>
              ) : null}
            </div>
            <div className="rounded-lg bg-white/15 px-3 py-1.5 text-right text-xs backdrop-blur">
              <div className="font-bold">Paket {planLabel}</div>
              <div className="text-white/75">{periodLabel}</div>
            </div>
          </div>

          <div className="flex flex-col items-center px-5 py-6 text-center">
            {phase === "paid" ? (
              <div className="flex flex-col items-center py-8">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-emerald-500/10">
                  <CheckCircle2 className="h-9 w-9 text-emerald-600" />
                </div>
                <h2 className="mt-4 text-xl font-black text-slate-950 dark:text-white">
                  Pembayaran berhasil
                </h2>
                <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                  Paket {planLabel} sudah aktif. Kamu akan diarahkan ke halaman langganan.
                </p>
                <Button onClick={onDone} className="mt-5 rounded-lg">
                  Lihat langganan
                </Button>
              </div>
            ) : phase === "expired" || phase === "failed" ? (
              <div className="flex flex-col items-center py-8">
                <div className="flex h-16 w-16 items-center justify-center rounded-full bg-amber-500/10">
                  <AlertTriangle className="h-8 w-8 text-amber-600" />
                </div>
                <h2 className="mt-4 text-xl font-black text-slate-950 dark:text-white">
                  {phase === "expired" ? "Kode QR kedaluwarsa" : "Pembayaran tidak berhasil"}
                </h2>
                <p className="mt-1 max-w-xs text-sm text-slate-500 dark:text-slate-400">
                  {phase === "expired"
                    ? "Batas waktu pembayaran sudah lewat. Buat kode QR baru untuk melanjutkan."
                    : "Transaksi dibatalkan atau ditolak. Silakan buat kode QR baru."}
                </p>
                <Button onClick={onRegenerate} disabled={regenerating} className="mt-5 rounded-lg">
                  {regenerating ? (
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  ) : (
                    <RefreshCw className="mr-2 h-4 w-4" />
                  )}
                  Buat QR baru
                </Button>
              </div>
            ) : (
              <>
                <div
                  ref={canvasWrap}
                  className="w-full max-w-[300px] overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
                >
                  <div className="flex items-center justify-center border-b border-slate-100 px-4 py-3">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img src="/payment/qris_standard_logo.webp" alt="QRIS" className="h-7 w-auto" />
                  </div>
                  <div className="px-4 pt-3 text-center">
                    <div className="text-sm font-bold text-slate-950">Bookinaja</div>
                    <div className="text-[11px] text-slate-500">PT Helwiza Teknologi Nusantara</div>
                  </div>
                  <div className="flex justify-center p-3">
                    <QrCanvas value={charge.qrString} />
                  </div>
                  <div className="border-t border-dashed border-slate-200 px-4 py-2 text-center text-[11px] text-slate-500">
                    Satu QR untuk semua aplikasi pembayaran
                  </div>
                </div>

                {remaining !== null ? (
                  <div
                    className={`mt-5 flex items-center gap-2 rounded-full px-3.5 py-1.5 text-sm font-semibold tabular-nums ${
                      lowTime
                        ? "bg-amber-500/10 text-amber-700 dark:text-amber-300"
                        : "bg-slate-100 text-slate-700 dark:bg-white/[0.06] dark:text-slate-200"
                    }`}
                  >
                    <Clock className="h-4 w-4" />
                    Bayar dalam {formatCountdown(remaining)}
                  </div>
                ) : null}

                <div className="mt-3 flex items-center gap-2 text-sm font-medium text-blue-600 dark:text-blue-300">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Menunggu pembayaran…
                </div>

                <div className="mt-5 flex w-full flex-wrap justify-center gap-2">
                  <Button variant="outline" size="sm" onClick={downloadQr} className="rounded-lg">
                    <Download className="mr-1.5 h-4 w-4" />
                    Simpan QR
                  </Button>
                  <Button variant="outline" size="sm" onClick={() => void check()} className="rounded-lg">
                    <RefreshCw className="mr-1.5 h-4 w-4" />
                    Cek status
                  </Button>
                  {isSandbox && charge.qrURL ? (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        navigator.clipboard?.writeText(charge.qrURL);
                        toast.success("URL gambar QR disalin (simulator sandbox).");
                      }}
                      className="rounded-lg text-blue-600"
                    >
                      <Copy className="mr-1.5 h-4 w-4" />
                      URL QR (sandbox)
                    </Button>
                  ) : null}
                </div>
              </>
            )}
          </div>

          <div className="border-t border-slate-100 px-5 py-3 text-[11px] text-slate-400 dark:border-white/10">
            No. tagihan: <span className="font-mono">{charge.orderId}</span>
          </div>
        </Card>

        <div className="space-y-4">
          <Card className="rounded-xl border-slate-200/80 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0f1117]">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
              <Smartphone className="h-4 w-4 text-blue-600" />
              Cara bayar
            </div>
            <ol className="mt-4 space-y-3">
              {STEPS.map((step, i) => (
                <li key={step} className="flex gap-3 text-sm text-slate-600 dark:text-slate-300">
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-blue-500/10 text-xs font-bold text-blue-600">
                    {i + 1}
                  </span>
                  <span className="leading-6">{step}</span>
                </li>
              ))}
            </ol>
            <p className="mt-4 rounded-lg bg-slate-50 px-3 py-2 text-xs leading-5 text-slate-500 dark:bg-white/[0.04] dark:text-slate-400">
              Bayar dari HP yang sama? Simpan QR, lalu buka lewat menu &quot;Upload/Pilih dari galeri&quot; di
              aplikasi pembayaranmu.
            </p>
          </Card>

          <div className="flex items-center gap-2 px-1 text-xs text-slate-500 dark:text-slate-400">
            <ShieldCheck className="h-4 w-4" />
            Pembayaran diproses aman oleh Xendit.
          </div>

          {phase === "waiting" ? (
            <Button
              variant="ghost"
              onClick={requestCancel}
              disabled={cancelling}
              className="w-full rounded-lg text-slate-500 hover:text-red-600"
            >
              {cancelling ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              Batalkan pembayaran
            </Button>
          ) : null}
        </div>
      </div>

      <Dialog open={confirmCancel} onOpenChange={setConfirmCancel}>
        <DialogContent className="max-w-sm rounded-2xl">
          <DialogHeader>
            <DialogTitle>Batalkan pembayaran?</DialogTitle>
            <DialogDescription>
              Kode QR ini tidak akan dipakai lagi. Kamu bisa membuat tagihan baru kapan saja.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-2">
            <Button variant="outline" onClick={() => setConfirmCancel(false)} className="rounded-lg">
              Lanjut bayar
            </Button>
            <Button
              variant="destructive"
              disabled={cancelling}
              onClick={() => {
                setConfirmCancel(false);
                void cancel();
              }}
              className="rounded-lg"
            >
              Batalkan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
