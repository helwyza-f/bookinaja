/* eslint-disable @next/next/no-img-element */
"use client";

// Panel pembayaran inline (menyatu di halaman detail, seperti mobile - bukan
// halaman /payment terpisah). Dipakai bersama oleh detail order & booking:
// pilih metode (transfer/QRIS/e-wallet/gateway), tampilkan QRIS, unggah bukti
// untuk metode manual, atau lanjut gateway (Snap/redirect) untuk metode auto.
// Endpoint di-parameter agar sama-pakai antara order & booking.

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, Copy, Download, Landmark, Loader2, QrCode, Upload, Wallet } from "lucide-react";
import { toast } from "sonner";
import api from "@/lib/api";
import { prepareImageForUpload } from "@/lib/image-upload-prep";
import { loadTenantSnap, waitForSnap, fetchTenantGatewayConfig } from "@/lib/snap-loader";
import { cn } from "@/lib/utils";
import { BkCard, rupiah } from "./customer-kit";
import { DynamicQrisView, type DynamicQris } from "./dynamic-qris-view";

/** Metode virtual QRIS dinamis Bookinaja Pay (akun platform, lunas otomatis). */
const BPAY_QRIS = "bookinaja_qris";

export type PaymentMethod = {
  code: string;
  display_name: string;
  verification_type?: string;
  is_active?: boolean;
  category?: string;
  provider?: string;
  channel?: string; // 'online' | 'offline'
  metadata?: {
    bank_name?: string;
    account_number?: string;
    account_name?: string;
    qr_image_url?: string;
    merchant_name?: string;
  };
};

type ApiError = { response?: { status?: number; data?: { error?: string } } };

export type PaymentPanelEndpoints = {
  /** POST multipart image → { url } */
  uploadProof: string;
  /** POST { method, note, proof_url } → { reference } */
  manualPay: string;
  /** POST { method } → { redirect_url | snap_token } */
  checkout: string;
  /** Path detail untuk redirect balik setelah sukses. */
  detail: string;
  /** POST { proof_url, note } - klaim QRIS otomatis yg tak terdeteksi (opsional). */
  qrisClaim?: string;
  /** Pesanan menu: pelanggan lapor ke kasir (bukan klaim langsung). */
  qrisReport?: string;
};

export function PaymentPanel({
  amount,
  methods,
  tenantId,
  endpoints,
  accent = "#2F6BFF",
  manualExtra,
  onCheckout,
  onPaid,
  fullPayment = false,
}: {
  amount: number;
  methods: PaymentMethod[];
  tenantId: string;
  endpoints: PaymentPanelEndpoints;
  /** Warna aksen tombol (accent booking vs makan order). */
  accent?: string;
  /** Field tambahan pada body pembayaran manual (mis. {scope} untuk booking). */
  manualExtra?: Record<string, unknown>;
  /** Override checkout gateway (mis. booking pakai /public/bookings/:id/checkout
   *  dengan query mode & method). Bila diisi, dipakai ganti endpoints.checkout. */
  onCheckout?: (methodCode: string) => Promise<{ redirect_url?: string; snap_token?: string; qr_string?: string }>;
  onPaid: () => void;
  /** Pesanan: QR dianggap lunas hanya bila sisa tagihan 0 (bukan DP). */
  fullPayment?: boolean;
}) {
  const [gatewayReady, setGatewayReady] = useState(false);
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const [proofUrl, setProofUrl] = useState("");
  const [uploading, setUploading] = useState(false);
  const [processing, setProcessing] = useState(false);
  const [qris, setQris] = useState<DynamicQris | null>(null);

  useEffect(() => {
    if (!tenantId) return;
    let cancelled = false;
    (async () => {
      const config = await fetchTenantGatewayConfig(tenantId);
      if (cancelled) return;
      setGatewayReady(Boolean(config?.configured));
      if (config?.configured && config.provider === "midtrans") await loadTenantSnap(tenantId);
    })();
    return () => {
      cancelled = true;
    };
  }, [tenantId]);

  // Panel ini = pembayaran ONLINE (customer bayar dari HP). Metode offline
  // (cash / EDC di tempat) tak boleh muncul di sini - bayar offline dilakukan
  // langsung di kasir, di luar panel. Saring channel 'offline'.
  const usable = useMemo(
    () =>
      methods.filter(
        (m) =>
          m?.is_active !== false &&
          String(m.channel || "").toLowerCase() !== "offline" &&
          (m.verification_type === "manual" || m.code === BPAY_QRIS || gatewayReady),
      ),
    [methods, gatewayReady],
  );

  useEffect(() => {
    if (usable.length === 0) return;
    if (!usable.find((m) => m.code === selected)) setSelected(usable[0].code);
  }, [usable, selected]);

  const method = usable.find((m) => m.code === selected) || usable[0];
  const kind = manualKindOf(method);
  const isCustom = kind === "custom";
  const isBookinaja =
    String(method?.provider || "").toLowerCase() === "bookinaja_qris_static" ||
    String(method?.code || "").toLowerCase() === "bookinaja_qris_static";
  // Metode custom (mis. mesin EDC) - bukti OPSIONAL, selaras sisi admin (QR/
  // bukti tak wajib). Backend menerima attempt manual tanpa proof_url.
  const needsProof =
    method?.verification_type === "manual" && method.code !== "cash" && kind !== "cash" && !isCustom;
  // Tampilkan area unggah untuk metode manual non-cash (custom = opsional).
  const showProofUpload = method?.verification_type === "manual" && kind !== "cash";

  const uploadProof = async (file: File) => {
    if (!file.type.startsWith("image/")) {
      toast.error("Bukti bayar harus berupa gambar");
      return;
    }
    let prepared = await prepareImageForUpload(file, "default").catch(() => null);
    if (!prepared) prepared = await prepareImageForUpload(file, "thumbnail").catch(() => file);
    if (prepared.size > 5 * 1024 * 1024) {
      toast.error("Bukti bayar masih terlalu besar (maks 5MB)");
      return;
    }
    const form = new FormData();
    form.append("image", prepared);
    setUploading(true);
    try {
      const res = await api.post(endpoints.uploadProof, form, {
        headers: { "Content-Type": "multipart/form-data" },
      });
      setProofUrl(res.data?.url || "");
      toast.success("Bukti bayar terunggah");
    } catch (err) {
      const e = err as ApiError;
      toast.error(e.response?.data?.error || "Gagal upload bukti bayar");
    } finally {
      setUploading(false);
    }
  };

  const pay = async () => {
    if (!method || amount <= 0) return;
    if (needsProof && !proofUrl.trim()) {
      toast.error("Upload bukti bayar dulu");
      return;
    }
    setProcessing(true);
    try {
      if (method.verification_type === "auto") {
        const data = onCheckout
          ? await onCheckout(method.code)
          : (await api.post(endpoints.checkout, { method: method.code })).data;
        if (data?.qr_string) {
          setQris(data as DynamicQris);
          setProcessing(false);
          return;
        }
        if (data?.redirect_url) {
          window.location.assign(data.redirect_url);
          return;
        }
        const snap = await waitForSnap();
        if (!snap) {
          setProcessing(false);
          return;
        }
        snap.pay(data.snap_token, {
          onSuccess: () => {
            toast.success("Pembayaran berhasil");
            onPaid();
          },
          onPending: () => {
            toast.message("Pembayaran menunggu konfirmasi");
            onPaid();
          },
          onError: () => {
            toast.error("Pembayaran gagal");
            setProcessing(false);
          },
          onClose: () => setProcessing(false),
        });
        return;
      }
      const res = await api.post(endpoints.manualPay, {
        method: method.code,
        note,
        proof_url: proofUrl,
        ...(manualExtra || {}),
      });
      toast.success(`Pembayaran diajukan${res.data?.reference ? ` (${res.data.reference})` : ""}`);
      onPaid();
    } catch (err) {
      const e = err as ApiError;
      toast.error(e.response?.data?.error || "Gagal memproses pembayaran");
      setProcessing(false);
    }
  };

  if (usable.length === 0) {
    return (
      <BkCard>
        <p className="text-[13px] text-[#475069] dark:text-slate-400">
          Metode pembayaran online belum aktif. Silakan bayar langsung di kasir.
        </p>
      </BkCard>
    );
  }

  if (qris) {
    return (
      <BkCard className="space-y-3">
        <div className="text-[15px] font-extrabold text-[#0D1526] dark:text-white">Bayar dengan QRIS</div>
        <DynamicQrisView
          qris={qris}
          amount={amount}
          detailEndpoint={endpoints.detail}
          fullPayment={fullPayment}
          claim={
            endpoints.qrisClaim
              ? { endpoint: endpoints.qrisClaim, uploadEndpoint: endpoints.uploadProof, customer: true }
              : undefined
          }
          report={endpoints.qrisReport ? { endpoint: endpoints.qrisReport, uploadEndpoint: endpoints.uploadProof } : undefined}
          onPaid={onPaid}
          onRegenerate={async () => {
            try {
              const data = onCheckout
                ? await onCheckout(BPAY_QRIS)
                : (await api.post(endpoints.checkout, { method: BPAY_QRIS })).data;
              if (data?.qr_string) setQris(data as DynamicQris);
            } catch (err) {
              const e = err as ApiError;
              toast.error(e.response?.data?.error || "Gagal membuat QR baru");
            }
          }}
          onCancel={() => setQris(null)}
        />
      </BkCard>
    );
  }

  return (
    <BkCard className="space-y-3">
      <div>
        <div className="text-[15px] font-extrabold text-[#0D1526] dark:text-white">
          Bayar {rupiah(amount)}
        </div>
        <p className="mt-0.5 text-[12px] text-[#8A93A8] dark:text-slate-500">
          {method?.code === BPAY_QRIS
            ? "Scan QRIS dari e-wallet/m-banking, status lunas otomatis, tanpa unggah bukti."
            : isBookinaja
              ? "Scan QRIS Bookinaja, bayar sesuai nominal, unggah bukti lalu ajukan, diverifikasi tim Bookinaja."
              : "Pilih metode. Untuk transfer/QRIS, unggah bukti lalu ajukan, diverifikasi tenant."}
        </p>
      </div>

      <div className="space-y-2">
        {usable.map((m) => {
          const Icon = iconForMethod(m.code);
          const active = m.code === selected;
          return (
            <button
              key={m.code}
              type="button"
              onClick={() => setSelected(m.code)}
              className={cn(
                "flex w-full items-center gap-3 rounded-[0.9rem] border p-3 text-left transition",
                active
                  ? "border-[#2F6BFF] bg-[#E7EFFF]/70 dark:border-[#2F6BFF] dark:bg-[#2F6BFF]/10"
                  : "border-[#E2E6EE] bg-white hover:border-slate-300 dark:border-white/10 dark:bg-[#0b0f19]",
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 shrink-0 items-center justify-center rounded-full",
                  active ? "bg-[#2F6BFF] text-white" : "bg-slate-100 text-[#475069] dark:bg-white/10 dark:text-slate-300",
                )}
              >
                <Icon className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block truncate text-[14px] font-bold text-[#0D1526] dark:text-white">
                  {m.display_name}
                </span>
                <span className="mt-0.5 block truncate text-[12px] text-[#8A93A8] dark:text-slate-500">
                  {metaOf(m)}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {(kind === "transfer" || kind === "ewallet") &&
      (method?.metadata?.account_number || method?.metadata?.bank_name) ? (
        <div className="space-y-2 rounded-[0.9rem] border border-[#E2E6EE] bg-[#F7F9FC] p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="text-[11px] font-extrabold uppercase tracking-wide text-[#8A93A8]">
            {kind === "ewallet" ? "Tujuan e-wallet" : "Rekening tujuan"}
          </div>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[16px] font-extrabold tracking-tight text-[#0D1526] dark:text-white">
                {method?.metadata?.account_number || "-"}
              </div>
              <div className="mt-0.5 truncate text-[12px] text-[#475069] dark:text-slate-400">
                {[method?.metadata?.bank_name, method?.metadata?.account_name]
                  .filter(Boolean)
                  .join(" · ") || "-"}
              </div>
            </div>
            {method?.metadata?.account_number ? (
              <button
                type="button"
                onClick={() => void copyText(method!.metadata!.account_number!, "Nomor disalin")}
                className="flex h-9 shrink-0 items-center gap-1.5 rounded-[0.7rem] border border-[#E2E6EE] bg-white px-3 text-[12px] font-bold text-[#475069] transition hover:border-slate-300 dark:border-white/10 dark:bg-[#0b0f19] dark:text-slate-300"
              >
                <Copy className="h-3.5 w-3.5" />
                Salin
              </button>
            ) : null}
          </div>
        </div>
      ) : null}

      {(kind === "qris" || kind === "custom") && method?.metadata?.qr_image_url ? (
        <div className="space-y-2 rounded-[0.9rem] border border-[#E2E6EE] p-3 dark:border-white/10">
          {/* object-contain: jangan potong QR - kode harus utuh agar terpindai. */}
          <img
            src={method.metadata.qr_image_url}
            alt="QRIS pembayaran"
            className="mx-auto aspect-square w-full max-w-[260px] rounded-xl bg-white object-contain"
          />
          <button
            type="button"
            onClick={() => void downloadQr(method!.metadata!.qr_image_url!, method!.display_name)}
            className="flex h-10 w-full items-center justify-center gap-2 rounded-[0.9rem] border border-[#E2E6EE] text-[13px] font-bold text-[#475069] transition hover:border-slate-300 dark:border-white/10 dark:text-slate-300"
          >
            <Download className="h-4 w-4" />
            Simpan QR
          </button>
        </div>
      ) : null}

      {method?.verification_type === "manual" ? (
        <div className="rounded-[0.9rem] border border-[#E2E6EE] bg-[#F7F9FC] p-3 dark:border-white/10 dark:bg-white/[0.03]">
          <div className="mb-2 text-[12px] font-extrabold uppercase tracking-wide text-[#8A93A8]">
            Cara bayar
          </div>
          <ol className="space-y-2">
            {payInstructions(kind, rupiah(amount)).map((step, i) => (
              <li key={i} className="flex gap-2.5 text-[13px] leading-snug text-[#475069] dark:text-slate-300">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#2F6BFF] text-[11px] font-bold text-white">
                  {i + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      {isBookinaja ? (
        <div className="rounded-[0.9rem] border border-[#2F6BFF]/25 bg-[#E7EFFF]/60 px-3 py-2.5 text-[12px] leading-snug text-[#1f3a8a] dark:border-[#2F6BFF]/30 dark:bg-[#2F6BFF]/10 dark:text-[#a9c2ff]">
          <span className="font-bold">QRIS Bookinaja, verifikasi manual.</span>{" "}
          Pembayaran diverifikasi oleh tim Bookinaja (bukan tenant), mohon tunggu -
          tidak instan. Kode referensi muncul setelah pembayaran diajukan.
          {method?.metadata?.merchant_name
            ? ` Merchant: ${method.metadata.merchant_name}.`
            : ""}
        </div>
      ) : null}

      {method?.verification_type === "manual" ? (
        <div className="space-y-2">
          <input
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Referensi / catatan (opsional)"
            className="h-11 w-full rounded-[0.9rem] border border-[#E2E6EE] bg-white px-3 text-[14px] text-[#0D1526] outline-none focus:border-[#2F6BFF] dark:border-white/10 dark:bg-[#0b0f19] dark:text-white"
          />
          {showProofUpload ? (
            <label
              className={cn(
                "flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[1rem] border-2 border-dashed px-4 py-6 text-center transition",
                proofUrl
                  ? "border-emerald-400 bg-emerald-50/60 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                  : "border-slate-300 bg-slate-50 hover:border-[#2F6BFF] hover:bg-blue-50/40 dark:border-white/15 dark:bg-white/[0.03]",
              )}
            >
              {proofUrl ? (
                <>
                  <span
                    className="h-20 w-20 rounded-xl border border-emerald-200 bg-cover bg-center dark:border-emerald-500/30"
                    style={{ backgroundImage: `url(${proofUrl})` }}
                  />
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" /> Bukti terunggah
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ketuk untuk ganti bukti
                  </span>
                </>
              ) : (
                <>
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#2F6BFF]/10 text-[#2F6BFF]">
                    {uploading ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : (
                      <Upload className="h-5 w-5" />
                    )}
                  </span>
                  <span className="text-[14px] font-semibold text-[#0D1526] dark:text-white">
                    {isCustom ? "Upload bukti (opsional)" : "Upload bukti transfer"}
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Ketuk untuk pilih foto/screenshot · JPG atau PNG
                  </span>
                </>
              )}
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) void uploadProof(f);
                }}
              />
            </label>
          ) : null}
        </div>
      ) : null}

      <button
        type="button"
        onClick={() => void pay()}
        disabled={processing || amount <= 0 || !method || uploading}
        className="flex h-12 w-full items-center justify-center gap-2 rounded-[0.9rem] text-[14px] font-extrabold text-white transition disabled:opacity-60"
        style={{ backgroundColor: accent }}
      >
        {processing ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
        {method?.verification_type === "manual"
          ? uploading
            ? "Mengunggah bukti…"
            : needsProof && !proofUrl
              ? "Upload bukti dulu"
              : "Ajukan pembayaran"
          : `Bayar ${rupiah(amount)}`}
      </button>
    </BkCard>
  );
}

// Unduh gambar QR ke perangkat. Ambil sebagai blob agar atribut `download`
// tetap jalan walau gambar dari domain CDN berbeda (cross-origin).
async function downloadQr(url: string, label: string) {
  const filename = `qris-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "pembayaran"}.png`;
  try {
    const res = await fetch(url, { mode: "cors" });
    const blob = await res.blob();
    const objectUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objectUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(objectUrl);
  } catch {
    // Fallback: buka di tab baru bila fetch blob gagal (CORS ketat).
    window.open(url, "_blank", "noopener");
  }
}

async function copyText(value: string, okMessage: string) {
  try {
    await navigator.clipboard.writeText(value);
    toast.success(okMessage);
  } catch {
    toast.error("Gagal menyalin");
  }
}

// Langkah bayar manual yang jelas per jenis metode (customer sering bingung
// harus scan → bayar → unggah bukti). `amount` sudah diformat rupiah.
function payInstructions(kind: string, amount: string): string[] {
  if (kind === "qris" || kind === "custom") {
    return [
      "Scan QR di atas pakai aplikasi bank / e-wallet (atau tekan “Simpan QR” lalu scan dari galeri).",
      `Bayar tepat sebesar ${amount}.`,
      "Simpan / screenshot bukti pembayaran.",
      "Unggah bukti di bawah, lalu tekan “Ajukan pembayaran”. Pesanan diproses setelah tenant memverifikasi.",
    ];
  }
  if (kind === "transfer" || kind === "ewallet") {
    return [
      `Transfer tepat ${amount} ke rekening/nomor tujuan di atas.`,
      "Simpan / screenshot bukti transfer.",
      "Unggah bukti di bawah, lalu tekan “Ajukan pembayaran”. Pesanan diproses setelah tenant memverifikasi.",
    ];
  }
  return [
    `Bayar tepat ${amount} sesuai metode.`,
    "Unggah bukti bila ada, lalu tekan “Ajukan pembayaran”.",
  ];
}

function manualKindOf(m?: PaymentMethod): "transfer" | "qris" | "cash" | "gateway" | "ewallet" | "custom" {
  const code = String(m?.code || "").toLowerCase();
  const cat = String(m?.category || "").toLowerCase();
  const prov = String(m?.provider || "").toLowerCase();
  const vt = String(m?.verification_type || "").toLowerCase();
  if (cat === "gateway" || vt === "auto" || vt === "gateway") return "gateway";
  if (code === "cash" || prov === "cash" || vt === "cash") return "cash";
  // Metode bebas buatan tenant (mis. EDC) - provider/kode "custom".
  if (prov === "custom" || code.startsWith("custom")) return "custom";
  const k = `${cat} ${code} ${prov}`;
  if (k.includes("qris")) return "qris";
  if (k.includes("ewallet") || k.includes("wallet")) return "ewallet";
  return "transfer";
}

function metaOf(m: PaymentMethod) {
  if (m.code === BPAY_QRIS) return "Semua e-wallet & m-banking • lunas otomatis";
  const kind = manualKindOf(m);
  if (kind === "transfer" || kind === "ewallet") {
    return (
      [m.metadata?.bank_name, m.metadata?.account_number, m.metadata?.account_name]
        .filter(Boolean)
        .join(" · ") || "Transfer manual"
    );
  }
  if (kind === "qris") return "Scan QRIS lalu unggah bukti";
  if (kind === "custom") return "Bayar di tempat • unggah bukti opsional";
  if (kind === "cash") return "Bayar langsung ke kasir";
  return "Verifikasi otomatis (kartu/VA/QRIS)";
}

function iconForMethod(code: string) {
  const c = code.toLowerCase();
  if (c.includes("qris")) return QrCode;
  if (c === "cash" || c.includes("ewallet") || c.includes("wallet")) return Wallet;
  return Landmark;
}
