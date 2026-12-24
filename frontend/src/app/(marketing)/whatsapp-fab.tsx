"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { X } from "lucide-react";
import { bookinajaWaLink } from "@/lib/brand";

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.69.63.71.23 1.36.2 1.87.12.57-.08 1.76-.72 2.01-1.42.25-.7.25-1.29.17-1.42-.07-.12-.27-.2-.57-.35ZM12.05 21.5h-.01a9.4 9.4 0 0 1-4.79-1.31l-.34-.2-3.56.93.95-3.47-.22-.36a9.38 9.38 0 0 1-1.44-5.01c0-5.19 4.23-9.41 9.42-9.41 2.51 0 4.88.98 6.65 2.76a9.35 9.35 0 0 1 2.75 6.66c0 5.19-4.23 9.41-9.41 9.41Zm8.02-17.43A11.27 11.27 0 0 0 12.05.75C5.8.75.71 5.83.71 12.08c0 2 .52 3.95 1.51 5.67L.62 23.25l5.63-1.48a11.3 11.3 0 0 0 5.79 1.47h.01c6.25 0 11.34-5.08 11.34-11.33 0-3.03-1.18-5.87-3.32-8.01Z" />
    </svg>
  );
}

const SEEN_KEY = "bkj_wa_bubble_seen";

export function WhatsAppFab({ hidden = false }: { hidden?: boolean }) {
  const [open, setOpen] = useState(false);
  // Kalimat pembuka beda di halaman harga → backend mencatat sumber "pricing".
  const pathname = usePathname() || "/";
  const href = bookinajaWaLink(
    pathname.startsWith("/pricing")
      ? "Halo Bookinaja, saya sudah lihat daftar harga dan mau tanya soal aplikasi booking & kasir untuk bisnis saya."
      : "Halo Bookinaja, saya mau tanya soal aplikasi booking & kasir untuk bisnis saya.",
  );

  // Bubble muncul sekali per sesi setelah beberapa detik, tidak mengganggu.
  useEffect(() => {
    if (sessionStorage.getItem(SEEN_KEY)) return;
    const t = setTimeout(() => {
      setOpen(true);
      sessionStorage.setItem(SEEN_KEY, "1");
    }, 6000);
    return () => clearTimeout(t);
  }, []);

  if (hidden) return null;

  return (
    // Pembungkusnya selebar balon walau balon tertutup: jangan ikut menangkap
    // klik, dan tetap di bawah header (z-100) supaya menu akun tidak tertutup.
    <div data-cta="wa_fab" className="pointer-events-none fixed bottom-5 right-5 z-[95] flex flex-col items-end gap-3 sm:bottom-6 sm:right-6">
      <div
        className={`w-[min(300px,calc(100vw-2.5rem))] origin-bottom-right rounded-2xl border border-slate-200 bg-white p-4 shadow-[0_20px_60px_-15px_rgba(15,23,42,0.35)] transition-all duration-300 dark:border-white/10 dark:bg-slate-900 ${
          open ? "pointer-events-auto visible scale-100 opacity-100" : "invisible scale-90 opacity-0"
        }`}
        role="dialog"
        aria-label="Bantuan via WhatsApp"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[15px] font-black text-slate-950 dark:text-white">
              Butuh bantuan? 👋
            </p>
            <p className="mt-1 text-sm leading-5 text-slate-600 dark:text-slate-300">
              Tanya soal fitur, harga, atau cara setup. Dibalas langsung oleh tim Bookinaja.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setOpen(false)}
            aria-label="Tutup"
            className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:hover:bg-white/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <a
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="mt-4 flex h-11 items-center justify-center gap-2 rounded-xl bg-[#25D366] text-sm font-black text-white transition hover:bg-[#1ebe5a]"
        >
          <WhatsAppIcon className="h-5 w-5" />
          Chat via WhatsApp
        </a>
      </div>

      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={open ? "Tutup bantuan" : "Butuh bantuan? Chat WhatsApp"}
        className="pointer-events-auto relative flex h-14 w-14 items-center justify-center rounded-full bg-[#25D366] text-white shadow-[0_10px_30px_rgba(37,211,102,0.45)] transition active:scale-90 hover:bg-[#1ebe5a]"
      >
        {!open && (
          <span className="absolute inset-0 animate-ping rounded-full bg-[#25D366] opacity-30" />
        )}
        {open ? <X className="relative h-6 w-6" /> : <WhatsAppIcon className="relative h-7 w-7" />}
      </button>
    </div>
  );
}
