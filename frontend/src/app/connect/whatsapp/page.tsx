"use client";

// Halaman tetap Embedded Signup WhatsApp Business di domain utama. Dibuka dari
// halaman Nomor WhatsApp tenant (jendela baru) dengan tiket sekali pakai.
// Hanya domain ini yang perlu didaftarkan di Meta (Allowed Domains JS SDK).

import { Suspense, useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { BadgeCheck, CheckCircle2, Loader2, XCircle } from "lucide-react";
import { BookinajaAuthLogo } from "@/components/auth/bookinaja-auth-logo";
import { Button } from "@/components/ui/button";
import {
  loadFacebookSDK,
  runEmbeddedSignup,
  WABA_DONE_MESSAGE,
} from "@/lib/waba-embedded-signup";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

type Phase = "ready" | "running" | "saving" | "done" | "error";

export default function ConnectWhatsAppPage() {
  return (
    <Suspense fallback={<main className="min-h-screen bg-[#f6f8fb]" />}>
      <ConnectWhatsApp />
    </Suspense>
  );
}

function ConnectWhatsApp() {
  const coexist = useSearchParams().get("mode") !== "new";
  const params = useRef<{ t: string; app: string; cfg: string }>({ t: "", app: "", cfg: "" });
  const [phase, setPhase] = useState<Phase>("ready");
  const [message, setMessage] = useState("");
  const [sdkReady, setSdkReady] = useState(false);

  useEffect(() => {
    const h = new URLSearchParams(window.location.hash.replace(/^#/, ""));
    params.current = { t: h.get("t") || "", app: h.get("app") || "", cfg: h.get("cfg") || "" };
    // Bersihkan tiket dari address bar.
    window.history.replaceState(null, "", window.location.pathname + window.location.search);
    if (!params.current.t || !params.current.app || !params.current.cfg) {
      setPhase("error");
      setMessage("Tautan tidak lengkap. Mulai lagi dari halaman Nomor WhatsApp di dashboard bisnismu.");
      return;
    }
    // SDK dimuat lebih dulu supaya FB.login terpanggil langsung dari klik (tak diblok popup).
    loadFacebookSDK(params.current.app)
      .then(() => setSdkReady(true))
      .catch((e: Error) => {
        setPhase("error");
        setMessage(e.message);
      });
  }, []);

  const start = async () => {
    if (!window.FB) return;
    setPhase("running");
    const res = await runEmbeddedSignup(window.FB, params.current.cfg, coexist);
    if (!res) {
      setPhase("ready");
      setMessage("Proses dibatalkan. Tekan tombol di bawah untuk mencoba lagi.");
      return;
    }
    setPhase("saving");
    try {
      const r = await fetch(`${API_BASE}/integrations/whatsapp-signup/complete`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ticket: params.current.t, coexist, ...res }),
      });
      const body = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(body?.error || "Gagal menghubungkan WhatsApp Business");
      setPhase("done");
      // Kabari tab dashboard tenant (pesan tanpa data rahasia).
      window.opener?.postMessage({ type: WABA_DONE_MESSAGE }, "*");
    } catch (e) {
      setPhase("error");
      setMessage((e as Error).message);
    }
  };

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#f6f8fb] px-4 py-10 dark:bg-[#0b0b12]">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-sm dark:border-white/10 dark:bg-[#0f0f17]">
        <BookinajaAuthLogo />
        {phase === "done" ? (
          <div className="mt-6 space-y-3 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">WhatsApp Business terhubung</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Template pesan sedang ditinjau Meta, biasanya beberapa menit. Halaman ini boleh ditutup dan kembali ke dashboard.
            </p>
            <Button className="w-full" onClick={() => window.close()}>Tutup</Button>
          </div>
        ) : phase === "error" ? (
          <div className="mt-6 space-y-3 text-center">
            <XCircle className="mx-auto h-12 w-12 text-rose-500" />
            <h1 className="text-lg font-semibold text-slate-950 dark:text-white">Belum berhasil</h1>
            <p className="text-sm text-slate-600 dark:text-slate-400">{message}</p>
            <Button variant="outline" className="w-full" onClick={() => window.close()}>Tutup</Button>
          </div>
        ) : (
          <div className="mt-6 space-y-4">
            <div>
              <h1 className="text-lg font-semibold text-slate-950 dark:text-white">Hubungkan WhatsApp Business</h1>
              <p className="mt-1 text-sm text-slate-600 dark:text-slate-400">
                {coexist
                  ? "Pakai nomor yang sudah ada di aplikasi WhatsApp Business di HP. Login Facebook, pilih akun bisnis, lalu verifikasi nomor."
                  : "Daftarkan nomor baru khusus notifikasi. Login Facebook, pilih akun bisnis, lalu verifikasi nomor."}
              </p>
            </div>
            {message ? <p className="text-xs text-amber-700 dark:text-amber-300">{message}</p> : null}
            <Button className="w-full gap-2" disabled={!sdkReady || phase !== "ready"} onClick={() => void start()}>
              {phase === "running" || phase === "saving" || !sdkReady ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <BadgeCheck className="h-4 w-4" />
              )}
              {phase === "saving" ? "Menyimpan…" : phase === "running" ? "Menunggu Facebook…" : "Lanjutkan dengan Facebook"}
            </Button>
          </div>
        )}
      </div>
    </main>
  );
}
