"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";

/// Fallback web tenant landing (apex): `bookinaja.com/t/<slug>`.
/// App terpasang + App/Universal Links → OS buka app (TenantProfileScreen).
/// Tanpa app → browser mendarat di sini → redirect ke landing tenant kanonik
/// `<slug>.bookinaja.com/`. Pintu utama share B2B2C dalam bentuk apek yang
/// bisa ditangkap App Links (subdomain wildcard tak didukung autoVerify).
export default function TenantApexLanding() {
  const { slug } = useParams<{ slug: string }>();
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const s = String(slug || "").trim().toLowerCase();
    if (!s || !/^[a-z0-9-]+$/.test(s)) {
      setFailed(true);
      return;
    }
    const host = window.location.host; // mis. bookinaja.com
    window.location.replace(`${window.location.protocol}//${s}.${host}/`);
  }, [slug]);

  return (
    <div className="flex min-h-screen items-center justify-center bg-white p-6 text-center text-slate-500 dark:bg-[#050505] dark:text-slate-400">
      {failed ? (
        <div className="max-w-sm space-y-2">
          <div className="text-2xl">🏪</div>
          <p className="text-sm">Alamat tempat tidak dikenal.</p>
        </div>
      ) : (
        <div className="flex items-center gap-3 text-sm">
          <span className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-slate-500" />
          Membuka halaman tempat…
        </div>
      )}
    </div>
  );
}
