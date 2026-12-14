"use client";

import { useEffect, useState } from "react";

// Fallback bila server web tidak dapat menjangkau API saat membuka QR.
const API_BASE =
  process.env.NEXT_PUBLIC_API_URL || "http://api.bookinaja.local:8080/api/v1";

export default function TableQrClientFallback({ token }: { token: string }) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const t = String(token || "").trim();
    if (!t) {
      setFailed(true);
      return;
    }
    let cancelled = false;
    (async () => {
      try {
        const res = await fetch(
          `${API_BASE}/public/customer/tables/${encodeURIComponent(t)}`,
        );
        if (!res.ok) throw new Error("resolve gagal");
        const data = (await res.json()) as {
          tenant_slug?: string;
        };
        const slug = String(data?.tenant_slug || "").trim();
        if (!slug) throw new Error("slug kosong");
        // Bangun subdomain dari host saat ini (apex): <slug>.<host>.
        const host = window.location.host; // mis. bookinaja.com
        if (!cancelled) {
          const qs = new URLSearchParams({ table: t });
          window.location.replace(
            `${window.location.protocol}//${slug}.${host}/?${qs.toString()}`,
          );
        }
      } catch {
        if (!cancelled) setFailed(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-6 text-center text-slate-500 dark:bg-[#050505] dark:text-slate-400">
      {failed ? (
        <div className="max-w-sm space-y-2">
          <div className="text-2xl">🍽️</div>
          <p className="text-sm">QR meja tidak dikenal atau sudah tidak aktif.</p>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-sm">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" />
          Membuka menu…
        </div>
      )}
    </div>
  );
}
