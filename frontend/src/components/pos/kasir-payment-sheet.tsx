"use client";

// Sheet pembayaran kasir - paritas dengan mobile PosPaymentSheet.
// Metode: TUNAI + semua MANUAL aktif milik tenant (online maupun offline -
// channel hanya menyaring halaman bayar pelanggan) + QRIS otomatis bila aktif.
// Gateway & QRIS platform-managed lama dikecualikan.
// Menyediakan uang-diterima + kembalian (tunai), unggah bukti + catatan
// (manual), dan switch "bon tetap terbuka" (prabayar). Setelah lunas (bayar &
// tutup) sheet berganti ke layar sukses (total, tunai, kembalian, cetak struk).

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  Loader2,
  Printer,
  Wallet,
  QrCode,
  Landmark,
  ReceiptText,
  CheckCircle2,
  Circle,
  ImagePlus,
  NotebookPen,
  X,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { toast } from "sonner";
import api from "@/lib/api";
import { formatIDR } from "./pos-format";
import { DynamicQrisView, type DynamicQris } from "@/components/customer/dynamic-qris-view";

// QRIS otomatis Bookinaja Pay - QR dinamis di layar kasir, lunas via webhook.
const AUTO_QRIS_CODE = "bookinaja_qris";
function isAutoQris(m: KasirPaymentMethod) {
  return m.code.toLowerCase() === AUTO_QRIS_CODE;
}

export type KasirPaymentMethod = {
  code: string;
  display_name: string;
  category?: string;
  verification_type: string;
  channel?: string;
  provider?: string;
  instructions?: string;
  is_active?: boolean;
};

function isCashMethod(m: KasirPaymentMethod) {
  const cat = (m.category || "").toLowerCase();
  const vt = (m.verification_type || "").toLowerCase();
  return cat === "cash" || m.code.toLowerCase() === "cash" || vt === "cash";
}
function isManualMethod(m: KasirPaymentMethod) {
  return (
    !isCashMethod(m) && (m.verification_type || "").toLowerCase() === "manual"
  );
}
function isManagedMethod(m: KasirPaymentMethod) {
  const p = (m.provider || "").toLowerCase();
  return (
    p === "bookinaja_qris_static" ||
    m.code.toLowerCase() === "bookinaja_qris_static"
  );
}

function methodIcon(m: KasirPaymentMethod) {
  if (isCashMethod(m)) return Wallet;
  const key = `${m.category || ""}${m.code}`.toLowerCase();
  if (key.includes("qris") || key.includes("qr")) return QrCode;
  if (key.includes("transfer") || key.includes("bank") || key.includes("va"))
    return Landmark;
  return ReceiptText;
}

function parseThousands(raw: string) {
  return Number((raw || "").replace(/\D/g, "")) || 0;
}

// Saran nominal uang diterima: tagihan pas + pembulatan ke atas kelipatan umum.
function quickCash(total: number) {
  const out = new Set<number>([total]);
  for (const step of [5000, 10000, 20000, 50000, 100000]) {
    const rounded = Math.ceil(total / step) * step;
    if (rounded > total) out.add(rounded);
  }
  return Array.from(out)
    .sort((a, b) => a - b)
    .slice(0, 4);
}

export function KasirPaymentSheet({
  open,
  onOpenChange,
  orderId,
  total,
  methods,
  canSettleCash,
  onDone,
  onPrint,
  onSettled,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  orderId: string;
  total: number;
  methods: KasirPaymentMethod[];
  canSettleCash: boolean;
  onDone: () => Promise<void> | void;
  /** Cetak struk dari layar sukses (opsional). */
  onPrint?: () => Promise<void> | void;
  /** Lunas & bon ditutup (bukan prabayar) - dipakai pemanggil utk auto-cetak. */
  onSettled?: () => void;
}) {
  // Daftar metode kasir dari server: memuat QRIS otomatis bila tenant
  // mengaktifkannya untuk kasir (metode order hanya berisi jalur online).
  const [autoQrisMethod, setAutoQrisMethod] = useState<KasirPaymentMethod | null>(null);
  useEffect(() => {
    if (!open) return;
    let alive = true;
    api
      .get("/sales-orders/payment-methods")
      .then((res) => {
        const raw: KasirPaymentMethod[] = Array.isArray(res.data?.items) ? res.data.items : Array.isArray(res.data) ? res.data : [];
        if (alive) setAutoQrisMethod(raw.find((m) => isAutoQris(m)) ?? null);
      })
      .catch(() => alive && setAutoQrisMethod(null));
    return () => {
      alive = false;
    };
  }, [open]);
  const [qris, setQris] = useState<DynamicQris | null>(null);

  const kasirMethods = useMemo(() => {
    const list = methods.filter(
      (m) =>
        m.is_active !== false &&
        (isCashMethod(m) || isManualMethod(m)) &&
        // Channel online hanya menyaring halaman bayar pelanggan; di kasir
        // transfer/QRIS statis tetap boleh dicatat (pelanggan bayar di tempat).
        !isManagedMethod(m),
    );
    if (!list.some(isCashMethod)) {
      list.unshift({
        code: "cash",
        display_name: "Tunai",
        category: "cash",
        verification_type: "cash",
      });
    }
    // Tunai selalu di atas.
    list.sort((a, b) => (isCashMethod(a) ? 0 : 1) - (isCashMethod(b) ? 0 : 1));
    const out = canSettleCash ? list : list.filter((m) => !isCashMethod(m));
    if (autoQrisMethod) out.splice(canSettleCash ? 1 : 0, 0, { ...autoQrisMethod, display_name: "QRIS otomatis" });
    return out;
  }, [methods, canSettleCash, autoQrisMethod]);

  const [selectedCode, setSelectedCode] = useState<string>("");
  const [keepOpen, setKeepOpen] = useState(false);
  const [cashInput, setCashInput] = useState("");
  const [note, setNote] = useState("");
  const [showNote, setShowNote] = useState(false);
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [printing, setPrinting] = useState(false);
  // Layar sukses setelah lunas. Nilai dibekukan saat bayar - order di-refresh di
  // latar belakang (balance_due jadi 0) tanpa membuat angka di sheet ikut 0.
  const [success, setSuccess] = useState<{
    total: number;
    cash: number | null;
    manual: boolean;
  } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const method =
    kasirMethods.find((m) => m.code === selectedCode) || kasirMethods[0];
  const methodIsCash = method ? isCashMethod(method) : false;
  const methodIsManual = method ? isManualMethod(method) : false;
  const methodIsAutoQris = method ? isAutoQris(method) : false;

  const cashReceived = parseThousands(cashInput);
  const change = cashReceived - total;

  const canConfirm =
    Boolean(method) &&
    !(methodIsCash && !keepOpen && cashReceived > 0 && change < 0);

  const reset = () => {
    setSuccess(null);
    setSelectedCode("");
    setKeepOpen(false);
    setCashInput("");
    setNote("");
    setShowNote(false);
    setProofUrl("");
    setQris(null);
  };

  const createQris = async () => {
    const res = await api.post(`/sales-orders/${orderId}/payment-checkout`, {
      method: AUTO_QRIS_CODE,
      close_on_paid: !keepOpen,
    });
    const d = res.data || {};
    if (!d.qr_string) throw new Error("QR tidak tersedia");
    setQris({ qr_string: d.qr_string, qr_url: d.qr_url, expiry_time: d.expiry_time, order_id: d.order_id, pay_amount: d.pay_amount, unique_code: d.unique_code });
  };

  // QR lunas (webhook) → tutup bon, refresh, layar sukses.
  const onQrisPaid = async () => {
    await api.post(`/sales-orders/${orderId}/close`).catch(() => {});
    void Promise.resolve(onDone()).catch(() => {});
    setQris(null);
    onSettled?.();
    setSuccess({ total, cash: null, manual: false });
  };

  const handleUploadProof = async (file: File) => {
    if (file.size > 5 * 1024 * 1024) {
      toast.error("Ukuran bukti maksimal 5MB");
      return;
    }
    const formData = new FormData();
    formData.append("image", file);
    setUploading(true);
    try {
      const res = await api.post("/admin/upload", formData, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setProofUrl(res.data?.url || "");
      toast.success("Bukti terlampir");
    } catch {
      toast.error("Gagal mengunggah bukti");
    } finally {
      setUploading(false);
    }
  };

  const handleConfirm = async () => {
    if (!method || !canConfirm) return;
    setBusy(true);
    try {
      if (methodIsAutoQris) {
        await createQris();
        return;
      }
      if (methodIsCash) {
        await api.post(`/sales-orders/${orderId}/settle-cash`, {
          payment_method: "cash",
          notes: "",
          ...(keepOpen ? { keep_open: true } : {}),
        });
      } else {
        await api.post(`/sales-orders/${orderId}/manual-payment`, {
          method: method.code,
          ...(proofUrl ? { proof_url: proofUrl } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
          ...(keepOpen ? { keep_open: true } : {}),
        });
      }
      // Refresh order di latar belakang - jangan tahan UI menunggu reload penuh.
      void Promise.resolve(onDone()).catch(() => {});
      if (keepOpen) {
        toast.success("Pembayaran dicatat, bon tetap terbuka");
        onOpenChange(false);
        reset();
      } else {
        onSettled?.();
        setSuccess({
          total,
          cash: methodIsCash && cashReceived > 0 ? cashReceived : null,
          manual: !methodIsCash,
        });
      }
    } catch (error) {
      const err = error as { response?: { data?: { error?: string } }; message?: string };
      toast.error(err.response?.data?.error || err.message || "Pembayaran gagal");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(v) => {
        onOpenChange(v);
        if (!v) reset();
      }}
    >
      {qris ? (
        <DialogContent className="sm:max-w-md">
          <DialogTitle className="text-base font-semibold">QRIS otomatis</DialogTitle>
          <DynamicQrisView
              kasirMode
            qris={qris}
            amount={total}
            detailEndpoint={`/sales-orders/${orderId}`}
            fullPayment
            claimOrderId={orderId ?? undefined}
            onPaid={() => void onQrisPaid()}
            onRegenerate={createQris}
            onCancel={() => setQris(null)}
          />
        </DialogContent>
      ) : success ? (
        <DialogContent className="gap-4 sm:max-w-sm">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-100 dark:bg-emerald-500/15">
            <Check className="h-6 w-6 text-emerald-600 dark:text-emerald-400" />
          </div>
          <DialogTitle className="text-center text-lg font-semibold tracking-tight text-slate-950 dark:text-white">
            {success.manual ? "Pembayaran dicatat" : "Pembayaran diterima"}
          </DialogTitle>
          <div className="rounded-xl border border-slate-200 dark:border-white/10">
            <div className="flex items-center justify-between px-4 py-2.5 text-sm">
              <span className="text-slate-500">Total dibayar</span>
              <span className="font-semibold text-slate-900 dark:text-white">
                Rp{formatIDR(success.total)}
              </span>
            </div>
            {success.cash != null ? (
              <>
                <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 text-sm dark:border-white/10">
                  <span className="text-slate-500">Tunai diterima</span>
                  <span className="font-semibold text-slate-900 dark:text-white">
                    Rp{formatIDR(success.cash)}
                  </span>
                </div>
                <div className="flex items-center justify-between border-t border-slate-100 px-4 py-2.5 dark:border-white/10">
                  <span className="text-sm font-semibold text-slate-700 dark:text-slate-200">
                    Kembalian
                  </span>
                  <span className="text-base font-black text-emerald-600 dark:text-emerald-400">
                    Rp{formatIDR(Math.max(success.cash - success.total, 0))}
                  </span>
                </div>
              </>
            ) : null}
          </div>
          {onPrint ? (
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={printing}
              onClick={async () => {
                setPrinting(true);
                try {
                  await onPrint();
                } finally {
                  setPrinting(false);
                }
              }}
            >
              {printing ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
              ) : (
                <Printer className="mr-2 h-4 w-4" />
              )}
              Cetak struk
            </Button>
          ) : null}
          <Button
            type="button"
            className="w-full"
            onClick={() => {
              onOpenChange(false);
              reset();
            }}
          >
            Selesai
          </Button>
        </DialogContent>
      ) : (
        <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-3xl">
          <DialogHeader className="border-b border-slate-100 px-5 py-4 dark:border-white/5">
            <DialogTitle className="text-base font-semibold">
              Pembayaran
            </DialogTitle>
          </DialogHeader>

          {/* Lebar: 2 kolom (metode | rincian) → muat tanpa scroll. HP: 1 kolom + scroll. */}
          <div className="grid max-h-[70vh] gap-5 overflow-y-auto px-5 py-5 md:max-h-none md:grid-cols-2 md:overflow-visible">
            <div className="space-y-5">
              {/* Total tagihan */}
              <div className="rounded-2xl bg-[var(--bookinaja-50)] px-4 py-4 dark:bg-white/[0.04]">
                <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  Total tagihan
                </div>
                <div className="mt-0.5 text-2xl font-extrabold text-slate-950 dark:text-white">
                  Rp{formatIDR(total)}
                </div>
              </div>

              {/* Metode pembayaran */}
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-[0.1em] text-slate-400">
                  Metode pembayaran
                </div>
                <div className="mt-2.5 space-y-2">
                  {kasirMethods.map((m) => {
                    const on = m.code === method?.code;
                    const Icon = methodIcon(m);
                    return (
                      <button
                        key={m.code}
                        type="button"
                        onClick={() => setSelectedCode(m.code)}
                        className={cn(
                          "flex w-full items-center gap-3 rounded-xl border px-3.5 py-3 text-left transition",
                          on
                            ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] dark:bg-white/[0.06]"
                            : "border-slate-200 bg-white hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.02] dark:hover:bg-white/[0.05]",
                        )}
                      >
                        <Icon
                          className={cn(
                            "h-5 w-5 shrink-0",
                            on
                              ? "text-[var(--bookinaja-600)]"
                              : "text-slate-500 dark:text-slate-400",
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <div
                            className={cn(
                              "truncate text-sm font-semibold",
                              on
                                ? "text-[var(--bookinaja-700)] dark:text-white"
                                : "text-slate-900 dark:text-white",
                            )}
                          >
                            {m.display_name}
                          </div>
                          {isAutoQris(m) ? (
                            <div className="text-[11px] text-slate-400">
                              QR tampil di layar · lunas otomatis
                            </div>
                          ) : !isCashMethod(m) ? (
                            <div className="text-[11px] text-slate-400">
                              Bukti opsional · langsung lunas
                            </div>
                          ) : null}
                        </div>
                        {on ? (
                          <CheckCircle2 className="h-5 w-5 shrink-0 text-[var(--bookinaja-600)]" />
                        ) : (
                          <Circle className="h-5 w-5 shrink-0 text-slate-300 dark:text-white/20" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Switch bon tetap terbuka (prabayar) - tak berlaku utk QRIS otomatis */}
              <div className={cn(methodIsAutoQris && "hidden")}>
              <div className="flex items-start justify-between gap-3 rounded-xl border border-slate-200 px-4 py-3 dark:border-white/10">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    Bon tetap terbuka setelah bayar
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {keepOpen
                      ? "Prabayar: item masih bisa ditambah, tutup menyusul di Pesanan terbuka."
                      : "Bayar & tutup transaksi sekarang."}
                  </div>
                </div>
                <Switch
                  checked={keepOpen}
                  onCheckedChange={setKeepOpen}
                  className="mt-0.5"
                />
              </div>
              </div>
            </div>

            <div className="space-y-5">
              {methodIsCash && keepOpen ? (
                <div className="rounded-xl border border-dashed border-slate-200 px-4 py-6 text-center text-sm text-slate-500 dark:border-white/10 dark:text-slate-400">
                  Bon tetap terbuka, pembayaran tunai dicatat tanpa hitung
                  kembalian.
                </div>
              ) : null}
              {/* Field tunai: uang diterima + kembalian (hanya saat bayar-tutup) */}
              {methodIsCash && !keepOpen ? (
                <div className="space-y-2.5">
                  <div className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                    Uang diterima (opsional)
                  </div>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-sm font-semibold text-slate-500">
                      Rp
                    </span>
                    <Input
                      inputMode="numeric"
                      value={cashInput}
                      onChange={(e) => {
                        const n = parseThousands(e.target.value);
                        setCashInput(n ? formatIDR(n) : "");
                      }}
                      placeholder="Ketik jumlah uang"
                      className="h-11 pl-10 text-base font-semibold"
                    />
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {quickCash(total).map((v) => {
                      const on = cashReceived === v;
                      return (
                        <button
                          key={v}
                          type="button"
                          onClick={() => setCashInput(on ? "" : formatIDR(v))}
                          className={cn(
                            "rounded-lg border px-3 py-1.5 text-sm font-medium transition",
                            on
                              ? "border-[var(--bookinaja-500)] bg-[var(--bookinaja-50)] text-[var(--bookinaja-700)] dark:bg-white/[0.06] dark:text-white"
                              : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-white/10 dark:text-slate-300 dark:hover:bg-white/5",
                          )}
                        >
                          Rp{formatIDR(v)}
                        </button>
                      );
                    })}
                  </div>
                  {cashReceived > 0 ? (
                    <div
                      className={cn(
                        "flex items-center justify-between rounded-xl border px-3.5 py-2.5",
                        change >= 0
                          ? "border-slate-200 bg-slate-50 dark:border-white/10 dark:bg-white/[0.03]"
                          : "border-rose-300 bg-rose-50 dark:border-rose-500/30 dark:bg-rose-500/10",
                      )}
                    >
                      <span className="text-sm font-medium text-slate-600 dark:text-slate-300">
                        {change >= 0 ? "Kembalian" : "Uang kurang"}
                      </span>
                      <span
                        className={cn(
                          "text-base font-bold",
                          change >= 0
                            ? "text-slate-900 dark:text-white"
                            : "text-rose-600",
                        )}
                      >
                        Rp{formatIDR(Math.abs(change))}
                      </span>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {/* Field manual: bukti + catatan */}
              {methodIsManual ? (
                <div className="space-y-2.5">
                  <input
                    ref={fileRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      if (file) void handleUploadProof(file);
                      e.target.value = "";
                    }}
                  />
                  <div className="flex gap-2">
                    {proofUrl ? (
                      <div className="flex flex-1 items-center gap-2.5 rounded-xl border border-slate-200 bg-slate-50 p-2 dark:border-white/10 dark:bg-white/[0.03]">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={proofUrl}
                          alt="Bukti bayar"
                          className="h-10 w-10 cursor-pointer rounded-lg object-cover"
                          onClick={() => fileRef.current?.click()}
                        />
                        <span className="flex-1 truncate text-xs text-slate-600 dark:text-slate-300">
                          Bukti terlampir · ketuk untuk ganti
                        </span>
                        <button
                          type="button"
                          onClick={() => setProofUrl("")}
                          className="rounded-md p-1 text-slate-400 hover:bg-slate-200 dark:hover:bg-white/10"
                        >
                          <X className="h-4 w-4" />
                        </button>
                      </div>
                    ) : (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => fileRef.current?.click()}
                        disabled={uploading}
                        className="h-11 flex-1 rounded-xl border-slate-200 text-sm font-semibold text-slate-600 dark:border-white/10 dark:text-slate-200"
                      >
                        <ImagePlus className="mr-1.5 h-4 w-4" />
                        {uploading
                          ? "Mengunggah..."
                          : "Lampirkan bukti (opsional)"}
                      </Button>
                    )}
                    {!showNote && !note ? (
                      <Button
                        type="button"
                        variant="outline"
                        onClick={() => setShowNote(true)}
                        className="h-11 shrink-0 rounded-xl border-slate-200 text-sm font-semibold text-slate-600 dark:border-white/10 dark:text-slate-200"
                      >
                        <NotebookPen className="mr-1.5 h-4 w-4" /> Catatan
                      </Button>
                    ) : null}
                  </div>
                  {showNote || note ? (
                    <div className="relative">
                      <Input
                        autoFocus={showNote && !note}
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        placeholder="Catatan (opsional)"
                        className="h-11 pr-9"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          setNote("");
                          setShowNote(false);
                        }}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-md p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-white/10"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}
            </div>
          </div>

          <div className="border-t border-slate-100 px-5 py-4 dark:border-white/5">
            <Button
              onClick={() => void handleConfirm()}
              disabled={!canConfirm || busy || uploading}
              className="h-12 w-full rounded-xl bg-[var(--bookinaja-600)] text-sm font-semibold text-white hover:bg-[var(--bookinaja-700)]"
            >
              {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
              {busy
                ? "Memproses..."
                : methodIsAutoQris
                  ? "Tampilkan QR"
                  : keepOpen
                    ? "Bayar, bon tetap buka"
                    : "Terima pembayaran"}
            </Button>
          </div>
        </DialogContent>
      )}
    </Dialog>
  );
}
