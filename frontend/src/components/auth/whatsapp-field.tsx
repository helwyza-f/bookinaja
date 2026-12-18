"use client";

import { useEffect } from "react";
import { CheckCircle2, Loader2, XCircle } from "lucide-react";
import api from "@/lib/api";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Teks nomor owner - dipakai di semua titik yang meminta No. WA akun.
export const OWNER_PHONE_LABEL = "No. WhatsApp pribadi kamu (owner)";
export const OWNER_PHONE_HINT =
  "Untuk info akun dan bantuan setup, tidak ditampilkan ke pelanggan.";

export type PhoneStatus = "idle" | "validating" | "valid" | "invalid";

// Field No. WhatsApp dengan validasi keaktifan nomor (debounce 700ms) lewat
// endpoint publik /public/validate-phone (Fonnte) - pola sama dengan form
// booking web landing. Tanpa OTP: hanya cek nomor terdaftar/aktif di WhatsApp.
export function WhatsappField({
  value,
  onChange,
  status,
  onStatusChange,
  label = "No. WhatsApp",
  hint,
  soft = false,
}: {
  value: string;
  onChange: (v: string) => void;
  status: PhoneStatus;
  onStatusChange: (s: PhoneStatus) => void;
  label?: string;
  /** Penjelasan di bawah field. */
  hint?: string;
  /** Nomor tak terdeteksi hanya jadi peringatan (pemanggil tak memblokir). */
  soft?: boolean;
}) {
  useEffect(() => {
    const digits = value.replace(/[^\d]/g, "");
    if (digits.length < 9) {
      onStatusChange("idle");
      return;
    }
    const timer = setTimeout(async () => {
      onStatusChange("validating");
      try {
        const res = await api.get(`/public/validate-phone?phone=${encodeURIComponent(value)}`);
        onStatusChange(res.data?.valid ? "valid" : "invalid");
      } catch {
        onStatusChange("invalid");
      }
    }, 700);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  return (
    <label className="block space-y-2">
      <Label>{label}</Label>
      <div className="relative">
        <Input
          type="tel"
          inputMode="numeric"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="08xxxxxxxxxx"
          autoComplete="tel"
          className="pr-10 text-slate-950 placeholder:text-slate-400 dark:border-slate-200 dark:bg-white dark:text-slate-950 dark:placeholder:text-slate-400"
          required
        />
        <span className="pointer-events-none absolute inset-y-0 right-0 flex w-10 items-center justify-center">
          {status === "validating" ? (
            <Loader2 className="h-[18px] w-[18px] animate-spin text-slate-400" />
          ) : status === "valid" ? (
            <CheckCircle2 className="h-[18px] w-[18px] text-emerald-500" />
          ) : status === "invalid" && !soft ? (
            <XCircle className="h-[18px] w-[18px] text-rose-500" />
          ) : null}
        </span>
      </div>
      {hint ? <p className="text-xs leading-relaxed text-slate-500">{hint}</p> : null}
      {status === "invalid" && soft ? (
        <p className="text-xs text-amber-700">Nomor ini belum terdeteksi di WhatsApp. Cek lagi, atau tetap lanjut.</p>
      ) : status === "invalid" ? (
        <p className="text-xs text-rose-600">Nomor ini tidak aktif di WhatsApp. Cek kembali.</p>
      ) : status === "valid" ? (
        <p className="text-xs text-emerald-600">Nomor WhatsApp aktif.</p>
      ) : null}
    </label>
  );
}
