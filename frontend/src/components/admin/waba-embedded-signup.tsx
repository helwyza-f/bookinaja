"use client";

// Tombol hubungkan WhatsApp Business. Alur FB SDK TIDAK jalan di sini (subdomain
// tenant tak terdaftar di Meta) — kita minta tiket ke backend lalu membuka
// halaman tetap bookinaja.com/connect/whatsapp di jendela baru. Halaman itu
// mengabari lewat postMessage saat selesai; bila jendela ditutup, status dimuat ulang.

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";
import { signupOrigin, WABA_DONE_MESSAGE } from "@/lib/waba-embedded-signup";

export function WabaEmbeddedSignup({
  onDone,
}: {
  appId?: string;
  configId?: string;
  onDone: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState<"coexist" | "new" | null>(null);
  const popupRef = useRef<Window | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const onDoneRef = useRef(onDone);
  useEffect(() => {
    onDoneRef.current = onDone;
  }, [onDone]);

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (e.origin !== signupOrigin()) return;
      if (e.data?.type !== WABA_DONE_MESSAGE) return;
      toast.success("WhatsApp Business terhubung", {
        description: "Template pesan sedang ditinjau Meta — biasanya beberapa menit.",
      });
      void onDoneRef.current();
    };
    window.addEventListener("message", onMsg);
    return () => {
      window.removeEventListener("message", onMsg);
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, []);

  const start = async (coexist: boolean) => {
    // Buka jendela dulu (sinkron dgn klik) supaya tidak diblok popup blocker.
    const win = window.open("about:blank", "bk-waba-signup", "width=560,height=760");
    setBusy(coexist ? "coexist" : "new");
    try {
      const { data } = await api.post<{ ticket: string; app_id: string; config_id: string }>("/admin/wa-sender/waba/ticket");
      // Tiket di fragment (#) → tak terkirim ke server / log akses.
      const hash = new URLSearchParams({ t: data.ticket, app: data.app_id, cfg: data.config_id }).toString();
      const url = `${signupOrigin()}/connect/whatsapp?mode=${coexist ? "coexist" : "new"}#${hash}`;
      if (win) {
        win.location.href = url;
        popupRef.current = win;
      } else {
        window.location.href = url; // popup diblok → pindah halaman
        return;
      }
      if (timerRef.current) clearInterval(timerRef.current);
      timerRef.current = setInterval(() => {
        if (popupRef.current?.closed) {
          if (timerRef.current) clearInterval(timerRef.current);
          popupRef.current = null;
          setBusy(null);
          void onDoneRef.current();
        }
      }, 800);
    } catch (error) {
      win?.close();
      const err = error as AxiosError<{ error?: string }>;
      toast.error(err.response?.data?.error || "Gagal memulai koneksi WhatsApp Business");
      setBusy(null);
    }
  };

  return (
    <div className="flex flex-col gap-2 sm:flex-row">
      <Button className="gap-2" disabled={busy !== null} onClick={() => void start(true)}>
        {busy === "coexist" ? <Loader2 className="h-4 w-4 animate-spin" /> : <BadgeCheck className="h-4 w-4" />}
        Pakai nomor WhatsApp Business di HP
      </Button>
      <Button variant="outline" disabled={busy !== null} onClick={() => void start(false)}>
        {busy === "new" ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
        Nomor baru / khusus
      </Button>
    </div>
  );
}
