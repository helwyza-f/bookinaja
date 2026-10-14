"use client";

import { useEffect, useEffectEvent, useRef, useState } from "react";
import { Loader2 } from "lucide-react";

type CompactGoogleButtonProps = {
  text?: "continue_with" | "signup_with" | "signin_with";
  loading?: boolean;
  onCredential: (credential: string) => Promise<void> | void;
};

export function CompactGoogleButton({
  text = "continue_with",
  loading = false,
  onCredential,
}: CompactGoogleButtonProps) {
  const buttonRef = useRef<HTMLDivElement | null>(null);
  const [scriptReady, setScriptReady] = useState(
    () => typeof window !== "undefined" && !!window.google?.accounts?.id,
  );
  const googleClientID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID || "";
  const handleCredential = useEffectEvent(async (credential: string) => {
    await onCredential(credential);
  });

  useEffect(() => {
    if (!googleClientID || scriptReady) return;

    const existing = document.querySelector<HTMLScriptElement>(
      'script[data-google-identity-services="true"]',
    );
    if (existing) {
      const markReady = () => {
        if (window.google?.accounts?.id) setScriptReady(true);
      };
      markReady();
      existing.addEventListener("load", markReady);
      const timer = window.setInterval(markReady, 250);
      return () => {
        existing.removeEventListener("load", markReady);
        window.clearInterval(timer);
      };
    }

    let disposed = false;
    const markReady = () => {
      if (!disposed && window.google?.accounts?.id) setScriptReady(true);
    };
    const timer = window.setInterval(markReady, 250);
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.dataset.googleIdentityServices = "true";
    script.onload = markReady;
    document.head.appendChild(script);

    return () => {
      disposed = true;
      window.clearInterval(timer);
      script.onload = null;
    };
  }, [googleClientID, scriptReady]);

  useEffect(() => {
    if (!scriptReady || !googleClientID || !window.google?.accounts?.id) {
      return;
    }

    window.google.accounts.id.initialize({
      client_id: googleClientID,
      callback: async (response) => {
        if (!response.credential) return;
        await handleCredential(response.credential);
      },
      auto_select: false,
      cancel_on_tap_outside: true,
    });
  }, [googleClientID, scriptReady, text]);

  useEffect(() => {
    if (!scriptReady || !buttonRef.current || !googleClientID || !window.google?.accounts?.id) {
      return;
    }

    buttonRef.current.innerHTML = "";
    window.google.accounts.id.renderButton(buttonRef.current, {
      theme: "outline",
      size: "large",
      width: Math.min(buttonRef.current.clientWidth || 380, 400),
      text,
      shape: "pill",
      logo_alignment: "left",
    });
  }, [googleClientID, scriptReady, text]);

  if (!googleClientID) return null;

  const placeholderLabel =
    text === "signup_with"
      ? "Daftar dengan Google"
      : text === "signin_with"
        ? "Masuk dengan Google"
        : "Lanjutkan dengan Google";

  return (
    <div className="relative">
      <div ref={buttonRef} className="min-h-[44px] w-full" />
      {!scriptReady ? (
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 flex h-[44px] items-center justify-center gap-3 rounded-full border border-slate-300 bg-white px-4 text-sm font-medium text-slate-700 dark:border-slate-300 dark:bg-white dark:text-slate-700"
        >
          <svg className="h-5 w-5 shrink-0" viewBox="0 0 48 48" aria-hidden>
            <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
            <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
            <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
            <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
          </svg>
          <span>{placeholderLabel}</span>
          <Loader2 className="ml-1 h-4 w-4 shrink-0 animate-spin text-slate-400" />
        </div>
      ) : null}
      {loading ? (
        <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-white/90 text-sm font-semibold text-slate-700 backdrop-blur dark:bg-slate-950/90 dark:text-slate-200">
          <Loader2 className="mr-2 h-4 w-4 animate-spin text-blue-600" />
          Memproses Google
        </div>
      ) : null}
    </div>
  );
}
