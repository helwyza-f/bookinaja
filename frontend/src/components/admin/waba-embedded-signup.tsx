"use client";

// Embedded Signup Meta (Bookinaja = Tech Provider). Popup Meta → owner login
// Facebook, pilih/buat akun bisnis, verifikasi nomor. Hasil: code (FB.login) +
// waba_id & phone_number_id (postMessage WA_EMBEDDED_SIGNUP) → backend.

import { useEffect, useRef, useState } from "react";
import { BadgeCheck, Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { AxiosError } from "axios";
import api from "@/lib/api";
import { Button } from "@/components/ui/button";

type FBLoginResponse = { authResponse?: { code?: string } | null };
type FBSDK = {
  init: (o: Record<string, unknown>) => void;
  login: (cb: (r: FBLoginResponse) => void, o: Record<string, unknown>) => void;
};
declare global {
  interface Window {
    FB?: FBSDK;
    fbAsyncInit?: () => void;
  }
}

const SDK_VERSION = "v21.0";

function loadSDK(appId: string): Promise<FBSDK> {
  return new Promise((resolve, reject) => {
    if (window.FB) {
      window.FB.init({ appId, autoLogAppEvents: true, xfbml: false, version: SDK_VERSION });
      return resolve(window.FB);
    }
    window.fbAsyncInit = () => {
      window.FB!.init({ appId, autoLogAppEvents: true, xfbml: false, version: SDK_VERSION });
      resolve(window.FB!);
    };
    const s = document.createElement("script");
    s.src = "https://connect.facebook.net/en_US/sdk.js";
    s.async = true;
    s.defer = true;
    s.crossOrigin = "anonymous";
    s.onerror = () => reject(new Error("Gagal memuat Facebook SDK"));
    document.body.appendChild(s);
  });
}

export function WabaEmbeddedSignup({
  appId,
  configId,
  onDone,
}: {
  appId: string;
  configId: string;
  onDone: () => void | Promise<void>;
}) {
  const [busy, setBusy] = useState<"coexist" | "new" | null>(null);
  const session = useRef<{ waba_id?: string; phone_number_id?: string }>({});

  useEffect(() => {
    const onMsg = (e: MessageEvent) => {
      if (!/(^|\.)facebook\.com$/.test(new URL(e.origin).hostname)) return;
      try {
        const d = typeof e.data === "string" ? JSON.parse(e.data) : e.data;
        if (d?.type !== "WA_EMBEDDED_SIGNUP") return;
        if (String(d.event || "").startsWith("FINISH")) {
          session.current = { waba_id: d.data?.waba_id, phone_number_id: d.data?.phone_number_id };
        } else if (d.event === "CANCEL") {
          session.current = {};
        }
      } catch {
        /* pesan lain dari facebook.com */
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, []);

  const start = async (coexist: boolean) => {
    setBusy(coexist ? "coexist" : "new");
    session.current = {};
    try {
      const FB = await loadSDK(appId);
      FB.login(
        (resp) => {
          const code = resp.authResponse?.code;
          if (!code) {
            setBusy(null);
            toast("Proses dibatalkan");
            return;
          }
          // Info sesi (postMessage) bisa tiba sesaat setelah callback login.
          const finish = async (tries = 0): Promise<void> => {
            const s = session.current;
            if ((!s.waba_id || !s.phone_number_id) && tries < 10) {
              await new Promise((r) => setTimeout(r, 300));
              return finish(tries + 1);
            }
            try {
              await api.post("/admin/wa-sender/waba", { code, ...s, coexist });
              toast.success("WhatsApp Business terhubung", {
                description: "Template pesan sedang ditinjau Meta — biasanya beberapa menit.",
              });
              await onDone();
            } catch (error) {
              const err = error as AxiosError<{ error?: string }>;
              toast.error(err.response?.data?.error || "Gagal menghubungkan WhatsApp Business");
            } finally {
              setBusy(null);
            }
          };
          void finish();
        },
        {
          config_id: configId,
          response_type: "code",
          override_default_response_type: true,
          extras: {
            setup: {},
            featureType: coexist ? "whatsapp_business_app_onboarding" : "",
            sessionInfoVersion: "3",
          },
        },
      );
    } catch (e) {
      toast.error((e as Error).message);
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
